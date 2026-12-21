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

  send<TResponse>(request: HttpRequest): Promise<TResponse> {
    return this.chain.send<TResponse>(request);
  }

  /** One request over `fetch`, after every interceptor; `meta` is not read. */
  private async fetchOnce<TResponse>(request: HttpRequest): Promise<TResponse> {
    const config = this.config.getFetchHttpTransportConfig();
    const endpoint = joinUrl(config.baseUrl, request.url);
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

    const response = await fetch(withQuery(endpoint, request.query), {
      method: request.method,
      headers,
      ...(hasBody ? { body: JSON.stringify(request.body) } : {}),
    });
    const text = await response.text();
    const contentType = response.headers.get('content-type') ?? '';

    if (!response.ok) {
      // The url without the query: it may carry what a log must not.
      throw new HttpError({
        status: response.status,
        body: parseErrorBody(text, contentType),
        method: request.method,
        url: endpoint,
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
          url: endpoint,
        },
        { cause: error },
      );
    }
  }
}

/** `baseUrl` and `url` with exactly one slash between them. */
function joinUrl(baseUrl: string, url: string): string {
  const base = baseUrl.replace(/\/+$/, '');
  const path = url.replace(/^\/+/, '');

  return path === '' ? base : `${base}/${path}`;
}

/** The url with its query string; `undefined` entries are dropped. */
function withQuery(url: string, query: HttpQuery | undefined): string {
  const params = new URLSearchParams();

  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined) {
      params.append(name, String(value));
    }
  }

  const search = params.toString();

  return search === '' ? url : `${url}?${search}`;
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
