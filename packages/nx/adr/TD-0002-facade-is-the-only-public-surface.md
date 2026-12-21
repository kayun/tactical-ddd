# TD-0002 — A domain's only public surface is its facade

- **Status:** accepted; amended 2026-11-05 (the `core` barrel exports the container module and the start hook, not the facade class, see [TD-0017](./TD-0017-inversify-is-the-container.md)), 2026-12-18 (`contracts` publishes the facade, events, DTOs and enums; ports a platform adapter or the application implements are in the context's `ports` library, see [TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md); two facades that inject each other form no project cycle, the container fails to resolve them, see [TD-0003](./TD-0003-cross-domain-through-contracts.md)), 2026-12-21 (the application may also import a shared adapter's config port from a `shared/infrastructure*` barrel, see [TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md))
- **Date:** 2026-08-09
- **Scope:** `<domain>/contracts` (interface), `<domain>/core` (implementation and barrel); the context's `ports` library is not public surface

## Context

A bounded domain accumulates dozens of use cases, entities, ports and adapters.
If consumers may reach any of them, three things follow: every internal rename
becomes a breaking change for other teams; the domain loses the ability to
change the granularity of its operations (splitting one use case into two breaks
callers); and invariants that span several operations have nowhere to live,
because callers assemble the sequence themselves.

TypeScript cannot hide exported symbols across libraries. The boundary therefore
has to be drawn by what the barrel exports, and that choice has to be explicit.

## Decision

Each domain declares `<Name>Facade` in its `contracts` and implements it as
`Core<Name>Facade` in `core/src/lib/application`. The `core` barrel exports the
domain's DI container module and its start hook — nothing else. The facade
implementation is bound to the facade token inside the module, so no consumer
ever needs the class.

**`contracts` publishes; `ports` wires.** _(Amended 2026-12-18.)_ What a
context's `contracts` publishes is its facade interface and token, its domain
events, and the DTOs and enums other contexts and screens read. The seams the
context uses to wire itself — a port an `infrastructure-<platform>` library
implements, a config port the application implements — are declared in its
`ports` library. Only the context's own `core`, its
`infrastructure-<platform>` libraries and the application can import `ports`;
another context cannot
([TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md)).
A `ports` library is therefore not public surface, and a port left in
`contracts` would be a second one beside the facade.

Use cases, entities, value objects, ports and adapters are internal, regardless
of the fact that a determined consumer could deep-import them.

## Rejected alternatives

- **Export use cases directly.** Their number and shape are implementation
  detail; consumers would depend on the domain's internal decomposition.
- **Several public interfaces per domain (one per feature).** Consumers then
  need to know which one holds what, and the domain has no single place to state
  its full capability. Splitting queries from commands is a refinement _inside_
  the facade, not a second entry point.
- **Expose the container and let consumers resolve what they like.** Turns the DI
  container into the public API and makes every internal binding a contract.

## Consequences for code

- `<domain>/core/src/index.ts` exports `<name>CoreModule` and `start<Name>`
  from `core/src/lib/<name>-core.module.ts`
  ([TD-0017](./TD-0017-inversify-is-the-container.md)). `Core<Name>Facade`
  stays inside the library; adding it, or a per-use-case export, to the barrel
  is a design change, not a convenience.
- Inside the domain, use cases compose other **use cases and ports** — never the
  facade. Calling the facade from within would invert the direction of the
  boundary and invite re-entrancy.
- Cross-cutting behaviour that must apply to every operation (logging,
  permission checks) belongs in the facade implementation, because it is the only
  place all operations pass through.
- The facade is an interface first: consumers depend on the type from
  `contracts`, and receive the implementation via DI at the composition root.
- A `contracts` barrel exports no `*.port.ts` and no config port: a port a
  platform adapter or the application implements is exported from the
  context's `ports` library, which no other context imports (TD-0024).
  _(Amended 2026-12-18.)_

## Signals you are violating it

- A consumer imports a symbol whose file name ends in `.use-case`, `.entity`
  or `.repository`, or a consumer outside the context imports one ending in
  `.port` — the application excepted, for a config port it implements and
  binds from the context's `ports` library or from a `shared/infrastructure*`
  barrel (TD-0025 rows 4, 6). _(Amended 2026-12-18; 2026-12-21.)_
- A `*ConfigPort` or a `*StoragePort` exported from a `contracts` barrel.
  _(Amended 2026-12-18.)_
- `from '<prefix>/<other>-ports'` in a file of a context — an import of
  another context's `ports` library. _(Amended 2026-12-18.)_
- The `core` barrel lists more than the container module and the start hook —
  a `.facade`, `.use-case` or `.port` file among them.
- A use case injects `<Name>Facade`.
- `@inject(<B>Facade.$)` in A's `core` and `@inject(<A>Facade.$)` in B's — the
  container fails to resolve the first of the two;
  no project cycle forms, so lint stays silent
  ([TD-0003](./TD-0003-cross-domain-through-contracts.md)).
  _(Amended 2026-12-18.)_

## Related

- [TD-0001](./TD-0001-contracts-contain-types-only.md) — where the interface lives
- [TD-0004](./TD-0004-inward-dependencies-inside-core.md) — how `core` is arranged behind it
- [TD-0017](./TD-0017-inversify-is-the-container.md) — the module and the start hook the barrel exports
- [TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md) — the `ports` library: the wiring seams `contracts` no longer publishes
