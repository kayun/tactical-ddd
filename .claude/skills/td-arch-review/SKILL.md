---
name: td-arch-review
description: Architecture review for tactical-ddd — runs the td-architect-reviewer agent on a saved diff to check it against the TD records (packages/nx/adr/TD-*), the repository records (docs/adr), the dev-time/run-time and package boundaries, and surfaces undocumented decisions. Arguments - [target] [--out <file>].
argument-hint: '[target] [--out <file>]'
---

# /td-arch-review

Arguments: `$ARGUMENTS`

1. **Resolve the target and save the diff** exactly as `/td-review` steps 1–2
   do (`tmp/td-review/diff.patch`, `files.txt`, or the in-progress pipeline's
   directory).
2. **Pre-select the records** from
   `.claude/skills/td-conventions/references/adr-map.md` using `files.txt`,
   so the agent starts with a concrete reading list.
3. **Launch** the `td-architect-reviewer` agent (`subagent_type:
td-architect-reviewer`) with the target expression, the `diff.patch` and
   `files.txt` paths, the pre-selected record ids, the gate report path if
   one exists, and the output path (`--out <file>` or
   `<dir>/04-arch-review.md`).
4. If the report contains `DECISION` findings, append:

```markdown
## Next step

Undocumented decisions found. Draft records with:
/td-adr "<proposed title>" --from <this report path>
```

5. Answer with the summary table, the verdict and the report path only.

Rules: read-only; never ask the user to confirm the target; a `FAIL` is final.
