# <%= prefix ? prefix + '/' : '' %>shared-ui-<%= platform %>

The workspace's **design system for <%= platform %>** — presentational building
blocks with no business language (TD-0020).

- **Tags:** `scope:shared`, `type:ui`, `platform:<%= platform %>`
- **May import:** `shared-contracts` and `shared-utils`.
- **Exists for:** `web` and `native` only; a server has no UI.

## What goes here

- Generic components, tokens and styles (buttons, inputs, layout, theme).

## What does NOT go here

- Business vocabulary of any kind: no domain term in a file name or an export
  (TD-0005).
- Data fetching, state or use cases — those belong in a domain's `features`
  and `core`.
- Imports from a domain library or another platform's library.
