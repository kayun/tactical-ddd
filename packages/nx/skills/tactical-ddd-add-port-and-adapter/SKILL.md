---
name: tactical-ddd-add-port-and-adapter
description: Use when a tactical-ddd context needs a port and its adapter — a storage, an SDK, a gateway, a device API or a config value — declared with the port generator in the library its TD-0025 row names and implemented with the adapter generator, then injected into a use case by its token.
---

# Add a port and its adapter

The rules live in the records (copied to `docs/adr/td/`) and in the workspace
guide (`AGENTS.md`, or `CLAUDE.md` when that is the guide in use). This recipe
cites them by id; open the record a step names before deciding against it.

## 1. Find the row

Open **TD-0025**, Consequences for code, and find the row of the port you
need. The row fixes the `--placement` of step 3 and whether step 4 runs:

| The adapter …                                       | `--placement` | Adapter step                                 |
| --------------------------------------------------- | ------------- | -------------------------------------------- |
| needs nothing outside the context's `core`          | `core`        | step 4 with `--platform=core`                |
| imports a platform SDK or API (**TD-0024**)         | `ports`       | step 4 with `--platform=<node\|web\|native>` |
| is a value the application configures               | `config`      | none: the application binds it (TD-0025)     |
| is business-agnostic and shared by several contexts | none          | written by hand, see below                   |

A shared port has no generator option: write it by hand in
`libs/shared/contracts`, as the TD-0025 shared-port row and the guide's §7
say. A port for a remote call is not this recipe: follow the
`tactical-ddd-add-remote-call` skill (**TD-0016**).

## 2. Make sure the platform library exists (`ports` row only)

The adapter generator fails when the context has no
`infrastructure-<platform>` library, and names the command that creates it.
Run that command first:

```bash
nx g @tactical-ddd/nx:domain <context> --directory=libs/<context> --layers=infrastructure --platform=<node|web|native> --prefix=<the context's prefix> --linter=<eslint|none> --dry-run
nx g @tactical-ddd/nx:domain <context> --directory=libs/<context> --layers=infrastructure --platform=<node|web|native> --prefix=<the context's prefix> --linter=<eslint|none>
```

The platform is the one the SDK runs on (**TD-0020**, **TD-0021**). Pass the
prefix the context's other libraries carry, or the new library's name does not
match them, and the linter they use; without both flags the generator prompts
for them, and a non-interactive run fails. Never create the library by hand
(guide §8, TD-0007).

## 3. Declare the port

```bash
nx g @tactical-ddd/nx:port <name> --domain=<context> --placement=<core|ports|config> --dry-run
nx g @tactical-ddd/nx:port <name> --domain=<context> --placement=<core|ports|config>
```

Read the planned file against the TD-0025 row before the real run.
`--placement=ports` and `--placement=config` create the context's `ports`
library when it is missing (**TD-0024**).

## 4. Write the adapter

```bash
nx g @tactical-ddd/nx:adapter <adapter-name> --domain=<context> --port=<name> --platform=<core|node|web|native> --dry-run
nx g @tactical-ddd/nx:adapter <adapter-name> --domain=<context> --port=<name> --platform=<core|node|web|native>
```

`--platform=core` is for a `core` port, a platform for a `ports` port; the
generator rejects the other pairings and names the row. If the generator logs
a line it could not write (a missing module, for example), apply that line by
hand.

## 5. Use the port from a use case

A use case in `core` injects the port by its `$` token and never imports the
adapter (**TD-0024**). For a new use case:

```bash
nx g @tactical-ddd/nx:use-case <use-case> --domain=<context> --dry-run
nx g @tactical-ddd/nx:use-case <use-case> --domain=<context>
```

Code in `core` that needs a Node built-in or a platform SDK is not allowed
in place: it moves behind a `ports` port into an
`infrastructure-<platform>` adapter (**TD-0021**, TD-0025).

## 6. Verify

1. `nx lint <project>` and `nx test <project>` for every project the runs
   touched: `<prefix>/<context>-core`, `<prefix>/<context>-ports` and
   `<prefix>/<context>-infrastructure-<platform>` when they were written.
2. `nx g @tactical-ddd/nx:check`.

A lint or check message names a record id: follow the
`tactical-ddd-fix-lint-finding` skill; never weaken a tag and never add an
`eslint-disable`.
