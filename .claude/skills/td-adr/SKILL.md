---
name: td-adr
description: Draft an Architecture Decision Record for tactical-ddd in the repository template — a TD-NNNN record under packages/nx/adr for decisions about the architecture the library produces or the kernel, or a numbered record under docs/adr for decisions about this repository — and register it in the matching README and in the ADR map. Use when an architecture review reports a DECISION, or when the user asks to record a decision. Arguments - "<decision as a sentence>" [--from <review report>] [--status proposed|accepted] [--home td|repo].
argument-hint: '"<decision sentence>" [--from <report>] [--status proposed|accepted] [--home td|repo]'
---

# /td-adr

Arguments: `$ARGUMENTS`

Two sets of records exist, as `packages/nx/adr/README.md` §Scope prescribes:

- **`packages/nx/adr/TD-NNNN-<slug>.md`** — decisions about the architecture
  the generators scaffold, the kernel primitives, the framework bindings and
  the generated guide. They ship to users with the package.
- **`docs/adr/NNNN-<slug>.md`** (cited as `ADR-NNNN`, no prefix) — decisions
  about this repository: toolchain, build, CI, release, e2e, package layout.
  Created lazily: the first record also creates `docs/adr/README.md` with
  the same table columns and status vocabulary as the TD index.

The `td-planner` agent (mode `adr`) and this command follow the same
procedure.

## Procedure

1. **Read the conventions**: `packages/nx/adr/README.md` (index, status
   vocabulary, scope rule) and one recent record (e.g.
   `packages/nx/adr/TD-0016-*.md`) as the style reference: context before
   decision, consequences stated as checkable facts, alternatives really
   rejected, signals that are grep-able in a diff.
2. **Gather the input.** The title is the decision stated as a sentence. With
   `--from <report>`, read the `DECISION` findings there: they give the
   implicit decision, the files and the records it touches. Without a title,
   derive one from the first `DECISION` finding. If an existing record
   already covers the decision, do not draft — say which record.
3. **Choose the home.** `--home td|repo` if given; otherwise `td` when the
   decision changes what a generator produces, a kernel primitive, a binding
   or the generated guide, `repo` when it changes how this repository is
   built, tested, released or laid out. State the choice in the answer.
4. **Number and name.** `N` = highest existing number in that home + 1,
   zero-padded to 4. File: `packages/nx/adr/TD-NNNN-<kebab-case-slug>.md`
   or `docs/adr/NNNN-<kebab-case-slug>.md`.
5. **Write the record** with exactly this skeleton (Prettier style: `-` and
   one space):

```markdown
# TD-NNNN — <Decision sentence>

- **Status:** proposed | accepted
- **Date:** <today, YYYY-MM-DD>
- **Scope:** <what code and which questions this record governs>

## Context

<why the question came up: the code that forced it, what existed before,
which records it touches — cite them with relative links>

## Decision

**<Bold first sentence of each rule.>** <explanation, concrete file shapes,
names, type sketches>

## Rejected alternatives

- **<Alternative>.** <why not, in one or two sentences>

## Consequences for code

- <imperative, checkable statements: where a file goes, what a package may
  import, what a generator may write>

## Signals you are violating it

- <how a violation looks in a diff: a grep-able pattern, a file name, an
  import, a type>

## Related

- [TD-000X](./TD-000X-….md) — <relation>
```

Every section is filled; "Signals" has at least three concrete,
diff-visible patterns. Default status `proposed` (the user accepts it);
`--status accepted` writes `accepted`.

6. **Register it**: a row in the table of the home's `README.md` (ID link,
   Decision, "Read it before…" phrased like the existing rows); the matching
   path and/or concern rows in
   `.claude/skills/td-conventions/references/adr-map.md` plus its "Current
   records" line; a trigger path in `security-triggers.md` (and the
   `SECURITY_TRIGGERS` constants of both workflow scripts) when the decision
   adds attack surface. A TD record also ships through
   `agents-context-sync`: run `npx nx test @tactical-ddd/nx --testFile=packages/nx/src/generators/agents-context-sync/agents-context-sync.spec.ts`
   and report the result.
7. **Report** the file path and the rows you added. Do not commit.

## Rules

- Never renumber or delete a record; superseding means a new record whose
  Decision says what changed, and the old record's status becomes
  `superseded by TD-NNNN`.
- Never amend a record to say something else; an amendment that keeps the
  decision (as TD-0010 did) is noted in the Status line with its date.
- Write in the voice of the existing records: present tense, concrete, no
  marketing.
