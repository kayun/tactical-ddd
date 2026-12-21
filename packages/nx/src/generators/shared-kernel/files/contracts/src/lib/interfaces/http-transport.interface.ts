import type {
  HttpError,
  HttpInterceptor as KernelHttpInterceptor,
  HttpNext,
  HttpTransport as KernelHttpTransport,
} from '@tactical-ddd/core';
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

/**
 * The continuation an interceptor calls, and the one error the transport
 * rejects with (TD-0027). Types only (TD-0001): code that needs
 * `instanceof HttpError` imports the value from `@tactical-ddd/core`.
 */
export type { HttpError, HttpNext };

/**
 * One policy applied to every request of the transport (TD-0027), bound on
 * the token below by a domain's core module or by the composition root.
 */
export type HttpInterceptor = KernelHttpInterceptor;

/**
 * DI token of the interceptors (TD-0001, TD-0027): multi-bound, every
 * binding runs, in binding order.
 */
export const HttpInterceptor = {
  $: Symbol.for('HttpInterceptor') as ServiceIdentifier<HttpInterceptor>,
};
