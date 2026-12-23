# Infrastructure library — <%- tags %>

This library holds adapters over a platform SDK. Each `<x>.adapter.ts` implements a port of the context's `ports` library, imports no `core`, and is bound in the one `<name><Platform>InfrastructureModule`, which only the composition root of an application on this platform loads.

**May import** — every rule below matches this library, and `@nx/enforce-module-boundaries` lets an import through only when all of them allow it:

<%- imports %>

**Generators that write its files:** <%- generators %>

**Read first:** <%- records %> (the records sit where the root guide points).

**Root guide:** `<%= guidePath %>` holds the workspace-wide rules; this file holds only what is particular to this layer.
