# <%= prefix ? prefix + '/' : '' %>shared-infrastructure-<%= platform %>

Workspace-wide **infrastructure for <%= platform %>** — the technical adapters
that implement the ports declared in `shared-contracts` with a <%= platform %>
SDK or API (TD-0020).

- **Tags:** `scope:shared`, `type:infrastructure`, `platform:<%= platform %>`
- **May import:** `shared-contracts` only.
- **Loaded by:** the composition root of a <%= platform %> application, through
  the one `ContainerModule` this library exports.

## What goes here

- Adapters (`src/lib/<x>.adapter.ts`) implementing a `shared-contracts` port
  with an API only <%= platform %> has.
- Their bindings in `src/lib/shared-infrastructure-<%= platform %>.module.ts`.

## What does NOT go here

- Ports, DTOs and tokens — those belong in `shared-contracts`.
- Platform-agnostic adapters — those belong in `shared-infrastructure`.
- Business vocabulary of any kind: no domain term in a file name or an export
  (TD-0005).
- Imports from a domain library, `shared-utils` or another platform's library.
