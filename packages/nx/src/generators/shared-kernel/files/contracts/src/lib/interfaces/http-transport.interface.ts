import type { HttpTransport as KernelHttpTransport } from '@tactical-ddd/core';
import type { ServiceIdentifier } from 'inversify';

/**
 * What a resolver hands to the transport (TD-0016), re-exported for the
 * signatures of the adapter in `shared/infrastructure`. Types only: code that
 * needs a value of `HttpMethod` imports the enum from `@tactical-ddd/core`.
 */
export type { HttpRequest, HttpMethod, HttpQuery } from '@tactical-ddd/core';

/**
 * The workspace's one transport port (TD-0016): the kernel port every
 * `HttpResolver` speaks to, declared once here and implemented once in
 * `shared/infrastructure`.
 */
export type HttpTransport = KernelHttpTransport;

/**
 * DI token of the port (TD-0001, TD-0017): the cast ties the token to the
 * type it resolves to, so a binding or a resolution needs no type argument.
 */
export const HttpTransport = {
  $: Symbol.for('HttpTransport') as ServiceIdentifier<HttpTransport>,
};
