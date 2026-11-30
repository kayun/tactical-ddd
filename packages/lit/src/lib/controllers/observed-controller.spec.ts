import { html, LitElement } from 'lit';

import type { Observer, Subscribable, Subscription } from '@tactical-ddd/core';

import { ObservedController } from './observed-controller.js';

type Subject<T> = Subscribable<T> & {
  emit(value: T): void;
  subscriberCount(): number;
};

/**
 * A hand-rolled stream: rxjs is not a dependency of this package, and the
 * controller only needs the structural contract. `initial` replays to every new
 * subscriber, the way a watch hands over the state it already has.
 */
const makeSubject = <T>(initial?: T): Subject<T> => {
  const subscribers = new Set<(value: T) => void>();

  return {
    subscribe: (first: Observer<T> | ((value: T) => void)): Subscription => {
      const next = typeof first === 'function' ? first : first.next;

      subscribers.add(next);

      if (initial !== undefined) {
        next(initial);
      }

      return { unsubscribe: () => subscribers.delete(next) };
    },
    emit: (value) => subscribers.forEach((next) => next(value)),
    subscriberCount: () => subscribers.size,
  };
};

/** A source built once per connection: the controller is given no `deps`. */
class ObservedProbe extends LitElement {
  subject: Subscribable<number | number[]> = makeSubject<number>();
  sourceCalls = 0;

  readonly observed = new ObservedController(this, () => {
    this.sourceCalls += 1;

    return this.subject;
  });

  override render() {
    return html`${JSON.stringify(this.observed.value) ?? 'pending'}`;
  }
}

/** A source that depends on a reactive property, declared through `deps`. */
class KeyedProbe extends LitElement {
  static override properties = { subjectKey: {}, unrelated: {} };

  declare subjectKey: string;
  declare unrelated: number;

  subjects: Record<string, Subscribable<number>> = {};
  sourceCalls = 0;

  readonly observed = new ObservedController(
    this,
    () => {
      this.sourceCalls += 1;

      return this.subjects[this.subjectKey];
    },
    () => [this.subjectKey],
  );

  constructor() {
    super();
    this.subjectKey = 'first';
    this.unrelated = 0;
  }

  override render() {
    return html`${this.observed.value ?? 'pending'}`;
  }
}

customElements.define('observed-probe', ObservedProbe);
customElements.define('keyed-probe', KeyedProbe);

const text = (element: LitElement): string =>
  element.shadowRoot?.textContent?.trim() ?? '';

const mountObserved = async (
  subject: Subscribable<number | number[]>,
): Promise<ObservedProbe> => {
  const element = new ObservedProbe();

  element.subject = subject;
  document.body.append(element);
  await element.updateComplete;

  return element;
};

const mountKeyed = async (
  subjects: Record<string, Subscribable<number>>,
): Promise<KeyedProbe> => {
  const element = new KeyedProbe();

  element.subjects = subjects;
  document.body.append(element);
  await element.updateComplete;

  return element;
};

describe('ObservedController', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('is undefined until the stream emits', async () => {
    const element = await mountObserved(makeSubject<number>());

    expect(element.observed.value).toBeUndefined();
    expect(text(element)).toBe('pending');
  });

  it('renders the value a stream replays on subscribe in the first update', async () => {
    const element = await mountObserved(makeSubject(1));

    expect(element.observed.value).toBe(1);
    expect(text(element)).toBe('1');
  });

  it('re-renders the host on every later value', async () => {
    const subject = makeSubject(1);
    const element = await mountObserved(subject);

    subject.emit(2);

    expect(element.observed.value).toBe(2);

    await element.updateComplete;

    expect(text(element)).toBe('2');
  });

  it('distinguishes an empty value from no value', async () => {
    const subject = makeSubject<number[]>();
    const element = await mountObserved(subject);

    expect(element.observed.value).toBeUndefined();

    subject.emit([]);

    expect(element.observed.value).toEqual([]);
  });

  it('does not build the source before the host is connected', () => {
    const subject = makeSubject(1);
    const element = new ObservedProbe();

    element.subject = subject;

    // The container — and so the facade the source reads — is only reachable
    // from a connected element.
    expect(element.sourceCalls).toBe(0);
    expect(subject.subscriberCount()).toBe(0);
  });

  it('unsubscribes when the host is disconnected', async () => {
    const subject = makeSubject(1);
    const element = await mountObserved(subject);

    expect(subject.subscriberCount()).toBe(1);

    element.remove();

    expect(subject.subscriberCount()).toBe(0);
  });

  it('subscribes again, from nothing, when the host is connected again', async () => {
    const subject = makeSubject<number>();
    const element = await mountObserved(subject);

    subject.emit(1);
    await element.updateComplete;
    expect(text(element)).toBe('1');

    element.remove();
    document.body.append(element);

    expect(subject.subscriberCount()).toBe(1);
    // Not 1: that value came from a subscription that has ended, and the
    // stream may have moved on while nobody was listening.
    expect(element.observed.value).toBeUndefined();

    await element.updateComplete;

    expect(text(element)).toBe('pending');
  });

  it('builds the source once per connection when given no deps', async () => {
    const element = await mountObserved(makeSubject(1));

    element.requestUpdate();
    await element.updateComplete;
    element.requestUpdate();
    await element.updateComplete;

    expect(element.sourceCalls).toBe(1);
  });

  it('resubscribes when a dep changes and renders the new value in the same update', async () => {
    const first = makeSubject(1);
    const second = makeSubject(2);
    const element = await mountKeyed({ first, second });

    expect(text(element)).toBe('1');

    element.subjectKey = 'second';
    await element.updateComplete;

    expect(text(element)).toBe('2');
    expect(first.subscriberCount()).toBe(0);
    expect(second.subscriberCount()).toBe(1);
  });

  it('forgets the previous value when a dep changes', async () => {
    const element = await mountKeyed({
      first: makeSubject(1),
      second: makeSubject<number>(),
    });

    expect(text(element)).toBe('1');

    element.subjectKey = 'second';
    await element.updateComplete;

    // Not 1: that value belonged to the argument the caller has moved on from.
    expect(element.observed.value).toBeUndefined();
    expect(text(element)).toBe('pending');
  });

  it('keeps one subscription while the deps stay the same', async () => {
    const first = makeSubject(1);
    const element = await mountKeyed({ first });

    // An update caused by something the source does not depend on.
    element.unrelated += 1;
    await element.updateComplete;
    first.emit(3);
    await element.updateComplete;

    expect(element.sourceCalls).toBe(1);
    expect(first.subscriberCount()).toBe(1);
    expect(text(element)).toBe('3');
  });

  it('does not subscribe in an update that runs after the host was disconnected', async () => {
    const first = makeSubject(1);
    const second = makeSubject(2);
    const element = await mountKeyed({ first, second });

    element.subjectKey = 'second';
    // The update the assignment requested is still pending when this runs.
    element.remove();
    await element.updateComplete;

    expect(first.subscriberCount()).toBe(0);
    expect(second.subscriberCount()).toBe(0);

    document.body.append(element);
    await element.updateComplete;

    expect(second.subscriberCount()).toBe(1);
    expect(text(element)).toBe('2');
  });
});
