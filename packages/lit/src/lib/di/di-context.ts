import { ContextEvent, ContextProvider, createContext } from '@lit/context';
import type { ServiceToken } from '@tactical-ddd/core';
import type { Container } from 'inversify';
import type { ReactiveController, ReactiveControllerHost } from 'lit';

/**
 * The context the application's one container is provided under (TD-0017).
 *
 * A registered symbol rather than a fresh one: a context is matched by the
 * identity of its key, and two copies of this package in one page (a
 * micro-frontend, a duplicated dependency) must still agree on it.
 */
export const DI_CONTAINER = createContext<Container>(
  Symbol.for('@tactical-ddd/lit:container'),
);

/**
 * Provides the container to `element` and everything below it, across shadow
 * roots: `provideContainer(document.body, initAppContainer().container)`.
 *
 * Call it before the elements that inject are connected. An element already in
 * the document is connected the moment its class is defined, so the module
 * that defines the root element is imported after this call, not before it.
 *
 * The container is created once and never swapped, so nothing is returned to
 * undo this: the provider lives as long as the element does.
 */
export const provideContainer = (
  element: HTMLElement,
  container: Container,
): void => {
  new ContextProvider(element, {
    context: DI_CONTAINER,
    initialValue: container,
  });
};

/**
 * What an `InjectionController` is attached to: an element that hosts
 * controllers. The request for the container is a DOM event, so a host that is
 * not an element cannot make it.
 */
export type InjectionHost = ReactiveControllerHost & HTMLElement;

/**
 * Resolves a token from the application's container. The token carries its
 * type (`ServiceIdentifier<T>` from contracts), so no type argument is needed.
 *
 * `value` resolves on first read and keeps the result until the host is
 * disconnected: a singleton is the same instance anyway, and a transient
 * binding is resolved once per connection rather than once per render. Reading
 * it needs a connected host — in `render`, in `willUpdate`, or in the `source`
 * of an `ObservedController`, never in a field initialiser.
 *
 * Throws when no ancestor provides the container.
 */
export class InjectionController<T> implements ReactiveController {
  private readonly host: InjectionHost;
  private readonly token: ServiceToken<T>;

  // Boxed, so a binding that resolves to `undefined` is not resolved again.
  private resolved: { readonly value: T } | undefined;

  constructor(host: InjectionHost, token: ServiceToken<T>) {
    this.host = host;
    this.token = token;

    host.addController(this);
  }

  get value(): T {
    this.resolved ??= { value: this.container().get(this.token) };

    return this.resolved.value;
  }

  hostDisconnected(): void {
    this.resolved = undefined;
  }

  private container(): Container {
    const found: { container?: Container } = {};

    // A provider answers a request that does not subscribe synchronously, so
    // the container is either there when `dispatchEvent` returns or absent.
    this.host.dispatchEvent(
      new ContextEvent(DI_CONTAINER, this.host, (container) => {
        found.container = container;
      }),
    );

    if (!found.container) {
      throw new Error(
        'InjectionController found no container: call provideContainer(element, initAppContainer().container) on an ancestor before this element is connected.',
      );
    }

    return found.container;
  }
}
