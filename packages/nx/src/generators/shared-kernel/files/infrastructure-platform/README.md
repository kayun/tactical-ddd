# <%= prefix ? prefix + '/' : '' %>shared-infrastructure-<%= platform %>

Workspace-wide **infrastructure for <%= platform %>** — the technical adapters
that implement the ports declared in `shared-contracts` with a <%= platform %>
SDK or API (TD-0020).

- **Tags:** `scope:shared`, `type:infrastructure`, `platform:<%= platform %>`
- **May import:** `shared-contracts`, `shared-utils` and `shared-infrastructure`
  — what lint allows a `scope:shared`, `type:infrastructure` library; never
  another platform's library.
- **Loaded by:** the composition root of a <%= platform %> application, through
  the one `ContainerModule` this library exports.

## What goes here

- Adapters (`src/lib/<x>.adapter.ts`) implementing a `shared-contracts` port
  with an API only <%= platform %> has. `HttpTransport` is not one of them:
  `FetchHttpTransport` in `shared-infrastructure` implements it over the global
  `fetch`, the same on every platform (TD-0016).
- Their bindings in `src/lib/shared-infrastructure-<%= platform %>.module.ts`.
- An adapter's config port, a `<x>-config.port.ts` beside the adapter and
  exported from `src/index.ts`; the composition root binds it, this module
  does not (TD-0005, TD-0025).

## What does NOT go here

- Ports, DTOs and tokens — those belong in `shared-contracts`.
- Platform-agnostic adapters — those belong in `shared-infrastructure`.
- Business vocabulary of any kind: no domain term in a file name or an export
  (TD-0005).
- Imports from a domain library or another platform's library.
