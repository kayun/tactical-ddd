# ADR-0007 — The `domain` generator creates a context's `ports` library on demand, and the 0.6.0 migration adds the `type:ports` constraints without moving a port

- **Status:** proposed
- **Date:** 2026-12-18
- **Scope:** how this repository's generators and migration produce the `ports` library [TD-0024](../../packages/nx/adr/TD-0024-a-contexts-ports-live-in-its-ports-library.md) describes: the `ports` value of the `domain` generator's `layers` option (`schema.json`, `schema.d.ts`, `x-prompt`), when `domain.ts` creates the library and what it writes into it, `LibraryType.Ports` and the `type:ports` entries of `DEP_CONSTRAINTS` and `APP_DEP_CONSTRAINT` (`packages/nx/src/generators/init/module-boundaries.ts`), and the `type:ports` step of the `update-0-6-0` migration. Where a port lives, the library's tags and its constraints are TD-0024's decision and are not restated here. A repository record: it describes how the generators are built and is not shipped to scaffolded workspaces

## Context

[TD-0024](../../packages/nx/adr/TD-0024-a-contexts-ports-live-in-its-ports-library.md)
decides the workspace side: a context's ports for adapters outside `core` live
in `libs/<context>/ports` (`<prefix>/<context>-ports`, tags `scope:domain`,
`domain:<context>`, `type:ports`), a context with no platform adapter and no
config port has none, and the root ESLint config gains a `type:ports` entry
while `type:core`, `type:infrastructure`, `type:testing` and `type:app` list
`type:ports`. [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md)
makes that layout the generators' job.

Today nothing produces it. `LibraryType` in `packages/nx/src/types.ts` has no
`Ports` member, `DEP_CONSTRAINTS` and `APP_DEP_CONSTRAINT` do not mention
`type:ports`, the `layers` enum of `domain` is
`contracts | core | ui | features | infrastructure`, and the
`infrastructure` step of `domain.ts` warns that a missing `contracts` library
is where its ports go. A hand-made `ports` library is rejected by lint as soon
as `core` imports it. The `update-0-6-0` migration (`0-6-0-boundaries-by-tags`)
already edits the same constraint lists for
[TD-0018](../../packages/nx/adr/TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md)
and [TD-0021](../../packages/nx/adr/TD-0021-platform-boundaries-are-tag-rules.md);
0.6.0 is not published, so it is extended rather than followed by a second
migration (`tmp/plans/release-0.6.0-platform-layers.md`, Part 2, M7).

The architecture review of M6/t1 (`tmp/td-milestone/M6/t1/04-arch-review.md`)
reported the generator side as a DECISION: a new `layers` value, when the
library is created, idempotence, and what the migration does with ports
already declared in `contracts`. The review's proposed title said the
migration moves those ports; the M7 scope the user decided says it moves no
code, and this record follows the scope.

## Decision

**`ports` is a value of the existing `layers` option, not a new option.** The
enum becomes `contracts | core | ui | features | infrastructure | ports`, in
`schema.json` and its `schema.d.ts` mirror; the `x-prompt` and the
description name it ("types and tokens of the ports adapters outside `core`
implement, TD-0024"). The `default` stays `["contracts", "core"]`: a context
with no adapter outside `core` gets no `ports` library (TD-0024).

**The library is created on demand: when `layers` names `ports`, or when the
run writes `infrastructure` and the context has none.** The second case is
composition in the sense of CLAUDE.md §3: an `infrastructure-<platform>`
library cannot compile without a port to implement, and TD-0020 no longer
lets that port sit in `contracts`. The step is guarded by
`libraryExists(tree, '<directory>/ports')`, like every other layer, so a rerun
or a second platform adds nothing. The `contracts`-missing warning of the
`infrastructure` step names `ports` instead.

**It is built like `contracts`.** `jsLibraryGenerator` from `@nx/js` with
`unitTestRunner: 'none'`, the run's `bundler` and `linter`, the name
`layerName(options, 'ports')` and the tags
`${LibraryScope.Domain},${domainTag},${LibraryType.Ports}` — no platform
tag, whatever `--platform` says. The generated `src/lib/<name>-ports.ts` is
deleted and `src/index.ts` is written empty: no template port, because a port
no adapter implements is not one. `declareDependencies` is not called for
it: an empty barrel imports nothing, and `@nx/dependency-checks` (which
`@nx/js` adds to every bundled library) reports a declared package no source
file imports. The first port's `ServiceIdentifier` type import (TD-0017) is
declared by `nx lint --fix`. `applyExportsAwareResolution` runs on it as on
`contracts`, so that import resolves when it is written;
the TD-0021 `node:*` block is written into its own ESLint config.

**A generated library declares a package only when a file the generator
writes into it imports that package.** The `core` and
`infrastructure-<platform>` templates import nothing from `ports`, so
`domain` does not declare `<prefix>/<context>-ports` in them: the first
adapter or use case that imports a port gets the declaration from
`nx lint --fix`, as an infrastructure library never pre-declared
`contracts`. The `infrastructure` template's comment names `ports` as where
its ports come from.

**Constraints come from one table.** `LibraryType.Ports = 'type:ports'`;
`DEP_CONSTRAINTS` gains
`{ sourceTag: 'type:ports', onlyDependOnLibsWithTags: ['type:contracts', 'type:ports'] }`
and the `type:core`, `type:infrastructure` and `type:testing` lists gain
`type:ports`; `APP_DEP_CONSTRAINT` gains it, so `init` and
`composition-root` write it. A `domain` run that created a `ports` library
calls the same append-only edit the migration uses (below), so a workspace
initialised before this change lints green after it.

**The migration adds constraints, appends tags to lists, and moves no code.**
The `update-0-6-0` factory gains a `type:ports` step on
`updateDepConstraints`: it adds the `type:ports` entry when no entry has that
`sourceTag`, and appends `type:ports` to the `type:core`,
`type:infrastructure`, `type:testing` and `type:app` entries that exist and
lack it, keeping every other tag and key of those entries. It never touches
`type:features`, `type:ui`, `type:utils`, `type:contracts` or `domain:*`
entries, creates no library, and moves, renames or rewrites no file. When it
changed the config it logs once, through `info`, that TD-0024 declares
platform and config ports in `libs/<context>/ports/src/lib/<x>.port.ts`, that
`nx g @tactical-ddd/nx:domain <context> --layers=ports` creates the library,
and that moving a file keeps its `Symbol.for` key, so no binding changes. A
workspace without a boundary rule is skipped, as the other steps skip it.
`migrations.json` keeps one `0-6-0-boundaries-by-tags` entry whose
description mentions the `type:ports` step.

## Rejected alternatives

- **Declaring `inversify` in `ports` and the `-ports` sibling in `core` and
  `infrastructure` up front, with `ignoredDependencies` for them.** The
  declarations are obsolete until a port exists, so the rule needs an
  exception to pass, and `ignoredDependencies` switches off the missing and
  version-mismatch checks for that package in that library for good, not only
  the obsolete one.
- **A boolean `--ports` option.** A second option for what `layers` already
  selects, with combinations (`--layers=ports --no-ports`) that need their
  own errors; every other library of a context is a `layers` value.
- **`ports` in the default `layers`.** Every new context would get an empty
  library TD-0024 says it should not have, plus a project, a lint target and
  a `package.json` that hold nothing.
- **Creating `ports` only when asked, never with `infrastructure`.** The
  first `infrastructure` run would produce a library whose port has no legal
  home, and the user would have to know the second command; CLAUDE.md §3
  composes a dependent layer rather than warning about it.
- **A migration that moves ports from `contracts` into a new `ports`
  library.** TD-0023 filed both published interfaces and platform ports as
  `.interface.ts` in `contracts/src/lib/interfaces/`, so a file name cannot
  tell which is which; moving the wrong file breaks another context's import,
  and rewriting imports across `apps/**` and `libs/**` is a refactoring no
  migration can check. The user's M7 decision is that the migration moves no
  code.
- **A separate `0.6.1` migration for `type:ports`.** 0.6.0 is unpublished;
  two migrations of the same release editing the same lists would run in an
  order the user cannot see.

## Consequences for code

- `packages/nx/src/generators/domain/schema.json`: the `layers` items enum
  ends with `"ports"`, the `default` is `["contracts", "core"]`, and the
  description and `x-prompt` mention `ports`; `schema.d.ts` documents the same
  six values.
- `packages/nx/src/types.ts`: `LibraryType.Ports = 'type:ports'`.
- `packages/nx/src/generators/init/module-boundaries.ts`: one `type:ports`
  entry in `DEP_CONSTRAINTS`; `type:ports` in the `type:core`,
  `type:infrastructure`, `type:testing` lists and in `APP_DEP_CONSTRAINT`;
  in no other list.
- `domain.ts` creates `<directory>/ports` when `layers` includes `ports` or
  `infrastructure` and `libraryExists` is false, through `jsLibraryGenerator`,
  with an empty barrel, no declared dependency, the exports-aware
  resolution and the `node:*` block; it never passes a
  `platform:*` tag or a suffix for it.
- `domain.spec.ts` (on `createTreeWithEmptyWorkspace()`): `--layers=ports`
  writes the library and its tags; `--layers=infrastructure` adds it when
  absent; a second run changes no file of it; its `package.json` declares no
  `inversify`, kernel or sibling package; no generated library declares the
  `-ports` package.
- `packages/nx/src/migrations/update-0-6-0/boundaries-by-tags.ts` adds the
  `type:ports` entry and appends `type:ports` through `updateDepConstraints`,
  and calls no `tree.rename` or `tree.delete`; under `libs/` it writes only
  the TD-0021 `node:*` block, through the flat-config helpers, into the own
  ESLint config of a `type:core`, `type:contracts` or `type:ports` library —
  never a source file, a barrel or a manifest;
  its spec covers an existing custom `type:core` list keeping its tags, a
  second run changing nothing, and a workspace without the rule being skipped.

## Signals you are violating it

- A new property such as `"ports": { "type": "boolean"` in
  `packages/nx/src/generators/domain/schema.json`, or `"ports"` in the
  `layers` `default`.
- `LibraryType.Ports` passed together with a `platform:` tag, or a
  `ports-${` / `-ports-<platform>` directory in `domain.ts` or its spec.
- `generateFiles(` with a `files/ports` template that writes a `*.port.ts`,
  or `declareDependencies(` called for the ports root, or a `-ports` package
  passed to it for `core` or `infrastructure` — a declaration no generated
  file imports, which `@nx/dependency-checks` reports.
- `applyDepConstraints(` (the replacing merge) used for the `type:ports`
  entries in the migration, or `type:ports` appended to a `type:features`,
  `type:ui`, `type:utils`, `type:contracts` or `domain:` list.
- `tree.rename(` or `tree.delete(` in
  `packages/nx/src/migrations/update-0-6-0/**`, or a write there to a source
  file of a library (`libs/**/src/**`, a `*.port.ts`, a barrel, a
  `package.json`). The TD-0021 `node:*` block the migration adds to a
  library's own `eslint.config.*` is not one.
- A second migration entry for `type:ports` in `packages/nx/migrations.json`.
- An `infrastructure` step in `domain.ts` that writes its library without
  checking for or creating `<directory>/ports`.

## Related

- [TD-0024](../../packages/nx/adr/TD-0024-a-contexts-ports-live-in-its-ports-library.md) — what the `ports` library is, where it lives, its tags and constraints; this record only decides how the generators and the migration produce it
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — the generators, not the user, own the layout
- [TD-0018](../../packages/nx/adr/TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md) — the constraint lists the migration appends to, and the append-only rule it already follows
- [TD-0020](../../packages/nx/adr/TD-0020-platform-specific-layers-are-separate-libraries.md) — the `infrastructure-<platform>` library whose run creates `ports`
- [TD-0021](../../packages/nx/adr/TD-0021-platform-boundaries-are-tag-rules.md) — the `node:*` block written into the library; why it has no platform tag
- [ADR-0005](./0005-domain-platform-prompt-offers-the-presets-platform.md) — the other `domain` option whose interactive behaviour a record fixes
