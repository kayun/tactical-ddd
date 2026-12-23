# ADR-0033 — Library guides are written only when the root guide carries the `tactical-ddd:guide` markers

- **Status:** accepted
- **Date:** 2026-12-23
- **Scope:** when a workspace gets library guides at all. This covers the marker test at the top of `syncLibraryGuides`, the exported `writeLibraryGuides(tree, projects?)` in `packages/nx/src/generators/agents-context-sync/agents-context-sync.ts`, and every step that writes, re-syncs, checks or migrates a library guide: the `agents-context-sync` run, the `domain` and `shared-kernel` generators that call `writeLibraryGuides`, the library-guide lines of `agentsContextDrift` (`--check` and the `agents-context-drift` finding of the workspace check), and the 0.6.0 `sync-agents-context` migration. That a library guide exists and carries the same stamped markers and re-sync path as the root guide is [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md). Which libraries get one and what its section holds is [ADR-0031](./0031-library-guide-is-rendered-per-layer-from-tags-and-the-boundary-table.md). Its file name is [ADR-0032](./0032-a-custom-guide-name-gives-library-guides-named-agents-md.md). This is a repository record: it describes what generators this repository ships do internally and is not shipped to scaffolded workspaces.

## Context

[TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) states
that "the same holds for a library guide": it is stamped, re-synced by
`nx g @tactical-ddd/nx:agents-context-sync` and checked by `--check`, and its
generated section sits between the same `tactical-ddd:guide` markers as the
root guide. [ADR-0031](./0031-library-guide-is-rendered-per-layer-from-tags-and-the-boundary-table.md)
says which tagged libraries get a guide and what it holds. Neither record says
whether a workspace gets library guides at all.

Milestone A6 task t2 made `syncLibraryGuides` write them and exported
`writeLibraryGuides(tree, projects?)` for t3, where `domain` and
`shared-kernel` call it for the libraries they create. Both return `[]` unless
the root guide holds the markers. The root guide is the one `resolveGuide`
returns: the `guide` option, else the `guide` recorded in `nx.json`, else
`AGENTS.md`, else `CLAUDE.md`. The architecture review of the task
(`tmp/td-milestone/A6/t2/04-arch-review.md`) reported this condition as a
`DECISION`. It decides which new files the library-creating generators write
into a user's workspace. A workspace that never ran `agents-context-sync`, or
whose own guide has no generated section, gets no library guide from `domain`.

What constrains the choice:

- TD-0007: a file a generator emits for agents has a re-sync path, and text
  outside the markers is the team's. A team-written `CLAUDE.md` without the
  markers gets only the pointer block from `agents-context-sync`. The generator
  never inserts the generated section into it. A guide an earlier release
  wrote and the team then edited is left alone with a hint.
- The library section links to the root guide (`guidePath`) and uses its
  terms: the layers, the tags, the records under `docs/adr/td/`. Those terms
  are stated only in the root guide's generated section.
- The `sync-agents-context` migration already skips a workspace with no agent
  context. `createTreeWithEmptyWorkspace()`, the base of every generator spec,
  has none.

## Decision

**A library guide is written only when the root guide holds the generated
section, i.e. both `tactical-ddd:guide` markers.** `syncLibraryGuides` tests
`findGuideSection(tree.read(guide))` once, before it walks any project, and
returns `[]` when the section is not there. No other function makes this
decision. Every path that writes a library guide goes through
`syncLibraryGuides`.

**`writeLibraryGuides(tree, projects?)` is the one entry for other
generators, and it never creates agent context.** It resolves the root guide
through `resolveGuide(tree, readRecordedChoices(tree))` and returns `[]` when
there is none or when it has no markers. In that case it writes nothing at all:
no root guide, no `docs/adr/td/` copies, no pointer block, no `nx.json` entry.
It logs no warning or error, and it does not call `formatFiles`. `domain` and
`shared-kernel` call it with the names of the projects they created and never
call `agentsContextSyncGenerator`, `ensureGuide` or `syncLibraryGuides`.

**Checking and migrating follow the same condition.** `agentsContextDrift`
reports a missing, stale or edited library guide only when the root guide holds
the markers. Without them, no library-guide line is drift. The migration
writes library guides only through `agentsContextSyncGenerator` and so under
the same test.

**Losing the markers stops the sync and deletes nothing.** When the markers
leave the root guide, existing library guides are no longer rewritten or
reported. No generator deletes them for that reason. Running
`agents-context-sync` in a workspace without a guide writes `AGENTS.md` with
the markers. That run, or a guide that already has them, is how a workspace
opts in.

## Rejected alternatives

- **Writing library guides in every workspace whose libraries have tags.**
  Every `domain` run would put a stamped file at each library root of a
  workspace that never asked for agent context. Its link would point to a root
  guide that does not exist, and the drift lines of t4 would fail `--check` for
  a sync the team never ran.
- **Taking any existing `AGENTS.md`/`CLAUDE.md` as the condition, as the
  migration's skip test does.** A guide the team wrote itself does not state
  the layers and tags the library section relies on. The generator would then
  write generated rules beside a file it may never write into.
- **Taking `docs/adr/td/` or a `guide` recorded in `nx.json` as the
  condition.** Both can exist while the root guide has no generated section,
  for example an edited legacy guide left with the hint. The library section
  extends the root section, so the root section is what is tested.
- **Letting `writeLibraryGuides` run the full sync when agent context is
  missing.** `domain` and `shared-kernel` would then write a root guide, the
  record copies, the pointer and the context map into a workspace that did not
  ask for them. No record lets those generators write those files.
- **An option (`--libraryGuides`) on `domain`, `shared-kernel` or
  `agents-context-sync`.** It would have to be recorded in `nx.json` and re-read
  by `--check`, the check finding and the migration. The markers already record
  the choice, in the file the library guides link to.

## Consequences for code

- `syncLibraryGuides` starts with the `findGuideSection` test on the root guide
  and returns `[]` before reading `getProjects(tree)` when it fails. No other
  file under `packages/nx/src` repeats the marker test to decide whether to
  write a library guide.
- `writeLibraryGuides` returns `[]` and leaves the tree unchanged when
  `resolveGuide` gives `null` or the guide has no markers. It writes no file
  other than library guides and does not call `formatFiles`.
- `domain.ts` and `shared-kernel.ts` reach library guides only through
  `writeLibraryGuides`, and call it before their own `formatFiles`.
- `agentsContextDrift` emits library-guide problem lines only when the root
  guide holds the markers. The check's `scaffoldedTree()` baseline and a
  default `createTreeWithEmptyWorkspace()` tree report none.
- No code deletes or rewrites a library guide because the root guide lost its
  markers.
- `agents-context-sync.spec.ts` keeps "writes no library guide without agent
  context" and "writes nothing from the helper when the workspace has no root
  guide". `domain.spec.ts` and `shared-kernel.spec.ts` each assert that no
  library guide is written on a tree without agent context.

## Signals you are violating it

- `tree.exists('AGENTS.md')`, `tree.exists('CLAUDE.md')` or
  `tree.exists(guide)` used alone as the condition for writing a library
  guide, with no `findGuideSection(`.
- `agentsContextSyncGenerator(`, `ensureGuide(` or `syncLibraryGuides(` called
  from `domain.ts`, `shared-kernel.ts` or another element generator.
- The `if (!findGuideSection(` guard removed from `syncLibraryGuides`, or a
  second `indexOf(GUIDE_START)` or `'tactical-ddd:guide:start'` test outside
  `agents-context-sync.ts` and `guide-stamp.ts`.
- A spec on a plain `createTreeWithEmptyWorkspace()` tree that expects
  `libs/**/AGENTS.md` or `libs/**/CLAUDE.md` after `domain` or
  `shared-kernel`, without first writing a root guide with the markers.
- A `libraryGuides` or `withGuides` property in a `schema.json` or
  `schema.d.ts`.
- `logger.warn` or `logger.error` in the no-agent-context branch of
  `writeLibraryGuides`, or a `tree.delete(` of a library guide guarded by a
  missing marker.

## Related

- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — a library guide exists, is stamped, re-synced and checked like the root guide. This record says when a workspace gets library guides at all
- [ADR-0031](./0031-library-guide-is-rendered-per-layer-from-tags-and-the-boundary-table.md) — which libraries get a guide and what its section holds, once this record's condition holds
- [ADR-0032](./0032-a-custom-guide-name-gives-library-guides-named-agents-md.md) — the file name of a library guide. Both records resolve the root guide through `resolveGuide` and the recorded choice in `nx.json`
- [TD-0023](../../packages/nx/adr/TD-0023-a-files-role-is-in-its-name.md) — the guide file a library root may hold without a role suffix
