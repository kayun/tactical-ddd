import { ContextConsumer, ContextProvider } from '@lit/context';
import { Container, type ServiceIdentifier } from 'inversify';
import { html, LitElement } from 'lit';

import {
  type Loadable,
  LoadStatus,
  type Observer,
  type Subscription,
  type Watch,
} from '@tactical-ddd/core';

import { WatchController } from '../controllers/watch-controller.js';

import {
  DI_CONTAINER,
  InjectionController,
  provideContainer,
} from './di-context.js';

interface Greeter {
  greet(): string;
}

const Greeter = {
  $: Symbol.for('Greeter') as ServiceIdentifier<Greeter>,
};

interface GreetingsFacade {
  watchGreeting(): Watch<string>;
}

const GreetingsFacade = {
  $: Symbol.for('GreetingsFacade') as ServiceIdentifier<GreetingsFacade>,
};

class GreetingProbe extends LitElement {
  readonly greeter = new InjectionController(this, Greeter.$);

  override render() {
    return html`${this.greeter.value.greet()}`;
  }
}

/** Resolves without rendering, so a missing container fails where it is read. */
class SilentProbe extends LitElement {
  readonly greeter = new InjectionController(this, Greeter.$);
}

/**
 * The way a screen is written: the watch is declared before the facade it
 * reads, which only works because the facade is resolved on first read rather
 * than when its own controller is connected.
 */
class FacadeProbe extends LitElement {
  readonly greeting = new WatchController(this, () =>
    this.facade.value.watchGreeting(),
  );

  readonly facade = new InjectionController(this, GreetingsFacade.$);

  override render() {
    const state = this.greeting.value;

    return html`${state.status === LoadStatus.Ready
      ? state.value
      : state.status}`;
  }
}

/** Renders an injecting element inside its own shadow root. */
class ShellProbe extends LitElement {
  override render() {
    return html`<greeting-probe></greeting-probe>`;
  }
}

/** Consumes the container with `@lit/context` itself, not this package. */
class ConsumerProbe extends LitElement {
  readonly container = new ContextConsumer(this, { context: DI_CONTAINER });
}

customElements.define('greeting-probe', GreetingProbe);
customElements.define('silent-probe', SilentProbe);
customElements.define('shell-probe', ShellProbe);
customElements.define('facade-probe', FacadeProbe);
customElements.define('consumer-probe', ConsumerProbe);

const text = (element: LitElement): string =>
  element.shadowRoot?.textContent?.trim() ?? '';

const makeRoot = (): HTMLElement => {
  const root = document.createElement('div');

  document.body.append(root);

  return root;
};

const makeContainer = (greeting = 'hello'): Container => {
  const container = new Container();

  container.bind(Greeter.$).toConstantValue({ greet: () => greeting });

  return container;
};

const readyWatch = (value: string): Watch<string> => ({
  subscribe: (
    first: Observer<Loadable<string>> | ((state: Loadable<string>) => void),
  ): Subscription => {
    const next = typeof first === 'function' ? first : first.next;

    next({ status: LoadStatus.Ready, value, stale: false });

    return { unsubscribe: () => undefined };
  },
});

describe('provideContainer / InjectionController', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('resolves a token in a connected element, typed by the token', async () => {
    const root = makeRoot();
    const element = new GreetingProbe();

    provideContainer(root, makeContainer());
    root.append(element);
    await element.updateComplete;

    const greeter: Greeter = element.greeter.value;

    expect(greeter.greet()).toBe('hello');
    expect(text(element)).toBe('hello');
  });

  it('throws a contextual error when no ancestor provides the container', () => {
    const element = new SilentProbe();

    makeRoot().append(element);

    expect(() => element.greeter.value).toThrow(
      'InjectionController found no container',
    );
  });

  it('throws the same error when read before the host is connected', () => {
    const root = makeRoot();

    provideContainer(root, makeContainer());

    expect(() => new SilentProbe().greeter.value).toThrow(
      'InjectionController found no container',
    );
  });

  it('resolves from the nearest provider', async () => {
    const outer = makeRoot();
    const inner = document.createElement('section');
    const element = new GreetingProbe();

    outer.append(inner);
    provideContainer(outer, makeContainer('outer'));
    provideContainer(inner, makeContainer('inner'));
    inner.append(element);
    await element.updateComplete;

    expect(text(element)).toBe('inner');
  });

  it('reaches a provider across a shadow root', async () => {
    const root = makeRoot();
    const shell = new ShellProbe();

    provideContainer(root, makeContainer());
    root.append(shell);
    await shell.updateComplete;

    const nested = shell.shadowRoot?.querySelector('greeting-probe');

    expect(nested).toBeInstanceOf(GreetingProbe);

    await (nested as GreetingProbe).updateComplete;

    expect(text(nested as GreetingProbe)).toBe('hello');
  });

  it('resolves a transient binding once per connection, not once per read', () => {
    const root = makeRoot();
    const container = new Container();
    let created = 0;

    container
      .bind(Greeter.$)
      .toDynamicValue(() => {
        created += 1;

        return { greet: () => 'hello' };
      })
      .inTransientScope();

    provideContainer(root, container);

    const element = new SilentProbe();

    root.append(element);

    const first = element.greeter.value;

    expect(element.greeter.value).toBe(first);
    expect(created).toBe(1);

    element.remove();
    root.append(element);

    // A new connection is a new mount: the instance resolved for the previous
    // one is not carried over.
    expect(element.greeter.value).not.toBe(first);
    expect(created).toBe(2);
  });

  it('feeds a watch declared before the facade it reads', async () => {
    const root = makeRoot();
    const container = new Container();

    container
      .bind(GreetingsFacade.$)
      .toConstantValue({ watchGreeting: () => readyWatch('hello') });
    provideContainer(root, container);

    const element = new FacadeProbe();

    root.append(element);
    await element.updateComplete;

    expect(text(element)).toBe('hello');
  });

  it('exposes the context, so @lit/context can consume and provide the container itself', async () => {
    const provided = makeContainer();
    const consumerRoot = makeRoot();
    const consumer = new ConsumerProbe();

    provideContainer(consumerRoot, provided);
    consumerRoot.append(consumer);
    await consumer.updateComplete;

    expect(consumer.container.value).toBe(provided);

    const providerRoot = makeRoot();
    const element = new GreetingProbe();

    new ContextProvider(providerRoot, {
      context: DI_CONTAINER,
      initialValue: makeContainer('by hand'),
    });
    providerRoot.append(element);
    await element.updateComplete;

    expect(text(element)).toBe('by hand');
  });
});
