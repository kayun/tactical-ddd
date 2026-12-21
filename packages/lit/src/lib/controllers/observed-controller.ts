import type { ReactiveController, ReactiveControllerHost } from 'lit';

import type { Subscribable, Subscription } from '@tactical-ddd/core';

const sameDeps = (
  previous: readonly unknown[],
  next: readonly unknown[],
): boolean =>
  previous.length === next.length &&
  previous.every((value, index) => Object.is(value, next[index]));

/**
 * Subscribes an element to a domain stream — a facade's watch, an actor, an
 * observable — and re-renders it on every value.
 *
 * `value` is `undefined` while nothing has arrived yet, which is not the same
 * as an empty array: that would mean a value arrived and it was empty.
 *
 * `source` is a function, not a stream, because a controller is created with
 * the element — before it is connected, and so before the application's
 * container can be reached. It is called when the host connects, and the
 * subscription ends when the host disconnects; a host that is connected again
 * gets a new subscription and starts from `undefined`.
 *
 * `deps` lists what the source is built from (a property holding an id, a
 * route param). It is read on every update and compared item by item: a
 * change is a new source, so the controller resubscribes and forgets the
 * previous value within the same update. Without `deps` the source is built
 * once per connection.
 *
 * Stream failures are deliberately not handled here. They belong to the source
 * (the adapter of the state or query port turns a failure into a `failed`
 * state of the `Loadable` it builds), because an
 * error delivered to the observer ends the subscription for good and the
 * element would stop updating.
 */
export class ObservedController<T> implements ReactiveController {
  private readonly host: ReactiveControllerHost;
  private readonly source: () => Subscribable<T>;
  private readonly deps: (() => readonly unknown[]) | undefined;

  private current: T | undefined;
  private subscription: Subscription | undefined;
  private subscribedDeps: readonly unknown[] | undefined;
  private connected = false;

  constructor(
    host: ReactiveControllerHost,
    source: () => Subscribable<T>,
    deps?: () => readonly unknown[],
  ) {
    this.host = host;
    this.source = source;
    this.deps = deps;

    host.addController(this);
  }

  /** The latest value of the stream; `undefined` until the first one. */
  get value(): T | undefined {
    return this.current;
  }

  hostConnected(): void {
    this.connected = true;
    this.subscribe(this.deps?.());

    // A host that is connected again does not update on its own, and what it
    // rendered before it was disconnected belongs to a subscription that is
    // gone.
    this.host.requestUpdate();
  }

  hostUpdate(): void {
    // An update that was pending when the host was disconnected still runs;
    // subscribing then would leave a subscription nothing ends.
    if (!this.connected || this.deps === undefined) {
      return;
    }

    const next = this.deps();

    if (
      this.subscribedDeps !== undefined &&
      sameDeps(this.subscribedDeps, next)
    ) {
      return;
    }

    this.unsubscribe();
    this.subscribe(next);
  }

  hostDisconnected(): void {
    this.connected = false;
    this.unsubscribe();
  }

  private subscribe(deps: readonly unknown[] | undefined): void {
    // The previous source's value no longer applies: without this reset the
    // element would keep showing data belonging to the old argument.
    this.current = undefined;
    this.subscribedDeps = deps;

    this.subscription = this.source().subscribe((next: T) => {
      this.current = next;
      // During an update — a stream replaying its state to the subscription
      // `hostUpdate` has just made — this schedules nothing and the value is
      // rendered by the update in progress.
      this.host.requestUpdate();
    });
  }

  private unsubscribe(): void {
    this.subscription?.unsubscribe();
    this.subscription = undefined;
  }
}
