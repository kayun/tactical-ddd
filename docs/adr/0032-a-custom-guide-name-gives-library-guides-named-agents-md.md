# ADR-0032 — A custom `--guide` whose name is neither `AGENTS.md` nor `CLAUDE.md` gives library guides named `AGENTS.md`

- **Status:** accepted
- **Date:** 2026-12-23
- **Scope:** the file name `agents-context-sync` gives a library guide when the root guide is a custom `--guide` (`libraryGuideName`, `GUIDE_CANDIDATES` and `DEFAULT_GUIDE` in `packages/nx/src/generators/agents-context-sync/agents-context-sync.ts`, the `guide` description in its `schema.json` and `schema.d.ts`). It binds every step that writes, re-syncs, checks or migrates a library guide (`syncLibraryGuides`, the exported `writeLibraryGuides` that `domain` and `shared-kernel` call, `--check`, the `agents-context-drift` finding of the workspace check, the 0.6.0 migration), because they all have to look for the same file. That a library guide exists and is named like the root guide when that guide is `AGENTS.md` or `CLAUDE.md` is [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md). What the guide's generated section holds is [ADR-0031](./0031-library-guide-is-rendered-per-layer-from-tags-and-the-boundary-table.md). This is a repository record: it describes what a generator this repository ships does internally and is not shipped to scaffolded workspaces

## Context

[TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) states
that a library guide is "the file at a library's root named like the
workspace's guide (`AGENTS.md`, or `CLAUDE.md` when that is the guide in
use)". [TD-0023](../../packages/nx/adr/TD-0023-a-files-role-is-in-its-name.md)
admits a file without a role suffix at a library's root only as "the guide for
agents a generator writes there, named like the workspace's root guide
(`AGENTS.md` or `CLAUDE.md`)".

`agents-context-sync` also accepts `--guide <path>`, an existing file of any
name (for example `docs/GUIDE.md`), and records it in the generator defaults of
`nx.json` so later runs and `writeLibraryGuides` reuse it. Neither record says
what a library guide is called in that case. Milestone A6 task t2 made
`syncLibraryGuides` write library guides and had to pick a name. The
architecture review of that task (`tmp/td-milestone/A6/t2/04-arch-review.md`)
reported the choice as a `DECISION`. The A6 steps that follow (t3, where
`domain` and `shared-kernel` call `writeLibraryGuides`; t4, `--check` and the
workspace check; t5, the 0.6.0 migration) all depend on the same name.

## Decision

**A library guide is named after the root guide only when the root guide's
file name is `AGENTS.md` or `CLAUDE.md`, and `AGENTS.md` otherwise.**
`libraryGuideName(guide)` takes `posix.basename(guide)` and returns it when it
is one of `GUIDE_CANDIDATES` (`['AGENTS.md', 'CLAUDE.md']`), else
`DEFAULT_GUIDE` (`AGENTS.md`). Its return type is
`(typeof GUIDE_CANDIDATES)[number]`, so no other name can reach a library root.
With `--guide docs/GUIDE.md`, `libs/orders/core/AGENTS.md` is written and
points to `../../../docs/GUIDE.md`. No `libs/orders/core/GUIDE.md` is written.

**There is no option to choose the library guide's name.** The `guide` option
selects the root guide only. Its description in `schema.json` and the comment
in `schema.d.ts` state the rule: library guides take the guide's name when it
is `AGENTS.md` or `CLAUDE.md`, and `AGENTS.md` otherwise.

**Every reader and writer of library guides derives the name from the recorded
root guide through `libraryGuideName`.** The root guide is the one
`resolveGuide` returns from the option or from the recorded choice in
`nx.json`. A library guide of the other candidate name holds a stale section
and is cleaned by `removeStaleLibraryGuide`, as when a workspace moves from
`CLAUDE.md` to a custom guide.

## Rejected alternatives

- **Using the custom guide's own name at each library root (`GUIDE.md`,
  `ARCHITECTURE.md`).** TD-0023 admits only `AGENTS.md` or `CLAUDE.md` as a
  role-less file at a library root, and agent tools load those two names by
  convention, so a `GUIDE.md` beside the code would not be read. A custom name
  such as `README.md` would also collide with the README a generator writes at
  the library root.
- **A new `--libraryGuide` option.** It adds a choice that has to be recorded
  in `nx.json`, re-read by `writeLibraryGuides`, `--check` and the migration,
  and validated against TD-0023. A choice limited to the same two names gives
  nothing over following the root guide.
- **Writing no library guides when the root guide has a custom name.** The
  workspace holds agent context (the root guide has the `tactical-ddd:guide`
  markers), and its libraries would lose their per-layer rules for a naming
  reason alone.
- **Falling back to `CLAUDE.md`.** `AGENTS.md` is the name the generator writes
  by default when the workspace has no guide, and it is not tied to one agent
  tool.

## Consequences for code

- A library guide's file name comes only from `libraryGuideName`. No code in
  `packages/nx/src/generators/**`, `packages/nx/src/migrations/**` or the check
  findings builds it from `posix.basename(guide)` or hard-codes `'AGENTS.md'`
  for a library root.
- `GUIDE_CANDIDATES` stays `['AGENTS.md', 'CLAUDE.md']`. Adding a name changes
  TD-0007 and TD-0023 in the same diff.
- `schema.json` and `schema.d.ts` of `agents-context-sync` have no option that
  names a library guide. The `guide` description states the naming rule.
- `writeLibraryGuides`, `--check`, the `agents-context-drift` finding and the
  0.6.0 migration resolve the root guide from the recorded choice in `nx.json`
  and look for the library guide under the name `libraryGuideName` returns for
  it.
- `agents-context-sync.spec.ts` keeps the case "names the library guides
  AGENTS.md when a custom guide has another name". It asserts
  `<root>/AGENTS.md` pointing to the custom guide and no `<root>/GUIDE.md`.

## Signals you are violating it

- `joinPathFragments(project.root, basename(` or
  `joinPathFragments(project.root, posix.basename(` in a file that writes or
  checks library guides.
- A `libraryGuide`, `libraryGuideName` or `libraryGuideFile` property added to
  `agents-context-sync/schema.json` or `schema.d.ts`.
- A third entry in `GUIDE_CANDIDATES`, or `libraryGuideName` returning
  `string` instead of `(typeof GUIDE_CANDIDATES)[number]`.
- `'AGENTS.md'` typed as a library guide path in `reportDrift`, a check finding
  or a migration, which misses the `CLAUDE.md` library guides.
- A spec that expects `${root}/GUIDE.md` to exist, or `it.skip` / a removed
  `toBe(false)` assertion in the custom-guide case of
  `agents-context-sync.spec.ts`.

## Related

- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — a library guide exists and is named like the root guide when that guide is `AGENTS.md` or `CLAUDE.md`. This record covers a root guide with any other name
- [TD-0023](../../packages/nx/adr/TD-0023-a-files-role-is-in-its-name.md) — the two names a library root may hold a role-less guide under
- [ADR-0031](./0031-library-guide-is-rendered-per-layer-from-tags-and-the-boundary-table.md) — which libraries get a guide and what its section holds. That record leaves the file name to TD-0007 and to this record
