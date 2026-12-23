# Shared platform UI library — <%- tags %>

This library holds the shared presentational components of one platform: design-system pieces with props typed by contracts. No business logic, no I/O, no business word in a file name or export.

**May import** — every rule below matches this library, and `@nx/enforce-module-boundaries` lets an import through only when all of them allow it:

<%- imports %>

**Generators that write its files:** <%- generators %>

**Read first:** <%- records %> (the records sit where the root guide points).

**Root guide:** `<%= guidePath %>` holds the workspace-wide rules; this file holds only what is particular to this layer.
