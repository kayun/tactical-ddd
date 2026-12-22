# ADR-0016 — The `port` generator takes the TD-0025 row as its placement, defaults to a core port, and creates a missing `ports` library through `domain`

- **Status:** accepted
- **Date:** 2026-12-22
- **Scope:** the `port` generator of `@tactical-ddd/nx`: its `placement` option (`packages/nx/src/generators/port/schema.json`, the `PortPlacement` type in `schema.d.ts`, the `x-prompt` list), its default, the two templates under `packages/nx/src/generators/port/files/{port,config-port}/`, how `port.ts` names the file and the type, when it composes the `domain` generator to create a context's `ports` library and with which options, the `@tactical-ddd/core` entry it adds to that library's manifest, its `generators.json` description and `port.spec.ts`. Where each port lives, who implements and who binds it is [TD-0025](../../packages/nx/adr/TD-0025-a-port-and-its-adapter-have-one-placement-table.md) and [TD-0024](../../packages/nx/adr/TD-0024-a-contexts-ports-live-in-its-ports-library.md), and is not restated or relaxed here. How the generator finds the context is [ADR-0015](./0015-element-generators-locate-a-contexts-libraries-by-their-tags.md). A repository record: it describes how a generator is built and is not shipped to scaffolded workspaces

## Context

[TD-0025](../../packages/nx/adr/TD-0025-a-port-and-its-adapter-have-one-placement-table.md)
gives every port of a scaffolded workspace one row: who declares it, in which
file, who implements and who binds it. Rows 1, 3 and 8 are declared by a
context's `core` in `application/ports/<x>.port.ts`; rows 2 and 4 by the
context's `ports` library in `ports/src/lib/<x>.port.ts` and
`<x>-config.port.ts`; rows 5, 6 and 7 by `shared/contracts` or a shared
adapter's library, outside any context.
[TD-0024](../../packages/nx/adr/TD-0024-a-contexts-ports-live-in-its-ports-library.md)
says a context's `ports` library exists only once it holds a port, and that its
manifest declares `@tactical-ddd/core` once it does, for the token's
`ServiceToken` type.
[ADR-0007](./0007-domain-creates-the-ports-library-on-demand.md) makes
`domain` create that library when `--layers` names `ports` or when the run
writes an `infrastructure-<platform>` library. It leaves the first port's
kernel declaration to `nx lint --fix`, because `domain` writes no file
that imports it.

The A2 milestone adds the `port` element generator. Its review
(`tmp/td-milestone/A2/t4/04-arch-review.md`) found three choices no record
covers. The first is which TD-0025 rows the `placement` option offers. The
second is its default. The third is that, for a `ports` or `config` port, the
generator composes `domain --layers=ports` when the context has no `ports`
library and declares the kernel in it. The third conflicts with
[ADR-0015](./0015-element-generators-locate-a-contexts-libraries-by-their-tags.md),
which says an element generator never creates a library. The review also
showed that, for a context whose `core` is not at `<directory>/core`, the
composed run creates `<parent of core>/ports`. That path belongs to no
context, so a second off-layout context then finds it untagged and fails.

## Decision

**`placement` is a TD-0025 row a context declares in a file of its own: `core`
(row 1), `ports` (row 2) or `config` (row 4).** The enum is
`["core", "ports", "config"]` in `schema.json`, mirrored as
`type PortPlacement = 'core' | 'ports' | 'config'` in `schema.d.ts`. The
`x-prompt` is a `list` whose labels name the row and the test that picks it:
for `ports`, the adapter imports a platform SDK; for `config`, the application
implements the port. A value outside the enum throws before the first write.
`core` covers row 3 as well: a repository port has row 1's path and shape, and
its storage port is a `ports` port. Row 8 (`type <X>Port = Resolver<In, Out>`)
comes from the `resolver` generator. Rows 5 to 7 are not offered: the generator
is keyed by `--domain` and writes only into that context's libraries
(ADR-0015), and those ports are declared in shared libraries.

**The default is `core`.** A run without `--placement`, interactive or not,
writes `core/src/lib/application/ports/<x>.port.ts`. TD-0025 sends a port to
`ports` only when its adapter imports a platform SDK. The default is the case
without one, and it is the only placement that never creates a library.

**The file holds the type and its `$` token, and the generator binds
nothing.** Both templates end in `.ts.template` and contain
`import type { ServiceToken } from '@tactical-ddd/core'`, an exported
`type <X>Port = Readonly<Record<never, never>>` placeholder with a comment
naming its TD-0025 row, and
`export const <X>Port = { $: Symbol.for('<domain>/<X>Port') as ServiceToken<<X>Port> }`
([TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md)). The
config template adds `type <X>Config` and
`<X>ConfigPort = Readonly<{ get<X>Config(): <X>Config }>`. Naming
([TD-0023](../../packages/nx/adr/TD-0023-a-files-role-is-in-its-name.md)):
a trailing `-port` in `--name` is dropped, and for `config` a trailing
`-config` is dropped too. The file is then `<x>.port.ts` (type `<X>Port`) or
`<x>-config.port.ts` (type `<X>ConfigPort`). A `core` port is not exported
from the `core` barrel. A `ports` or `config` port is exported from the `ports`
barrel once. An existing port file is kept and logged, and a second run
changes nothing. The adapter generator or the application binds the token.

**A missing `ports` library is created by composing `domain`, and only beside
a `core` at `<directory>/core`.** For `ports` and `config`, when
`resolveContext` returns no `ports`, the generator calls `domainGenerator`
with `name: <context>` and `directory: <directory>` (the parent of `core`'s
root). It passes `layers: ['ports']` and `bundler: 'tsc'`. `prefix` is the
part of `core`'s import path before `/<context>-core`, else `''`. `linter` is
`eslint` when `core` has a flat or legacy ESLint config, else `none`. So the
library is the one ADR-0007 builds, with the TD-0024 name and tags. The
generator then calls `resolveContext` again. If it still finds no `ports`, it
throws a message that names `<directory>/ports` and the tags it lacks. It
returns `domain`'s callback. When `core`'s root is not `<directory>/core`, it
writes nothing and throws with
`nx g @tactical-ddd/nx:domain <context> --directory=libs/<context> --layers=ports`.
This is the one exception to ADR-0015's rule that an element generator never
creates a library. The `port` generator never calls `libraryGenerator`
itself, and it never moves or retags a library. Any other element generator
that needs a missing library fails before its first write and names the
`domain` command that creates it.

**The generator declares `@tactical-ddd/core` in the `ports` manifest when it
writes the first port.** It uses `declarePackage` with `coreVersion(tree)`,
and only when neither `dependencies` nor `peerDependencies` already names
the kernel. A declared range is kept, and an `inversify` an earlier release
declared there is kept too. ADR-0007's rule is that a library
declares a package only when a file written into it imports that package.
`domain` writes no such file, but `port` does. A `core` port adds nothing to
the `core` manifest, which already declares the kernel.

## Rejected alternatives

- **Offer every TD-0025 row, including the shared ones.** Rows 5 to 7 are
  declared in `shared/contracts` or beside a shared adapter. They need no
  `--domain` and no `resolveContext`, and each writes a different file shape
  (`<x>.interface.ts`, a config port next to an adapter). One option that
  means "which context" for some values and nothing for others is a second
  generator behind a flag. Row 8 has its own shape and its own generator.
- **No default (`placement` required) or default `ports`.** A required option
  fails a non-interactive run that leaves it out. A `ports` default creates a
  library for the case TD-0025 keeps in `core`, so a context gains a `ports`
  library for a port whose adapter has no platform SDK.
- **Infer the placement from the name (`*-config` → `config`).** It is
  implicit and still cannot tell row 1 from row 2. That depends on the
  adapter's imports, which only the author knows.
- **Fail when the `ports` library is missing, as ADR-0015 says for every
  element generator.** The library the user would create next is exactly the
  one `domain --layers=ports` writes. Composing the base generator is how
  CLAUDE.md §3 asks a generator to get a structure it needs, and it is how
  `domain --layers=infrastructure` already brings `ports` (ADR-0007).
  Failing only adds a second command and gets the same library.
- **Create `<directory>/ports` whatever the layout.** For a `core` placed
  elsewhere, `<directory>` is not the context's directory. The library would
  land outside `libs/<context>`, where every off-layout context would compete
  for it (TD-0019, TD-0024).
- **Leave the kernel declaration to `nx lint --fix`, as `domain` does.**
  The `ports` library would hold a file importing a package its manifest does
  not declare until someone runs the fix. A workspace without
  `@nx/dependency-checks` would never get the declaration that TD-0024
  requires.
- **A separate `config-port` generator.** It repeats every option and the
  `ports` composition for a case that differs from row 2 only in its template
  and file suffix.

## Consequences for code

- `port/schema.json` lists exactly `core`, `ports`, `config` under
  `placement`, with `"default": "core"` and an `x-prompt` list whose labels
  cite TD-0025 rows 1, 2 and 4. `schema.d.ts` mirrors it as `PortPlacement`,
  and `port.ts` rejects any other value before it calls `resolveContext`, so before any write.
- `port.ts` writes `<core sourceRoot>/lib/application/ports/<x>.port.ts` for
  `core`, and `<ports sourceRoot>/lib/<x>.port.ts` or `<x>-config.port.ts` for
  `ports` and `config`. Only the latter two add a line to a barrel, and only to
  the `ports` barrel.
- The templates hold one type (two for `config`), one `$` token and only a
  type import of `ServiceToken` from `@tactical-ddd/core`, nothing from
  `inversify`. They hold no `class`, no `function`, no
  `@injectable` and no value import, and the generator writes no binding.
- The only library `port.ts` can create is a context's `ports`, through
  `domainGenerator(…, { layers: ['ports'], … })`. It does so only when
  `core.root === joinPathFragments(context.directory, 'core')`, and otherwise
  it throws before the first write with the `--directory=libs/<context>
--layers=ports` command.
- After composing `domain`, `port.ts` resolves the context again. It throws,
  naming the missing tags, when there is still no `ports`, and returns
  `domain`'s callback.
- `@tactical-ddd/core` is added to the `ports` manifest only when absent from
  `dependencies` and `peerDependencies`; an `inversify` already there stays.
  The `core` manifest is not touched.
- `port.spec.ts` covers, on `createTreeWithEmptyWorkspace()`:
  - the default placement writing a `core` port and leaving the `core` barrel
    unchanged;
  - each placement's path and type name, and `-port` and `-config` not
    doubled;
  - the `ports` library created with the TD-0024 tags and name, and with and
    without ESLint;
  - an existing `ports` library reused;
  - `@tactical-ddd/core` declared once, a pinned range kept, and an
    `inversify` already declared kept;
  - a rejected placement leaving the tree unchanged;
  - placement `ports` and `config` next to a hand-placed `core` throwing and
    creating no library.
- `generators.json` describes `port` with each placement's path and states
  that `ports` and `config` create the `ports` library with
  `domain --layers=ports` when it is missing.

## Signals you are violating it

- A value other than `core`, `ports`, `config` in the `placement` enum of
  `packages/nx/src/generators/port/schema.json` (`"shared"`, `"contracts"`,
  `"resolver"`), or a `"default"` other than `"core"`.
- `libraryGenerator(`, `jsLibraryGenerator(`, `moveGenerator(` or an
  `updateProjectConfiguration` that edits `tags` in
  `packages/nx/src/generators/port/**`.
- A `domainGenerator(` call in `port.ts` with a `layers` value other than
  `['ports']`, or one not guarded by the `core.root` check. A `domainGenerator(`
  call in another element generator (`use-case`, `adapter`, `resolver`,
  `interceptor`, `event`).
- `export * from './lib/application/ports/` or an added `core` barrel line in
  a `port` run, or `bind(` / `addBinding(` in `port.ts`.
- `class `, `@injectable` or any import from `inversify` in
  `packages/nx/src/generators/port/files/**`.
- `declareDependencies(` in `port.ts` without the presence check on
  `dependencies` and `peerDependencies`, or a `core` manifest edited by a
  `port` run.
- The "does not create a ports library next to a hand-placed core" case
  removed from `port.spec.ts`.

## Related

- [TD-0025](../../packages/nx/adr/TD-0025-a-port-and-its-adapter-have-one-placement-table.md) — the rows `placement` offers, and why the default is row 1
- [TD-0024](../../packages/nx/adr/TD-0024-a-contexts-ports-live-in-its-ports-library.md) — the `ports` library's path, name, tags and kernel declaration
- [ADR-0007](./0007-domain-creates-the-ports-library-on-demand.md) — how `domain --layers=ports` builds the library this generator composes
- [ADR-0015](./0015-element-generators-locate-a-contexts-libraries-by-their-tags.md) — how the context is found; this record is the one exception to its "never creates a library" rule
- [TD-0019](../../packages/nx/adr/TD-0019-libraries-are-organised-by-bounded-context.md) — why the library is created only at `<directory>/ports` beside `<directory>/core`
- [TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md) — the `$` token shape and the type-only `ServiceToken` import
- [TD-0023](../../packages/nx/adr/TD-0023-a-files-role-is-in-its-name.md) — the `<x>.port.ts` and `<x>-config.port.ts` names
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — an element generator adds files inside a layer and never rewrites one
