# Contracts library — <%- tags %>

This library is the context's published language: types, DTOs, string enums, DI tokens and the `<Name>Facade` interface with its `$` token, and the context's facts under `events/`. No class, no function, no `*.port.ts` (ports live in `core` or `ports`). Other contexts import this library and nothing else of the context.

**May import** — every rule below matches this library, and `@nx/enforce-module-boundaries` lets an import through only when all of them allow it:

<%- imports %>

**Generators that write its files:** <%- generators %>

**Read first:** <%- records %> (the records sit where the root guide points).

**Root guide:** `<%= guidePath %>` holds the workspace-wide rules; this file holds only what is particular to this layer.
