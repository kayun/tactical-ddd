---
name: td-milestone
description: Autonomous milestone pipeline for tactical-ddd — decomposes a milestone of a plan file into tasks, runs the td-feature-pipeline workflow for each in order, verifies the milestone end to end, and commits once per task at the end. Resumable across sessions. Arguments - <milestone> [--plan <path>] [--dry-run] [--no-commit] [--from <taskId>].
argument-hint: '<milestone> [--plan <path>] [--dry-run] [--no-commit] [--from <taskId>]'
disable-model-invocation: true
---

# /td-milestone — a whole milestone, task by task

Arguments: `$ARGUMENTS`

Thin wrapper around `.claude/workflows/td-milestone-pipeline.js`, which nests
`td-feature` per task. No user checkpoints, no questions, no push.
**Commits happen by default** when the milestone finishes (the user's
policy: commit after each milestone); `--no-commit` leaves the tree dirty.

## Phase 0 — init

1. Parse: the milestone id (any token the plan uses: `M1`, `angular-binding`,
   …), `--plan <path>`, `--dry-run` (decompose only), `--no-commit`,
   `--from <taskId>` (start at that task, keep earlier results).
2. `dir` = `tmp/td-milestone/<M>`. `planPath` resolution, in order:
   `--plan`; `planPath` saved in `<dir>/state.json`; the single file matching
   `tmp/plans/*.md` when exactly one exists. Otherwise stop and say that a
   plan is required (`/td-milestone <M> --plan <path>`). Check the milestone
   exists in the plan (`grep -n -i '<M>' <planPath>`); if not, stop and say
   so.
3. State: if `<dir>/state.json` exists, read `tasks` (from `tasks.json`),
   `results`, `nextIndex`, `treeAfter`; `--from` overrides `nextIndex` with
   the index of that task id. Otherwise:

```bash
mkdir -p tmp/td-milestone/<M>
git rev-parse HEAD                                   # baseline
git add -A && git write-tree                         # baseTree
```

and write `state.json` `{ "milestone", "planPath", "status": "in_progress",
"baseline", "baseTree", "nextIndex": 0, "results": [] }`.

## Phase 1 — run the workflow

One call:

- **Claude Code (`Workflow` tool):** `scriptPath: ".claude/workflows/td-milestone-pipeline.js"` (the absolute path is safest) and `args: { milestone, dir, planPath, baseline, baseTree, tasks (or null), startIndex, previousResults, dryRun }`.
- **Antigravity (`run_workflow` tool):** `ScriptPath: "<abs>/tactical-ddd/.claude/workflows/td-milestone-pipeline.py"` and `Args: { milestone, dir, planPath, baseline, baseTree, tasks (or null), startIndex, previousResults, dryRun }`.

Wait for the completion notification; do not poll.

## Phase 2 — finish

1. `--dry-run` or status `planned`: print `tasks.md` and stop.
2. Write `result.report` to `<dir>/08-milestone-report.md`; update
   `state.json` with `status`, `results`, `nextIndex`, `treeAfter`.
3. Status `stopped` or `done-verify-failed`: no commits. Report the task it
   stopped at, the reason, and the resume command
   (`/td-milestone <M> --from <taskId>`).
4. Status `done` / `done-with-open-items` and not `--no-commit`: create the
   commits from `result.commitPlan`, in order, `git add` exactly each
   task's files (files no task claimed go into the last commit; stray
   `tmp/` never), subject as proposed (fix the type/scope when obviously
   wrong), short body. No trailers, no mention of an AI or a tool. Never
   push. ADR drafts get their own `docs(nx): …` (records under
   `packages/nx/adr`) or `docs(adr): …` (records under `docs/adr`) commit.
5. Answer with the milestone report, the manual checks the user still has
   to run (verbatim commands), and the directory path.
