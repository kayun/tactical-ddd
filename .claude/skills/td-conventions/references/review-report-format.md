# Review report format

Every `td-*` reviewer writes its findings in this shape so that `/td-feature`
can merge reports, filter by severity and hand them to `td-implementer`.

## File layout

```markdown
# <Reviewer name> — <target>

Scope: <what was reviewed: working tree | branch X vs main | commit | path>
Records checked: <TD/ADR ids and CLAUDE.md sections, or "n/a">

## Findings

### [BLOCKER] <short title>

- Where: `packages/nx/src/generators/domain/domain.ts:142`
- Rule: TD-0001 | ADR-0001 | CLAUDE §2 | convention:<name> | security:<class> | bug | tests
- Signal: "<the sentence from "Signals you are violating it", or the rule, quoted>"
- Why: <one sentence on the consequence>
- Fix: <concrete action, with a code sketch when it is not obvious>

### [MAJOR] …

### [MINOR] …

### [DECISION] …

## Summary

| Severity | Count |
| -------- | ----- |
| BLOCKER  | n     |
| MAJOR    | n     |
| MINOR    | n     |
| DECISION | n     |

Verdict: PASS | FAIL
```

## Severity

| Level      | Meaning                                                                                                                                                                                    | Who must act                                          |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- |
| `BLOCKER`  | Contradicts an accepted record, crosses the dev-time/run-time or a package boundary, is a correctness bug, or a security vulnerability                                                     | fixed before the pipeline ends                        |
| `MAJOR`    | Breaks a `td-conventions` rule, misses a test on new logic, leaks a layer                                                                                                                  | fixed in the fix loop; may be left open with a reason |
| `MINOR`    | Naming, readability, small duplication                                                                                                                                                     | reported, not fixed automatically                     |
| `DECISION` | An architectural choice no record covers (new package, new kernel primitive, new generator option, new file written into the user's workspace, new external dependency, CI/release change) | `/td-adr` drafts a record; the user decides           |

`Verdict: FAIL` whenever at least one `BLOCKER` exists. `DECISION` alone does
not fail a review.

## Rules for writing findings

- At most 10 findings per report, BLOCKER and MAJOR first; surplus MINOR
  are dropped with a `+N minor omitted` line. No retelling of the code;
  `Fix` is 1–3 lines.
- The report goes to the output file; the agent's answer is only the
  summary table, the verdict and the file path.
- One finding per root cause; do not repeat the same violation per occurrence,
  list the occurrences under `Where`.
- Quote the record's signal verbatim; the reader should not need to open the
  record.
- Never report formatting, import order, or anything Prettier/ESLint fixes.
- Never report a rule the code does not break "in case": a finding needs a
  concrete line.
- A finding the reviewer could not verify (needs the network, a publish, an
  external workspace) is reported with `Why: unverified — …` and at most
  `MAJOR`.
- `Fix` is an action, not a question.

## Fix-loop response (written by `td-implementer`)

For each finding handed to it, the implementer appends one line:

```
- <title> → fixed (<file>) | rejected: <one-sentence reason> | deferred: <reason>
```

A `BLOCKER` may only be `rejected` when the reviewer's premise is factually
wrong (e.g. the record was superseded); the reason must cite the evidence.
