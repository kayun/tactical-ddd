import type { HttpQuery, HttpRequest, HttpTransport } from '<%= contractsPackage %>';
import { inject, injectable } from 'inversify';

import { FetchHttpTransportConfigPort } from './fetch-http-transport-config.port<% if (esm) { %>.js<% } %>';

/**
 * What `FetchHttpTransport` rejects with when the server answers outside 2xx,
 * or inside it with a body that is not the JSON it claims to be. `status` is
 * the status of the response and `body` is what came with it: parsed the way
 * a successful response is, or the text as it arrived when it could not be
 * parsed — the parse error is then the `cause`.
 *
 * Only a resolver, in a domain's `core/src/lib/infrastructure/`, interprets a
 * status. The use case that called it sees a rejection and turns it into an
 * outcome without naming a status code (TD-0016).
 */
export class FetchHttpTransportError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
    cause?: unknown,
  ) {
    super(message);
    this.name = 'FetchHttpTransportError';

    // Defined the way the `Error` constructor defines it. Its `{ cause }`
    // argument and the `cause` member are ES2022, which a workspace compiling
    // against an older `lib` does not have.
    if (cause !== undefined) {
      Object.defineProperty(this, 'cause', {
        value: cause,
        writable: true,
        configurable: true,
      });
    }
  }
}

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
 * A request's `meta` is not sent and is not read here. A failure of `fetch`
 * itself — no network, an aborted request — rejects with the error `fetch`
 * threw.
 */
@injectable()
export class FetchHttpTransport implements HttpTransport {
  constructor(
    @inject(FetchHttpTransportConfigPort.$)
    private readonly config: FetchHttpTransportConfigPort,
  ) {}

  async send<TResponse>(request: HttpRequest): Promise<TResponse> {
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
      // The query is left out of the message: it may carry what a log must not.
      throw new FetchHttpTransportError(
        `${request.method} ${endpoint} failed with ${response.status}`,
        response.status,
        parseErrorBody(text, contentType),
      );
    }

    try {
      return parseBody(text, contentType) as TResponse;
    } catch (error) {
      // A 2xx response that claims to be JSON and is not — a proxy's HTML
      // page, a truncated body. The bare syntax error would name neither the
      // request nor the status.
      throw new FetchHttpTransportError(
        `${request.method} ${endpoint} returned invalid JSON`,
        response.status,
        text,
        error,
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
