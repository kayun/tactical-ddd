import type { ServiceIdentifier } from 'inversify';

/**
 * What `FetchHttpTransport` needs to know about the server it speaks to:
 * `baseUrl`, an absolute url taken as a directory, is what the url of every
 * request is resolved against, and `headers` go out with each of them — a
 * request's own header of the same name wins.
 */
export type FetchHttpTransportConfig = Readonly<{
  baseUrl: string;
  headers?: Readonly<Record<string, string>>;
}>;

/**
 * The config port of `FetchHttpTransport` (TD-0005, TD-0025), declared beside
 * the adapter that reads it. This library never implements it: the application
 * does, over its own config service, and binds the token in its composition
 * root. The config is read on every request, so a value the application
 * changes at run time is picked up without rebinding.
 */
export type FetchHttpTransportConfigPort = Readonly<{
  getFetchHttpTransportConfig(): FetchHttpTransportConfig;
}>;

/**
 * DI token of the port (TD-0017): the cast ties the token to the type it
 * resolves to, so a binding or a resolution needs no type argument.
 */
export const FetchHttpTransportConfigPort = {
  $: Symbol.for(
    'FetchHttpTransportConfigPort',
  ) as ServiceIdentifier<FetchHttpTransportConfigPort>,
};
