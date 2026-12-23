# Features library — <%- tags %>

This library binds the framework to the facade: the `use<Name>Facade` hook, composable or controller over `<Name>Facade.$`, screen flows and UI state, and `<name>FeaturesModule`, which binds screen-flow factories over facade tokens only. Business rules stay in `core`; it never imports `core` or infrastructure and never creates a `Container`.

**May import** — every rule below matches this library, and `@nx/enforce-module-boundaries` lets an import through only when all of them allow it:

<%- imports %>

**Generators that write its files:** <%- generators %>

**Read first:** <%- records %> (the records sit where the root guide points).

**Root guide:** `<%= guidePath %>` holds the workspace-wide rules; this file holds only what is particular to this layer.
