import { type Loadable, LoadStatus } from '@tactical-ddd/core';

import { ObservedController } from './observed-controller.js';

/**
 * The state a watch is in before its first value arrives. A module constant
 * rather than a fresh object per read: a new reference would break reference
 * equality for anything memoising on it downstream (`guard`, `repeat`, a child
 * element's property).
 *
 * `Loadable<never>` is assignable to any `Loadable<T>`, so one constant serves
 * every call site.
 */
const LOADING: Loadable<never> = { status: LoadStatus.Loading };

/**
 * Subscribes an element to a facade's watch — a stream of `Loadable` states —
 * and exposes its state as a `value` that is never `undefined`.
 *
 * `ObservedController` yields `undefined` until the stream emits, which says
 * nothing an element can use beyond what `LoadStatus.Loading` already says, so
 * the two are collapsed here rather than passed on as a second thing to check.
 *
 * `source` and `deps` work as in `ObservedController`; a change in `deps`
 * returns the state to loading, because the previous one described data the
 * caller has moved on from. Use `ObservedController` directly for streams that
 * are not watches — an actor, a notification, anything not carrying a
 * `Loadable`.
 */
export class WatchController<T> extends ObservedController<Loadable<T>> {
  /** The latest state of the watch; loading until the first one. */
  override get value(): Loadable<T> {
    return super.value ?? LOADING;
  }
}
