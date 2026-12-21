/**
 * One remote read or write, answered once. One implementation is one endpoint,
 * and `resolve` is its only public method: what goes in is the input the
 * endpoint needs, what comes out is the shape the domain wants, and a failure
 * is reported by rejecting.
 *
 * A resolver holds no state and keeps no cache. Freshness — whether a value is
 * stale, whether a refresh is in flight — belongs to the port that reads the
 * result and publishes it as a watch; a resolver that must be cached is wrapped
 * in a decorator that implements the same `resolve`.
 *
 * ```ts
 * // application — the port, named for the call it makes
 * export type FindAccountPort = Resolver<string, Account>;
 * export const FindAccountPort = { $: Symbol.for('accounts/FindAccountPort') };
 *
 * // infrastructure — the adapter
 * export class FindAccountResolver extends HttpResolver<string, Account, AccountDto> {
 *   protected readonly method = HttpMethod.Get;
 *   protected url(id: string): string {
 *     return `/accounts/${id}`;
 *   }
 *   protected map(dto: AccountDto): Account {
 *     return Account.fromDto(dto);
 *   }
 * }
 * ```
 */
export interface Resolver<TInput, TOutput> {
  resolve(input: TInput): Promise<TOutput>;
}

/** The verbs a resolver may use; a string enum so a request can be logged as is. */
export enum HttpMethod {
  Get = 'GET',
  Post = 'POST',
  Put = 'PUT',
  Patch = 'PATCH',
  Delete = 'DELETE',
}

/** A query string before it is one: `undefined` entries are dropped, the rest are stringified. */
export type HttpQuery = Readonly<
  Record<string, string | number | boolean | undefined>
>;

/**
 * What a resolver hands to the transport. Everything here is about *this*
 * endpoint: its verb, its path, the query it filters by, the headers only it
 * needs (`Idempotency-Key`, `If-None-Match`), its body. What applies to every
 * request the same way — credentials, retries, a language header — is the
 * transport's business and never appears here.
 *
 * `meta` is not sent. It is a bag of flags the transport's interceptors read —
 * "skip the session header on this one", "already retried" — so an endpoint
 * can opt out of a policy without the policy knowing the endpoint.
 */
export type HttpRequest = Readonly<{
  method: HttpMethod;
  url: string;
  query?: HttpQuery;
  headers?: Readonly<Record<string, string>>;
  body?: unknown;
  meta?: Readonly<Record<string, unknown>>;
}>;

/**
 * The driven port a resolver speaks to. An adapter wraps whatever the platform
 * has — `fetch`, axios, the workspace's own HTTP client — and is bound once at
 * the composition root.
 */
export interface HttpTransport {
  send<TResponse>(request: HttpRequest): Promise<TResponse>;
}

/**
 * The one error every `HttpTransport` rejects with when the server answered
 * and the answer is a failure: a non-2xx status, or a body the adapter could
 * not read (then `cause` is the parse error). A resolver reads it in
 * `failure` and turns it into a failure its port declares; nothing above
 * `infrastructure` names it.
 *
 * It carries the status and body of the response and the method and url of
 * the request, and nothing else of the request: no query and no headers,
 * because they may carry a token or a personal value that would then reach a
 * log. An adapter passes the path without its query string; anything from the
 * first `?` or `#` is cut off here as well, so a query never leaks by mistake.
 *
 * A failure of the network itself — what `fetch` throws before any response —
 * is not an `HttpError`; it passes through as it was thrown.
 *
 * The name is set via string rather than `new.target.name`: class names are
 * minified in production builds.
 */
export class HttpError extends Error {
  readonly status: number;
  readonly body: unknown;
  readonly method: HttpMethod;
  readonly url: string;

  constructor(
    init: Readonly<{
      status: number;
      body: unknown;
      method: HttpMethod;
      url: string;
    }>,
    options?: Readonly<{ cause?: unknown }>,
  ) {
    const url = withoutQuery(init.url);

    super(`${init.method} ${url} answered ${init.status}`);
    this.name = 'HttpError';
    // Required if the class is transpiled to ES5: otherwise `instanceof` breaks.
    Object.setPrototypeOf(this, new.target.prototype);

    this.status = init.status;
    this.body = init.body;
    this.method = init.method;
    this.url = url;

    // Defined the way the `Error` constructor defines it. Its `{ cause }`
    // argument and the `cause` member are ES2022, which a workspace compiling
    // against an older `lib` does not have. Not a declared field: with an
    // ES2022 target a field would be redefined as `undefined` after `super`.
    const cause = options?.cause;
    if (cause !== undefined) {
      Object.defineProperty(this, 'cause', {
        value: cause,
        writable: true,
        configurable: true,
      });
    }
  }
}

/** The url up to its query string or fragment. */
const withoutQuery = (url: string): string => {
  const end = url.search(/[?#]/);

  return end === -1 ? url : url.slice(0, end);
};

/** The rest of the chain as an interceptor sees it: the next interceptor, or the transport itself. */
export type HttpNext = <TResponse>(request: HttpRequest) => Promise<TResponse>;

/**
 * One policy applied to every request a transport sends: a header, a retry,
 * a session refresh. An interceptor may change the request it passes on (add
 * a header, read and strip `meta`), call `next` again (retry after a refresh),
 * or reject with an `HttpError` of its own. It keeps the response type the
 * resolver asked for.
 */
export interface HttpInterceptor {
  intercept<TResponse>(
    request: HttpRequest,
    next: HttpNext,
  ): Promise<TResponse>;
}

/**
 * Runs `transport` behind `interceptors`, composed once. The first interceptor
 * in the array is the outermost: it sees the request first and the response
 * last. With no interceptors, `send` calls the inner `send` directly. Every
 * adapter — over `fetch`, axios or the workspace's own client — calls this
 * rather than writing its own loop. The array is copied, so changing it later
 * does not change the chain.
 */
export function interceptTransport(
  transport: HttpTransport,
  interceptors: readonly HttpInterceptor[],
): HttpTransport {
  let chain: HttpNext = <TResponse>(request: HttpRequest) =>
    transport.send<TResponse>(request);

  for (const interceptor of [...interceptors].reverse()) {
    const next = chain;
    chain = <TResponse>(request: HttpRequest) =>
      interceptor.intercept<TResponse>(request, next);
  }

  return { send: chain };
}

/**
 * A resolver over HTTP. A subclass declares the endpoint — its method, its url
 * and, for a write, its body — and how the wire shape becomes the domain
 * shape. Everything else is fixed here, so two resolvers differ only in what
 * makes their endpoints different.
 *
 * `TResponse` is the shape the server sends. It defaults to `TOutput`, which is
 * right whenever the wire shape is already the domain shape; when it is not,
 * name both and override `map`.
 *
 * A rejected `send` goes through `failure` before it leaves `resolve`, and
 * `map` is not called. By default the error passes through unchanged; a
 * resolver whose callers must tell failures apart overrides `failure` and
 * turns an `HttpError` — by `status` and `body` — into a failure its port
 * declares. The use case catches that failure and decides the outcome; it
 * names no status code.
 */
export abstract class HttpResolver<
  TInput,
  TOutput,
  TResponse = TOutput,
> implements Resolver<TInput, TOutput> {
  /** The verb of this endpoint; a field rather than an argument, because an endpoint has exactly one. */
  protected abstract readonly method: HttpMethod;

  constructor(protected readonly transport: HttpTransport) {}

  /** The url of this endpoint, built from the input when the path carries part of it. */
  protected abstract url(input: TInput): string;

  /** The query string. Nothing by default. */
  protected query(input: TInput): HttpQuery | undefined {
    void input;

    return undefined;
  }

  /** Headers only this endpoint needs. Nothing by default: the transport adds the common ones. */
  protected headers(
    input: TInput,
  ): Readonly<Record<string, string>> | undefined {
    void input;

    return undefined;
  }

  /** The request body. Nothing by default: a read has none, a write overrides. */
  protected body(input: TInput): unknown {
    void input;

    return undefined;
  }

  /** Flags for the transport's interceptors. Nothing by default. */
  protected meta(input: TInput): Readonly<Record<string, unknown>> | undefined {
    void input;

    return undefined;
  }

  /** The wire shape into the domain shape. Identity by default. */
  protected map(response: TResponse, input: TInput): TOutput {
    void input;

    return response as unknown as TOutput;
  }

  /**
   * What a rejected `send` becomes before `resolve` rethrows it: a failure the
   * port declares. The error unchanged by default.
   */
  protected failure(error: unknown, input: TInput): unknown {
    void input;

    return error;
  }

  async resolve(input: TInput): Promise<TOutput> {
    const request: HttpRequest = {
      method: this.method,
      url: this.url(input),
      query: this.query(input),
      headers: this.headers(input),
      body: this.body(input),
      meta: this.meta(input),
    };

    let response: TResponse;
    try {
      response = await this.transport.send<TResponse>(request);
    } catch (error) {
      throw this.failure(error, input);
    }

    return this.map(response, input);
  }
}
