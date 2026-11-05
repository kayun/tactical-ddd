---
name: td-gate
description: Deterministic quality gate for tactical-ddd — snapshots the working tree, runs Nx lint/test/build on the affected projects (e2e excluded), and writes a report separating failures introduced by the diff from pre-existing ones. Use before any review or whenever asked to "run the gate". Arguments - [--base <ref>] [--out <file>].
argument-hint: '[--base <ref>] [--out <file>]'
---

# /td-gate

Arguments: `$ARGUMENTS`

1. Decide the base: `--base <ref>` if given; else `HEAD` when the tree is
   dirty; else `main` when the branch is not `main`; else `HEAD~1`.
2. Output directory: `tmp/td-review/` (create it); report `--out <file>` or
   `tmp/td-review/03-gate.md`.
3. Launch the `td-gate` agent (Agent tool, `subagent_type: td-gate`) with:
   the pipeline directory `tmp/td-review`, the base (`baseTree`), and the
   report file name. It snapshots (`diff.patch`, `files.txt`), runs the gate
   and writes the report.
4. Answer with the agent's summary (verdict, counts, report path) only.

Rules: read-only on source; never `--fix`; never edit tags or configs to make
the gate pass. If `nx` cannot start, the report says `gate-unavailable`.
