---
name: td-security-review
description: Security review for tactical-ddd — runs the td-security-reviewer agent on a saved diff. The pipeline triggers it automatically when the diff touches a package manifest or lock file, the generators and utilities that install into the user's workspace, migrations, the CI/release workflows, the publish/registry scripts or the HTTP resolver; run it by hand for anything else. Arguments - [target] [--out <file>] [--force].
argument-hint: '[target] [--out <file>] [--force]'
---

# /td-security-review

Arguments: `$ARGUMENTS`

1. **Resolve the target and save the diff** as `/td-review` steps 1–2 do.
2. **Check the trigger** against
   `.claude/skills/td-conventions/references/security-triggers.md`. If no
   file in `files.txt` matches and `--force` is absent, write a two-line
   report (`# Security review — <target>` / `Skipped: no trigger path
touched.` / `Verdict: PASS`) to the output path and stop.
3. **Launch** the `td-security-reviewer` agent (`subagent_type:
td-security-reviewer`) with the target expression, the `diff.patch` and
   `files.txt` paths, which trigger paths matched, and the output path
   (`--out <file>` or `<dir>/04-security-review.md`).
4. Answer with the summary table, the verdict and the report path only.

Rules: read-only; when a lock file is the only trigger, the agent's
supply-chain section is enough — say so in the header; never ask the user to
confirm the target.
