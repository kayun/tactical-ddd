---
name: td-feature
description: Autonomous task pipeline for tactical-ddd — runs the td-feature-pipeline workflow (plan → implement → gate → code/arch/security review → one fix round → report) with no user checkpoints; the main session only prepares the state directory and writes the final report. Arguments - "<task>" [--commit] [--security] [--resume <slug>].
argument-hint: '"<task>" [--commit] [--security] [--resume <slug>]'
disable-model-invocation: true
---

# /td-feature — one task, start to report

Arguments: `$ARGUMENTS`

You are the thin wrapper around `.claude/workflows/td-feature-pipeline.js`. Do the
minimum here; everything that reads code or runs checks happens inside the
workflow's agents. Never call AskUserQuestion, never enter plan mode, never
push. Commit only with `--commit`.

## Phase 0 — init (main session, shell only)

1. Parse the arguments: the quoted task text, `--commit`, `--security`
   (force the security review), `--resume <slug>`.
2. `slug` = today's date + kebab-case of the task's first six words
   (`2026-11-05-add-preset-option-to-domain-generator`), or the `--resume`
   value. `dir` = `tmp/td-pipeline/<slug>` (`tmp/` is git-ignored).
3. If `<dir>/state.json` exists with `status: in_progress`, read
   `current_phase` → `resumeFrom` (`plan|implement|gate|review`) and reuse
   `baseline`/`baseTree` from it. Otherwise:

```bash
mkdir -p tmp/td-pipeline/<slug>
git rev-parse HEAD                                   # baseline
git add -A && git write-tree                         # baseTree
graphify query "<task>" --budget 1500 > tmp/td-pipeline/<slug>/00-context.md
```

and write `state.json`:

```json
{
  "task": "<task>",
  "slug": "<slug>",
  "status": "in_progress",
  "current_phase": "plan",
  "baseline": "<sha>",
  "baseTree": "<tree>",
  "flags": { "commit": false, "security": false }
}
```

If the tree was already dirty, note `"dirty_baseline": true` — the pipeline
reviews everything uncommitted, including those changes.

## Phase 1 — run the workflow

One call:

- **Claude Code (`Workflow` tool):** `scriptPath: ".claude/workflows/td-feature-pipeline.js"` (the absolute path is safest) and `args: { slug, dir, task, baseline, baseTree, securityForce, resumeFrom }`.
- **Antigravity (`run_workflow` tool):** `ScriptPath: "<abs>/tactical-ddd/.claude/workflows/td-feature-pipeline.py"` and `Args: { slug, dir, task, baseline, baseTree, securityForce, resumeFrom }`.

It runs in the background; wait for its completion notification. Do not
poll, do not read the pipeline files while it runs.

If the workflow tool is unavailable, stop and say so; do not emulate the
pipeline by hand (the agents assume the script's contract).

## Phase 2 — finish (main session)

From the workflow result:

1. Write `result.report` to `<dir>/06-report.md`.
2. Update `state.json`: `status` = `result.status`, `treeAfter`,
   `openBlockers`, `openMajors`, `files`.
3. With `--commit` and status `done` or `done-with-open-items`: one commit
   per line of "Proposed commits" — `git add` exactly the listed files
   (`git add -A` is acceptable when the list is the whole change), subject
   from the report (refine the type/scope if obviously wrong: records under
   `packages/nx/adr` are `docs(nx)`), body of one or two sentences on what
   and why. No trailers, no mention of an AI or a tool. Never push.
4. Answer with the report content and the directory path. If the status is
   `failed`, say which phase failed and how to resume
   (`/td-feature --resume <slug>`); if `blocked`, name the record.
