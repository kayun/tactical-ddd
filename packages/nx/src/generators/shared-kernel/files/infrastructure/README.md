# <%= prefix ? prefix + '/' : '' %>shared-infrastructure

Global, workspace-wide **infrastructure** — the concrete adapters that implement
the ports declared in `shared-contracts`, the same on every platform.

- **Tags:** `scope:shared`, `type:infrastructure`
- **May import:** `shared-contracts` and `shared-utils` — what lint allows a
  `scope:shared`, `type:infrastructure` library.
- **Depends on:** `shared-contracts` and `inversify` — the two packages its
  generated files import, and the only ones its `package.json` declares.
- **Contains:** runtime implementations of cross-cutting technical concerns.

## What goes here

- `FetchHttpTransport` (`src/lib/fetch-http-transport.adapter.ts`) — the
  workspace's one implementation of `HttpTransport`, the port `shared-contracts`
  declares and every resolver speaks to, over the global `fetch` (TD-0005,
  TD-0016). It joins the base url with the request's url, serialises the query
  and a JSON body, parses the response and rejects with
  `FetchHttpTransportError`, which carries the status, when the server answers
  outside 2xx or with a body that is not the JSON it claims to be. Only a
  resolver, in a domain's `core/src/lib/infrastructure/`, interprets that
  status; a use case sees a rejection and never names a status code.
- `FetchHttpTransportConfigPort` (`src/lib/fetch-http-transport-config.port.ts`)
  — the config port beside the adapter that reads it (TD-0005, TD-0025). The
  application implements it over its own config service.
- Business-agnostic interceptors and other adapters that need no platform SDK.

The composition root binds both tokens; nothing here binds itself:

```ts
container.bind(HttpTransport.$).to(FetchHttpTransport).inSingletonScope();
container.bind(FetchHttpTransportConfigPort.$).toConstantValue({
  getFetchHttpTransportConfig: () => ({ baseUrl: 'https://api.example.com' }),
});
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
