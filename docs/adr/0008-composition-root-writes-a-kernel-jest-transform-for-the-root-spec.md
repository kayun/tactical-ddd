# ADR-0008 — A project whose code loads the kernel or a bindings package as a value gets a transform entry for them and the container in its own jest config

- **Status:** accepted
- **Date:** 2026-12-18
- **Scope:** what `applyContainerJestTransform` (`packages/nx/src/utils/jest-container-transform.ts`) writes when it is called with `{ kernel: true }` — by `domain` for `core` and `infrastructure-<platform>`, by `shared-kernel` for `shared/infrastructure` and `shared/infrastructure-<platform>`, and by `composition-root` for the application — or with `{ bindings: '<package>' }`, by `domain` for a `features` library: the `transformIgnorePatterns` entry and the `babel-jest` transform entry it puts into that project's `jest.config.*`, when it writes them, and what it reports instead. When the root spec is written at all, which facades it resolves and what the application's manifest declares for it are not decided here. The workspace preset's entry and the per-library entry stay as [ADR-0011](./0011-generated-libraries-get-decorator-settings-and-the-container-jest-transform.md) states them. A repository record: it describes how the generator is built and is not shipped to scaffolded workspaces

## Context

The container ships ESM only and jest runs CommonJS, so the workspace's
`jest.preset.js` lets `inversify` and `@inversifyjs/*` through
`transformIgnorePatterns`
([ADR-0011](./0011-generated-libraries-get-decorator-settings-and-the-container-jest-transform.md)).
Every library on the preset inherits that entry; only a library in a
workspace without the preset gets it in its own `jest.config`, and a
`babel-jest` library also gets a transform entry that compiles the two
packages with `@babel/preset-env`.

`packages/core/package.json` declares `"type": "module"` and its `exports`
offer only an `import` condition: the kernel ships ESM only as well, and the
code of several generated projects imports it as a value.

- A domain's `core` holds the classes the kernel's primitives are for: an
  entity `extends Entity`, a resolver `extends HttpResolver`, a use case
  tests `instanceof HttpError`, a state adapter builds `ready(…)`
  ([TD-0011](../../packages/nx/adr/TD-0011-one-primitive-per-concept.md),
  [TD-0016](../../packages/nx/adr/TD-0016-one-resolver-per-endpoint.md),
  [TD-0008](../../packages/nx/adr/TD-0008-value-and-freshness-are-one-state.md)).
  The generated files import kernel types only, so the scaffold's own specs
  pass, but the first spec of the first entity does not.
- An adapter in `infrastructure-<platform>` or `shared/infrastructure-<platform>`
  may reject with `HttpError` or build a `Loadable` the same way.

- The `composition-root` generator writes a spec beside a new root,
  `apps/<app>/src/composition-root.spec.ts`
  ([ADR-0009](./0009-composition-root-writes-the-root-spec-beside-a-new-root-only.md)).
  It calls `initAppContainer()`, resolves every `<Name>Facade.$` the root
  loads and calls `dispose`. When `libs/shared/contracts` exists, the root's
  bus is live
  ([TD-0022](../../packages/nx/adr/TD-0022-one-event-bus-per-composition-root.md))
  and the root imports `DomainEventBus` from `@tactical-ddd/core` as a value.
- The `FetchHttpTransport` that `shared-kernel` writes into a new
  `shared/infrastructure`
  ([TD-0026](../../packages/nx/adr/TD-0026-the-shared-kernel-scaffolds-a-fetch-http-transport.md))
  rejects with the kernel's `HttpError` and runs `interceptTransport`
  ([TD-0027](../../packages/nx/adr/TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md)),
  both values, and its generated spec runs under the library's runner.
- A `features` library calls its bindings package as a value: the generated
  `use<Name>Facade` hook calls `useInjection` from `@tactical-ddd/react`
  (`react`, `react-native`), and screens call `useWatch`. The bindings ship
  ESM only like the kernel, and load the kernel as a value themselves. `react`
  and `react-native` features run on jest when the domain is generated with
  `--unitTestRunner=jest`; `vue` and `lit` features run on vitest.

With the preset's list naming the container only, a jest run of any of these
specs fails on the kernel's first `import` with "Cannot use import statement
outside a module".

## Decision

**With `kernel: true`, the project's own `jest.config.*` gets
`transformIgnorePatterns: ['node_modules/(?!(inversify|@inversifyjs|@tactical-ddd/core)/)']`,
whatever the workspace preset says.** A config's `transformIgnorePatterns`
replaces the preset's instead of merging with it. So the entry names the
container and the kernel in one lookahead, a superset of the preset's
pattern, and the project loses nothing the preset lets through. A comment
above the entry says why it exists and that it replaces the preset's list.

**With `bindings`, the entry names the bindings package too:**
`node_modules/(?!(inversify|@inversifyjs|@tactical-ddd/core|@tactical-ddd/react)/)`
for a React features library. `bindings` implies the kernel, which the
bindings load. Both lists are built by `transformIgnorePatternFor`, the
container's packages followed by the extra ones.

**A `babel-jest` config also gets a transform entry for the same
packages.** `transformPatternFor` matches the container's files and the extra
packages', with a scope separator written as a path separator.
The entry compiles them with `@babel/preset-env` for the current node, first
in the `transform` block. The workspace declares the preset only when it
manages no version of it, as for a library.

**The generators write the entry into every project whose code may load the
kernel as a value, when they create it.** `domain` passes `kernel: true` for
the `core` and `infrastructure-<platform>` libraries it creates, and
`bindings` with the preset's bindings package for the `features` library it
scaffolds;
`shared-kernel` for the `shared/infrastructure` and
`shared/infrastructure-<platform>` libraries it creates; `writeRootSpec` for
a jest application whose root's bus is live. An existing library is not
touched. `contracts`, `ports`, `shared/contracts`, `shared/utils` and `ui`
import kernel types only, or none, and keep the library rules of
[ADR-0011](./0011-generated-libraries-get-decorator-settings-and-the-container-jest-transform.md):
on the workspace preset, nothing is written. A root without the bus carries
no option either. A project without a jest config gets no entry, because
vitest loads ESM as it is.

**A list of the config's own is extended, not replaced.** `@nx/react-native`
writes a `react-native` preset and, beside it, a list of its own:
`node_modules/(?!(.pnpm/.+/node_modules/)?(react-native|@react-native(-community)?)/)`.
When the config's `transformIgnorePatterns` is one such negative lookahead
over package names, the packages it lacks join its last group, so the list
keeps everything it let through; the `babel-jest` transform entry is added as
above. A list that names the container only gains the kernel and the bindings
the same way.

**What the generator cannot merge, it reports instead of overriding.** It
writes nothing and logs one warning naming the packages to add in four cases.
The config's own list is anything else than one negative lookahead (several
entries, a non-literal). Its `preset:` is a framework preset with no list in
the config, whose list an override would drop. The workspace preset has a
list of its own without the container. Or the config has no object the
generator recognises. A config that already names the last package it needs
(`@tactical-ddd/core`, or the bindings package) is left alone, so a second
run writes nothing.

**The workspace preset names the container only.** The projects that import
the kernel as a value get their own entry, so `init` and the preset step
never write the kernel, and the default call of
`applyContainerJestTransform`, with no option, writes the container's entry
only.

## Rejected alternatives

- **Add the kernel to the workspace preset's list once.** This keeps one list
  per workspace, but every library on the preset would then compile a
  package most of them never import as a value, and a workspace whose preset
  already names the container would need a migration to edit its
  `jest.preset.js`.
- **Write the entry only into the projects whose generated files import the
  kernel as a value.** That covers the application and `shared/infrastructure`
  and leaves `core`, the library the kernel's primitives are written in,
  failing on its first entity's spec.
- **Leave the root spec without the entry and let the user add it.** Under
  jest, the first run of a spec the generator just wrote would fail with
  "Cannot use import statement outside a module", far from the generator that
  caused it. TD-0007 makes the generator own the configuration of what it
  scaffolds.
- **Mock `@tactical-ddd/core` in the generated spec.** The spec exists to load
  the real root and resolve the real facades. A mocked bus would hide a
  binding the root actually makes, and the spec would carry a `jest.mock`
  that the vitest variant does not need.
- **Ship a CommonJS build of `@tactical-ddd/core` and the bindings.** That
  changes the run-time packages' packaging and exports maps for one test
  runner, and risks two copies of a package when code loads it both ways.
  inversify would still need the entry, so the configs would carry a list
  either way.
- **Report a `react-native` list instead of extending it.** A React Native
  features library on jest would then fail its first spec until someone
  edits the pattern by hand; adding names to the last group of one negative
  lookahead keeps every package the list let through.
- **Switch `react` features to vitest.** It loads ESM as it is, but
  `@nx/react-native` supports only jest, and the user's
  `--unitTestRunner=jest` is theirs to choose.
- **Write a `moduleNameMapper` to the kernel's sources.** Sources do not exist
  in a user's `node_modules`. The mapper would only work inside this
  repository.

## Consequences for code

- `jest-container-transform.ts` holds the one definition of the patterns:
  `transformIgnorePatternFor` and `transformPatternFor` build them from the
  container's packages and the extra ones; `KERNEL_TRANSFORM_IGNORE_PATTERN`
  and `KERNEL_TRANSFORM_PATTERN` are their values for `CORE_PACKAGE`
  (`utils/core-runtime.ts`). No generator writes a second literal list.
- `ensureContainerJestPreset` and the default call of
  `applyContainerJestTransform` never write `@tactical-ddd/core`. Only a call
  with `{ kernel: true }` or `{ bindings }` does.
- `{ kernel: true }` is passed by `domain` for `core` and
  `infrastructure-<platform>`, by `shared-kernel` for `shared/infrastructure`
  and `shared/infrastructure-<platform>`, and by `writeRootSpec` in
  `composition-root.ts` when the application's runner is jest and the root's
  bus is live. `{ bindings: bindingsPackage(preset) }` is passed by `domain`
  for the `features` library it scaffolds. `domain.spec.ts` and
  `shared-kernel.spec.ts` assert those
  configs name `@tactical-ddd/core`, that `contracts` and the workspace
  preset do not, and that an existing library's config is unchanged. The
  returned install callback goes into the generator's `tasks`.
- `packages/nx/src/utils/jest-container-transform.spec.ts` keeps a
  `describe` for the kernel case that covers these behaviours: the superset
  entry on the workspace preset, a second run that writes nothing, an
  unchanged default call, the `babel-jest` transform entry, a config that
  names the kernel by hand, the extension of a list of the config's own, and
  the warning for a list it cannot extend; a second `describe` covers
  `bindings`, the `react-native` list and its second run. The e2e suite
  renders the generated React hook in a spec under `nx test`
  (`init-existing-react.spec.ts`). `composition-root.spec.ts` asserts that a jest
  application's `jest.config.ts` names `@tactical-ddd/core` once the spec is
  written.
- A run-time package other than the kernel and the bindings that generated
  code imports as a value and that ships ESM only goes into the same superset
  pattern, through the same two functions.
- `packages/nx/src` still never imports `@tactical-ddd/core`. The helper uses
  only the package name string (TD-0007).
- The generated `AGENTS.md` says nothing about jest transforms, and this
  record adds nothing to it.

## Signals you are violating it

- `@tactical-ddd/core` (or `CORE_PACKAGE`) inside `CONTAINER_PACKAGES_PATTERN`,
  `CONTAINER_TRANSFORM_IGNORE_PATTERN`, `IGNORE_COMMENT` or the string
  `ensureContainerJestPreset` writes into `jest.preset.*`.
- `applyContainerJestTransform(` with `kernel: true` in
  `packages/nx/src/generators/init/**`, or for a `contracts`, `ports`, `ui`
  or `shared/{contracts,utils}` library.
- An `applyContainerJestTransform(` call for a scaffolded `features` library
  without `bindings`.
- An `applyContainerJestTransform(` call without `kernel: true` for a `core`
  or an infrastructure library.
- A literal `inversify|@inversifyjs|@tactical-ddd/core` (or
  `@tactical-ddd[\\/]core`) in a generator outside `jest-container-transform.ts`.
- A `tree.write` of a `jest.config.*` that drops an entry of an existing
  `transformIgnorePatterns`, or replaces a framework `preset:` list, instead
  of extending it or calling `warning(…)`.
- A `vitest.config.*` edit, or `transformIgnorePatterns`, written by
  `writeRootSpec` for a vitest application.
- `jest.mock('@tactical-ddd/core'` in
  `packages/nx/src/generators/composition-root/files/spec/**`.
- A spec expectation that the workspace's `jest.preset.js`, or the
  `jest.config.*` of a `contracts` library, contains `@tactical-ddd/core`.

## Related

- [ADR-0011](./0011-generated-libraries-get-decorator-settings-and-the-container-jest-transform.md) — the container's jest entry in the workspace preset and in a library without one; this record adds the entry of the projects that import the kernel
- [ADR-0009](./0009-composition-root-writes-the-root-spec-beside-a-new-root-only.md) — the root spec this entry lets jest run
- [TD-0011](../../packages/nx/adr/TD-0011-one-primitive-per-concept.md), [TD-0016](../../packages/nx/adr/TD-0016-one-resolver-per-endpoint.md), [TD-0008](../../packages/nx/adr/TD-0008-value-and-freshness-are-one-state.md) — the kernel values `core` and the adapters are written with
- [TD-0022](../../packages/nx/adr/TD-0022-one-event-bus-per-composition-root.md) — the live bus that makes the root import the kernel as a value
- [TD-0026](../../packages/nx/adr/TD-0026-the-shared-kernel-scaffolds-a-fetch-http-transport.md) — the `shared/infrastructure` library whose adapter imports the kernel
- [TD-0027](../../packages/nx/adr/TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md) — `HttpError` and `interceptTransport`, the kernel values that adapter uses
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — the generator writes the test configuration of what it scaffolds, and dev-time code names the kernel only as a string
- [ADR-0003](./0003-lit-preset-generates-with-nx-js.md) — rejected widening the transform pattern for Lit's packages; this record widens it for the projects that load packages this repository publishes
- [ADR-0006](./0006-shared-web-design-system-is-tested-in-jsdom.md) — the other test-configuration choice a generator makes in the user's workspace
