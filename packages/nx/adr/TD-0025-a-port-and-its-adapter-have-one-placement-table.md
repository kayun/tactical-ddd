# TD-0025 — A port and its adapter have one placement table

- **Status:** accepted
- **Date:** 2026-12-18
- **Scope:** every port of a scaffolded workspace — who declares it, in which file, who implements it, where the implementation lives and who binds it — across a context's `core`, `ports` and `infrastructure-<platform>` libraries, the shared kernel's `contracts` and `infrastructure` libraries, and the application; gathers the placement rules of [TD-0004](./TD-0004-inward-dependencies-inside-core.md), [TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md), [TD-0016](./TD-0016-one-resolver-per-endpoint.md), [TD-0017](./TD-0017-inversify-is-the-container.md), [TD-0020](./TD-0020-platform-specific-layers-are-separate-libraries.md) and [TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md), and replaces "platform" as the test for an adapter; amends TD-0004, TD-0020 and [TD-0023](./TD-0023-a-files-role-is-in-its-name.md)

## Context

Where a port goes is answered by six records, each for the case it was
written about. [TD-0004](./TD-0004-inward-dependencies-inside-core.md)
declares a port in `core/src/lib/application/ports/` and its adapter in
`core/src/lib/infrastructure/`.
[TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md) puts a shared
port in `shared/contracts` and an adapter's config port beside the adapter.
[TD-0016](./TD-0016-one-resolver-per-endpoint.md) types the port of a remote
call as a `Resolver`. [TD-0017](./TD-0017-inversify-is-the-container.md) says
which module binds what.
[TD-0020](./TD-0020-platform-specific-layers-are-separate-libraries.md) moves
an adapter that imports a platform SDK into `infrastructure-<platform>`, and
[TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md) gives the
port of such an adapter, and a context's config port, a `ports` library.
Someone adding one port reads all six and still has to combine them.

They also answer two different questions with one word. TD-0004 tests whether
a class is an adapter by asking whether it holds a "platform detail", and adds
that a file belongs in `infrastructure/` only if something in it would change
on another platform. TD-0020 then moved exactly those files out of `core`.
Read together, the two leave `core/src/lib/infrastructure/` with nothing in
it: a resolver that knows a url and a status code (TD-0016) and a repository
that maps a stored record to an aggregate
([TD-0012](./TD-0012-what-a-repository-is.md)) are the same on a phone, in a
browser and in a Node process, so by TD-0004's test they are not adapters at
all — and yet they are the two adapters every context has.
[TD-0023](./TD-0023-a-files-role-is-in-its-name.md) carries the same blur the
other way: it lets a `.resolver.ts` or a `.repository.ts` live in "an
`infrastructure` library", which TD-0020 rejects because such a class needs
`core`'s domain objects.

"Is this class an adapter?" and "which library does it compile in?" are two
questions. The first is about what the class knows, the second about what it
imports. This record states each once and puts every case in one table.

## Decision

**Every port and its adapter are placed by this table.** A row says who
declares the port, in which file, who implements it, where, and which binding
connects the two. `<name>` is the context's name in a module's identifier.

| Case                                                          | Declared by                                                    | In the file                                                                          | Implemented by                                     | Where                                                                                                                                                       | Bound by                                                                                                          |
| ------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 1. A port `core` needs, whose adapter imports no platform SDK | `core`                                                         | `libs/<context>/core/src/lib/application/ports/<x>.port.ts`                          | an adapter of the same `core`                      | `libs/<context>/core/src/lib/infrastructure/adapters/<x>.adapter.ts`                                                                                        | `<name>CoreModule`                                                                                                |
| 2. A port whose adapter imports a platform SDK                | the context's `ports` library                                  | `libs/<context>/ports/src/lib/<x>.port.ts`                                           | a platform adapter of the same context             | `libs/<context>/infrastructure-<platform>/src/lib/<x>.adapter.ts`                                                                                           | `<name><Platform>InfrastructureModule`                                                                            |
| 3. A repository over platform storage                         | `core`, for the repository; the storage port under it is row 2 | `libs/<context>/core/src/lib/application/ports/<x>.port.ts`                          | a repository adapter that injects the storage port | `libs/<context>/core/src/lib/infrastructure/repositories/<x>.repository.ts`                                                                                 | `<name>CoreModule`                                                                                                |
| 4. A context's config port                                    | the context's `ports` library                                  | `libs/<context>/ports/src/lib/<x>-config.port.ts`                                    | the application's config service                   | `apps/<app>/src/`                                                                                                                                           | the application's composition root                                                                                |
| 5. A business-agnostic shared port                            | `shared/contracts`                                             | `libs/shared/contracts/src/lib/interfaces/<x>.interface.ts`                          | a shared adapter                                   | `libs/shared/infrastructure/src/lib/<x>.adapter.ts`; `libs/shared/infrastructure-<platform>/src/lib/<x>.adapter.ts` when the adapter imports a platform SDK | the composition root, for `shared/infrastructure`; `shared<Platform>InfrastructureModule`, for a platform variant |
| 6. A shared adapter's config port                             | the library of the adapter it configures                       | `<x>-config.port.ts` beside the adapter, exported from that library's `src/index.ts` | the application's config service                   | `apps/<app>/src/`                                                                                                                                           | the application's composition root                                                                                |
| 7. A driving port a transport declares                        | the transport, in `shared/contracts`                           | `libs/shared/contracts/src/lib/interfaces/<x>.interface.ts`                          | the context that answers the call                  | `libs/<context>/core/src/lib/application/`, beside the facade                                                                                               | `<name>CoreModule`, on the transport's token                                                                      |
| 8. A remote call                                              | `core`, as `type XPort = Resolver<In, Out>`                    | `libs/<context>/core/src/lib/application/ports/<x>.port.ts`                          | one resolver per endpoint, `extends HttpResolver`  | `libs/<context>/core/src/lib/infrastructure/resolvers/<x>.resolver.ts`                                                                                      | `<name>CoreModule`                                                                                                |

The declaring library of each row is the narrowest one that both sides can
import. A port consumed and implemented inside `core` stays in `core` (rows
1, 3, 8). A port implemented by a library that cannot import `core` — an
`infrastructure-<platform>` library or the application — goes to the
context's `ports`, which only that context and the application see (rows 2,
4; TD-0024). A port every context may consume goes to `shared/contracts`
(rows 5, 7; TD-0005). A config port's only consumer is the adapter it
configures and its only implementer is the application, which may import an
infrastructure library
([TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md)),
so it stays beside that adapter (row 6).

Three notes on the last column. A class that `<name>CoreModule` binds is never
exported from the `core` barrel, so the composition root could not bind it
and does not need to (TD-0017); that is why the implementation of a driving
port is bound by the context that owns it, on the token the transport
declared in `shared/contracts`. A library that exports a module —
`<name>CoreModule`, `<name><Platform>InfrastructureModule`,
`shared<Platform>InfrastructureModule` — binds its own adapters there, and the
application only loads it. And a config port is bound by nobody but the
application: no library knows the values.

`HttpTransport` is the usual row 5 port: declared once in `shared/contracts`,
implemented once in `shared/infrastructure`, injected by every resolver of
row 8 (TD-0016). `EventBus` is the row 5 port with no adapter file in the
workspace: its token is in `shared/contracts`, its implementation is the
kernel's `DomainEventBus`, and the composition root creates and binds the one
instance ([TD-0022](./TD-0022-one-event-bus-per-composition-root.md)).

**A class is an adapter when it holds a detail of the outside world** — a
wire format, a storage layout, a protocol, an SDK call. "It would differ on
another platform" is not the test. A resolver knows a url, a verb and the
shape of a response; a serializer knows how a snapshot is laid out in JSON; a
repository knows under which key and in which shape an aggregate is stored.
None of them changes between a phone and a browser, and all three are
adapters: they go to `infrastructure/`. A class that holds no such detail and
only turns one call into a use case is not an adapter, whatever port it
implements: it is a way into the domain and lives in `application/` (row 7,
TD-0004).

**The imports decide the library.** An adapter that imports a platform SDK —
`node:*` or a Node-only package, `react-native` or a native module, a DOM-only
package — goes to an `infrastructure-<platform>` library: the context's own
when it serves one context, the shared kernel's when it is business-agnostic
(TD-0020). An adapter that imports only ports, the kernel and pure-JavaScript
packages stays in `core/src/lib/infrastructure/` when it serves one context,
or in `shared/infrastructure` when it is business-agnostic. The first test
says whether the file is an adapter; this one says where it compiles. A
platform-free adapter is still an adapter, and an SDK import never turns an
entry point into one.

Row 3 is the case where both tests apply to one feature. The repository holds
an outside-world detail — the key layout and the stored shape of a draft —
and imports no SDK, so it is an adapter in `core`. The storage under it
imports the keychain module, so it is an adapter in a platform library, behind
a port from `ports`:

```ts
// libs/orders/ports/src/lib/draft-storage.port.ts — row 2
export interface DraftStoragePort {
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
}
export const DraftStoragePort = {
  $: Symbol.for('DraftStoragePort') as ServiceIdentifier<DraftStoragePort>,
};

// libs/orders/core/src/lib/application/ports/draft-repository.port.ts — row 3
export interface DraftRepositoryPort {
  findById(id: string): Promise<Draft | null>;
  save(draft: Draft): Promise<void>;
}
export const DraftRepositoryPort = {
  $: Symbol.for(
    'DraftRepositoryPort',
  ) as ServiceIdentifier<DraftRepositoryPort>,
};

// libs/orders/core/src/lib/infrastructure/repositories/stored-draft.repository.ts
@injectable()
export class StoredDraftRepository implements DraftRepositoryPort {
  constructor(
    @inject(DraftStoragePort.$) private readonly storage: DraftStoragePort,
  ) {}

  async findById(id: string): Promise<Draft | null> {
    const stored = await this.storage.read(`drafts/${id}`);
    return stored === null ? null : draftFromStored(stored);
  }

  async save(draft: Draft): Promise<void> {
    await this.storage.write(`drafts/${draft.id}`, draftToStored(draft));
  }
}

// libs/orders/infrastructure-native/src/lib/keychain-draft-storage.adapter.ts
@injectable()
export class KeychainDraftStorage implements DraftStoragePort {
  // calls the keychain module; never imports `@acme/orders-core`
}
```

`ordersCoreModule` binds `DraftRepositoryPort.$` to `StoredDraftRepository`;
`ordersNativeInfrastructureModule` binds `DraftStoragePort.$` to
`KeychainDraftStorage`; the application of that platform loads both. The
repository port speaks `Draft` and therefore cannot leave `core`; the storage
port speaks strings and therefore can (TD-0012, TD-0024).

## Rejected alternatives

- **Keep the placement rules in the six records that grew them.** Each is
  right about its own case, and together they disagree: TD-0004's test empties
  `core/src/lib/infrastructure/` once TD-0020 is applied, and TD-0023 allows
  a repository where TD-0020 forbids it. A reader has no way to tell which
  sentence wins.
- **"Platform" as the test for an adapter.** It is TD-0004's wording, and it
  conflates the two questions. A resolver and a serializer hold no platform
  and would land in `application/`, next to the use cases that must not know
  a url; a pure forwarder that happens to import an SDK type would count as an
  adapter.
- **Every port in the `ports` library.** One place to look, but the library
  is importable by the application and by every `infrastructure-<platform>`
  library of the context. A port only `core` implements needs none of that
  visibility, a repository port speaks domain objects `ports` cannot import,
  and TD-0004's "declared where it is needed" would stop being true for the
  most common case.
- **A repository or a resolver in an `infrastructure` library.** Both map a
  wire or stored shape to domain objects, which live in `core`, and
  `type:infrastructure` does not list `type:core` (TD-0018, TD-0020). The
  part of them that needs a platform is a storage or transport port, which is
  rows 2 and 5.
- **Config ports in a `contracts` library.** The shape belongs to what is
  configured, and a `contracts` library is what every context may import
  (TD-0005, TD-0024).

## Consequences for code

- A port whose adapter is in the same `core` is
  `libs/<context>/core/src/lib/application/ports/<x>.port.ts`; its adapter is
  under `libs/<context>/core/src/lib/infrastructure/` and is bound in
  `<name>CoreModule`.
- A port whose adapter imports a platform SDK is
  `libs/<context>/ports/src/lib/<x>.port.ts`; its adapter is in
  `libs/<context>/infrastructure-<platform>/src/lib/` and is bound in
  `<name><Platform>InfrastructureModule`.
- A repository port is a `.port.ts` in `core/src/lib/application/ports/`, and
  its adapter is a `.repository.ts` in
  `libs/<context>/core/src/lib/infrastructure/repositories/` — nowhere else.
  When the storage is a platform's, the repository injects a storage port
  from the context's `ports` and never imports the SDK.
- A context's config port is `libs/<context>/ports/src/lib/<x>-config.port.ts`.
  The application implements it and binds it in its composition root.
- A business-agnostic port is
  `libs/shared/contracts/src/lib/interfaces/<x>.interface.ts`; its adapter is
  in `libs/shared/infrastructure/src/lib/`, or in
  `libs/shared/infrastructure-<platform>/src/lib/` when it imports a platform
  SDK.
- A shared adapter's config port is a `<x>-config.port.ts` in the same folder
  as the adapter and is re-exported from `libs/shared/infrastructure*/src/index.ts`.
  The application implements it and binds it in its composition root.
- The implementation of a driving port declared in `shared/contracts` is in
  `libs/<context>/core/src/lib/application/` and is bound in
  `<name>CoreModule` on that port's token. It calls use cases and holds no
  url, key, wire shape or SDK call.
- The port of a remote call is `type XPort = Resolver<In, Out>` in
  `core/src/lib/application/ports/<x>.port.ts`; its adapter is
  `libs/<context>/core/src/lib/infrastructure/resolvers/<x>.resolver.ts`, one
  per endpoint, bound in `<name>CoreModule`.
- A file goes under `infrastructure/` or into an infrastructure library only
  if it holds a wire format, a storage layout, a protocol or an SDK call.
- A file under `libs/*/core/**` or `libs/shared/infrastructure/**` imports no
  platform SDK; the file that needs one is in an `infrastructure-<platform>`
  library.
- TD-0004, TD-0020 and TD-0023 are amended, not superseded: the Status line
  of each gains `amended <date> (…, see TD-0025)`, and the text this record
  replaces is rewritten in place.
  - TD-0004: a class is an adapter when it holds a detail of the outside
    world, not "a platform detail"; the check "if nothing in it would change
    on another platform, it does not belong" and the signal built on it are
    dropped; the port of a platform adapter is declared in the context's
    `ports`, not in its `contracts` (row 2).
  - TD-0020: a platform adapter implements a port from its context's `ports`,
    not from its `contracts` (row 2).
  - TD-0023: a `.repository.ts` and a `.resolver.ts` live in
    `core/src/lib/infrastructure/` only, not in an `infrastructure` library
    (rows 3, 8); a `.port.ts` is in `core/src/lib/application/ports/`, in the
    context's `ports` library, or beside the shared adapter it configures
    (rows 1–4, 6, 8), and a port a platform adapter or the application
    implements is no longer a `contracts` `.interface.ts`.

## Signals you are violating it

- A `*.resolver.ts` or a `*.repository.ts` outside
  `libs/*/core/src/lib/infrastructure/` — under `libs/*/infrastructure-*/**`
  or `libs/shared/**`.
- A `*.port.ts` or a `*-config.port.ts` under `libs/*/contracts/**`.
- `Resolver<` in a file under `libs/*/ports/**` or `libs/*/contracts/**` — the
  port of a remote call declared outside `core`.
- An import of `node:`, `react-native`, `react-dom` or a driver package in a
  file under `libs/*/core/**` or `libs/shared/infrastructure/**`.
- A file under `libs/*/core/src/lib/infrastructure/` that imports from
  `../application/use-cases/` — the implementation of a driving port filed as
  an adapter.
- A port under `libs/<context>/ports/src/lib/` whose only `implements` is in
  `libs/<context>/core/**`.
- `ConfigPort.$` in a `bind(` call of a `*.module.ts` under `libs/**` — a
  config port bound by a library, not by the composition root.
- A `*-config.port.ts` under `libs/shared/infrastructure*/src/lib/` that
  `src/index.ts` of the same library does not export.

## Related

- [TD-0004](./TD-0004-inward-dependencies-inside-core.md) — driven and driving ports inside `core`; its "platform detail" test is replaced by "a detail of the outside world"
- [TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md) — the shared port in `shared/contracts` and the config port beside its adapter
- [TD-0012](./TD-0012-what-a-repository-is.md) — why a repository port speaks domain objects and stays in `core`
- [TD-0016](./TD-0016-one-resolver-per-endpoint.md) — the `Resolver` port and the one-endpoint adapter of the remote-call row
- [TD-0017](./TD-0017-inversify-is-the-container.md) — which module binds what, and what the composition root binds itself
- [TD-0020](./TD-0020-platform-specific-layers-are-separate-libraries.md) — the platform libraries the "which library" test sends an adapter to
- [TD-0022](./TD-0022-one-event-bus-per-composition-root.md) — `EventBus.$`, the shared port the composition root binds itself
- [TD-0023](./TD-0023-a-files-role-is-in-its-name.md) — the suffixes the table's file names use; a `.resolver.ts` and a `.repository.ts` live in `core` only
- [TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md) — the `ports` library of the platform-port and config-port rows
