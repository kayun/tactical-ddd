---
name: tactical-ddd-fix-lint-finding
description: Use when nx lint reports a @tactical-ddd/* rule, @nx/enforce-module-boundaries fails, or nx g @tactical-ddd/nx:check reports a finding in a tactical-ddd workspace. The message carries a record id; the fix is to open that record and move or rewrite the code, never to weaken a tag, a depConstraint or a rule.
---

# Fix a lint or check finding

The rules live in the records (copied to `docs/adr/td/`) and in the workspace
guide (`AGENTS.md`, or `CLAUDE.md` when that is the guide in use). This recipe
cites them by id; open the record a step names before deciding against it.

## 1. Read the message

A `@tactical-ddd/<rule>` message has the shape **TD-0028** fixes:
`<record id>: <what is wrong> — <where the code goes>`. Note the one record
id before the colon and the destination after the dash.

## 2. Open the record

Open `docs/adr/td/<record id>-*.md` and read **Consequences for code**: it
says where the code belongs. The record's **Signals you are violating it**
lists what the rule detects. To see which Signals bullets and which layers a
rule covers, read the rule's row in `RULE_TABLE`, exported by
`@tactical-ddd/eslint-plugin/rule-table` (in
`node_modules/@tactical-ddd/eslint-plugin/`); do not guess from the rule
name.

## 3. Move or rewrite the code

Move the code to the destination the message and the record name. When the
destination needs a new file, port, adapter, resolver, fact or layer, use the
generator for it with `--dry-run` first, then the run; the
`tactical-ddd-place` skill names the command. When the destination needs a
contract between two contexts, follow the `tactical-ddd-connect-contexts`
skill.

## 4. Reports without a `TD-` id

- `@nx/enforce-module-boundaries`: the tags encode **TD-0006**; read it, then
  **TD-0003**. Fix it by moving the code or by publishing what is needed
  through `contracts`.
- A `nx g @tactical-ddd/nx:check` finding: run the `fix` command it names, or
  move the code (**TD-0029**).

## 5. Never

- an inline `eslint-disable` (TD-0028);
- removing or editing a tag, a `depConstraints` row or a library's
  `eslint.config.*` block (TD-0006, TD-0029);
- setting a `@tactical-ddd/*` rule to `'off'` or adding a check `skip`.

Departing from a rule or a check is the team's decision, with a line in the
workspace's `docs/adr/` (TD-0028, TD-0029). If moving the code is not
possible, stop and report the finding, the record and why; do not take that
decision.

## 6. Verify

1. `nx lint <project>` and `nx test <project>` for every project you
   touched, including the one that reported.
2. `nx g @tactical-ddd/nx:check`.
