import { html, LitElement } from 'lit';

import {
  type Loadable,
  LoadFailureKind,
  LoadStatus,
  type Observer,
  type Subscription,
  type Watch,
} from '@tactical-ddd/core';

import { WatchController } from './watch-controller.js';

type WatchSubject<T> = Watch<T> & {
  emit(state: Loadable<T>): void;
  subscriberCount(): number;
};

const makeWatch = <T>(initial?: Loadable<T>): WatchSubject<T> => {
  const subscribers = new Set<(state: Loadable<T>) => void>();

  return {
    subscribe: (
      first: Observer<Loadable<T>> | ((state: Loadable<T>) => void),
    ): Subscription => {
      const next = typeof first === 'function' ? first : first.next;

      subscribers.add(next);

      if (initial !== undefined) {
        next(initial);
      }

      return { unsubscribe: () => subscribers.delete(next) };
    },
    emit: (state) => subscribers.forEach((next) => next(state)),
    subscriberCount: () => subscribers.size,
  };
};

const ready = (value: number, stale = false): Loadable<number> => ({
  status: LoadStatus.Ready,
  value,
  stale,
});

class WatchProbe extends LitElement {
  static override properties = { watchKey: {} };

  declare watchKey: string;

  watches: Record<string, Watch<number>> = {};

  readonly state = new WatchController(
    this,
    () => this.watches[this.watchKey],
    () => [this.watchKey],
  );

  constructor() {
    super();
    this.watchKey = 'first';
  }

  override render() {
    return html`${this.state.value.status}`;
  }
}

customElements.define('watch-probe', WatchProbe);

const text = (element: LitElement): string =>
  element.shadowRoot?.textContent?.trim() ?? '';

const mount = async (
  watches: Record<string, Watch<number>>,
): Promise<WatchProbe> => {
  const element = new WatchProbe();

  element.watches = watches;
  document.body.append(element);
  await element.updateComplete;

  return element;
};

describe('WatchController', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('reports loading before the first state arrives', async () => {
    const element = await mount({ first: makeWatch<number>() });

    expect(element.state.value).toEqual({ status: LoadStatus.Loading });
    expect(text(element)).toBe(LoadStatus.Loading);
  });

  it('reports loading before the host is connected, so a read is never undefined', () => {
    const element = new WatchProbe();

    expect(element.state.value).toEqual({ status: LoadStatus.Loading });
  });

  it('renders the state a watch replays on subscribe', async () => {
    const element = await mount({ first: makeWatch(ready(1)) });

    expect(element.state.value).toEqual(ready(1));
    expect(text(element)).toBe(LoadStatus.Ready);
  });

  it('passes every later state through untouched', async () => {
    const watch = makeWatch(ready(1));
    const element = await mount({ first: watch });

    watch.emit(ready(1, true));
    expect(element.state.value).toEqual(ready(1, true));

    const failed: Loadable<number> = {
      status: LoadStatus.Failed,
      reason: { kind: LoadFailureKind.Unavailable, message: 'offline' },
      value: 1,
    };

    watch.emit(failed);
    expect(element.state.value).toBe(failed);

    await element.updateComplete;

    expect(text(element)).toBe(LoadStatus.Failed);
  });

  it('returns to loading when a dep changes', async () => {
    const element = await mount({
      first: makeWatch(ready(1)),
      second: makeWatch<number>(),
    });

    expect(element.state.value).toEqual(ready(1));

    element.watchKey = 'second';
    await element.updateComplete;

    expect(element.state.value).toEqual({ status: LoadStatus.Loading });
    expect(text(element)).toBe(LoadStatus.Loading);
  });

  it('reuses one loading state across sources and elements', async () => {
    const element = await mount({
      first: makeWatch<number>(),
      second: makeWatch<number>(),
    });
    const before = element.state.value;

    element.watchKey = 'second';
    await element.updateComplete;

    // A fresh object here would break reference equality for every consumer.
    expect(element.state.value).toBe(before);
    expect(new WatchProbe().state.value).toBe(before);
  });

  it('unsubscribes when the host is disconnected', async () => {
    const watch = makeWatch(ready(1));
    const element = await mount({ first: watch });

    expect(watch.subscriberCount()).toBe(1);

    element.remove();

    expect(watch.subscriberCount()).toBe(0);
  });
});
