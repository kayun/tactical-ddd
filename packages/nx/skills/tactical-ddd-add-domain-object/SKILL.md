---
name: tactical-ddd-add-domain-object
description: Use when adding an entity, a value object, an aggregate, a domain error or a domain service to the core library of a tactical-ddd context. These are written by hand (no generator exists for them), named by their role and checked with nx lint, nx test and the workspace check.
---

# Add a domain object

The rules live in the records (copied to `docs/adr/td/`) and in the workspace
guide (`AGENTS.md`, or `CLAUDE.md` when that is the guide in use). This recipe
cites them by id; open the record a step names before deciding against it.

## 1. Choose the kind and the file name

| You are modelling                                   | Base class from `@tactical-ddd/core` | File name             |
| --------------------------------------------------- | ------------------------------------ | --------------------- |
| Something with an identity                          | `Entity`                             | `<x>.entity.ts`       |
| A value compared by its content                     | `ValueObject`                        | `<x>.value-object.ts` |
| The unit of change and its invariants (**TD-0013**) | `AggregateRoot`                      | `<x>.aggregate.ts`    |
| A broken rule                                       | `DomainError`                        | `<x>.error.ts`        |
| A rule over several domain objects                  | none                                 | `<x>.service.ts`      |

The suffixes and the folder each one lives in come from the table in
**TD-0023**; the one primitive per concept is **TD-0011**. A concept another
context must see is not a domain object: it is a type in `contracts`
(**TD-0001**, **TD-0003**).

## 2. Write it by hand

No generator writes domain objects, so there is no `--dry-run` for this step.
Create the file in `libs/<context>/core/src/lib/domain/`, in the subfolder
TD-0023 names for its suffix. `domain/` imports neither `application/` nor
`infrastructure/` (**TD-0004**). Add a spec beside it, named after the file it
tests (TD-0023).

If the context or its `core` library does not exist yet, do not create it by
hand: follow the `tactical-ddd-new-context` skill first.

## 3. Use it from a use case

When a use case must work with the object, generate the use case:

```bash
nx g @tactical-ddd/nx:use-case <name> --domain=<context> --dry-run
nx g @tactical-ddd/nx:use-case <name> --domain=<context>
```

A repository or another port it needs is placed with the
`tactical-ddd-place` skill (**TD-0012**, **TD-0025**).

## 4. Verify

1. `nx lint <prefix>/<context>-core` — it reports an import from
   `application/` or `infrastructure/` inside `domain/` (TD-0004).
2. `nx test <prefix>/<context>-core`.
3. `nx g @tactical-ddd/nx:check`.

A lint or check message names a record id: open that record and move the
code; never weaken a tag and never add an `eslint-disable`.
