# TD-0002 — A domain's only public surface is its facade

- **Status:** accepted; amended 2026-11-05 (the `core` barrel exports the container module and the start hook, not the facade class, see [TD-0017](./TD-0017-inversify-is-the-container.md))
- **Date:** 2026-08-09
- **Scope:** `<domain>/contracts` (interface), `<domain>/core` (implementation and barrel)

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

## Signals you are violating it

- A consumer imports a symbol whose file name ends in `.use-case`, `.entity`,
  `.repository` or `.port`.
- The `core` barrel lists more than the container module and the start hook —
  a `.facade`, `.use-case` or `.port` file among them.
- A use case injects `<Name>Facade`.
- Two domains' facades depend on each other, forming a cycle — see
  [TD-0003](./TD-0003-cross-domain-through-contracts.md).

## Related

- [TD-0001](./TD-0001-contracts-contain-types-only.md) — where the interface lives
- [TD-0004](./TD-0004-inward-dependencies-inside-core.md) — how `core` is arranged behind it
- [TD-0017](./TD-0017-inversify-is-the-container.md) — the module and the start hook the barrel exports
