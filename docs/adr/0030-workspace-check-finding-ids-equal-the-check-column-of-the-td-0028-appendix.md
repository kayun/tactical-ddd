# ADR-0030 — The workspace check's finding ids equal the check column of the TD-0028 appendix, declared per finding module and proven by a spec that parses the appendix

- **Status:** accepted
- **Date:** 2026-12-23
- **Scope:** how this repository keeps the set of finding ids that `nx g @tactical-ddd/nx:check` reports in step with the signal inventory of TD-0028. This covers the `ids` list each finding module under `packages/nx/src/generators/check/findings/` exports and the `Finding<(typeof ids)[number]>` type it builds its findings with, the `REGISTERED` list in `findings/index.ts` and the `FINDINGS` and `FINDING_IDS` derived from it, the `describe('the TD-0028 check column')` block of `packages/nx/src/generators/check/check.spec.ts`, and the readers of the appendix's row shape (that spec, `packages/eslint-plugin/test/appendix.spec.ts`, `apps/docs/src/components/SignalInventory.astro`). Which signals the check reports, what a finding states and how a workspace skips one is [TD-0029](../../packages/nx/adr/TD-0029-the-workspace-check-reports-what-one-file-cannot-decide.md); which signal is a check clause is [TD-0028](../../packages/nx/adr/TD-0028-a-signal-one-file-decides-is-a-lint-rule.md). A repository record: it describes how this repository builds a generator it ships and is not shipped to scaffolded workspaces

## Context

[TD-0029](../../packages/nx/adr/TD-0029-the-workspace-check-reports-what-one-file-cannot-decide.md)
states that the check "reports exactly the signals TD-0028 assigns to it" and
that a finding's id is stable, because a team greps for it and lists it under
`skip` in `nx.json`. The assignment is the appendix of
[TD-0028](../../packages/nx/adr/TD-0028-a-signal-one-file-decides-is-a-lint-rule.md),
"Appendix — signal inventory": one `| TD-NNNN | # | … |` row per Signals
bullet, a Class cell with one class per clause joined by `+`, and a last cell
with one backticked name per clause that is not review. A `check` clause is
named by a bare kebab-case finding id that never equals a rule id ("How the
rows are read"). Neither record says how the code of the check is kept equal
to that column.

Milestone A5 built the check as one pure `(tree, context) => Finding[]`
function per group of findings under `packages/nx/src/generators/check/findings/`
(`tags-and-paths`, `eslint-config`, `manifests`, `module-specs`, `contexts`,
`composition-root`, `agents-context`). Task t7 closed the milestone: each
module now exports `ids`, the check-column ids it reports (38 in all);
`findings/index.ts` registers `{ find, ids }` pairs in `REGISTERED` and
derives `FINDINGS`, which `check.ts` runs, and `FINDING_IDS`; and
`check.spec.ts` reads the TD-0028 file from disk, parses the appendix and
compares the ids of its `check` clauses with `FINDING_IDS`. The architecture
review of the task (`tmp/td-milestone/A5/t7/04-arch-review.md`) reported it
as a `DECISION`: the appendix becomes the source of the check's id set, every
finding module must declare and register its ids, and a third parser of the
appendix rows appears.

The same equality already exists for the other class.
[ADR-0025](./0025-the-rule-table-lives-in-the-eslint-plugin-and-nx-imports-it.md)
makes `RULE_TABLE` the one text of the rule table, and
`packages/eslint-plugin/test/appendix.spec.ts` compares it with the `lint`
clauses of the same appendix. [ADR-0028](./0028-a-record-page-may-render-a-table-of-its-record-file-listed-as-a-docs-build-input.md)
lets `SignalInventory.astro` render the appendix on the TD-0028 page and
requires that a diff changing the table's columns or row shape changes the
component too. It does not know about the two specs.

What constrains the choice:

- TD-0029: a finding that reports more than its record states is a change to
  the record first; the id is what `skip` matches, so it must be the exact
  string of the appendix.
- [ADR-0013](./0013-lint-rules-ship-as-their-own-eslint-plugin-package.md) and
  ADR-0025: the plugin imports no `@tactical-ddd/*` package, and
  `packages/nx/src` imports from the plugin only
  `@tactical-ddd/eslint-plugin/rule-table`, only in `utils/lint-rules.ts`. No
  appendix parser can be shared between the plugin, `packages/nx` and
  `apps/docs` without a new package or a new entry point.
- The record file lives under `packages/nx/adr`, inside the project root of
  `@tactical-ddd/nx`, so the `default` named input (`{projectRoot}/**/*`)
  already reruns `nx test @tactical-ddd/nx` when the appendix changes.
- The non-spec files of `packages/nx/src/generators/check/` read the user's
  workspace through the `Tree` only and do not import `fs` (CLAUDE §2).

## Decision

**The check column of the TD-0028 appendix is the list of finding ids.** The
set of ids the check can report equals the set of names the appendix gives its
`check` clauses, no more and no fewer. A finding is added, renamed or removed
by changing its appendix row first (TD-0029), then the module, in the same
diff. Code never introduces an id the appendix does not name, and an appendix
id with no module fails the gate.

**Each finding module declares the ids it emits, and the compiler ties its
findings to them.** A module under `findings/` exports
`export const ids = ['<id>', …] as const;` with the appendix ids it reports.
Every id it emits is typed `(typeof ids)[number]`: either the finding is
built as `Finding<(typeof ids)[number]>` (the `Id` parameter of `Finding` in
`finding.ts`), or the helper that builds it takes `id: (typeof ids)[number]`
(as `tags-and-paths.ts` does). Emitting an id missing from `ids` then does not
compile. An id is declared in exactly one module.

**One registry lists the modules, and everything else derives from it.**
`REGISTERED` in `findings/index.ts` holds one `{ find, ids }` entry per module,
in run order. `FINDINGS` (what `check.ts` runs) and `FINDING_IDS` are mapped
from it. No other file under `packages/nx/src` holds a list of finding ids;
`FINDING_IDS` is internal to `packages/nx/src` and is not exported from the
package.

**A spec proves the equality by parsing the appendix.** The
`describe('the TD-0028 check column')` block of `check.spec.ts` reads
`packages/nx/adr/TD-0028-a-signal-one-file-decides-is-a-lint-rule.md` with
`node:fs` and finds the rows under `## Appendix — signal inventory` by
`^\| TD-\d{4} \|`. It takes the Class and name cells counted from the end and
pairs each non-review clause with its name, throwing when the counts differ.
It then asserts that:

- at least one `check` clause is read;
- every `check` name is bare kebab-case;
- the sorted unique `FINDING_IDS` equal the sorted unique `check` names;
- no id is declared twice;
- no id equals a `lint` name of the table;
- every id appears quoted (`'<id>'`) in a finding spec under `findings/`.

It reads the real `./findings` through `jest.requireActual`, because the file
mocks that module for its harness cases. `node:fs` stays in the spec. The
non-spec files of the check never read the record.

**The appendix row shape has three readers, and they change together.**
`packages/eslint-plugin/test/appendix.spec.ts` (lint clauses against
`RULE_TABLE`, ADR-0025), `apps/docs/src/components/SignalInventory.astro` (the
rendered table, ADR-0028) and `check.spec.ts` (check clauses against
`FINDING_IDS`) each parse the heading, the `| TD-NNNN |` rows, the `+`-joined
Class cell and the backticked last cell by the rules of "How the rows are
read". Each keeps its own parser, because the import rules of ADR-0013 and
ADR-0025 leave no place to share one. A diff that changes the heading, the
columns, the class names or the row shape updates all three in the same diff.

## Rejected alternatives

- **A hand-written list of the expected ids in the spec.** It is a second copy
  of the column that drifts from the record, and the spec would then compare
  two hand-kept lists instead of the code with its record.
- **One central `FINDING_IDS` literal in `findings/index.ts`.** The list would
  be written away from the code that emits each id, and no type could tie a
  module's `Finding` to the ids it owns. A module could then emit an id no
  list declares.
- **Reading the appendix at run time and reporting the ids found there.** The
  check reads the user's workspace through the `Tree`, and the record copy
  `agents-context-sync` writes may be missing or stale there. An id would also
  exist without code behind it.
- **One shared appendix parser.** In the plugin it would become a second entry
  point that `packages/nx` and `apps/docs` import, which is data shared without
  ADR-0025's single exception. In `packages/nx` the plugin could not import it
  (ADR-0013). In a new package it would be a package for about thirty lines of
  test code.
- **Exporting the finding ids from the plugin's `./rule-table` beside
  `RULE_TABLE`.** The plugin would own data about a generator of
  `packages/nx`, and `rule-table.ts` would stop being the table of the plugin's
  own rules.
- **A snapshot of `FINDING_IDS`.** A snapshot records what the code does, not
  what the record says, and an update with `-u` accepts any drift.

## Consequences for code

- A new, renamed or removed finding changes its row in the TD-0028 appendix and the `ids` of exactly one module under `packages/nx/src/generators/check/findings/` in the same diff, plus a case in that module's spec that quotes the id.
- Every finding module exports `ids` as an `as const` tuple, and the `id` of every finding it builds is typed `(typeof ids)[number]`, through `Finding<(typeof ids)[number]>` or the `id` parameter of the helper that builds it. An `id` is never a plain `string` at the point a finding is built.
- A new finding module is appended to `REGISTERED` in `findings/index.ts` as `{ find, ids }`. `check.ts` reads `FINDINGS` and nothing else from `findings/`.
- No file under `packages/nx/src` other than the modules' `ids` holds a finding-id literal list, and the package's public entry points do not export `FINDING_IDS`.
- `check.spec.ts` keeps the `describe('the TD-0028 check column')` block with the assertions this record lists. It reads the record by its path under `packages/nx/adr`, and the non-spec files of `packages/nx/src/generators/check/` import no `fs`.
- A diff that changes the appendix heading, its columns, the class names or how a row is read updates `packages/eslint-plugin/test/appendix.spec.ts`, `apps/docs/src/components/SignalInventory.astro` and `packages/nx/src/generators/check/check.spec.ts` together.

## Signals you are violating it

- A `findings/*.ts` module (not `*.spec.ts`) with no `export const ids =`, or an `ids` without `as const`, or an `id: string` parameter or `Finding<string>` where the module builds a finding, instead of `(typeof ids)[number]`.
- A finding module imported in `findings/index.ts` or `check.ts` that is not an entry of `REGISTERED`, or `REGISTERED` entries with no `ids`.
- A string array of finding ids (for example `'library-path'`, `'scope-and-type-tags'`) written in `check.spec.ts`, `findings/index.ts` or `check.ts` instead of read from the appendix or the modules.
- `id: '<kebab-id>'` in a finding module where the id is not in the check column of the TD-0028 appendix, or a new `check` clause in the appendix with no module change in the same diff.
- `it.skip`, `describe.skip` or a removed assertion in `describe('the TD-0028 check column')`, or `toMatchSnapshot` on `FINDING_IDS`.
- `from 'fs'`, `from 'node:fs'` or `readFileSync` in a non-spec file under `packages/nx/src/generators/check/`.
- A diff to the TD-0028 appendix heading, its column order or the `+` / backtick convention that leaves one of `appendix.spec.ts`, `SignalInventory.astro` or `check.spec.ts` untouched.

## Related

- [TD-0029](../../packages/nx/adr/TD-0029-the-workspace-check-reports-what-one-file-cannot-decide.md) — what the check reports and the stable id a `skip` entry matches; this record says how the code keeps that id set equal to the record
- [TD-0028](../../packages/nx/adr/TD-0028-a-signal-one-file-decides-is-a-lint-rule.md) — the appendix and its "How the rows are read", the table all three readers parse
- [ADR-0025](./0025-the-rule-table-lives-in-the-eslint-plugin-and-nx-imports-it.md) — the same equality for the lint clauses (`RULE_TABLE`), and the import rule that keeps the parsers apart
- [ADR-0028](./0028-a-record-page-may-render-a-table-of-its-record-file-listed-as-a-docs-build-input.md) — the docs component that renders the appendix; a change of the row shape updates it with the two specs
- [ADR-0013](./0013-lint-rules-ship-as-their-own-eslint-plugin-package.md) — the plugin imports no `@tactical-ddd/*` package, so no parser is shared through it
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — the check is dev-time code of `packages/nx` and reads the workspace only through the `Tree`
