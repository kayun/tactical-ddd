---
name: tactical-ddd-place
description: Use when adding a file, class or library to a tactical-ddd workspace and you need to know where it goes — which library, which folder, which file name and which generator command. Covers use cases, ports, adapters, remote calls, interceptors, events, domain objects and new layers.
---

# Place a new piece in a tactical-ddd workspace

The rules live in the records (copied to `docs/adr/td/`) and in the workspace
guide (`AGENTS.md`, or `CLAUDE.md` when that is the guide in use). This recipe
only tells you where to look and which command to run. Do not restate a rule
from memory: open the record the step names.

## 1. Name what you are adding

Decide the role of the file and take its suffix from the table in
**TD-0023** (Decision). The suffix fixes the role, and the table's "Lives in"
column names the folder. A file whose role has no row in that table is a sign
the piece is not yet understood: settle the role first.

## 2. Find its cell

- Look the piece up in the guide's **§7 "Where do I put …?"**.
- For a port or an adapter, also find its row in **TD-0025**, Consequences
  for code: core port and core adapter, platform port in `ports` with its
  adapter in `infrastructure-<platform>`, repository, config port, shared
  port, driving-port implementation, remote-call port.
- For a port a platform adapter implements, **TD-0024** says which library
  declares it.

## 3. Pick the command

Every option below exists in the generator's `schema.json`. Run each one with
`--dry-run` first and read the planned files against the cell you found.

| You are adding                                                 | Command                                                                                                                                                      |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A use case                                                     | `nx g @tactical-ddd/nx:use-case <name> --domain=<context>`                                                                                                   |
| A port whose adapter stays in `core` (TD-0025)                 | `nx g @tactical-ddd/nx:port <name> --domain=<context> --placement=core`                                                                                      |
| A port whose adapter imports a platform SDK (TD-0024, TD-0025) | `nx g @tactical-ddd/nx:port <name> --domain=<context> --placement=ports`                                                                                     |
| A context's config port (TD-0025)                              | `nx g @tactical-ddd/nx:port <name> --domain=<context> --placement=config`                                                                                    |
| The adapter of a core port                                     | `nx g @tactical-ddd/nx:adapter <name> --domain=<context> --port=<port> --platform=core`                                                                      |
| The adapter of a `ports` port                                  | `nx g @tactical-ddd/nx:adapter <name> --domain=<context> --port=<port> --platform=<node\|web\|native>`                                                       |
| A remote call, one endpoint (TD-0016)                          | `nx g @tactical-ddd/nx:resolver <name> --domain=<context>`                                                                                                   |
| An HTTP interceptor (TD-0027)                                  | `nx g @tactical-ddd/nx:interceptor <name>`, with `--domain=<context>` when it needs that context's state                                                     |
| A fact on the bus and its first subscriber (TD-0009, TD-0022)  | `nx g @tactical-ddd/nx:event <name> --domain=<publisher> --subscriber=<context>`                                                                             |
| A missing layer of an existing context                         | `nx g @tactical-ddd/nx:domain <context> --directory=libs/<context> --layers=<layer>` (add `--preset` for `ui`/`features`, `--platform` for `infrastructure`) |
| An entity, value object or aggregate                           | no generator: follow the `tactical-ddd-add-domain-object` skill                                                                                              |
| A new bounded context                                          | follow the `tactical-ddd-new-context` skill                                                                                                                  |

A library is never created by hand (guide §8, TD-0007). A piece with no
generator is written by hand in the folder from step 2, with the TD-0023
suffix.

## 4. Run and verify

1. The command from step 3 with `--dry-run`; compare the file list with the
   cell from step 2.
2. The same command without `--dry-run`.
3. `nx lint <project>` and `nx test <project>` for every project the run
   touched.
4. `nx g @tactical-ddd/nx:check`.

A lint or check message names a record id: open that record and move the
code; never weaken a tag and never add an `eslint-disable`.

## 5. When nothing fits

If no cell of the guide's §7 fits, follow the line that closes §7: the model
is off, so reconsider the boundary (TD-0019, TD-0003) instead of changing a
tag (TD-0006).
