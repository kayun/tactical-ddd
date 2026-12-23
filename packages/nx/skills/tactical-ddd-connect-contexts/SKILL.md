---
name: tactical-ddd-connect-contexts
description: Use when one tactical-ddd context must react to or read from another — a fact published on the event bus with the event generator, or the other context's facade injected through its contracts — and when two contexts end up depending on each other.
---

# Connect two contexts

The rules live in the records (copied to `docs/adr/td/`) and in the workspace
guide (`AGENTS.md`, or `CLAUDE.md` when that is the guide in use). This recipe
cites them by id; open the record a step names before deciding against it.

## 1. Fact or facade

Decide by **TD-0003**:

- The other context must _react_ to something that happened, and the
  publisher does not wait for it: a fact on the bus, step 2.
- The context needs data or a command result from the other one _now_: the
  other context's facade, step 3.

A context never imports another context's `core`, `ports` or
`infrastructure`; everything between contexts goes through `contracts`
(TD-0003, **TD-0001**).

## 2. A fact on the bus

Name the fact in the past tense and declare it with its subscriber
(**TD-0022**):

```bash
nx g @tactical-ddd/nx:event <fact> --domain=<publisher> --subscriber=<context> --handler=<what-it-does> --dry-run
nx g @tactical-ddd/nx:event <fact> --domain=<publisher> --subscriber=<context> --handler=<what-it-does>
```

`--handler` is optional. Then:

1. The run logs the line that joins the publisher's fact union to `AppEvent`.
   Add that line to the composition root by hand; the generator does not open
   it. If there is no composition root yet, create it with
   `nx g @tactical-ddd/nx:composition-root <app> --dry-run`, then without
   `--dry-run` (**TD-0018**).
2. Publish the fact from a use case of the publisher through the event bus
   token (TD-0022, **TD-0015**), never from the facade or a handler of
   another context.
3. A later subscriber of the same fact reruns the same command with the same
   `<fact>` and another `--subscriber`; the existing fact file is kept.

## 3. The other context's facade

No generator writes this; lint is the check.

1. In the consumer's `core`, inject `<Other>Facade.$` from
   `<prefix>/<other>-contracts` into a field typed by the role the consumer
   needs (**TD-0002**). Import nothing else of the other context.
2. Declare `<prefix>/<other>-contracts` as a dependency in the consumer
   library's `package.json`.
3. Fill the Consumers cell of the other context's row in
   `docs/context-map.md` (**TD-0019**).

## 4. When both contexts need each other

Two facades injecting each other fail only at run time, and the
application's `composition-root.spec.ts` catches it (TD-0003). Turn one
direction into a fact (step 2) and keep the other as a facade call.

## 5. Verify

1. `nx lint <project>` and `nx test <project>` for every touched project of
   both contexts (`<prefix>/<publisher>-contracts`,
   `<prefix>/<context>-core`, …) and of the application whose composition
   root changed.
2. `nx g @tactical-ddd/nx:check`.

A lint or check message names a record id: follow the
`tactical-ddd-fix-lint-finding` skill; never weaken a tag and never add an
`eslint-disable`.
