# <%= prefix ? prefix + '/' : '' %>shared-infrastructure

Global, workspace-wide **infrastructure** — the concrete adapters that implement
the ports declared in `shared-contracts`, the same on every platform.

- **Tags:** `scope:shared`, `type:infrastructure`
- **May import:** `shared-contracts` and `shared-utils` — what lint allows a
  `scope:shared`, `type:infrastructure` library.
- **Depends on:** `shared-contracts`, `inversify` and `@tactical-ddd/core` —
  the three packages its generated files import, and the only ones its
  `package.json` declares.
- **Contains:** runtime implementations of cross-cutting technical concerns.

## What goes here

- `FetchHttpTransport` (`src/lib/fetch-http-transport.adapter.ts`) — the
  workspace's one implementation of `HttpTransport`, the port `shared-contracts`
  declares and every resolver speaks to, over the global `fetch` (TD-0005,
  TD-0016). It resolves the request's url against the base url with `new URL`,
  the base treated as a directory, and rejects with a `TypeError` — before any
  interceptor and before `fetch` — an absolute or `//` url and one that
  resolves outside the base (another origin, a path above the base path). It
relies on a spec-compliant WHATWG `URL`; a React Native application, whose
built-in `URL` lacks `pathname` and `origin`, installs a `URL` polyfill (for
example `react-native-url-polyfill/auto`) in its entry. It
  serialises the query and a JSON body and parses the response. It sends every request through the
  interceptors bound on `HttpInterceptor.$`, in binding order — the first
  binding is the outermost — and hands them the request's `meta`, which is
  never sent (TD-0027). When the server answers outside 2xx, or with a body
  that is not the JSON it claims to be, it rejects with the kernel's
  `HttpError`, which carries the status, the body, the method and the url
  without its query. Only a resolver, in a domain's
  `core/src/lib/infrastructure/`, interprets that status; a use case sees a
  rejection and never names a status code.
- `FetchHttpTransportConfigPort` (`src/lib/fetch-http-transport-config.port.ts`)
  — the config port beside the adapter that reads it (TD-0005, TD-0025). The
  application implements it over its own config service.
- Business-agnostic interceptors and other adapters that need no platform SDK.

The composition root binds both tokens, and any interceptor on
`HttpInterceptor.$`; nothing here binds itself:

```ts
container.bind(HttpTransport.$).to(FetchHttpTransport).inSingletonScope();
container.bind(FetchHttpTransportConfigPort.$).toConstantValue({
  getFetchHttpTransportConfig: () => ({ baseUrl: 'https://api.example.com' }),
});
container.bind(HttpInterceptor.$).to(SessionInterceptor).inSingletonScope();
```

Application and domain code depends on the port and its token from
`shared-contracts`, never on this library directly.

## What does NOT go here

- Port declarations — those belong in `shared-contracts`. The one exception is
  an adapter's own config port, a `<x>-config.port.ts` beside the adapter and
  exported from `src/index.ts`.
- Adapters that import a platform SDK or a Node.js built-in — those belong in
  `shared-infrastructure-<platform>` (TD-0020, TD-0025).
- Pure, dependency-free helpers — those belong in `shared-utils`.
- Domain or business logic — that belongs in `libs/<domain>/core`.
- Imports from any domain library.
