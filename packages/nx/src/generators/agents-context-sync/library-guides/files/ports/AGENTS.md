# Ports library — <%- tags %>

This library holds the ports the context's `infrastructure-<platform>` adapters implement and its config ports: `src/lib/<x>.port.ts`, one port and its `$` token each. Types and tokens only: no class, no spec. Only this context's `core`, its infrastructure, `type:testing` libraries and the application import it.

**May import** — every rule below matches this library, and `@nx/enforce-module-boundaries` lets an import through only when all of them allow it:

<%- imports %>

**Generators that write its files:** <%- generators %>

**Read first:** <%- records %> (the records sit where the root guide points).

**Root guide:** `<%= guidePath %>` holds the workspace-wide rules; this file holds only what is particular to this layer.
