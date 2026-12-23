# ADR-0034 — The `init` generator asks for the skills directory, passes it to `agents-context-sync` and writes no skill when it is left empty

- **Status:** accepted
- **Date:** 2026-12-23
- **Scope:** the `skillsDirectory` option of the `init` generator: its `schema.json` property and `x-prompt`, its `schema.d.ts` mirror, the `agentsContextSyncGenerator` call in `packages/nx/src/generators/init/init.ts` that forwards it, the `init` Options row in `packages/nx/README.md`, and the `agent skills` block of `init.spec.ts`. What a skill is, which folders the generator owns and how they are stamped, re-synced and checked is [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md). How `agents-context-sync` validates, records and moves the directory is that generator's own code and is not restated here. This is a repository record: it describes what a generator of this repository does internally and is not shipped to scaffolded workspaces.

## Context

[TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) states
that skills are "the folders copied into the directory given as
`--skillsDirectory`", that only the `tactical-ddd-*` folders there belong to
the generator, and that they are stamped, re-synced and checked like the
guide and the record copies. It ties the option to `agents-context-sync` only.
That generator already validates the value (`normalizeSkillsDirectory`: blank
means omitted; an absolute path, the root or a path outside the workspace
throws before anything is written), records a non-blank value in `nx.json`
under `generators['@tactical-ddd/nx']['agents-context-sync'].skillsDirectory`
(`rememberChoices`, which keeps a recorded value on a run without the option),
removes its folders from a previously recorded directory when the directory
changes, and exposes the recorded value through `readRecordedChoices`. The
0.2.0 `sync-agents-context` migration passes `readRecordedChoices(tree)` to the
sync, so a recorded directory is kept current on every `nx migrate`.

Milestone A7 task t6 (plan `tmp/plans/agent-tooling.md`, `## A7 — Skills`:
"`init` prompts and stores the answer as the generator default in `nx.json`")
gave `init` the same option. `init` already calls
`agentsContextSyncGenerator(tree, { prefix })` for the guide and the records.
The architecture review of the task
(`tmp/td-milestone/A7/t6/04-arch-review.md`) reported a `DECISION`: no record
says that `init` takes the option, asks for it on every interactive run, or
lets the first scaffold write `tactical-ddd-*` folders and an `nx.json`
default into the user's workspace.

What constrains the choice:

- CLAUDE §3: an option has a camelCase `schema.json` property with an
  `x-prompt`, mirrored in `schema.d.ts`; a generator composes the generator
  that owns a concern instead of duplicating it.
- Nx asks every `x-prompt` property the caller did not pass, and applies the
  `nx.json` generator defaults only to a CLI invocation, never to a
  programmatic call such as `init`'s call of `agentsContextSyncGenerator`.
- Not every team uses an agent that reads a skills folder, and the folder
  differs between agents (`.claude/skills` and others). No single default fits.

## Decision

**`init` has an optional `skillsDirectory` string option with an `x-prompt`
and no `default`.** It is not in `required`. The prompt names an example
(`.claude/skills`) and says that an empty answer skips the skills. The
description says that the value is passed to `agents-context-sync`, which
records it in `nx.json`. `schema.d.ts` has `skillsDirectory?: string`.

**An omitted, empty or blank answer writes no skill and records nothing.**
`init` writes no `tactical-ddd-*` folder and adds no `skillsDirectory` entry
to `nx.json`. An interactive user who presses Enter gets the workspace `init`
produced before this option existed.

**`init` forwards the value to `agentsContextSyncGenerator` and does nothing
else with it.** The call is
`agentsContextSyncGenerator(tree, { prefix, skillsDirectory })`, the one call
`init` already makes for agent context. `init` copies no skill file, does not
validate the path and does not write the `nx.json` entry itself: the sync's
`normalizeSkillsDirectory`, `rememberChoices` and ownership rules apply
unchanged, and an unsafe path makes `init` reject with the sync's error.
`setGeneratorDefaults` in `init` does not write the key.

**A later `init` without the option falls back to the recorded directory.**
Because Nx injects no `nx.json` default into a programmatic call, `init`
passes `options.skillsDirectory?.trim() || readRecordedChoices(tree).skillsDirectory`,
the same fallback the migration uses. A re-run of `init` after an upgrade
therefore rewrites the skills together with the records and guides, and does
not leave them stale for `--check` to report.

## Rejected alternatives

- **A default of `.claude/skills`.** Every workspace, including one whose
  agents read no skills or read them elsewhere, would get the folders and an
  `nx.json` entry, and the prompt would have no answer that means "none".
- **No option on `init`; users run `agents-context-sync --skillsDirectory`
  afterwards.** The plan asks `init` to prompt for it, and a team that wants
  skills would need a second command right after scaffolding.
- **`init` copying the skills or writing the `nx.json` default itself.**
  Two owners of the copy, the stamps, the ownership rule and the recorded
  value would drift apart. TD-0007's re-sync path and CLAUDE §3 composition
  both point at the one generator that owns agent context.
- **Forwarding only the explicit option.** A re-run of `init` without it
  would refresh records and guides but leave the skills at the old stamp, and
  `--check` and the workspace check would report drift `init` caused.

## Consequences for code

- `init/schema.json` has `skillsDirectory` with `type: "string"`, an
  `x-prompt` that says an empty answer skips, no `default`, and it is not
  listed in `required`; `init/schema.d.ts` mirrors it as optional.
- `init.ts` reaches skills only through its existing
  `agentsContextSyncGenerator(` call. It passes the trimmed option or, when
  that is empty, `readRecordedChoices(tree).skillsDirectory`. It imports no
  skill helper and calls no `tree.write` under a skills path.
- `formatFiles(tree)` stays the last call of `initGenerator`.
- `init.spec.ts` keeps, on `createTreeWithEmptyWorkspace()`: no change under
  a `tactical-ddd-` path and no recorded value for `undefined`, `''` and a
  blank answer; every shipped skill stamped and the directory recorded for a
  given value; a second run is a no-op; a later run without the option keeps
  the recorded directory and restores a skill's stamp; a path outside the
  workspace rejects with the sync's message.
- The `init` Options table in `packages/nx/README.md` lists `skillsDirectory`
  as optional with no default and says that omitted or empty writes no skill.

## Signals you are violating it

- A `"default"` key under `skillsDirectory` in
  `packages/nx/src/generators/init/schema.json`, or `"skillsDirectory"` in its
  `required` array.
- `skillsDirectory: string` (not optional) in `init/schema.d.ts`.
- `syncSkills(`, `shippedSkills(`, `normalizeSkillsDirectory(`,
  `rememberChoices(` or a `tactical-ddd-` path literal in
  `packages/nx/src/generators/init/init.ts`.
- `skillsDirectory` written by `setGeneratorDefaults` or by an `updateNxJson(`
  in `init.ts`.
- The `agentsContextSyncGenerator(` call in `init.ts` passing
  `options.skillsDirectory` with no `readRecordedChoices(` fallback, or a
  literal default such as `?? '.claude/skills'`.
- An `init.spec.ts` case on an empty answer that expects a file under
  `.claude/skills` or a `skillsDirectory` entry in `nx.json`.

## Related

- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — what a skill is, which folders the generator owns, the stamp and the re-sync path. This record says how `init` reaches that sync
- [ADR-0005](./0005-domain-platform-prompt-offers-the-presets-platform.md) — another option whose "leave it to the generator" answer must be reachable from the prompt
- [ADR-0033](./0033-library-guides-are-written-only-under-a-root-guide-with-the-guide-markers.md) — the other agent file a workspace gets only when it opts in, with no option on the generators that create libraries
- [ADR-0012](./0012-generators-edit-the-boundary-rule-through-the-eslint-ast.md) — the other `init` step this option leaves unchanged
