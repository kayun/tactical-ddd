# TD-0018 — Only the application's composition root depends on a domain's core module and on infrastructure adapters, enforced by tags

- **Status:** accepted; amended 2026-12-18 (`type:ports` joins the `type:core`, `type:testing` and `type:app` lists, see TD-0024; a shared adapter is injected by `HttpTransport.$`; the `type:core` self-reference is stated)
- **Date:** 2026-11-05
- **Scope:** the `depConstraints` the `init` generator writes for `type:core`, `type:features` and the application, the tag the `composition-root` generator gives an application project, and the migration that brings workspaces initialised before this record to the same constraints; amends [TD-0006](./TD-0006-boundaries-enforced-by-tags.md)

## Context

[TD-0017](./TD-0017-inversify-is-the-container.md) made the application's
composition root the one place that loads a domain's `<name>CoreModule`, calls
`start<Name>` and binds the shared infrastructure adapters; a `features`
library reaches its domain through `<Name>Facade.$` and nothing else. It states
that rule as a path — `apps/<app>/src/composition-root.ts` is the only file
that imports those symbols — and lists it among the signals a reviewer looks
for.

[TD-0006](./TD-0006-boundaries-enforced-by-tags.md) decided that boundaries
between libraries are enforced at lint time, by tags, and rejected "convention
plus code review" and "path-based rules for cross-library boundaries". The
constraints the `init` generator writes
(`packages/nx/src/generators/init/module-boundaries.ts`) still encode the
layering from before TD-0017:

- `type:core` may depend on `type:infrastructure`, so a domain's `core` can
  import a shared adapter instead of the port in `shared/contracts` that the
  adapter implements ([TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md));
- `type:features` may depend on `type:core` and `type:infrastructure` — "the
  topmost layer, may import everything" — so a feature library can import
  `<name>CoreModule`, load it into a container of its own and become the
  composition root TD-0017 says it must not be.

The application itself is the one project the generators never tag. Because
`@nx/enforce-module-boundaries` reports "a project without tags matching at
least one constraint cannot depend on any libraries", every workspace has had
to tag its applications by hand, each with a tag of its own choosing and a
constraint of its own — so the project that is meant to be the only consumer
of `core` is the one the generated rules know nothing about. TD-0017 is the
first boundary in the records that only review enforces; this record moves it
into the lint config.

## Decision

**An application that owns a composition root carries the tag `type:app`.**
The `composition-root` generator adds it to the application's tags — in
`project.json`, or in `package.json` under `nx.tags` when that is where the
workspace keeps them — next to any tag the application already has, and never
removes one. `type:app` joins the tag vocabulary of TD-0006 (in
`LibraryType` beside the library types, though it marks an application); no
library carries it.

**`type:app` is the only source tag whose constraint lists `type:core` and
`type:infrastructure` together with `type:features`.** The constraint the
`init` and `composition-root` generators write is:

```ts
{
  sourceTag: 'type:app',
  onlyDependOnLibsWithTags: [
    'type:contracts', 'type:utils', 'type:ports', 'type:infrastructure',
    'type:core', 'type:ui', 'type:features', 'type:testing',
  ],
}
```

`type:ports` is in the list because the composition root implements every
context's config ports and loads the modules that bind platform adapters to
their ports ([TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md)). _(Amended 2026-12-18.)_

An application never depends on another application, so `type:app` is not in
its own list. It carries no `scope:*` or `domain:<name>` tag, so neither the
scope rules nor the per-domain silo apply to it: it is the project that sees
every domain at once.

**`type:features` loses `type:core` and `type:infrastructure`.** Its constraint
becomes `type:contracts`, `type:utils`, `type:ui`, `type:testing`,
`type:features`. What a feature needs from its domain it gets from the facade
token in `contracts`; what it needs from a shared adapter it gets from the
port in `shared/contracts`. Both are resolved from the container the
application provides (TD-0017).

**`type:core` reaches `type:infrastructure` only through ports.** _(Amended 2026-12-18.)_
Its constraint becomes `type:contracts`, `type:utils`, `type:ports`,
`type:core`. A domain's own adapters that import no platform SDK stay inside
its `core` library under `src/lib/infrastructure/`
([TD-0004](./TD-0004-inward-dependencies-inside-core.md)); a shared adapter is
injected by the port it implements (`@inject(HttpTransport.$)`) and bound to
that port by the composition root. `type:ports` is in the list for the
context's own `ports` library, where the ports of its platform adapters and
its config ports are declared ([TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md)); `type:core` is in the list only for the
library itself. The per-domain constraint keeps both inside the context: it
forbids another domain's `core` and another domain's `ports`.

**`type:testing` keeps `type:core`.** A testing library is a test-time
composition root: it builds a fresh container per spec and loads the module
under test (TD-0017). Its list also names `type:ports`: a testing library
doubles a port of its context (TD-0024). _(Amended 2026-12-18.)_ A testing
library that re-exported `core` would reopen
the boundary for every `features` library importing it; TD-0006 already rules
out a barrel that forwards what its consumer could not import itself.

**Inside the application, the single file is review's job.** Tags describe
projects, so they can say "only the application", not "only
`src/composition-root.ts`". TD-0006's second mechanism — path rules inside a
project — is not used here (see below); the file-level rule stays the TD-0017
signal.

**Workspaces initialised before this record get a migration.** A
`packages/nx/migrations.json` entry, with its factory under
`packages/nx/src/migrations/update-<version>/`, applies the same change to the
root ESLint config and the applications, through the `Tree`:

- it removes `type:infrastructure` from the `type:core` constraint and
  `type:core`, `type:infrastructure` from the `type:features` constraint,
  leaving any other tag a workspace added to those lists in place;
- it adds the `type:app` constraint when no constraint with that source tag
  exists, and leaves an existing one untouched;
- it adds `type:app` to every application project that has a
  `src/composition-root.ts`, and only to those — an e2e application or a
  second entry point is not given access to `core` by a migration;
- it moves no code. It logs the record id, the applications it tagged, the
  applications it did not tag, and every constraint whose source tag the
  generators do not write but which lists `type:core` (a hand-made
  application tag, typically), so the workspace can retire it in favour of
  `type:app`; then it tells the user to run `nx run-many -t lint` to list the
  imports the new constraints reject.

A workspace without a root ESLint config, or with no `@nx/enforce-module-boundaries`
rule, is skipped with a warning, as `applyDepConstraints` already does.

## Rejected alternatives

- **Keep the rule as a review signal only.** It is exactly what TD-0006
  rejected: a `features` library that imports `<name>CoreModule` compiles, and
  the reviewer who knows TD-0017 is not on every diff.
- **A path rule inside the application** (`no-restricted-imports` for every
  `core` import path outside `src/composition-root.ts`). The application's
  layout belongs to its framework generator, a composition root that grows is
  split into files, and the list of `core` paths changes with every domain —
  the generator would rewrite the application's lint config on each `domain`
  run. Tags already close the boundary that matters: no library can reach
  `core`.
- **`scope:app` instead of `type:app`.** The scope rules decide what a project
  may see (shared, domain); the type rules decide which layer it is. The
  application is a layer — the outermost — and putting it on the scope axis
  would need a second constraint to say what it may import.
- **Tag every `projectType: application`.** E2E projects and tooling
  applications are applications too; giving each of them access to `core`
  reopens the boundary for projects that never load a module.
- **Let `type:features` keep `type:core` and rely on the narrowed barrel.**
  The barrel exports the module and the start hook, which are precisely what a
  feature must not import; the narrowing in TD-0017 makes the import less
  useful, not impossible.
- **Rewrite the whole constraint list in the migration.** `mergeConstraints`
  replaces an entry by source tag, which would drop tags a workspace added on
  purpose; the migration edits only the entries this record changes.
- **Downgrade the new constraints to warnings for one release.** TD-0006 makes
  lint the authority; a warning period teaches that the rule is optional, and
  the migration log already names what to fix.

## Consequences for code

- `DEP_CONSTRAINTS` in `packages/nx/src/generators/init/module-boundaries.ts`
  has a `type:app` entry; the `type:core` entry lists `type:contracts`,
  `type:utils`, `type:ports`, `type:core`; the `type:features` entry lists
  `type:contracts`, `type:utils`, `type:ui`, `type:testing`, `type:features`.
  Besides `type:core` itself — which lists `type:core` only for the library's
  own imports, the per-domain constraint keeping it away from another
  context's `core` — only `type:app` and `type:testing` list `type:core` as a
  target. The `type:ports` entries of the `type:core`, `type:testing` and
  `type:app` lists are TD-0024's; the 0.6.0 migration appends them to the
  lists of a workspace initialised before it. _(Amended 2026-12-18.)_
- The `composition-root` generator adds `type:app` to the application's tags
  idempotently (no duplicate on a second run) and calls `applyDepConstraints`
  with the `type:app` entry, so a workspace whose `init` ran before this record
  still gets it. Its spec asserts the tag in `project.json` (and in
  `package.json` `nx.tags` for that workspace shape) and the constraint in the
  ESLint config AST.
- The `domain` generator's `core` and `features` templates import no
  `type:infrastructure` library, and its `features` templates import no
  `core`; the generated `features` library resolves `<Name>Facade.$`.
- A shared adapter is consumed in `core` by its port from `shared/contracts`
  and bound in `apps/<app>/src/composition-root.ts`. A config port is
  implemented by the application, which may import it from where it is
  declared: a context's config port from that context's `ports` library
  (TD-0024; [TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md), row 4), a shared adapter's config port from the
  infrastructure library that holds the adapter, where it sits beside it
  (TD-0005; TD-0025, row 6). _(Amended 2026-12-18.)_
- The migration lives in `packages/nx/src/migrations/`, is registered in
  `packages/nx/migrations.json`, edits only the two entries and the
  `type:app` entry, tags only applications with a `src/composition-root.ts`,
  and has a spec on `createTreeWithEmptyWorkspace()` covering an old config, a
  config with an extra tag in the `type:features` list, a hand-made app tag,
  and a second run that changes nothing.
- The tag lists in `CLAUDE.md` §4 and §7, the generated `AGENTS.md` and
  `packages/nx/README.md` name `type:app` and state the `features`
  dependency rule without "the lint boundary still permits the import".
- TD-0006 is amended, not superseded: its Status line gains
  `amended <date> (the application carries type:app; features and core no
longer depend on core or infrastructure, see TD-0018)` when this record is
  accepted.

## Signals you are violating it

- A `type:features` or `type:core` entry in `depConstraints` (a template, a
  spec expectation or a workspace config) whose `onlyDependOnLibsWithTags`
  contains `type:infrastructure`, or a `type:features` entry that contains
  `type:core`.
- `type:app` in the `tags` of a library (`projectType: library`), or in the
  tags of an application that has no `src/composition-root.ts`.
- A source tag other than `type:app`, `type:testing` or `type:core` itself
  whose constraint lists `type:core`. _(Amended 2026-12-18.)_
- An import of `<name>CoreModule`, `start<Name>` or a `shared/infrastructure`
  adapter in a file under `libs/*/features/**` or `libs/*/core/**` — what lint
  now reports as `onlyTagsConstraintViolation`.
- A migration that passes whole `type:core` or `type:features` entries to
  `applyDepConstraints` (which replaces an entry by source tag) instead of
  editing their lists, dropping a tag the workspace added.
- A comment or document that still says "the lint boundary still permits the
  import" of `core` from `features`.

## Related

- [TD-0006](./TD-0006-boundaries-enforced-by-tags.md) — the mechanism this record applies to the composition root, and amends
- [TD-0017](./TD-0017-inversify-is-the-container.md) — the composition root whose exclusivity this record moves from review into lint
- [TD-0004](./TD-0004-inward-dependencies-inside-core.md) — why a domain's own adapters stay inside `core` and need no `type:infrastructure` dependency
- [TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md) — the port in `shared/contracts` `core` uses instead of the adapter, and the config port the application implements
- [TD-0003](./TD-0003-cross-domain-through-contracts.md) — the per-domain silo the application is deliberately outside of
- [TD-0007](./TD-0007-generators-own-scaffolding.md) — the generators and the migration that write the tags and constraints
- [TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md) — the `ports` library and the `type:ports` entries the `type:core`, `type:testing` and `type:app` lists gain
- [TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md) — where a context's config port and a shared adapter's config port are declared
