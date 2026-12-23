# Shared infrastructure library — <%- tags %>

This library holds platform-free adapters of the shared ports, built on pure-JS packages: `FetchHttpTransport`, its `FetchHttpTransportConfigPort`, and business-agnostic `<x>.interceptor.ts` files the composition root binds on `HttpInterceptor.$`. It re-exports nothing from a platform variant and holds no business word.

**May import** — every rule below matches this library, and `@nx/enforce-module-boundaries` lets an import through only when all of them allow it:

<%- imports %>

**Generators that write its files:** <%- generators %>

**Read first:** <%- records %> (the records sit where the root guide points).

**Root guide:** `<%= guidePath %>` holds the workspace-wide rules; this file holds only what is particular to this layer.
