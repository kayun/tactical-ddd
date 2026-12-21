# TD-0018 — Only the application's composition root depends on a domain's core module and on infrastructure adapters, enforced by tags

- **Status:** accepted
- **Date:** 2026-11-05
- **Scope:** the `type:app` tag the `composition-root` generator gives an application, the constraint rows of [TD-0006](./TD-0006-boundaries-enforced-by-tags.md) that keep `type:core` and `type:infrastructure` away from every library but `core` itself and `type:testing`, and the 0.6.0 migration's tagging of applications

## Context

[TD-0017](./TD-0017-inversify-is-the-container.md) makes the application's
composition root the one place that loads a domain's `<name>CoreModule`, calls
`start<Name>` and binds the shared infrastructure adapters; a `features`
library reaches its domain through `<Name>Facade.$` and nothing else. Stated
as a path — `src/composition-root.ts` is the only file that imports those
symbols — the rule is a review signal, and
[TD-0006](./TD-0006-boundaries-enforced-by-tags.md) rejects review as the
mechanism for a boundary between projects.

Two openings follow if the type rows allow more than that. A `core` that may
depend on `type:infrastructure` can import a shared adapter instead of the
port in `shared/contracts` the adapter implements
([TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md)). A `features`
library that may depend on `type:core` can import `<name>CoreModule`, load it
into a container of its own and become the composition root TD-0017 says it
must not be.

And the application is a project too. `@nx/enforce-module-boundaries` reports
that "a project without tags matching at least one constraint cannot depend on
any libraries", so an application the generators do not tag must be tagged by
hand, each workspace with a tag and a constraint of its own — and the project
meant to be the only consumer of `core` is the one the generated rules know
nothing about.

## Decision

**An application that owns a composition root carries `type:app`.** The
`composition-root` generator adds it to the application's tags — in
`project.json`, or in `package.json` under `nx.tags` when that is where the
workspace keeps them — next to any tag the application already has, and never
removes one. No library carries it. The application carries no `scope:*` or
`domain:<name>` tag, so neither the scope rules nor the per-domain silo apply:
it is the project that sees every domain at once.

**Only `type:app` and `type:testing` reach `type:core` and
`type:infrastructure`.** Their rows in TD-0006 list both; `type:app` also lists
`type:features`, and never itself, since an application does not depend on
another application.

- **`type:features`** lists neither. What a feature needs from its domain it
  gets from the facade token in `contracts`; what it needs from a shared
  adapter it gets from the port in `shared/contracts`. Both are resolved from
  the container the application provides (TD-0017).
- **`type:core`** lists neither `type:infrastructure` nor another context's
  `core`: it lists `type:core` only for the library's own imports, and the
  per-domain row keeps it inside its context. A domain's own adapters that
  import no platform SDK live inside its `core` under `src/lib/infrastructure/`
  ([TD-0004](./TD-0004-inward-dependencies-inside-core.md)); a shared adapter
  is injected by the port it implements (`@inject(HttpTransport.$)`) and bound
  to that port by the composition root.
- **`type:testing`** keeps both. A testing library is a test-time composition
  root: it builds a fresh container per spec and loads the module under test
  (TD-0017). A testing library that re-exported `core` would reopen the
  boundary for every `features` library importing it; TD-0006 rules out a
  barrel that forwards what its consumer could not import itself.

**Inside the application, the single file is review's job.** Tags describe
projects, so they can say "only the application", not "only
`src/composition-root.ts`". The file-level rule stays a TD-0017 signal.

**The 0.6.0 migration brings an existing workspace to the same state.** In the
root ESLint config it removes `type:infrastructure` from the `type:core` list
and `type:core`, `type:infrastructure` from the `type:features` list, leaving
any other tag a workspace added in place, and adds the `type:app` row when the
config has none. It tags `type:app` on every application that owns a
composition root — `composition-root.ts` in its source root, where the
`composition-root` generator writes it — and on no other — an e2e application or a second
entry point is not given access to `core`. It moves no code; it logs the
applications it tagged and did not tag, and every constraint the generators do
not write that lists `type:core` (a hand-made application tag, typically), so
the workspace can retire it, then tells the user to run
`nx run-many -t lint`. A workspace with no root ESLint config or no
`@nx/enforce-module-boundaries` rule is skipped with a warning.

## Rejected alternatives

- **Keep the rule as a review signal only.** It is exactly what TD-0006
  rejects: a `features` library that imports `<name>CoreModule` compiles, and
  the reviewer who knows TD-0017 is not on every diff.
- **A path rule inside the application** (`no-restricted-imports` for every
  `core` import path outside `src/composition-root.ts`). The application's
  layout belongs to its framework generator, a composition root that grows is
  split into files, and the list of `core` paths changes with every domain —
  the generator would rewrite the application's lint config on each `domain`
  run. Tags already close the boundary that matters: no library can reach
  `core`.
- **`scope:app` instead of `type:app`.** The scope rules decide what a project
  may see; the type rules decide which layer it is. The application is a
  layer — the outermost — and putting it on the scope axis would need a second
  constraint to say what it may import.
- **Tag every `projectType: application`.** E2E projects and tooling
  applications are applications too; giving each of them access to `core`
  reopens the boundary for projects that never load a module.
- **Let `type:features` keep `type:core` and rely on the narrowed barrel.**
  The barrel exports the module and the start hook, which are precisely what a
  feature must not import; a narrow barrel makes the import less useful, not
  impossible.
- **Rewrite whole constraint rows in the migration.** It would drop tags a
  workspace added on purpose; the migration edits only the lists this record
  changes.
- **Downgrade the new constraints to warnings for one release.** TD-0006 makes
  lint the authority; a warning period teaches that the rule is optional, and
  the migration log already names what to fix.

## Consequences for code

- A shared adapter is consumed in `core` by its port from `shared/contracts`
  and bound in the application's composition root. A config port is
  implemented by the application, which imports it from where it is declared
  ([TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md),
  rows 4 and 6).
- The `domain` generator's `core` and `features` templates import no
  `type:infrastructure` library, its `features` templates import no `core`,
  and the generated `features` library resolves `<Name>Facade.$`.
- The `composition-root` generator adds `type:app` idempotently (no duplicate
  on a second run) and adds the `type:app` row to the root ESLint config, or
  the tags that row lacks, so a workspace initialised without it gets it and a
  workspace's own tags and keys on it survive.

## Signals you are violating it

- A `type:features` or `type:core` row whose list contains
  `type:infrastructure`, or a `type:features` row that contains `type:core`.
- `type:app` in the `tags` of a library, or of an application that has no
  composition root.
- A source tag other than `type:app`, `type:testing` or `type:core` itself
  whose list names `type:core`.
- An import of `<name>CoreModule`, `start<Name>` or a `shared/infrastructure`
  adapter in a file under `libs/*/features/**` or `libs/*/core/**` — what lint
  reports as `onlyTagsConstraintViolation`.
- A comment or document that says the lint boundary permits a `features`
  library to import `core`.

## Related

- [TD-0006](./TD-0006-boundaries-enforced-by-tags.md) — the constraint table, including the rows this record reasons about
- [TD-0017](./TD-0017-inversify-is-the-container.md) — the composition root whose exclusivity this record moves from review into lint
- [TD-0004](./TD-0004-inward-dependencies-inside-core.md) — why a domain's own adapters stay inside `core`
- [TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md) — the port in `shared/contracts` `core` uses instead of the adapter
- [TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md) — where the config ports the application implements are declared
