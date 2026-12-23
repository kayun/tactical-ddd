# Shared contracts library — <%- tags %>

This library holds business-agnostic types, DTOs, DI tokens and shared ports (`HttpTransport`, `HttpInterceptor`, `EventBus` and their `$` tokens). Types, tokens and string enums only; no business word in a file name or export, and no import of `inversify`.

**May import** — every rule below matches this library, and `@nx/enforce-module-boundaries` lets an import through only when all of them allow it:

<%- imports %>

**Generators that write its files:** <%- generators %>

**Read first:** <%- records %> (the records sit where the root guide points).

**Root guide:** `<%= guidePath %>` holds the workspace-wide rules; this file holds only what is particular to this layer.
