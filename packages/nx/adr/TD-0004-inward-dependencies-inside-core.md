# TD-0004 — Inside `core`, dependencies point inward

- **Status:** accepted
- **Date:** 2026-08-09
- **Scope:** `<domain>/core/src/lib/{domain,application,infrastructure}` — the three layer folders, the direction between them, which folder implements a port, the test for what an adapter is, and the lint rules inside the `core` library

## Context

`@nx/enforce-module-boundaries` operates **between** libraries, because tags
describe projects. Inside a single library it has nothing to say — and `core` is
where that matters most: it is the one library that legitimately contains both
business rules and the adapters that serve them.

Without an internal direction, business rules acquire I/O, and the promise that
`core` is unit-testable without mounting a framework quietly stops being true.

A second question sits inside the first. "Every implementation of a port goes
in `infrastructure`" reads naturally and is wrong for half the ports: a class
that lets the outside world call into the domain implements a port too, and it
is not an adapter.

## Decision

`core` is split into three folders with a strict direction — `domain` ←
`application` ← `infrastructure`:

- **`domain/`** — entities, value objects, domain services. Inside `core` it
  imports nothing but itself. From outside the library it imports only what
  carries no I/O: the building blocks of `@tactical-ddd/core` (`Entity`,
  `AggregateRoot`, `ValueObject`, `DomainError`), types from `contracts`, and
  pure helpers from the shared kernel's `utils`.
- **`application/`** — use cases, the facade implementation, the ports those
  use cases need, and every other way into the domain.
- **`infrastructure/`** — adapters implementing the ports `core` declares.

A port is declared where it is _needed_, its adapter lives where it is
_implemented_, and the two are connected by DI — never by an import.

**The port's direction decides which folder implements it.** The two
directions look alike in a type and belong in different folders:

| Direction             | Who calls whom   | Implemented in `core` under |
| --------------------- | ---------------- | --------------------------- |
| **driven** (outbound) | domain → outside | `infrastructure/`           |
| **driving** (inbound) | outside → domain | `application/`              |

A driven port exists because the domain needs something done to the world —
a repository, a resolver, a serializer. A driving port is the opposite:
somebody outside wants the domain to act — the facade, or a narrow entry a
transport declares — so its implementation is a way _in_, and sits in
`application/` beside the facade. Which library declares a port, which library
an adapter compiles in, and which module binds the two are fixed by the
placement table of
[TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md).

**A class is an adapter when it holds a detail of the outside world** — a wire
format, a storage layout, a protocol, an SDK call. A resolver knows a url, a
verb and the shape of a response; a serializer knows how a snapshot is laid out
in JSON; a repository knows under which key and in which shape an aggregate is
stored. None of them changes between a phone, a browser and a Node process, and
all three are adapters. A class that holds no such detail and only turns one
call into a use case is not an adapter, whatever port it implements: it is a
way into the domain and lives in `application/`. Whether an adapter stays in
`core/src/lib/infrastructure/` or goes to a platform library is a second
question, answered by its imports (TD-0025).

**The direction is enforced by lint.** The `domain` generator writes
`no-restricted-imports` blocks into the `core` library's own ESLint config,
scoped to `src/lib/domain/**` and `src/lib/application/**`: `domain/` may not
import `application/` or `infrastructure/`, and `application/` may not import
`infrastructure/`. The patterns are written as `../**/infrastructure` and
`../**/infrastructure/*`, so an import that climbs two or more levels from a
nested folder is reported like a sibling import. A file that reaches a folder
of its own library through the library's workspace alias is reported by
`@nx/enforce-module-boundaries`, which rejects every import of a project by
its own alias, so no absolute pattern is needed. Each layer has two blocks:
one for its sources, with specs and tests left out, which also carries the
`node:*` pattern of [TD-0021](./TD-0021-platform-boundaries-are-tag-rules.md)
beside its own (neither set replaces the other), and one for its specs and
tests, with the same layering and no `node:*`, since specs run in Node.

## Rejected alternatives

- **Repository implementations in `domain`.** The classic active-record shape;
  drags I/O, serialization and library types into the rules they should be
  independent of.
- **One flat folder per domain.** Nothing then distinguishes what is swappable
  from what is essential, and the DI wiring becomes guesswork.
- **Ports declared next to their adapters.** Reads naturally, but inverts
  ownership: the business layer would depend on infrastructure's idea of the
  interface, and swapping the adapter would change the port.
- **"Every implementation of a port goes in `infrastructure`."** Wrong for
  inbound ports: a class that implements `AccessTokenProviderPort` by
  delegating to a use case holds no outside-world detail, so `infrastructure/`
  gains a file that is not an adapter while `application/`, which owns every
  other way into the domain, is missing one.
- **"It would differ on another platform" as the test for an adapter.** It
  conflates what a class knows with where it compiles: a resolver and a
  serializer hold no platform and would land in `application/`, next to the
  use cases that must not know a url.

## Consequences for code

- No file in `domain/` or `application/` imports from `infrastructure/`, and
  nothing in `domain/` imports from `application/`. `nx lint <domain>-core`
  reports it.
- What `domain/` may import from outside the library — `@tactical-ddd/core`,
  types from `contracts`, the shared `utils` — is **not** enforced: the layer
  blocks reject `application/`, `infrastructure/` and `node:*`, and the tag
  rules of [TD-0006](./TD-0006-boundaries-enforced-by-tags.md) see the `core`
  library as a whole, not its folders. Using the kernel's building blocks and
  a pure shared helper in an entity is the intended shape; an import that
  brings I/O into `domain/` is a review item.
- The domain's container module binds port tokens to adapter classes. It is the
  only file in `core` that names both sides.
- Because `application` depends on ports rather than adapters, use-case tests
  need object literals, not mocking frameworks.
- A file goes under `infrastructure/` only if it holds a wire format, a storage
  layout, a protocol or an SDK call; one that imports a platform SDK leaves
  `core` altogether (TD-0025).
- Ways _into_ the domain live in `application/` next to the facade, even when
  the port they satisfy is declared in another library. Their bodies delegate
  to use cases, which is exactly what the facade does.
- A `core` library generated with `linter: none` has no layer blocks; the
  folders are then convention only.

## Signals you are violating it

- `nx lint <domain>-core` reports `no-restricted-imports` with a "Clean
  Architecture violation" message.
- An entity or value object importing a client library, the shared
  `infrastructure`, or anything else from outside the library that is not
  `@tactical-ddd/core`, a type from `contracts` or a pure helper from the shared
  `utils`.
- A port interface declared in the `infrastructure/` folder.
- A class in `infrastructure/` with no url, key, wire shape or SDK call, whose
  every method forwards to a use case.
- A file under `libs/*/core/src/lib/infrastructure/` that imports from
  `../application/use-cases/` — a driving port's implementation filed as an
  adapter.
- An import of `node:`, `react-native` or a driver package in a file under
  `libs/*/core/**`.
- A use-case test that has to construct a real adapter to run.

## Related

- [TD-0002](./TD-0002-facade-is-the-only-public-surface.md) — what `core` exposes
- [TD-0006](./TD-0006-boundaries-enforced-by-tags.md) — the boundary between libraries, enforced by tags
- [TD-0021](./TD-0021-platform-boundaries-are-tag-rules.md) — the `node:*` pattern the layer blocks carry
- [TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md) — which library declares each port, where its adapter compiles, and who binds it
