import type { HttpQuery, HttpRequest, HttpTransport } from '<%= contractsPackage %>';
import { HttpInterceptor } from '<%= contractsPackage %>';
import { HttpError, interceptTransport } from '@tactical-ddd/core';
import { inject, injectable, multiInject, optional } from 'inversify';

import { FetchHttpTransportConfigPort } from './fetch-http-transport-config.port<% if (esm) { %>.js<% } %>';

/**
 * The workspace's one `HttpTransport` (TD-0005, TD-0016, TD-0025): the port
 * `<%= contractsPackage %>` declares and every `HttpResolver` speaks to, over
 * the global `fetch` — the same on every platform, so this file imports no
 * platform SDK and no Node.js built-in.
 *
 * The composition root binds it, together with the config port it reads:
 *
 *   container.bind(HttpTransport.$).to(FetchHttpTransport).inSingletonScope();
 *   container.bind(FetchHttpTransportConfigPort.$).toConstantValue(config);
 *
 * Every interceptor bound on `HttpInterceptor.$` — by a domain's core module
 * or by the composition root — runs around each request, in binding order:
 * the first binding is the outermost (TD-0027).
 *
 *   container.bind(HttpInterceptor.$).to(SessionInterceptor).inSingletonScope();
 *
 * A request's url is resolved with `new URL` against `baseUrl`, the base taken
 * as a directory. An absolute url, a `//` url, and one that resolves outside
 * the base — another origin, a path above the base path — reject with a
 * `TypeError` before any interceptor runs and before `fetch` (TD-0026).
 *
 * A request's `meta` reaches the interceptors and is never sent. A response
 * outside 2xx, or a 2xx body that is not the JSON it claims to be, rejects
 * with the kernel's `HttpError`; only a resolver reads its status (TD-0016).
 * A failure of `fetch` itself — no network, an aborted request — rejects with
 * the error `fetch` threw.
 */
@injectable()
export class FetchHttpTransport implements HttpTransport {
  private readonly chain: HttpTransport;

  constructor(
    @inject(FetchHttpTransportConfigPort.$)
    private readonly config: FetchHttpTransportConfigPort,
    // Optional: a workspace that binds no interceptor still resolves the
    // transport, with an empty chain.
    @multiInject(HttpInterceptor.$)
    @optional()
    interceptors: readonly HttpInterceptor[] = [],
  ) {
    this.chain = interceptTransport(
      {
        send: <TResponse>(request: HttpRequest) =>
          this.fetchOnce<TResponse>(request),
      },
      interceptors,
    );
  }

  async send<TResponse>(request: HttpRequest): Promise<TResponse> {
    // A url that leaves the base is refused before any interceptor sees it.
    resolveUrl(this.config.getFetchHttpTransportConfig().baseUrl, request.url);

    return this.chain.send<TResponse>(request);
  }

  /** One request over `fetch`, after every interceptor; `meta` is not read. */
  private async fetchOnce<TResponse>(request: HttpRequest): Promise<TResponse> {
    const config = this.config.getFetchHttpTransportConfig();
    // Resolved again: an interceptor may have passed on another url.
    const address = resolveUrl(config.baseUrl, request.url);
    // The address without a query: it may carry what a log must not.
    const errorUrl = `${address.origin}${address.pathname}`;
    const hasBody = request.body !== undefined;

    // `Headers` compares names without their case, so a request's
    // `Content-Type` replaces the one set here instead of joining it.
    const headers = new Headers(config.headers);
    if (hasBody) {
      headers.set('content-type', 'application/json');
    }
    for (const [name, value] of Object.entries(request.headers ?? {})) {
      headers.set(name, value);
    }

    const response = await fetch(withQuery(address, request.query), {
      method: request.method,
      headers,
      ...(hasBody ? { body: JSON.stringify(request.body) } : {}),
    });
    const text = await response.text();
    const contentType = response.headers.get('content-type') ?? '';

    if (!response.ok) {
      throw new HttpError({
        status: response.status,
        body: parseErrorBody(text, contentType),
        method: request.method,
        url: errorUrl,
      });
    }

    try {
      return parseBody(text, contentType) as TResponse;
    } catch (error) {
      // A 2xx response that claims to be JSON and is not — a proxy's HTML
      // page, a truncated body. The bare syntax error would name neither the
      // request nor the status.
      throw new HttpError(
        {
          status: response.status,
          body: text,
          method: request.method,
          url: errorUrl,
        },
        { cause: error },
      );
    }
  }
}

/**
 * The address of `url` resolved against `baseUrl`, the base taken as a
 * directory: `users`, `/users` and `users/1` all land under it. Throws a
 * `TypeError` for an absolute url (one with a scheme), a network-path url
 * (`//host`, `\\host`) and one that resolves outside the base — another origin
 * or a path above the base path; `URL` has already resolved `..` and `%2e%2e`.
 */
function resolveUrl(baseUrl: string, url: string): URL {
  const base = new URL(baseUrl);
  if (!base.pathname.endsWith('/')) {
    base.pathname = `${base.pathname}/`;
  }

  if (/^[a-z][a-z\d+.-]*:/i.test(url) || /^[/\\]{2}/.test(url)) {
    throw outsideBase(url);
  }

  const resolved = new URL(url.replace(/^[/\\]+/, ''), base);
  if (
    resolved.origin !== base.origin ||
    !resolved.pathname.startsWith(base.pathname)
  ) {
    throw outsideBase(url);
  }

  return resolved;
}

/** The refusal of a url; the message leaves out its query and fragment. */
function outsideBase(url: string): TypeError {
  const path = url.replace(/[?#][\s\S]*$/, '');

  return new TypeError(
    `FetchHttpTransport refuses the url "${path}": it does not resolve inside baseUrl.`,
  );
}

/**
 * The address with `query` appended to the query string it already has;
 * `undefined` entries are dropped. Appended through `searchParams`, so a url
 * that carries its own `?a=1` gets `&b=2`, never a second `?`.
 */
function withQuery(address: URL, query: HttpQuery | undefined): string {
  const result = new URL(address.href);

  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined) {
      result.searchParams.append(name, String(value));
    }
  }

  return result.href;
}

/**
 * The body as a value: nothing for an empty one (a `204`), the parsed JSON
 * when the content type says so, the text otherwise.
 */
function parseBody(text: string, contentType: string): unknown {
  if (text === '') {
    return undefined;
  }

  if (!contentType.toLowerCase().includes('json')) {
    return text;
  }

  const parsed: unknown = JSON.parse(text);

  return parsed;
}

/**
 * The body of a failed response. One that claims to be JSON and is not is kept
 * as text, so the rejection still carries the status instead of a syntax error.
 */
function parseErrorBody(text: string, contentType: string): unknown {
  try {
    return parseBody(text, contentType);
  } catch {
    return text;
  }
}
