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
  lib/fetch-http-transport.adapter.ts         FetchHttpTransport, FetchHttpTransportError
  lib/fetch-http-transport-config.port.ts     FetchHttpTransportConfig(Port)
  lib/fetch-http-transport.adapter.spec.ts    only when the library has a test runner
```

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
- `fetch-http-transport.adapter.ts` imports `HttpTransport`, `HttpRequest` and
  `HttpQuery` from `<prefix>/shared-contracts`, and imports no `node:*`
  module, no platform SDK and no `@tactical-ddd/core`.
- `FetchHttpTransportConfigPort` stays in
  `fetch-http-transport-config.port.ts` beside the adapter, exported from the
  barrel; the application implements it and binds it with `HttpTransport.$`
  in `src/composition-root.ts`.
- `FetchHttpTransport` and `FetchHttpTransportError` are imported only inside
  `libs/shared/infrastructure` and by an application's composition root.
- `libs/shared/infrastructure/package.json` declares `<prefix>/shared-contracts`
  and `inversify` and nothing the generated files do not import.
- A workspace created before this record adds the two files by hand, as the
  generator's hint says, or keeps the transport it has; re-running the
  generator does not overwrite either.

## Signals you are violating it

- A second `implements HttpTransport` under `libs/shared/infrastructure/**`,
  or one under `libs/*/core/**` or `libs/*/infrastructure-*/**`.
- `from '@tactical-ddd/core'` in `fetch-http-transport.adapter.ts`, or
  `@tactical-ddd/core` in `libs/shared/infrastructure/package.json`.
- `node:`, `axios` or another client import in
  `libs/shared/infrastructure/src/lib/fetch-http-transport.adapter.ts`.
- `FetchHttpTransport` or `FetchHttpTransportError` in a file under
  `libs/*/core/**` or `libs/*/features/**`.
- `bind(FetchHttpTransportConfigPort.$)` or `bind(HttpTransport.$)` outside an
  application's `src/composition-root.ts`.
- `baseUrl` read from `process.env` or a literal inside
  `libs/shared/infrastructure/**`.

## Related

- [TD-0016](./TD-0016-one-resolver-per-endpoint.md) — the `HttpTransport` port this adapter implements, and who reads a failure
- [TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md) — `shared/infrastructure` implements `shared/contracts`; a config port beside its adapter
- [TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md) — rows 5 and 6: where the port, the adapter and its config port live and who binds them
- [TD-0017](./TD-0017-inversify-is-the-container.md) — `@injectable()`, the token cast, the workspace protocol for a sibling library
- [TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md) — why only the application imports the adapter and its error
- [TD-0020](./TD-0020-platform-specific-layers-are-separate-libraries.md), [TD-0021](./TD-0021-platform-boundaries-are-tag-rules.md) — why a `fetch` adapter stays in the platform-free library
- [TD-0007](./TD-0007-generators-own-scaffolding.md) — the generator writes it; the team owns it afterwards
