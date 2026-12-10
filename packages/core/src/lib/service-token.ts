/**
 * A token a container resolves, typed by what it resolves to — what
 * `@tactical-ddd/react`, `vue` and `lit` accept (TD-0017).
 *
 * The shape of inversify's `ServiceIdentifier<T>`, written out so the domain
 * building blocks name it without depending on the container: a token from
 * contracts (`Symbol.for(…) as ServiceIdentifier<T>`) or a class is one, and
 * carries `T` into the hook without a type argument.
 */
export type ServiceToken<T = unknown> =
  | string
  | symbol
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- inversify's own shape: a constructor takes anything
  | (abstract new (...args: any[]) => T);
