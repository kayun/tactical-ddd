import type {
  DomainEvent,
  EventBus as KernelEventBus,
} from '@tactical-ddd/core';
import type { ServiceIdentifier } from 'inversify';

export type { EventHandler } from '@tactical-ddd/core';

/**
 * The application's one event bus (TD-0022): the kernel port, narrowed by the
 * facts a publisher or a subscriber deals with.
 */
export type EventBus<TEvent extends DomainEvent = DomainEvent> =
  KernelEventBus<TEvent>;

/** DI token of the bus (TD-0022), typed like `HttpTransport.$`. */
export const EventBus = {
  $: Symbol.for('EventBus') as ServiceIdentifier<EventBus>,
};
