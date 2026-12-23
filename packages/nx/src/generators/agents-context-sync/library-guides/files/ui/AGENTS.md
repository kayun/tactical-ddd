# UI library — <%- tags %>

This library holds presentational components and hooks: they receive props typed by contracts and render them. No business logic, no I/O, no facade, no state machine.

**May import** — every rule below matches this library, and `@nx/enforce-module-boundaries` lets an import through only when all of them allow it:

<%- imports %>

**Generators that write its files:** <%- generators %>

**Read first:** <%- records %> (the records sit where the root guide points).

**Root guide:** `<%= guidePath %>` holds the workspace-wide rules; this file holds only what is particular to this layer.
