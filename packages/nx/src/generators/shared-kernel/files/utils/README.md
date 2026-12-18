# <%= prefix ? prefix + '/' : '' %>shared-utils

Global, framework-agnostic **utilities** — pure helper functions reused across
the whole workspace.

- **Tags:** `scope:shared`, `type:utils`
- **May import:** `shared-contracts` only.
- **Contains:** small, side-effect-free functions with no framework or I/O
  dependencies.

## What goes here

- Date/time formatters and parsers.
- String, number and math helpers.
- Array/object transformation utilities, type guards and predicates.

Functions here should be deterministic and dependency-light, so every layer
that lint lets reach them can use them safely.

## Who may import it

`@nx/enforce-module-boundaries` allows the import from:

- other `shared/utils` code, `shared/infrastructure*` and `shared/ui-*`;
- a domain's `core`, `infrastructure-*`, `ui-*`, `features*` and `testing`
  libraries;
- the application.

It rejects the import from a `contracts` or a `ports` library, shared or a
domain's: contracts import only other contracts and the kernel's types
(TD-0001), and ports import only contracts (TD-0024).

## What does NOT go here

- Interfaces/types — those belong in `shared-contracts`.
- Anything doing I/O, network or storage — that belongs in
  `shared-infrastructure`.
- Domain or business logic — that belongs in `libs/<domain>/core`.
- Imports from any domain library or `shared-infrastructure`.