---
name: td-review
description: Code review for tactical-ddd — runs the td-code-reviewer agent (correctness bugs, TypeScript/Nx conventions, tests) on a saved diff of the working tree, a branch, a commit or a path. Arguments - [target] [--out <file>].
argument-hint: '[target] [--out <file>]'
---

# /td-review

Arguments: `$ARGUMENTS`

1. **Resolve the target.** No argument → working tree against `HEAD`
   (uncommitted + untracked). A branch → `git diff --merge-base main <branch>`.
   A sha → that commit. A path → working-tree changes under it. Write down
   the exact expression.
2. **Save the diff once** into `tmp/td-review/` (create it):
   `git add -A` for the working tree case, then
   `git diff <expression> > tmp/td-review/diff.patch` and
   `git diff --name-only <expression> > tmp/td-review/files.txt`. If an
   in-progress pipeline already has `tmp/td-pipeline/<slug>/diff.patch` for
   the same target, use that directory instead.
3. **Launch** the `td-code-reviewer` agent (Agent tool,
   `subagent_type: td-code-reviewer`) with the target expression, the
   `diff.patch` path, the `files.txt` path, and the output path
   (`--out <file>` or `<dir>/04-code-review.md`).
4. Answer with the summary table, the verdict and the report path only.

Rules: read-only; never ask the user which target they meant — state the
resolution in the answer; a `Verdict: FAIL` is final for this command.
