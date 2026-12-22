# ADR-0018 — A library whose template writes a module gets a spec loading it; every other library created with a test runner and no spec has `passWithNoTests`

- **Status:** accepted
- **Date:** 2026-12-22
- **Scope:** the libraries `domain` and `shared-kernel` create with a test runner — a domain's `core`, `features[-<platform>]` and `infrastructure-<platform>`, the shared `utils`, `infrastructure-<platform>` and `ui-<platform>` — the `*.module.spec.ts.template` files beside their module templates, the helpers `packages/nx/src/utils/module-spec.ts` and `packages/nx/src/utils/pass-with-no-tests.ts`. Which libraries exist and their layout is [TD-0020](../../packages/nx/adr/TD-0020-platform-specific-layers-are-separate-libraries.md); their test environment is [ADR-0006](./0006-shared-web-design-system-is-tested-in-jsdom.md).

## Context

Both generators create their libraries with `@nx/js`'s `libraryGenerator` (or
a framework one for `features`) and the caller's `unitTestRunner`, then delete
the sample file and its spec that generator writes: the library's content is
the generator's own template — a `ContainerModule` and a barrel for an
infrastructure library (TD-0020), the module, the layer folders and the facade
for `core`, the module and the facade hook, composable or controller for a
scaffolded `features`, an empty barrel and a README for `utils` and
`ui-<platform>`. Without a spec the library has a test target and nothing for
it to run.

The A2 end-to-end run found the result: `nx test` on a fresh
`infrastructure-<platform>` fails with "No tests found, exiting with code 1",
and vitest fails the same way with "No test files found". A workspace that
runs `nx run-many -t test` right after `shared-kernel` or `domain` is red
before anyone has written code.

A first version of this record gave all those libraries `passWithNoTests`. On
2026-12-22 the user decided otherwise: a library that declares a
`ContainerModule` has something to test from the start — that the module
loads — and a spec that loads it is where each binding added later gets its
check.

Libraries created with `unitTestRunner: 'none'` (`contracts`, `ports`) have no
test target and are not affected. `libs/shared/infrastructure` brings
`fetch-http-transport.adapter.spec.ts` (TD-0026), and `ui[-<platform>]` of a
domain keeps the framework generator's sample component and its spec; both
already have a test to run.

## Decision

**A library whose template writes a `*.module.ts` gets
`<module-file>.spec.ts` beside the module.** These are a domain's `core`
(`<name>-core.module.spec.ts`), the `features[-<platform>]` of the `react`,
`react-native`, `vue` and `lit` presets (`<name>-features.module.spec.ts`), a
domain's `infrastructure-<platform>`
(`<name>-infrastructure-<platform>.module.spec.ts`) and the shared
`infrastructure-<platform>` (`shared-infrastructure-<platform>.module.spec.ts`).
The names follow [TD-0023](../../packages/nx/adr/TD-0023-a-files-role-is-in-its-name.md).

**The spec loads the module into a `new Container()`** with
`container.load(<module>)` — synchronous in inversify 8, the major the
generated code targets (`utils/inversify-runtime.ts`) — and asserts on it. The
`core` spec also resolves the facade the module binds:
`expect(container.get(<Name>Facade.$)).toBeInstanceOf(Core<Name>Facade)`. The
others assert that loading does not throw. Every spec carries a comment: each
binding added to the module later gets a line here resolving it. The
container is a test fixture, not a second composition root; the
application's one container still lives in the app
([TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md)).

**The runner decides the import.** `moduleSpecRunnerImport(tree, root)` reads
the library's test config through `appTestRunner`: no import when the API is
global (jest, vitest with `globals: true`), `import { describe, expect, it }
from 'vitest'` otherwise — the use-case spec's rule. When the library has no
test config (runner `none`) the generator deletes the spec it just wrote, as
`shared-kernel` does with the fetch adapter's spec.

**These libraries get no `passWithNoTests`.** Every other library a generator
creates with a test runner and no spec does: a domain's `features` under
preset `none` (no template group, no module), the shared `utils` and every
shared `ui-<platform>`. Not `libs/shared/infrastructure`, not a domain's
`ui[-<platform>]`, not `contracts` or `ports`.

**The key is added, never rewritten.** For jest it goes into the object its
`jest.config.{cts,ts,cjs,js,mjs}` exports; for vitest into the `test` block of
its `vitest.config.*`, or of its `vite.config.*` when that is where the
`test` block lives, with a one-line comment saying it stands in for the first
spec. A config that already sets `passWithNoTests`, with any value, is left as
it is, so a second run writes nothing. A library with no test config is left
alone. A test config with no export or `test` block the generator recognises
is reported with the line to add by hand, and left unchanged.
`applyPassWithNoTests(tree, root)` in `utils/pass-with-no-tests.ts` is the one
writer.

**Existing workspaces are not migrated.** A library created before this
change keeps what it has; a spec-less one keeps failing `nx test` until it
has a spec or the key is added by hand.

## Rejected alternatives

- **`passWithNoTests` on the module libraries too** (the first version of
  this record). Rejected by the user on 2026-12-22: the module is a real
  subject from the first run, and a key that silences an empty target also
  silences a module spec deleted by mistake.
- **A module spec without an assertion.** A spec that only calls `load`
  would pass a module whose facade binding is gone; the `core` spec resolves
  the facade, the others assert on `load`.
- **A placeholder spec for `utils` and `ui-<platform>`.** They hold no code
  at all; a spec there would have nothing to import.
- **`passWithNoTests` in `nx.json` `targetDefaults` or as an option of the
  inferred test target.** It would apply to every project of the user's
  workspace and hide a spec deleted by mistake anywhere.
- **Extending the 0.6.0 migration.** The user asked for a migration only for
  context-scoped tokens; an existing workspace adds a spec or one line by
  hand.

## Consequences for code

- Every module template under `packages/nx/src/generators/domain/files/**`
  and `shared-kernel/files/infrastructure-platform/**` has a sibling
  `*.module.spec.ts.template`. The suffix `.template` keeps the file out of
  `packages/nx`'s own jest run and its project graph (CLAUDE §1).
- `domain.ts` passes `runnerImport` from `moduleSpecRunnerImport` to the
  `core`, `scaffoldFeatures` and `infrastructure-<platform>` steps and deletes
  the spec when it is `undefined`; it calls `applyPassWithNoTests` only in the
  `features` branch without a template group (preset `none`).
- `shared-kernel.ts` does the same in `generateInfrastructurePlatform` and
  calls `applyPassWithNoTests` for `utilsRoot` and in `generateUiPlatform`;
  never for the `infrastructure` or `contracts` root.
- Every module library already gets the decorator settings and the container
  jest transform (ADR-0011) and the kernel transform where a spec may load it
  (ADR-0008), so the spec loads inversify and `@injectable()` classes.
- A change that deletes the sample spec of `ui[-<platform>]`, or creates a
  library with no module and no spec, adds the `applyPassWithNoTests` call
  for it in the same change; a template that adds a module adds its spec.
- The specs of both generators, on `createTreeWithEmptyWorkspace()`, assert
  for `jest` and `vitest`: the module spec of each module library exists,
  carries a TD-0023 name, contains `new Container()`, `container.load(` and an
  `expect`, and imports `vitest` only without globals; the `core` spec
  resolves the facade; no `passWithNoTests` in a module library's config and
  exactly one in each other spec-less library; no spec under the runner
  `none`; identical configs and specs after a second run.
- `packages/nx/src/migrations/**` does not write `passWithNoTests` or a
  module spec.

## Signals you are violating it

- `applyPassWithNoTests` called for a root that also gets a `*.module.ts`.
- A `*.module.ts` template under `generators/{domain,shared-kernel}/files/**`
  without a sibling `*.module.spec.ts.template`.
- A module spec template with no `expect`, or ending in plain `.ts`.
- A module spec left in a library that has no test config.
- `passWithNoTests` written into `nx.json` or a `project.json`
  (`targetDefaults`, a `test` target's `options`), or under
  `packages/nx/src/migrations/**`.
- Two `passWithNoTests` keys in one generated config, or a generator spec
  that runs the generator twice and does not compare the configs and specs.

## Related

- [TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md)
  — modules in libraries, the one container in the app, and the workspace
  rule that every module has a spec loading it into a fresh container, each
  later binding getting a line there; this record is how the generators write
  the first one.
- [ADR-0006](./0006-shared-web-design-system-is-tested-in-jsdom.md) — the
  environment of each library; module libraries are tested in `node`.
- [ADR-0011](./0011-generated-libraries-get-decorator-settings-and-the-container-jest-transform.md),
  [ADR-0008](./0008-composition-root-writes-a-kernel-jest-transform-for-the-root-spec.md)
  — the decorator settings and transforms the module spec relies on.
- [TD-0020](../../packages/nx/adr/TD-0020-platform-specific-layers-are-separate-libraries.md)
  — the layout of the platform libraries.
- [TD-0023](../../packages/nx/adr/TD-0023-a-files-role-is-in-its-name.md) — the
  spec's name.
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) —
  dev-time generator code writing a file into the user's workspace.
