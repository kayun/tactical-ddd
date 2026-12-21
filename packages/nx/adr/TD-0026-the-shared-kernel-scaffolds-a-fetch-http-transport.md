# TD-0026 — The shared-kernel generator scaffolds FetchHttpTransport, the default HttpTransport over the global fetch, in shared/infrastructure, and only hints at it in an existing library

- **Status:** proposed
- **Date:** 2026-12-18
- **Scope:** the one implementation of the `HttpTransport` port in `libs/shared/infrastructure` — the files the `shared-kernel` generator writes there (`fetch-http-transport.adapter.ts`, `fetch-http-transport-config.port.ts`, their spec and the barrel), the client it is written over, its config port, its rejection, the packages the library declares, and what happens in a workspace whose `shared/infrastructure` already exists

## Context

[TD-0016](./TD-0016-one-resolver-per-endpoint.md) declares `HttpTransport`
once per workspace, in
`libs/shared/contracts/src/lib/interfaces/http-transport.interface.ts`, and
says it is "implemented once, in `shared/infrastructure`, over the client the
workspace already has".
[TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md) makes
it the usual row 5 port and puts an adapter's config port beside it (row 6,
[TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md)). Until now no
record said who writes that implementation. A new workspace had the port and
every `HttpResolver` injecting `HttpTransport.$`, but nothing bound to the
token: the first resolver failed at resolution, and each team wrote its own
transport, with its own way of joining a url, encoding a query and reporting a
non-2xx answer.

The `shared-kernel` generator, which `init` runs for every preset, now writes
that implementation. Doing so fixes several things no record held: the client
(the global `fetch`), the config shape, the public rejection type, the
packages `shared/infrastructure` declares, the decorator and jest settings it
needs, and what the generator does to a library it did not create in this run.
The architecture review of M8-t3 reported them as one `DECISION`.

## Decision

**The `shared-kernel` generator writes one `HttpTransport` adapter,
`FetchHttpTransport`, into a `shared/infrastructure` library it creates.**
The files are:

```text
libs/shared/infrastructure/src/
  index.ts                                    exports the adapter and its config port
  lib/fetch-http-transport.adapter.ts         FetchHttpTransport
  lib/fetch-http-transport-config.port.ts     FetchHttpTransportConfig(Port)
  lib/fetch-http-transport.adapter.spec.ts    only when the library has a test runner
```

_(Amended 2026-12-21 by TD-0027; the listing also named
`FetchHttpTransportError`.)_

**It is written over the global `fetch`.** `fetch`, `Headers` and
`URLSearchParams` exist in every browser, in React Native and in Node 18+, so
the file imports no platform SDK and no `node:*` module and stays in the
platform-free library ([TD-0020](./TD-0020-platform-specific-layers-are-separate-libraries.md),
[TD-0021](./TD-0021-platform-boundaries-are-tag-rules.md)). It is a default,
not a choice made for the team: a workspace that already has a client
replaces the body of `FetchHttpTransport`, or replaces the file with its own
adapter of the same port, and keeps one implementation.

**It implements the workspace's port, not the kernel's type.** The adapter
imports `HttpTransport`, `HttpRequest` and `HttpQuery` as types from
`<prefix>/shared-contracts`, the library TD-0005 says `shared/infrastructure`
implements. `@tactical-ddd/core` is not imported and not declared.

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
    'FetchHttpTransportConfigPort',
  ) as ServiceIdentifier<FetchHttpTransportConfigPort>,
};
```

The adapter reads it on every request, so a value the application changes at
run time needs no rebinding. The application implements it and binds both
tokens in its composition root
([TD-0017](./TD-0017-inversify-is-the-container.md),
[TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md)):

```ts
container.bind(HttpTransport.$).to(FetchHttpTransport).inSingletonScope();
container.bind(FetchHttpTransportConfigPort.$).toConstantValue(config);
```

Nothing in `shared/infrastructure` binds itself.

**A non-2xx answer, or a 2xx body that is not the JSON it claims to be,
rejects with `FetchHttpTransportError`** — a class with `status` and `body`,
and the parse error as `cause` in the second case. A failure of `fetch`
itself rejects with what `fetch` threw. The class is exported from
`shared/infrastructure` and is therefore visible to that library and to the
application only (TD-0018). This record adds no failure type to
`shared/contracts` or to the kernel; which layer reads a status stays with
TD-0016, and a shape that `core` can name needs its own record.

**The library declares exactly what its files import.** Its `package.json`
lists `<prefix>/shared-contracts` through the workspace protocol (TD-0017) and
`inversify`; the generator gives it the decorator compiler options and the
inversify jest transform a domain's `core` gets.

**An existing `shared/infrastructure` is not written to.** When the library
exists and has no `fetch-http-transport.adapter.ts`, the generator logs one
`Optional: add … by hand` line naming the two files, the barrel and the two
packages; a workspace that already has a transport keeps it. When the
contracts library of an earlier release lacks `http-transport.interface.ts`,
the generator warns that the adapter will not compile until the port is added.

**Amended 2026-12-21 by [TD-0027](./TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md).** Four rules
above change; the rest of this record stands.

- `FetchHttpTransportError` is removed. A non-2xx answer, or a 2xx body that
  is not valid JSON (with the parse error as `cause`), rejects with the
  kernel's `HttpError` (`status`, `body`, `method`, `url` without its query;
  no headers), the one error every transport rejects with and the one a
  resolver in `core` can name. The paragraph about the rejection above is
  history.
- The adapter imports `HttpError` and `interceptTransport` from
  `@tactical-ddd/core` as values, so `@tactical-ddd/core` is imported and
  declared in `libs/shared/infrastructure/package.json`, beside
  `<prefix>/shared-contracts` and `inversify`.
- The constructor receives every `HttpInterceptor.$` binding by optional
  multi-injection — a workspace that binds none still resolves it — and
  `send` runs through `interceptTransport` in binding order.
- `meta` reaches the interceptors and is never sent: not in the url, a header
  or the body.

**Amended 2026-12-21 (the address).** The adapter no longer joins `baseUrl`
and the request url as strings, which let `..` segments and a `//host` url
leave the configured server (security review of M8-t3). It resolves the
request url with `new URL` against `baseUrl`, the base taken as a directory
(a trailing `/` is added to its path when missing). It rejects with a
`TypeError` a request url that is absolute (has a scheme) or network-path
(starts with `//`, or `\\` which http(s) reads the same), and only then drops
the url's leading slashes, so `users` and `/users` land in the same place; it
also rejects an address whose origin differs from the base's or whose path is
not under the base path (`URL` has already resolved `..` and `%2e%2e`). The
check runs in `send`, before any interceptor and before `fetch`, and again
after the interceptors, which may pass on another url. A refused address is a
caller's mistake found before any request, not a remote failure, so it is a
`TypeError` and not the `HttpError` of TD-0027. The query handling is
unchanged, and `HttpError.url` is the address's origin and path, without a
query. `baseUrl` is therefore an absolute url: a relative one (`/api`) is
refused by `new URL`, and the adapter does not read `globalThis.location`. A
request url whose first segment holds a colon (`projects:list`) parses as a
scheme and is refused; it is written `./projects:list`. The adapter relies
on a spec-compliant WHATWG `URL` (`pathname` set and read, `origin` read):
React Native's built-in `URL` does not implement them, so a React Native
application installs a `URL` polyfill (for example
`react-native-url-polyfill/auto`) in its entry; the library itself stays
free of it.

## Rejected alternatives

- **No adapter; the team writes the transport.** What TD-0016 left open.
  Rejected because a new workspace then has a port every resolver injects and
  nothing bound to it, and the first remote call fails at resolution.
- **An adapter over a client library (axios, ky).** Rejected because it adds
  an external dependency the generator installs for every workspace, while
  `fetch` is available on every platform the presets target.
- **The transport in the kernel (`@tactical-ddd/core` ships `FetchHttpTransport`).**
  Rejected because a team that changes the transport then edits or forks a
  package it does not own; scaffolded code is the team's to change
  ([TD-0007](./TD-0007-generators-own-scaffolding.md)).
- **Writing the adapter into an existing library.** Rejected because the
  library may already hold the workspace's one transport, and a second
  implementation of `HttpTransport` is what TD-0016 forbids.
- **Config as constructor arguments or environment variables read by the
  adapter.** Rejected because no library knows the values; only the
  application does, through the config port (TD-0005, TD-0025 row 6).

## Consequences for code

- `libs/shared/infrastructure` holds one class that `implements HttpTransport`.
  A workspace that moves to another client changes that class or replaces its
  file; it does not add a second adapter of the port.
- `fetch-http-transport.adapter.ts` imports `HttpTransport`, `HttpRequest`,
  `HttpQuery` and `HttpInterceptor` from `<prefix>/shared-contracts`,
  `HttpError` and `interceptTransport` from `@tactical-ddd/core`, and imports
  no `node:*` module and no platform SDK. _(Amended 2026-12-21 by TD-0027;
  the text forbade `@tactical-ddd/core`.)_
- `FetchHttpTransportConfigPort` stays in
  `fetch-http-transport-config.port.ts` beside the adapter, exported from the
  barrel; the application implements it and binds it on
  `FetchHttpTransportConfigPort.$` in `src/composition-root.ts`, beside
  `HttpTransport.$` for the adapter (TD-0027).
- `FetchHttpTransport` is imported only inside `libs/shared/infrastructure`
  and by an application's composition root; its rejection is the kernel's
  `HttpError`, and no `FetchHttpTransportError` exists. _(Amended 2026-12-21
  by TD-0027; the text also named `FetchHttpTransportError`.)_
- `libs/shared/infrastructure/package.json` declares `<prefix>/shared-contracts`,
  `inversify` and `@tactical-ddd/core`, and nothing the generated files do
  not import. _(Amended 2026-12-21 by TD-0027.)_
- `fetch-http-transport.adapter.ts` builds every address with `new URL`
  against `baseUrl` and rejects with a `TypeError`, before any interceptor
  and before `fetch`, an absolute or `//` request url and one that resolves to
  another origin or outside the base path; the spec covers `../`, `//host`
  and an absolute url. _(Amended 2026-12-21.)_
- A workspace created before this record adds the two files by hand, as the
  generator's hint says, or keeps the transport it has; re-running the
  generator does not overwrite either.

## Signals you are violating it

- A second `implements HttpTransport` under `libs/shared/infrastructure/**`,
  or one under `libs/*/core/**` or `libs/*/infrastructure-*/**`.
- `from '@tactical-ddd/core'` in `fetch-http-transport.adapter.ts` while
  `libs/shared/infrastructure/package.json` does not declare
  `@tactical-ddd/core`. _(Amended 2026-12-21 by TD-0027; the signal was the
  import itself.)_
- `node:`, `axios` or another client import in
  `libs/shared/infrastructure/src/lib/fetch-http-transport.adapter.ts`.
- `FetchHttpTransport` in a file under `libs/*/core/**` or
  `libs/*/features/**`; `FetchHttpTransportError` anywhere. _(Amended
  2026-12-21 by TD-0027.)_
- `bind(FetchHttpTransportConfigPort.$)` or `bind(HttpTransport.$)` outside an
  application's `src/composition-root.ts`.
- `baseUrl` read from `process.env` or a literal inside
  `libs/shared/infrastructure/**`.
- `baseUrl` and `request.url` concatenated into one string, or `fetch(` given
  an address not built by `new URL` against `baseUrl`. _(Amended 2026-12-21.)_

## Related

- [TD-0016](./TD-0016-one-resolver-per-endpoint.md) — the `HttpTransport` port this adapter implements, and who reads a failure
- [TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md) — `shared/infrastructure` implements `shared/contracts`; a config port beside its adapter
- [TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md) — rows 5 and 6: where the port, the adapter and its config port live and who binds them
- [TD-0017](./TD-0017-inversify-is-the-container.md) — `@injectable()`, the token cast, the workspace protocol for a sibling library
- [TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md) — why only the application imports the adapter
- [TD-0020](./TD-0020-platform-specific-layers-are-separate-libraries.md), [TD-0021](./TD-0021-platform-boundaries-are-tag-rules.md) — why a `fetch` adapter stays in the platform-free library
- [TD-0007](./TD-0007-generators-own-scaffolding.md) — the generator writes it; the team owns it afterwards
- [TD-0027](./TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md) — `HttpError`, the interceptor chain and `meta`; amends this record
