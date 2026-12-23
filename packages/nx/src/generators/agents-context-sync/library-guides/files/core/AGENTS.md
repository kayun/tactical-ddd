# Core library — <%- tags %>

This library holds the context's business logic: entities, value objects, use cases, private ports in `application/ports/`, the facade implementation and `<name>CoreModule` with `start<Name>`, the only two barrel exports. Adapters that need only ports and pure-JS packages live in `src/lib/infrastructure/`. Framework-agnostic; it never creates a `Container` and never imports an infrastructure library.

**May import** — every rule below matches this library, and `@nx/enforce-module-boundaries` lets an import through only when all of them allow it:

<%- imports %>

**Generators that write its files:** <%- generators %>

**Read first:** <%- records %> (the records sit where the root guide points).

**Root guide:** `<%= guidePath %>` holds the workspace-wide rules; this file holds only what is particular to this layer.
