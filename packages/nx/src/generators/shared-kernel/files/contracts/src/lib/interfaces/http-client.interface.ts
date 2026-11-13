import type { ServiceIdentifier } from 'inversify';

export type HttpClientOptions = {
  timeout: number;
};

export interface HttpClient {
  get<T>(url: string, options?: HttpClientOptions): Promise<T>;

  post<T, K = unknown>(
    url: string,
    data?: K,
    options?: HttpClientOptions,
  ): Promise<T>;

  put<T, K = unknown>(
    url: string,
    data?: K,
    options?: HttpClientOptions,
  ): Promise<T>;

  patch<T, K = unknown>(
    url: string,
    data?: K,
    options?: HttpClientOptions,
  ): Promise<T>;

  delete<T>(url: string, options?: HttpClientOptions): Promise<T>;
}

/**
 * DI token of the port (TD-0001, TD-0017): the cast ties the token to the
 * type it resolves to, so a binding or a resolution needs no type argument.
 */
export const HttpClient = {
  $: Symbol.for('HttpClient') as ServiceIdentifier<HttpClient>,
};
