# ADR-0017 — The `adapter` generator places an adapter by the TD-0025 row of an existing port, chosen by `--platform`, and never creates a library

- **Status:** accepted
- **Date:** 2026-12-22
- **Scope:** the `adapter` generator of `@tactical-ddd/nx`. This covers its options (`packages/nx/src/generators/adapter/schema.json`, `schema.d.ts`, the `x-prompt` list of `platform`), how `adapter.ts` finds the port `--port` names and picks the TD-0025 row from it and `--platform`, which pairs it rejects, the template `files/__fileName__.adapter.ts.template`, the binding it adds, the ports package it declares in an `infrastructure-<platform>` manifest, its `generators.json` description and `adapter.spec.ts`. It also covers `portNames`, which `port.ts` exports for this generator. Where a port and its adapter live, and who binds them, is [TD-0025](../../packages/nx/adr/TD-0025-a-port-and-its-adapter-have-one-placement-table.md) and [TD-0024](../../packages/nx/adr/TD-0024-a-contexts-ports-live-in-its-ports-library.md); this record does not restate or relax them. How the context is found is [ADR-0015](./0015-element-generators-locate-a-contexts-libraries-by-their-tags.md), and how the binding is appended is [ADR-0014](./0014-generators-append-bindings-to-a-module-through-the-typescript-ast.md). A repository record: it describes how a generator is built and is not shipped to scaffolded workspaces

## Context

[TD-0025](../../packages/nx/adr/TD-0025-a-port-and-its-adapter-have-one-placement-table.md)
gives each port one row that says where its adapter lives and which module
binds it. Row 1: a port of `core` whose adapter imports no platform SDK. Its
adapter is in `core/src/lib/infrastructure/adapters/<x>.adapter.ts` and
`<name>CoreModule` binds it. Row 2: a port of the context's `ports` library.
Its adapter is in `infrastructure-<platform>/src/lib/<x>.adapter.ts` and
`<name><Platform>InfrastructureModule` binds it. Row 4: a config port of
`ports`. The application implements and binds it. Rows 3 and 8 have their own
file shapes (a repository, a resolver). Rows 5 to 7 belong to shared
libraries.
[TD-0024](../../packages/nx/adr/TD-0024-a-contexts-ports-live-in-its-ports-library.md)
says an `infrastructure-<platform>` adapter imports its port from the
context's ports package, never from `core`.

[ADR-0016](./0016-port-generator-takes-the-placement-row-and-creates-a-missing-ports-library.md)
decided that the `port` generator writes the port and binds nothing, and that
the adapter generator or the application binds the token. ADR-0016 names
`adapter` among the element generators that may not call `domainGenerator(`.
[ADR-0015](./0015-element-generators-locate-a-contexts-libraries-by-their-tags.md)
says an element generator never creates a library. Neither record says which
option picks the row, what happens when the port does not exist, or what the
generator writes outside the adapter file.

The A2 milestone adds `adapter`. Its architecture review
(`tmp/td-milestone/A2/t5/04-arch-review-round-1.md`) reported these choices
as a `DECISION`. They are: a new public generator, a `--platform` option with
`core` as a prompt item and no default, a required existing `--port` looked up
in `core` before `ports`, the rejection of a config port and of a row the
port's library does not allow, a ports package declared in the
infrastructure manifest at the workspace range, and a failure instead of
creating a missing `infrastructure-<platform>`.

## Decision

**`--platform` picks the row, and the port's library has to agree.** The enum
is `["core", "node", "web", "native"]`, mirrored in `schema.d.ts` as
`platform?: 'core' | PlatformOption`; `PlatformOption` keeps three values. The
property has no `default`, and its `x-prompt` is a `list` whose first item is
`core`. `core`, or no `--platform`, means row 1: the adapter goes to the
context's `core`. A platform means row 2: the adapter goes to that context's
`infrastructure-<platform>`. `normalizePlatform` maps `core` and `undefined`
to `undefined` once, at the top of `adapterGenerator`, as
[ADR-0005](./0005-domain-platform-prompt-offers-the-presets-platform.md)
prescribes for a "leave it to the generator" answer. Any other value throws
before the first write. The row follows from what the adapter imports, which
only the author knows (TD-0025), so the generator asks for it instead of
inferring it.

**The port must already exist, and is looked up in `core` first, then in
`ports`.** `--port` is the kebab name the `port` generator took. `portNames`
from `port.ts` turns it into the file and type names, so a trailing `-port`
is dropped the same way in both generators. The generator looks for
`<core sourceRoot>/lib/application/ports/<x>.port.ts`, then
`<ports sourceRoot>/lib/<x>.port.ts`. When it finds neither, it throws with
both paths and the `nx g @tactical-ddd/nx:port <x> --domain=<context>
[--placement=ports]` command. It never writes a port.

**Only rows 1 and 2 are generated; every other pairing is rejected before the
first write.** A config port (`<x>-config.port.ts` in `ports`, whether or not
`--port` ends in `-config`) throws with TD-0025 row 4: the application
implements it. A core port with a platform throws with TD-0025 row 1 and the
`--placement=ports` command. A `ports` port without a platform throws with
TD-0025 row 2 and asks for `--platform=node|web|native`. Repository and
resolver adapters (rows 3 and 8), and shared adapters (rows 5 to 7), are not
offered. They need another file shape or no `--domain`, as ADR-0016 says for
ports.

**The generator writes one class, binds it in the row's module, and never
creates a library.** The template ends in `.ts.template` and writes an
`@injectable()` class `<Name>Adapter implements <X>Port` with a comment naming
its row. A row 1 adapter imports the port by a relative path. A row 2 adapter
imports it from the ports package's import path. `addBinding`
([ADR-0014](./0014-generators-append-bindings-to-a-module-through-the-typescript-ast.md))
appends `bind(<X>Port.$).to(<Name>Adapter).inSingletonScope()` to the
library's module. When the module is missing or unrecognised, the generator
logs the lines to paste. Nothing is added to a barrel
([TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md)).
Beside the adapter it writes `<name>.adapter.spec.ts`, which constructs the
adapter, when the library has a jest or vitest configuration, and logs that
it skipped it otherwise: an `infrastructure-<platform>` library whose test
target finds no spec fails `nx test`. An existing adapter or spec file is kept
and logged, and a second run changes nothing. When the context has no `infrastructure-<platform>`, the generator
throws with
`nx g @tactical-ddd/nx:domain <context> --directory=<directory> --layers=infrastructure --platform=<p>`.
It never calls `domainGenerator` or `libraryGenerator`. ADR-0016's exception
covers only `port`, because the library it would create is a `ports` library
with no platform choice.

**A row 2 run declares the ports package in the infrastructure manifest.**
The adapter imports the context's ports package, so the generator adds it to
`<infrastructure root>/package.json` `dependencies` at
`workspacePackageRange(tree)` (`*` for npm, `workspace:*` otherwise). It skips
this when `dependencies` or `peerDependencies` already names the package, and
when the library has no manifest. A row 1 run edits no manifest.

## Rejected alternatives

- **A `--placement` option (`core` | `infrastructure`) plus a separate
  `--platform`.** Two options for one choice, where `core` with a platform or
  `infrastructure` without one is always wrong. The platform alone names the
  library.
- **Infer the row from where the port is found.** A port in `ports` does not
  say which platform its adapter compiles for, and a context can have more
  than one `infrastructure-<platform>`. A port found in `core` would silently
  win over a typo in `--platform`.
- **Write the port too when it is missing.** That repeats the `port`
  generator's placement choice and its `ports` library creation inside
  another generator. The two would then drift (ADR-0016).
- **Create a missing `infrastructure-<platform>` through `domain`.** Unlike
  `ports`, that library brings a platform, a module, tags and, for `web` or
  `native`, a framework choice. The user decides those once with `domain`.
  ADR-0015 keeps element generators from creating libraries, and ADR-0016's
  exception does not extend here.
- **Allow a config port, generating an adapter in the infrastructure
  library.** TD-0025 row 4 says the application implements and binds it. An
  adapter in a library would hold values no library knows.
- **Leave the ports package declaration to `nx lint --fix`.** The
  infrastructure library would hold a file that imports a package its
  manifest does not declare. A workspace without `@nx/dependency-checks`
  would never get the declaration.

## Consequences for code

- `adapter/schema.json` lists exactly `core`, `node`, `web`, `native` under
  `platform`, with `core` as the first `x-prompt` item and no `"default"`.
  `domain`, `name` and `port` are `required`. `schema.d.ts` mirrors it as
  `'core' | PlatformOption`.
- `adapter.ts` calls `normalizePlatform`, `resolveContext`, `findPort` and
  `placeAdapter` before its first write. No helper after `normalizePlatform`
  compares `platform` with `'core'`.
- `adapter.ts` takes its port names from `portNames` in `port.ts` and keeps
  no copy of the `-port` and `-config` suffix rules.
- The adapter goes to `<core sourceRoot>/lib/infrastructure/adapters/<x>.adapter.ts`
  (row 1) or `<infrastructure sourceRoot>/lib/<x>.adapter.ts` (row 2), and
  nowhere else. No barrel changes.
- A row 2 adapter and its binding import the port from
  `ResolvedContext.ports.importPath`, never by a path into `core`.
- Only `addBinding` edits a `*.module.ts`, and the call it appends is
  `bind(<X>Port.$).to(<Name>Adapter).inSingletonScope();`.
- The ports package is declared only on a row 2 run, at
  `workspacePackageRange(tree)`, and only when absent from `dependencies` and
  `peerDependencies`.
- `packages/nx/src/generators/adapter/**` holds no `domainGenerator(`,
  `libraryGenerator(` or `getProjects`, and no template under
  `adapter/files/**` ends in plain `.ts`.
- `adapter.spec.ts` covers, on `createTreeWithEmptyWorkspace()`:
  - a row 1 adapter and a row 2 adapter, each bound in its module;
  - `--platform=core` leaving the same tree as an omitted `--platform`;
  - the ports package declared once, and a declared range kept;
  - an existing adapter file kept, and a missing or unrecognised module
    logged;
  - the cases that reject and leave the tree unchanged: a missing port, a
    platform adapter for a core port, a core adapter for a ports port, a
    config port under both names, a missing `infrastructure-<platform>`, and
    an unknown platform;
  - a context outside `libs/<name>`.
- `generators.json` describes `adapter` with both paths, states that the port
  must exist and that the infrastructure library is never created.

## Signals you are violating it

- A `"default"` on `platform` in `packages/nx/src/generators/adapter/schema.json`,
  a value other than `core`, `node`, `web`, `native` in its enum, or `core`
  missing from the `x-prompt` items.
- `domainGenerator(`, `libraryGenerator(` or `portGenerator(` in
  `packages/nx/src/generators/adapter/**` (spec excluded), or a
  `tree.write` of a `*.port.ts` path from `adapter.ts`.
- `=== 'core'` on the platform outside `normalizePlatform` in `adapter.ts`.
- A second definition of `stripSuffix(…, '-port')` or of the `-config` rule
  in `adapter.ts` instead of an import of `portNames`.
- A row 2 adapter template or binding import whose specifier contains
  `/core/` or `-core`, or an `export * from` line added to a barrel by an
  `adapter` run.
- `declareDependencies(` in `adapter.ts` without the presence check on
  `dependencies` and `peerDependencies`, or a `core` manifest edited by an
  `adapter` run.
- The config-port, missing-port or missing-infrastructure case removed from
  the `rejects and writes nothing` block of `adapter.spec.ts`.

## Related

- [TD-0025](../../packages/nx/adr/TD-0025-a-port-and-its-adapter-have-one-placement-table.md) — rows 1, 2 and 4: where the adapter goes, which module binds it, and why a config port has no library adapter
- [TD-0024](../../packages/nx/adr/TD-0024-a-contexts-ports-live-in-its-ports-library.md) — a platform adapter imports its port from the ports package, the declaration this generator adds
- [TD-0020](../../packages/nx/adr/TD-0020-platform-specific-layers-are-separate-libraries.md) — one `infrastructure-<platform>` library per platform, the library `--platform` names
- [TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md) — the `$` token the binding uses, and why the adapter is not exported
- [TD-0004](../../packages/nx/adr/TD-0004-inward-dependencies-inside-core.md) — a core adapter under `infrastructure/adapters/`
- [ADR-0016](./0016-port-generator-takes-the-placement-row-and-creates-a-missing-ports-library.md) — the `port` generator that writes the port this one requires, and `portNames`; its library-creation exception does not cover `adapter`
- [ADR-0015](./0015-element-generators-locate-a-contexts-libraries-by-their-tags.md) — how the context and its libraries are found, and why no library is created
- [ADR-0014](./0014-generators-append-bindings-to-a-module-through-the-typescript-ast.md) — how the binding is appended, and what is logged for a module it cannot edit
- [ADR-0005](./0005-domain-platform-prompt-offers-the-presets-platform.md) — the explicit first prompt item mapped to `undefined`
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — an element generator adds files inside a layer and never rewrites one
