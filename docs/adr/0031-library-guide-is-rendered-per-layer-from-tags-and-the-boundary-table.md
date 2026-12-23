# ADR-0031 — The library guide of a tagged library is rendered per layer from its tags and the boundary table, stamped with `layer=`

- **Status:** accepted
- **Date:** 2026-12-23
- **Scope:** how the `agents-context-sync` generator of this repository builds the generated section of a library guide. This covers which projects get a guide (`libraryLayer` and `LibraryLayerId` in `packages/nx/src/generators/agents-context-sync/library-guide.ts`), the one template per layer under `agents-context-sync/library-guides/files/<layer>/AGENTS.md`, the import rules rendered from the boundary table (`allowedImports`, with `BASELINE_DEP_CONSTRAINTS` and `domainDepConstraint` of `packages/nx/src/generators/init/module-boundaries.ts`), the hand-kept generators and records per layer (`LAYER_FACTS`), the `layer=<id>` attribute of the start marker (`stampedSection` in `agents-context-sync/guide-stamp.ts`), and the 25-line cap. It also binds the later steps that write, re-sync, check and migrate library guides, because they all call `librarySection`. That a library guide exists, where it sits, what its file is named, and that it carries the same stamped markers and re-sync path as the root guide is [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md). This is a repository record: it describes how this repository builds a generator it ships and is not shipped to scaffolded workspaces

## Context

[TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md)
states, for 0.6.0, that a library guide is "the file at a library's root named
like the workspace's guide" and that "its generated section sits between the
same `tactical-ddd:guide` markers". It is stamped, re-synced and checked like
the root guide. The record does not say which libraries get one or what the
section holds.

Milestone A6 task t1 added the renderer: `library-guide.ts`, eleven templates
under `library-guides/files/`, and `guide-stamp.ts`, which now holds the
markers, `digest`, `stampedSection` and `readShippedFiles` that
`agents-context-sync.ts` used to keep inline. It also added
`domainDepConstraint(name)` to `init/module-boundaries.ts`, and `domain.ts` now
calls it instead of building the per-domain entry inline. The architecture
review of the task (`tmp/td-milestone/A6/t1/04-arch-review.md`) reported these
choices as a `DECISION`: the layers, the `layer=` stamp, the unmerged import
rules, the hand-kept generators and records, and the line cap. Tasks t2–t5
(sync, the generators that create libraries, `--check` and the workspace check,
the 0.6.0 migration) build on them.

What constrains the choice:

- TD-0007: anything the generator emits for agents carries its version and a
  digest and has a re-sync path. A second run must render the same text again
  from what the start marker records.
- [TD-0006](../../packages/nx/adr/TD-0006-boundaries-enforced-by-tags.md),
  [TD-0018](../../packages/nx/adr/TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md),
  [TD-0021](../../packages/nx/adr/TD-0021-platform-boundaries-are-tag-rules.md)
  and [TD-0024](../../packages/nx/adr/TD-0024-a-contexts-ports-live-in-its-ports-library.md):
  what a library may import is decided by its tags and the `depConstraints` of
  `@nx/enforce-module-boundaries`. Nx lets an import through only when every
  entry whose source tag matches allows it.
- [ADR-0012](./0012-generators-edit-the-boundary-rule-through-the-eslint-ast.md):
  `BASELINE_DEP_CONSTRAINTS` is the table `init` writes, and the `domain`
  generator adds one per-domain entry. A guide that restates the table by hand
  drifts from the lint rule.
- [ADR-0015](./0015-element-generators-locate-a-contexts-libraries-by-their-tags.md):
  generators already identify a context's libraries by their tags, not their
  path.
- [TD-0023](../../packages/nx/adr/TD-0023-a-files-role-is-in-its-name.md): the
  guide is a file with a fixed role. It is read on every agent turn in that
  library, so its length is a cost.

## Decision

**A project gets a library guide only when its tags name one of eleven
layers.** `libraryLayer(tags)` reads one `scope:*`, one `type:*` and at most
one `platform:*` tag and returns a `LibraryLayer` whose `id` is one of
`contracts`, `ports`, `core`, `ui`, `features`, `infrastructure-platform`,
`shared-contracts`, `shared-infrastructure`, `shared-infrastructure-platform`,
`shared-ui-platform` or `shared-utils`. These are the combinations that the
`domain` and `shared-kernel` generators write. It returns `null`, meaning no
guide, for an untagged project, an application (`type:app`), a `type:testing`
library, two scope, type or platform tags, `scope:domain` `type:infrastructure`
without a platform, shared `type:ui` without a platform, and a platform tag on
`contracts`, `ports`, `core`, shared `contracts` or `utils`. The platform is
part of the id only where a layer exists per platform. The concrete platform is
rendered into the text.

**One template per layer, never one per library.** Each id has exactly one
template, `library-guides/files/<id>/AGENTS.md`, shipped through the package's
non-`.ts` asset glob. `librarySection(layer, { version, guidePath, domain? })`
renders it through `readShippedFiles` into an in-memory scratch tree with five
substitutions: `tags`, `imports`, `generators`, `records` and `guidePath`. The
renderer writes nothing to the user's `Tree`, and merging the section into a
guide file is the caller's job. Without `domain`, a domain layer shows the
placeholder `<name>`.

**The import rules are the boundary table's matching entries, listed one by
one.** `allowedImports(layer, domain)` takes `BASELINE_DEP_CONSTRAINTS` and,
for a domain layer, `domainDepConstraint(domain)`. It keeps every entry whose
`sourceTag` matches one of the layer's tags (exact, or a trailing `*`), in
table order, and renders each as `- as \`<sourceTag>\`: only …; never …`.
Entries are never merged or intersected, because Nx requires all of them to
allow an import. `domainDepConstraint`is the one definition of the per-domain
entry, used by both the`domain` generator and the guides.

**Generators and records per layer are a hand-kept table that a spec checks.**
`LAYER_FACTS` gives each layer the element generators that write its files,
with the flag that selects the layer (for example
`port --placement=ports`, `adapter --platform`, `interceptor --domain`,
`event --subscriber`). It also gives three to five TD records, each chosen by
its own "Read it before…" scope. `library-guide.spec.ts` asserts that every
generator is a key of `packages/nx/generators.json` and every record id is a
file under `packages/nx/adr`.

**The start marker carries `layer=<id>`.** The section is
`stampedSection(body, version, \`layer=${layer.id}\`)`: the same
`<!-- tactical-ddd:guide:start v<version> sha256:<12 hex> … -->`/`<!-- tactical-ddd:guide:end -->`lines as the root guide, which carries`prefix=<prefix>`in the same position. The layer id and the domain tag of the
library are all a re-run needs to render the same body. The markers,`digest`and`stampedSection`live in`guide-stamp.ts` and are shared by both guides.

**A section holds at most 25 lines between its markers.** The template states
only what is particular to the layer and points to the root guide
(`guidePath`) for workspace-wide rules. The spec renders every layer with a
long context name and asserts the cap.

## Rejected alternatives

- **A guide for every project, falling back to a generic text.** An
  application's rules are the composition root's (TD-0017, TD-0018), and a
  testing library or an unknown tag combination has no layer facts. A generic
  guide would repeat the root guide and grow every agent turn without saying
  anything new.
- **One rendered guide per library, written from its own path or name.** Two
  libraries of the same layer would then hold different text for the same
  rule. Identifying the layer by path also contradicts ADR-0015, where the tags
  decide.
- **Hand-written import rules in each template.** They would copy
  `BASELINE_DEP_CONSTRAINTS` and drift from the lint rule the next time a
  migration adds an entry (ADR-0012, ADR-0007).
- **Merging the matching entries into one allow-list.** The guide would then
  state a computed rule the ESLint config does not contain. When a reader
  compares it with `depConstraints`, it does not match, and an intersection
  computed wrong silently allows too much.
- **Reusing `prefix=` or adding no attribute.** A library guide has no prefix,
  and without the layer id a re-sync or `--check` would have to classify the
  library again from tags that may have changed since. The id in the marker
  shows which template produced the text.
- **Deriving the generators and records from `generators.json` and the record
  index at run time.** Neither file says which layer a generator writes into or
  which records matter most for a layer. That is a judgement, so it lives in
  one table that the spec checks against both files.
- **No length limit.** The guide is loaded on every turn inside the library.
  Without a cap it grows into a second root guide.

## Consequences for code

- A new library layer, or a new tag combination that `domain` or
  `shared-kernel` writes, adds a `LibraryLayerId`, a branch of
  `libraryLayer`, an entry of `LAYER_FACTS`, a template
  `library-guides/files/<id>/AGENTS.md` and a case in `library-guide.spec.ts`,
  all in the same diff.
- `libraryLayer` returns `null` for `type:app`, `type:testing`, untagged
  projects and combinations no generator writes. Code that writes or checks
  library guides skips every project for which it returns `null`.
- The import rules in a library guide come only from `allowedImports`. A
  template contains `<%- imports %>` and no hand-written tag list of what the
  layer may import.
- The per-domain boundary entry is built only by `domainDepConstraint` in
  `init/module-boundaries.ts`. `domain.ts` and `library-guide.ts` call it, and
  neither builds `{ sourceTag: \`domain:${…}\`, … }` inline.
- A library guide's start marker is built by `stampedSection` with
  `layer=<id>`. The root guide's is built with `prefix=<prefix>`. No other
  file assembles the `tactical-ddd:guide:start` line.
- `LAYER_FACTS` lists only generators present in `packages/nx/generators.json`
  and three to five record ids present in `packages/nx/adr`. Renaming a
  generator or a record updates it in the same diff.
- Every layer's section stays at or under 25 lines between the markers, as
  asserted by `library-guide.spec.ts`. A template that needs more points to
  the root guide or a record instead.
- `library-guide.ts` and `guide-stamp.ts` render into a scratch tree and never
  write to the `Tree` passed to a generator. `node:fs` appears only in
  `library-guide.spec.ts`.

## Signals you are violating it

- A file under `library-guides/files/` named after a library or a context
  (for example `files/orders-core/`), or a `LibraryLayerId` with no matching
  `files/<id>/AGENTS.md`.
- A `- as \`…\`:`line or an`only`/`never`tag list typed into a template
under`library-guides/files/\*\*`instead of`<%- imports %>`.
- `onlyDependOnLibsWithTags: [domainTag` or ``sourceTag: `domain:${`` in
  `domain.ts`, `library-guide.ts` or a migration, outside
  `domainDepConstraint`.
- A `tactical-ddd:guide:start` string built outside `guide-stamp.ts`, or a
  library guide's marker with `prefix=` or no `layer=`.
- A library guide written for a project tagged `type:app` or `type:testing`,
  or code that writes a guide without calling `libraryLayer` first.
- An `allowedImports` that dedupes, intersects or sorts the matching entries
  instead of keeping them in table order.
- A `LAYER_FACTS` entry with fewer than three or more than five records, or
  `it.skip` / a removed assertion in the `LAYER_FACTS` or 25-line cases of
  `library-guide.spec.ts`.
- `tree.write(` or `from 'fs'` in `library-guide.ts` or `guide-stamp.ts`.

## Related

- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — a library guide exists, is named like the root guide, sits between the same stamped markers and is re-synced and checked. This record says which libraries get one and what the section holds
- [TD-0006](../../packages/nx/adr/TD-0006-boundaries-enforced-by-tags.md), [TD-0018](../../packages/nx/adr/TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md), [TD-0021](../../packages/nx/adr/TD-0021-platform-boundaries-are-tag-rules.md), [TD-0024](../../packages/nx/adr/TD-0024-a-contexts-ports-live-in-its-ports-library.md) — the tag rules the import section renders
- [TD-0023](../../packages/nx/adr/TD-0023-a-files-role-is-in-its-name.md) — the guide is a file with a fixed role
- [ADR-0012](./0012-generators-edit-the-boundary-rule-through-the-eslint-ast.md) — `BASELINE_DEP_CONSTRAINTS` is the table `init` writes, and generators extend it only through the AST. The guide reads the same table
- [ADR-0015](./0015-element-generators-locate-a-contexts-libraries-by-their-tags.md) — generators identify a library by its tags, not its path. Layers are classified the same way
- [ADR-0007](./0007-domain-creates-the-ports-library-on-demand.md) — the `type:ports` entries a guide renders for `core`, `ports` and `infrastructure-<platform>`
