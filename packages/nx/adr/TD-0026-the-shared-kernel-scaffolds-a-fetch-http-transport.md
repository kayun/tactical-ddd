# TD-0026 — The shared-kernel generator scaffolds FetchHttpTransport, the default HttpTransport over the global fetch, in shared/infrastructure, and only hints at it in an existing library

- **Status:** accepted
- **Date:** 2026-12-18
- **Scope:** the one implementation of the `HttpTransport` port in `libs/shared/infrastructure` — the files the `shared-kernel` generator writes there, the client it is written over, its config port, how it builds an address, the packages the library declares, what happens in a workspace whose `shared/infrastructure` already exists, and what the `composition-root` generator binds for it

## Context

[TD-0016](./TD-0016-one-resolver-per-endpoint.md) declares `HttpTransport`
once per workspace, in `shared/contracts`, and implements it once, in
`shared/infrastructure`.
[TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md) makes
it the row 5 port and puts an adapter's config port beside it (row 6,
[TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md)).

A port is not an implementation. A workspace with the port and every
`HttpResolver` injecting `HttpTransport.$`, but nothing bound to the token,
fails at the first resolution, and a team left to write the transport writes
its own way of joining a url, encoding a query and reporting a non-2xx answer.
Joining `baseUrl` and a request url as strings also lets `..` segments or a
`//host` url leave the configured server.

## Decision

**The `shared-kernel` generator writes one `HttpTransport` adapter,
`FetchHttpTransport`, into a `shared/infrastructure` library it creates.** The
generator runs for every preset `init` sets up.

```text
libs/shared/infrastructure/src/
  index.ts                                    exports the adapter and its config port
  lib/fetch-http-transport.adapter.ts         FetchHttpTransport
  lib/fetch-http-transport-config.port.ts     FetchHttpTransportConfig(Port)
  lib/fetch-http-transport.adapter.spec.ts    only when the library has a test runner
```

**It is written over the global `fetch`.** `fetch`, `Headers`, `URL` and
`URLSearchParams` exist in every browser, in React Native and in Node 18+, so
the file imports no platform SDK and no `node:*` module and stays in the
platform-free library
([TD-0020](./TD-0020-platform-specific-layers-are-separate-libraries.md),
[TD-0021](./TD-0021-platform-boundaries-are-tag-rules.md)). It is a default,
not a choice made for the team: a workspace that already has a client
replaces the body of `FetchHttpTransport`, or replaces the file with its own
adapter of the same port, and keeps one implementation.

**It implements the workspace's port and follows the HTTP boundary.** It
imports `HttpTransport`, `HttpRequest`, `HttpQuery` and `HttpInterceptor` from
`<prefix>/shared-contracts`, the library TD-0005 says `shared/infrastructure`
implements, and `HttpError` and `interceptTransport` from
`@tactical-ddd/core`. It receives every `HttpInterceptor.$` binding, sends
through the chain, never sends `meta`, and rejects with the kernel's
`HttpError` for a non-2xx response and for a 2xx body that is not the JSON it
claims to be, as
[TD-0027](./TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md)
requires of every adapter. A failure of `fetch` itself rejects with what
`fetch` threw.

**Its configuration is a config port beside it.**

```ts
export type FetchHttpTransportConfig = Readonly<{
  baseUrl: string;
  headers?: Readonly<Record<string, string>>;
}>;
export type FetchHttpTransportConfigPort = Readonly<{
  getFetchHttpTransportConfig(): FetchHttpTransportConfig;
}>;
export const FetchHttpTransportConfigPort = {
  $: Symbol.for(
    'shared/FetchHttpTransportConfigPort',
  ) as ServiceToken<FetchHttpTransportConfigPort>,
};
```

The adapter reads it on every request, so a value the application changes at
run time needs no rebinding. The application implements it; nothing in
`shared/infrastructure` binds itself.

**Every address is built with `new URL` against `baseUrl`, and stays under
it.** The base is taken as a directory: a trailing `/` is added to its path
when missing. A request url that is absolute (has a scheme) or network-path
(starts with `//`, or `\\`, which http(s) reads the same) is rejected; the
url's leading slashes are then dropped, so `users` and `/users` land in the
same place; and an address whose origin differs from the base's, or whose path
is not under the base path, is rejected (`URL` has already resolved `..` and
`%2e%2e`). The check runs in `send`, before any interceptor and before
`fetch`, and again after the interceptors, which may pass on another url. A
refused address is a caller's mistake found before any request, not a remote
failure, so it rejects with a `TypeError`, not an `HttpError`. Hence:

- `baseUrl` is an absolute url; a relative one (`/api`) is refused by
  `new URL`, and the adapter does not read `globalThis.location`;
- a request url whose first segment holds a colon (`projects:list`) parses
  as a scheme and is refused; it is written `./projects:list`;
- the adapter relies on a spec-compliant WHATWG `URL` (`pathname` set and
  read, `origin` read). React Native's built-in `URL` does not implement them,
  so a React Native application installs a `URL` polyfill (for example
  `react-native-url-polyfill/auto`) in its entry; the library stays free of
  it.

**The library declares exactly what its files import.** Its `package.json`
lists `<prefix>/shared-contracts` through the workspace protocol
([TD-0017](./TD-0017-inversify-is-the-container.md)), `inversify` and
`@tactical-ddd/core`. The generator gives it the compiler and test-runner
settings TD-0017 asks of a project that compiles `@injectable()` classes; its
jest config also compiles the kernel, which the adapter imports as a value.

**An existing `shared/infrastructure` is not written to.** When the library
exists and has no `fetch-http-transport.adapter.ts`, the generator logs one
`Optional: add … by hand` line naming the two files, the barrel and the three
packages; a workspace that already has a transport keeps it. When the run
writes the adapter and the shared contracts library lacks
`http-transport.interface.ts`, or has one without `HttpInterceptor`, the
generator warns that the adapter will not compile until the missing port and
token are added.

**The composition root binds it.** When the workspace's `shared/infrastructure`
holds `fetch-http-transport.adapter.ts` and its barrel exports it, and the
shared contracts library exists, the `composition-root` generator writes in a
root it creates, after the event bus and before the domain modules are loaded:

```ts
container.bind(HttpTransport.$).to(FetchHttpTransport).inSingletonScope();
container.bind(FetchHttpTransportConfigPort.$).toConstantValue({
  getFetchHttpTransportConfig: () => ({
    baseUrl: 'https://api.example.com/', // TODO: the application's API url.
  }),
});
```

The `baseUrl` is a placeholder the application replaces with its own, read
from its own config; the generator logs that it has to be set. The
application's `package.json` declares the shared infrastructure package,
through the workspace protocol, beside the others TD-0017 lists. Without the
adapter, or without the shared contracts, the two bindings are written as
comments.

## Rejected alternatives

- **No adapter; the team writes the transport.** A new workspace then has a
  port every resolver injects and nothing bound to it, and the first remote
  call fails at resolution.
- **An adapter over a client library (axios, ky).** It adds an external
  dependency the generator installs for every workspace, while `fetch` is
  available on every platform the presets target.
- **The transport in the kernel (`@tactical-ddd/core` ships it).** A team that
  changes the transport then edits or forks a package it does not own;
  scaffolded code is the team's to change
  ([TD-0007](./TD-0007-generators-own-scaffolding.md)).
- **Writing the adapter into an existing library.** The library may already
  hold the workspace's one transport, and a second implementation of
  `HttpTransport` is what TD-0016 forbids.
- **Config as constructor arguments or environment variables read by the
  adapter.** No library knows the values; only the application does, through
  the config port (TD-0005, TD-0025 row 6).
- **Joining `baseUrl` and the request url as strings.** `..` segments and a
  `//host` url then leave the configured server.
- **Leaving the bindings to the application as comments.** The first resolver
  then fails at resolution in every new application, until someone reads the
  comment.

## Consequences for code

- `libs/shared/infrastructure` holds one class that `implements HttpTransport`.
  A workspace that moves to another client changes that class or replaces its
  file; it does not add a second adapter of the port.
- `fetch-http-transport.adapter.ts` imports from `<prefix>/shared-contracts`,
  `@tactical-ddd/core` and `inversify` only; no `node:*` module, no platform
  SDK, no client library.
- `FetchHttpTransportConfigPort` stays in
  `fetch-http-transport-config.port.ts` beside the adapter, exported from the
  barrel; the application implements it.
- `FetchHttpTransport` is imported only inside `libs/shared/infrastructure`
  and by an application's composition root
  ([TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md)),
  which binds it on `HttpTransport.$` and its config on
  `FetchHttpTransportConfigPort.$`.
- `libs/shared/infrastructure/package.json` declares
  `<prefix>/shared-contracts`, `inversify` and `@tactical-ddd/core`, and
  nothing the generated files do not import.
- Every address is built by `new URL` against `baseUrl`; a request url that
  is absolute, network-path or resolves outside the base rejects with a
  `TypeError` before any interceptor and before `fetch`.
- A workspace whose `shared/infrastructure` predates the adapter adds the two
  files by hand, as the generator's hint says, or keeps the transport it has;
  re-running the generator overwrites neither.

## Signals you are violating it

- A second `implements HttpTransport` under `libs/shared/infrastructure/**`,
  or one under `libs/*/core/**` or `libs/*/infrastructure-*/**`.
- `node:`, `axios` or another client import in
  `fetch-http-transport.adapter.ts`.
- `FetchHttpTransport` in a file under `libs/*/core/**` or
  `libs/*/features/**`.
- `bind(FetchHttpTransportConfigPort.$)` or `bind(HttpTransport.$)` outside an
  application's composition root — a `toConstantValue` double in a
  `*.module.spec.ts`, which
  [TD-0017](./TD-0017-inversify-is-the-container.md) prescribes for a token
  the module does not bind, excepted.
- `baseUrl` read from `process.env` or a literal inside
  `libs/shared/infrastructure/**`.
- `baseUrl` and `request.url` concatenated into one string, or `fetch(` given
  an address not built by `new URL` against `baseUrl`.
- A root that loads a domain module with a resolver but binds nothing on
  `HttpTransport.$`.

## Related

- [TD-0016](./TD-0016-one-resolver-per-endpoint.md) — the `HttpTransport` port this adapter implements
- [TD-0027](./TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md) — `HttpError`, the interceptor chain and `meta`, which this adapter follows
- [TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md) — `shared/infrastructure` implements `shared/contracts`; a config port beside its adapter
- [TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md) — rows 5 and 6: where the port, the adapter and its config port live and who binds them
- [TD-0017](./TD-0017-inversify-is-the-container.md) — the composition root, the workspace protocol, the compiler and test-runner settings
- [TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md) — why only the application imports the adapter
- [TD-0020](./TD-0020-platform-specific-layers-are-separate-libraries.md), [TD-0021](./TD-0021-platform-boundaries-are-tag-rules.md) — why a `fetch` adapter stays in the platform-free library
- [TD-0007](./TD-0007-generators-own-scaffolding.md) — the generator writes it; the team owns it afterwards
