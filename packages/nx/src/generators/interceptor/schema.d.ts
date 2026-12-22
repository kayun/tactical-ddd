/**
 * `name` and an optional `domain`: with a context the interceptor goes to its
 * core, without one (or with an empty answer) to the shared infrastructure.
 * Not an `ElementGeneratorSchema`, whose `domain` is required.
 */
export interface InterceptorGeneratorSchema {
  name: string;
  domain?: string;
}
