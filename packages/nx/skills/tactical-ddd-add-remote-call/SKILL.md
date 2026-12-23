---
name: tactical-ddd-add-remote-call
description: Use when a tactical-ddd context must call an HTTP endpoint — one resolver per endpoint over the shared fetch transport, a failure the use case can tell apart, and an interceptor for headers or retries — created with the resolver and interceptor generators.
---

# Add a remote call

The rules live in the records (copied to `docs/adr/td/`) and in the workspace
guide (`AGENTS.md`, or `CLAUDE.md` when that is the guide in use). This recipe
cites them by id; open the record a step names before deciding against it.

## 1. Check the shared transport once

The resolver and interceptor generators need `libs/shared/contracts` and
`libs/shared/infrastructure`, which holds the one HTTP transport
(**TD-0026**). Both generators fail without them and name the command. When
they are missing:

```bash
nx g @tactical-ddd/nx:shared-kernel --dry-run
nx g @tactical-ddd/nx:shared-kernel
```

The generator prompts for `--directory`, `--prefix`, `--linter` and
`--unitTestRunner` when they are not given; pass the values the contexts use.
Then check that the application binds the transport and its config port in
its composition root (**TD-0026**, **TD-0018**). A different HTTP client
means changing that one transport class, never adding a second transport
adapter (TD-0026).

## 2. One endpoint, one resolver

```bash
nx g @tactical-ddd/nx:resolver <endpoint> --domain=<context> --dry-run
nx g @tactical-ddd/nx:resolver <endpoint> --domain=<context>
```

The run writes the endpoint's port and its resolver; read the planned files
against the remote-call row of **TD-0025** and **TD-0016** before the real
run. A second endpoint is a second run with another name.

## 3. Fill the resolver

- Fill `map` with the translation from the response to the port's result.
- When callers must tell failures apart, fill `failure` and declare the
  failure in the port file; the use case maps it to an `Outcome`
  (**TD-0027**).
- A use case depends on the port and never on a url or a status code
  (TD-0016). For a new use case:
  `nx g @tactical-ddd/nx:use-case <use-case> --domain=<context> --dry-run`,
  then without `--dry-run`.

## 4. Headers, auth or retries: an interceptor

Where the interceptor lives and where it is bound is **TD-0027**:

```bash
# needs the context's state: lives in that context's core
nx g @tactical-ddd/nx:interceptor <name> --domain=<context> --dry-run
nx g @tactical-ddd/nx:interceptor <name> --domain=<context>

# cross-cutting: lives in shared/infrastructure, bound by the composition root
nx g @tactical-ddd/nx:interceptor <name> --domain= --dry-run
nx g @tactical-ddd/nx:interceptor <name> --domain=
```

Pass the empty `--domain=` for a shared interceptor: without it the generator
prompts for a context, and a context name there writes a context interceptor
instead. Answer that prompt with an empty line if it still appears.

A context interceptor is bound in that context's core module by the run. A
shared interceptor is not: the run logs the binding lines, and you add them
to the composition root by hand, before the domain modules are loaded.
Interceptors run in the order of their bindings (TD-0027). If the generator
warns that it could not edit a module, add the lines it prints by hand.

## 5. Verify

1. `nx lint <prefix>/<context>-core` and `nx test <prefix>/<context>-core`;
   for a shared interceptor also `nx lint` and `nx test` of the
   `shared/infrastructure` project and of the application.
2. `nx g @tactical-ddd/nx:check`.

A lint or check message names a record id: follow the
`tactical-ddd-fix-lint-finding` skill; never weaken a tag and never add an
`eslint-disable`.
