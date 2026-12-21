# ADR-0012 — Generators and migrations edit the root boundary rule through the ESLint AST, and generators only add to it

- **Status:** accepted
- **Date:** 2026-12-21
- **Scope:** how this repository's generators and the 0.6.0 migration write the `@nx/enforce-module-boundaries` rule of a workspace's root ESLint config and the `node:*` `no-restricted-imports` block of a project's own config: the helpers in `packages/nx/src/utils/eslint-module-boundaries.ts`, the constraint tables in `packages/nx/src/generators/init/module-boundaries.ts`, the `core` layering blocks, their call sites in `init`, `domain`, `shared-kernel` and `composition-root`, and `packages/nx/src/migrations/update-0-6-0/boundaries-by-tags.ts`. What the constraints and the block say is [TD-0006](../../packages/nx/adr/TD-0006-boundaries-enforced-by-tags.md), [TD-0018](../../packages/nx/adr/TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md), [TD-0021](../../packages/nx/adr/TD-0021-platform-boundaries-are-tag-rules.md) and [TD-0024](../../packages/nx/adr/TD-0024-a-contexts-ports-live-in-its-ports-library.md), and is not restated here. A repository record: it describes how the generators are built and is not shipped to scaffolded workspaces

## Context

The TD records fix the rows of the root boundary rule and the projects that
carry the `node:*` block. Four generators and one migration write them, into a
config the workspace also edits: a team adds `bannedExternalImports` to a
platform row, a tag to a list, a hand-made row for its own tags, its own
`no-restricted-imports` to a project. Each writer has to answer the same
questions — how it finds the rule, what it does when the rule or the config is
missing, what it does to an entry the workspace edited — and five
private answers drift.

`CLAUDE.md` forbids `updateJson` on `.eslintrc.json` and requires the
`@nx/eslint` AST utilities for flat config. Those utilities moved between Nx
majors: Nx 23 and later expose them as `@nx/eslint/internal`, Nx 22 only under
`@nx/eslint/src/generators/utils/eslint-file`.

## Decision

**One module edits the boundary rule.** `eslint-module-boundaries.ts` loads the
`@nx/eslint` config utilities from `@nx/eslint/internal` and falls back to the
Nx 22 module path. Every read and write of `depConstraints` goes through one
private `editDepConstraints(tree, edit, { seed })`:

- no supported ESLint config at the root → a warning ("No supported ESLint
  config found at the workspace root — skipping module boundary rules.") and
  `false`;
- the config has blocks with the rule → each block is edited from its own
  `depConstraints`, since `@nx/eslint` calls the update once per matching
  block; when `edit` leaves every block's list equal, nothing is written;
  otherwise the severity and every option are kept, and the baseline options
  (`enforceBuildableLibDependency: true`, and an `allow` regex for the
  workspace's `eslint(.base).config.*` files) are filled in only where absent;
- the config has no block with the rule → with a `seed`, a new block
  `files: ['**/*.ts', '**/*.js']` holding the rule, the baseline options and
  `edit(seed)`; without one, a warning ("No @nx/enforce-module-boundaries rule
  in the root ESLint config — skipping module boundary rules.") and `false`.

**Generators only add.** Every generator writes its rows through one exported
helper, `extendDepConstraints(tree, entries, seed)`, which `init/module-boundaries.ts`
wraps as `extendBoundaryRule(tree, entries)` with the seed fixed. For each
entry:

| The rule has…                                  | Result                                                                                                                                                                          |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| no entry with its source tag                   | the entry is appended                                                                                                                                                           |
| an entry with its source tag                   | each of its `onlyDependOnLibsWithTags` and `notDependOnLibsWithTags` lists gains the tags it lacks, after its own; every other tag and key (`bannedExternalImports`, …) is kept |
| that entry, without `onlyDependOnLibsWithTags` | no list is added: an entry without the list allows every tag, and a list would narrow it                                                                                        |
| that entry, without `notDependOnLibsWithTags`  | the list is added with the incoming tags: a missing list is an empty one                                                                                                        |

Nothing is removed, replaced or reordered; an entry without a `sourceTag`
(a combo constraint) is never matched. A rerun adds nothing and writes nothing.
`init` extends the rule with the whole baseline table (`DEP_CONSTRAINTS` and
`PLATFORM_DEP_CONSTRAINTS`), `domain` with the `domain:<name>` row of the
context it runs for (and the platform rows in a run that wrote a platform
project), `shared-kernel --platforms` with the platform rows when it wrote a
platform project, and `composition-root` with `APP_DEP_CONSTRAINT` and the
platform rows. A workspace's edit of any of these rows — a tag of its own, a
`bannedExternalImports` — survives every later run.

**A rule a generator creates starts from the baseline table.** CLAUDE.md §4
makes the generators enforce the rule, so `domain`, `shared-kernel` and
`composition-root`, like `init`, create it when the root config has none. The
seed is the whole table `init` writes (`BASELINE_DEP_CONSTRAINTS`: scope,
`domain:*`, every `type:*` row with `type:ports` and `type:app`, the three
platform rows) extended by the generator's own entries — never the
generator's rows alone, which would leave every other project of the
workspace without a matching constraint and so unable to import anything
(`projectWithoutTagsCannotHaveDependencies`).

**Two edits stay explicit.** The `type:ports` edit (`applyPortsDepConstraints`)
is append-only over `updateDepConstraints(tree, edit)`, which never creates
the rule: it adds the `type:ports` row when missing and appends `type:ports` to
the `type:core`, `type:infrastructure`, `type:testing` and `type:app` lists that
lack it, creating no consumer entry and adding no list to one that has none;
`domain` runs it after its own row only in a run that created the `ports`
library, and the migration runs it too
([ADR-0007](./0007-domain-creates-the-ports-library-on-demand.md)). The only
removal of tags is the migration's TD-0018 step below.

**The migration never creates the rule.** `boundaries-by-tags` edits the root
rule only through `updateDepConstraints`, in four steps, each deciding on skipping by
itself:

1. TD-0018: removes `type:infrastructure` from the `type:core` list and
   `type:core`, `type:infrastructure` from the `type:features` list, keeping
   any other tag and key; appends `APP_DEP_CONSTRAINT` when no `type:app` row
   exists; tags `type:app` on each application that owns a composition root,
   found where the `composition-root` generator writes it
   (`compositionRootPath`: `composition-root.ts` in the project's
   `sourceRoot`, or `<root>/src`); logs every row whose source tag the generators do
   not write (`DEP_CONSTRAINTS`, `APP_DEP_CONSTRAINT`, the platform rows,
   `domain:*`) that lists `type:core`.
2. TD-0024: the append-only `type:ports` edit, run only when step 1 found the
   rule.
3. TD-0004: `upgradeCoreLayerBlocks` brings the layering blocks of every
   `type:core` library's own config to the shape the `domain` generator
   writes (below), whatever release created them.
4. TD-0021: appends each missing platform row, tags `platform:<p>` (suffix,
   preset, application classification), collects the projects the `node:*`
   block goes into, and writes it.

It ends with one `nx run-many -t lint` hint when any step ran, then
`formatFiles`.

**The `core` layering blocks are four.** `applyCleanArchitectureBoundaries`
writes, into the `core` library's own config, a block per layer for its
sources (`src/lib/<layer>/**/*.ts`, specs and tests left out through
`excludedFiles`, which `@nx/eslint` writes as `ignores` in a flat config) and
one for its specs and tests (`src/lib/<layer>/**/*.{spec,test}.ts`), both
with the layer's relative patterns. `applyNodeBuiltinsBlock` joins `node:*` to
the source blocks and skips the specs-only ones, so a spec under `domain/` or
`application/` keeps the layering and may import a Node built-in (TD-0021).
No absolute-path pattern is written: a file that imports its own library by
alias is reported by `@nx/enforce-module-boundaries`
(`noSelfCircularDependencies`), and a generated package name
(`<prefix>/<name>-core`) never contains a layer folder.
`upgradeCoreLayerBlocks` rewrites a generated source block — one whose
`files` are exactly the layer glob — to the current patterns, dropping every
pattern whose message starts with "Clean Architecture violation:" (the old
`../<layer>` and absolute forms) and keeping the others, sets its spec
ignores, and adds the missing specs-only block; a second call writes
nothing.

**The `node:*` block is written by `applyNodeBuiltinsBlock(tree, root)`** into
the project's own config, flat or a legacy `.eslintrc*` the `@nx/eslint`
helpers support, as the first block (`insertAtTheEnd: false`), with
`files: ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx']` and the spec and test
globs as ignores. A project block that already turns `no-restricted-imports`
on for non-spec files gets the `node:*` group joined to its patterns (a list of
string patterns becomes one `{ group }` object, since ESLint does not mix
strings and objects); a block that already lists `node:*`, switches the rule
off, or targets only specs is left alone. When the root config turns the rule
on without `node:*`, the helper warns that it replaces the project's block.
`applyNodeBuiltinsBlockOrWarn` adds a warning for a library generated with
`linter: 'eslint'` that has no config to carry the block.

**Covered by specs.** `eslint-module-boundaries.spec.ts` (the extending
merge, rule creation from a seed, the bare-severity rule, several blocks, the
layering blocks and their upgrade, the node block and its joining), `module-boundaries.spec.ts` (`applyPortsDepConstraints`), the
generator specs of `init`, `domain`, `shared-kernel` and `composition-root`
(rows written, workspace keys on a platform row kept, `type:ports` appended
only by a run that created `ports`), and `boundaries-by-tags.spec.ts` (each
step, workspace extensions kept, skipping without a config or a rule, a second
run that changes nothing).

## Rejected alternatives

- **`updateJson` on `.eslintrc.json`, or a text edit of `eslint.config.*`.**
  The first cannot read flat config; the second breaks on any formatting the
  workspace chose. `CLAUDE.md` requires the AST utilities.
- **Replace the rows the generators own.** A rerun of `init` or `domain`
  would then drop every tag and key a workspace added to a `type:*` or
  `domain:<name>` row — a team's own `type:design-tokens` in the `type:ui`
  list, a `bannedExternalImports` — without a word. Only adding keeps them;
  the one deliberate removal (TD-0018) is a migration step that runs once.
- **Add only missing rows.** A workspace initialised before a tag existed
  would then never get it in the lists that must name it.
- **Create the rule with the generator's own rows only.** Every project whose
  tags match none of them could import nothing
  (`projectWithoutTagsCannotHaveDependencies`).
- **Absolute-path layering patterns (`<prefix>/*/core/infrastructure/*`).**
  No generated package name has that shape, and a self-import by alias is
  already an `@nx/enforce-module-boundaries` error.
- **Let the migration create the rule.** A workspace without the rule chose
  not to lint boundaries, or lints them elsewhere; a migration that adds it
  turns every import red on upgrade. It warns and skips.
- **A required `@nx/eslint/internal` import.** It fails on Nx 22, which the
  supported range includes
  ([ADR-0004](./0004-nx-range-is-widened-only-on-a-green-e2e-run.md)).

## Consequences for code

- A new constraint row goes into `module-boundaries.ts`; a generator writes it
  through `extendBoundaryRule`, and a migration through `updateDepConstraints`
  with an edit that returns untouched entries as it received them.
- A rule `domain`, `shared-kernel` or `composition-root` creates holds the
  whole baseline table; the migration never creates one.
- A workspace's edit of any row survives every generator run; a tag is
  removed from a list only by an explicit migration step.
- The `core` layering blocks keep specs in blocks of their own, and the
  0.6.0 migration brings older ones to that shape.
- Nothing outside `eslint-module-boundaries.ts` imports `@nx/eslint`'s config
  utilities.

## Signals you are violating it

- A generator or migration that reads `eslint.config.*` with `tree.read` and
  rewrites it as text, or calls `updateJson` on an `.eslintrc*`.
- A `depConstraints` edit in a generator that filters tags out of a list or
  assigns a whole entry over an existing one.
- A generator that creates the boundary rule from its own rows only.
- A migration step that calls `extendDepConstraints` or `extendBoundaryRule`.
- A layering block over `src/lib/domain/**/*.ts` or
  `src/lib/application/**/*.ts` without spec ignores, or a `node:*` pattern
  in a specs-only block.
- A `require('@nx/eslint/internal')` outside the loader.

## Related

- [TD-0004](../../packages/nx/adr/TD-0004-inward-dependencies-inside-core.md) — the `core` layering blocks and step 3 of the migration
- [TD-0006](../../packages/nx/adr/TD-0006-boundaries-enforced-by-tags.md) — the constraint table these helpers write
- [TD-0018](../../packages/nx/adr/TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md) — the `type:app` row and step 1 of the migration
- [TD-0021](../../packages/nx/adr/TD-0021-platform-boundaries-are-tag-rules.md) — the platform rows, the `node:*` block and step 4 of the migration
- [TD-0024](../../packages/nx/adr/TD-0024-a-contexts-ports-live-in-its-ports-library.md) — the `type:ports` rows
- [ADR-0004](./0004-nx-range-is-widened-only-on-a-green-e2e-run.md) — the Nx range the loader has to cover
- [ADR-0007](./0007-domain-creates-the-ports-library-on-demand.md) — the append-only `type:ports` edit
