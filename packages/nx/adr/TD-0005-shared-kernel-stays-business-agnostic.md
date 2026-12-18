# TD-0005 — The shared kernel stays business-agnostic and split in three

- **Status:** accepted; amended 2026-12-17 (platform variants `shared/infrastructure-<platform>` and `shared/ui-<platform>`, see TD-0020), 2026-12-18 (a shared adapter's config port is a type-only `<x>-config.port.ts` beside the adapter, exported from that library's barrel; a context's config port is in its `ports` library; placement by TD-0025)
- **Date:** 2026-08-09
- **Scope:** `libs/shared/{contracts,utils,infrastructure}`

## Context

Every workspace grows a place for "things used everywhere". Left as a single
library, it collects types next to HTTP clients next to date helpers, and then
starts learning the business. Two consequences follow: importing one pure helper
pulls in the adapters and their transitive dependencies, and the library becomes
a hub that every domain depends on — so any change to it risks the whole
workspace.

Splitting it also has to answer a subtler question: where does an adapter's
configuration live? Config is not a global type — its shape belongs to the
adapter that consumes it.

## Decision

Three libraries, each with a single responsibility and its own rule:

| Library                   | Holds                                                                | Never holds                                                                |
| ------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| **shared/contracts**      | global interfaces and DI tokens, shared DTOs, global type aliases    | implementations, imports of libs                                           |
| **shared/utils**          | pure, side-effect-free helpers                                       | I/O, framework code, business rules                                        |
| **shared/infrastructure** | concrete adapters for cross-cutting tech, and their **config ports** | type-only declarations other than its adapters' config ports, domain logic |

None of the three may contain business language. _(Amended 2026-12-18: the
last cell excepts the config ports the same row holds.)_

An adapter that needs configuration declares its own **config port** next to
itself, not in `shared/contracts`: a type-only `<x>-config.port.ts` in the
same folder as the adapter, in `shared/infrastructure` or
`shared/infrastructure-<platform>`, re-exported from that library's
`src/index.ts` (in a platform variant, beside the module that barrel exports;
[TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md),
row 6). The shape is the adapter's own, and the application implements the
port at the composition root (typically one config service implementing
several of them). The config port of a context is not a shared one: it is
declared in that context's `ports` library
([TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md);
TD-0025, row 4). _(Amended 2026-12-18.)_

**Amended 2026-12-17.** The three libraries may gain platform variants:
`shared/infrastructure-<platform>` for business-agnostic adapters that import a
platform SDK, with their ports in `shared/contracts`, and `shared/ui-<platform>`
for a design system with no business language ([TD-0020](./TD-0020-platform-specific-layers-are-separate-libraries.md)). The
platform-agnostic `shared/infrastructure` barrel never re-exports a variant.

## Rejected alternatives

- **A single `shared` library.** Mixes pure types with I/O; every consumer of a
  type inherits the adapters.
- **No shared kernel at all.** Each domain re-implements the HTTP client, the
  storage adapter and the logger, and they drift.
- **Config types in `shared/contracts`.** Makes the platform layer describe the
  configuration of things it does not know about, and forces every config change
  through the most widely-depended-upon library.

## Consequences for code

- `shared/utils` may import `shared/contracts` and nothing else.
- `shared/infrastructure` implements interfaces from `shared/contracts`; it does
  not re-declare them.
- A config port is `XConfigPort` with `getXConfig()`, declared in
  `<x>-config.port.ts` beside the adapter and re-exported by that library's
  barrel; the application binds it to its own config service.
  _(Amended 2026-12-18.)_
- If a candidate for `shared/*` carries business vocabulary, it belongs to a
  domain instead — see [TD-0003](./TD-0003-cross-domain-through-contracts.md).

## Signals you are violating it

- A `shared/*` library imports a `scope:domain` library.
- `shared/utils` performs I/O or reads a clock.
- A business term appears in a shared type name.
- An adapter's config type sits in `shared/contracts`.
- A `*-config.port.ts` that its library's `src/index.ts` does not export.
  _(Amended 2026-12-18.)_

## Related

- [TD-0001](./TD-0001-contracts-contain-types-only.md) — the rule for the contracts part
- [TD-0003](./TD-0003-cross-domain-through-contracts.md) — the pressure this ADR resists
- [TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md) — where a context's own config port is declared
- [TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md) — the placement table: rows 5 and 6 are the shared port and the config port beside its adapter
