---
name: tactical-ddd-new-context
description: Use when a tactical-ddd workspace needs a new bounded context — a new libs/<context> with its contracts, core and optional ports, infrastructure, features or ui libraries — created with the domain generator, entered in docs/context-map.md and published through its contracts.
---

# Add a bounded context

The rules live in the records (copied to `docs/adr/td/`) and in the workspace
guide (`AGENTS.md`, or `CLAUDE.md` when that is the guide in use). This recipe
cites them by id; open the record a step names before deciding against it.

## 1. Name the context

Pick one kebab-case name. It becomes the folder `libs/<context>`, the
`domain:<context>` tag and the library names (**TD-0019**, **TD-0006**). Check
`docs/context-map.md` first: if an existing context is already responsible for
this language, the piece belongs there (use the `tactical-ddd-place` skill).

## 2. Choose the layers

- `contracts,core` is the default and the minimum: the facade interface and
  what the context publishes in `contracts` (**TD-0001**, **TD-0002**), the
  model and use cases in `core` (**TD-0004**).
- `features` and `ui` need a framework: pass `--preset=<react|react-native|vue|lit>`.
- `infrastructure` needs a platform: `--platform=<node|web|native>`, or the
  preset's (**TD-0020**). The run creates the context's `ports` library when
  it is missing (**TD-0024**), so `ports` is only listed on its own when no
  platform adapter exists yet.

## 3. Dry run, then run

```bash
nx g @tactical-ddd/nx:domain <context> --directory=libs/<context> --layers=contracts,core --dry-run
```

Add the layers and options from step 2 to the same command, for example
`--layers=contracts,core,features --preset=react` or
`--layers=contracts,core,infrastructure --platform=web`. The generator prompts
for `--prefix`, `--linter` and `--unitTestRunner` when they are not given; pass
the values the other contexts use. Read the planned files, then run the same
command without `--dry-run`.

## 4. Add the context-map row by hand

Add one row for `<context>` to `docs/context-map.md`: Context, Responsible
for, Libraries, Consumers (**TD-0019**). No generator writes or edits a row,
and the workspace check reports a `domain:<context>` tag without one.

## 5. Publish through contracts

Everything another context or an application uses goes into this context's
`contracts`: the facade for data and commands, an event for a notification
(**TD-0003**, **TD-0009**). To publish a fact with its first subscriber, run
`nx g @tactical-ddd/nx:event <fact> --domain=<context> --subscriber=<other> --dry-run`,
then without `--dry-run`. If the application has no composition root yet,
create it with `nx g @tactical-ddd/nx:composition-root <app> --preset=<preset> --dry-run`,
then without `--dry-run` (**TD-0018**, **TD-0022**). Fill the Consumers cell of
the map row in the change where an application starts importing the context.

## 6. Verify

1. `nx lint <project>` and `nx test <project>` for every library the run
   created (`<prefix>/<context>-contracts`, `<prefix>/<context>-core`, …).
2. `nx g @tactical-ddd/nx:check`.

A lint or check message names a record id: open that record and move the
code; never weaken a tag and never add an `eslint-disable`.
