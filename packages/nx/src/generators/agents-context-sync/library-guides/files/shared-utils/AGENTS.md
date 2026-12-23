# Shared utils library — <%- tags %>

This library holds pure, framework-agnostic helper functions (formatters, string and math helpers). No I/O, no state, no framework import, no business word.

**May import** — every rule below matches this library, and `@nx/enforce-module-boundaries` lets an import through only when all of them allow it:

<%- imports %>

**Generators that write its files:** <%- generators %>

**Read first:** <%- records %> (the records sit where the root guide points).

**Root guide:** `<%= guidePath %>` holds the workspace-wide rules; this file holds only what is particular to this layer.
