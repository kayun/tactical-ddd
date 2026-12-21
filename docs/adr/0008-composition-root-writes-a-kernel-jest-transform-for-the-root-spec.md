# ADR-0008 — The composition-root generator writes a transform entry for the container and the kernel into the application's jest config for the root's spec

- **Status:** proposed; amended 2026-12-21 (a second caller: `shared-kernel` for the `shared/infrastructure` library it creates, whose `FetchHttpTransport` value-imports the kernel's `HttpError` and `interceptTransport`, see TD-0027)
- **Date:** 2026-12-18
- **Scope:** what `applyContainerJestTransform` (`packages/nx/src/utils/jest-container-transform.ts`) writes when the `composition-root` generator calls it with `{ kernel: true }`: the `transformIgnorePatterns` entry and the `babel-jest` transform entry it puts into `apps/<app>/jest.config.*`, when it writes them, and what it reports instead. When the root spec is written at all, which facades it resolves and what the application's manifest declares for it are not decided here. The workspace preset's entry and the per-library entry stay as [TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md) states them. A repository record: it describes how the generator is built and is not shipped to scaffolded workspaces

## Context

[TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md) makes
the test-runner settings part of the container's shape. inversify 8 ships ESM
only and jest runs CommonJS, so the workspace's `jest.preset.js` lets
`inversify` and `@inversifyjs/*` through `transformIgnorePatterns`. That
entry is written once, by `init` or the first `domain` run
(`ensureContainerJestPreset`). Every library on the preset inherits it, and
only a library in a workspace without the preset gets the entry in its own
`jest.config`. A `babel-jest` library also gets a transform entry that
compiles the two packages with `@babel/preset-env`.

M8/t4 gave the `composition-root` generator a spec it writes beside a new
root, `apps/<app>/src/composition-root.spec.ts`. The spec calls
`initAppContainer()`, resolves every `<Name>Facade.$` the root loads and
calls `dispose`, so two facades that inject each other fail in CI
([TD-0003](../../packages/nx/adr/TD-0003-cross-domain-through-contracts.md),
amended 2026-12-18). It is the first spec the generators write that loads an
application's composition root. When `libs/shared/contracts` exists, the
root's bus is live ([TD-0022](../../packages/nx/adr/TD-0022-one-event-bus-per-composition-root.md))
and the root imports `DomainEventBus` from `@tactical-ddd/core` as a value.
`packages/core/package.json` declares `"type": "module"`: the kernel ships
ESM only, like the container. No library imports the kernel as a value, so
the preset's list names the container only, and a jest run of the root spec
fails on the kernel's first `import`.

_(Amended 2026-12-21.)_ Since
[TD-0027](../../packages/nx/adr/TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md)
one library does: the `FetchHttpTransport` that `shared-kernel` writes into a
new `shared/infrastructure` rejects with the kernel's `HttpError` and runs
`interceptTransport`, both values, and its generated spec runs under the
library's runner.

The plan of M8/t4 (`tmp/td-milestone/M8/t4/01-plan.md`, Step 4) added
`ContainerJestTransformOptions.kernel` to the helper and the call
`applyContainerJestTransform(tree, app.root, { kernel: root.kernel })` to
`writeRootSpec`. The architecture review
(`tmp/td-milestone/M8/t4/04-arch-review.md`) reported a DECISION: this is a new
config block written into the user's workspace and a second place that holds
the container's transform list, and no record decides it.

## Decision

**With `kernel: true`, the application's own `jest.config.*` gets
`transformIgnorePatterns: ['node_modules/(?!(inversify|@inversifyjs|@tactical-ddd/core)/)']`,
whatever the workspace preset says.** A config's `transformIgnorePatterns`
replaces the preset's instead of merging with it. So the entry names the
container and the kernel in one lookahead, a superset of the preset's
pattern, and the application loses nothing the preset lets through. A comment
above the entry says why it exists and that it replaces the preset's list.

**A `babel-jest` application config also gets a transform entry for both
packages.** `KERNEL_TRANSFORM_PATTERN` matches the container's files and
`@tactical-ddd/core`'s, with the scope separator written as a path separator.
The entry compiles them with `@babel/preset-env` for the current node, first
in the `transform` block. The workspace declares the preset only when it
manages no version of it, as for a library.

**The generator writes the entry only where the kernel is needed.**
`writeRootSpec` passes `kernel: true` only when it writes the spec for a jest
application and the root's bus is live. `shared-kernel` passes it only for
the `shared/infrastructure` library it creates in the same run, when that
library's runner is jest (amended 2026-12-21); an existing library is not
touched, as TD-0026 says for its files. Without the bus the call carries no
option and follows the library rules of TD-0017: on the workspace preset,
nothing is written. A vitest application gets no entry, because vitest loads
ESM as it is.

**What the generator cannot merge, it reports instead of overriding.** It
writes nothing and logs one warning naming the packages to add in four cases.
The config already has a `transformIgnorePatterns`. Its `preset:` is a
framework preset (`react-native`), whose own list an override would drop. The
workspace preset has a list of its own without the container. Or the config
has no object the generator recognises. A config that already names
`@tactical-ddd/core` is left alone, so a second run writes nothing.

**The workspace preset keeps naming the container only.** The one library
that imports the kernel as a value gets its own entry, so `init`, `domain`
and the preset step of `shared-kernel` write the same bytes as before. The default call of `applyContainerJestTransform`, with
no option, writes exactly what it wrote before this record.

## Rejected alternatives

- **Add the kernel to the workspace preset's list once.** This keeps one list
  per workspace, but it changes what `init`, `domain` and `shared-kernel`
  write. Every library would then compile a package it never imports as a
  value. A workspace whose preset already names the container would need a
  migration to edit its `jest.preset.js`, or the root spec would fail there
  anyway.
- **Leave the root spec without the entry and let the user add it.** Under
  jest, the first run of a spec the generator just wrote would fail with
  "Cannot use import statement outside a module", far from the generator that
  caused it. TD-0007 makes the generator own the configuration of what it
  scaffolds.
- **Mock `@tactical-ddd/core` in the generated spec.** The spec exists to load
  the real root and resolve the real facades. A mocked bus would hide a
  binding the root actually makes, and the spec would carry a `jest.mock`
  that the vitest variant does not need.
- **Ship a CommonJS build of `@tactical-ddd/core`.** That changes a run-time
  package's packaging and its exports map for one test runner. inversify
  would still need the entry, so the application config would carry a list
  either way.
- **Write a `moduleNameMapper` to the kernel's sources.** Sources do not exist
  in a user's `node_modules`. The mapper would only work inside this
  repository.

## Consequences for code

- `jest-container-transform.ts` holds the one definition of the kernel
  pattern: `KERNEL_TRANSFORM_IGNORE_PATTERN` and `KERNEL_TRANSFORM_PATTERN` are
  built from `CONTAINER_PACKAGES_PATTERN` and `CORE_PACKAGE`
  (`utils/core-runtime.ts`), never from a second literal list.
- `ensureContainerJestPreset` and the default call of
  `applyContainerJestTransform` never write `@tactical-ddd/core`. Only a call
  with `{ kernel: true }` does.
- `{ kernel: true }` is passed from two places: `writeRootSpec` in
  `packages/nx/src/generators/composition-root/composition-root.ts`, when the
  application's runner is jest and the root's bus is live; and the step of
  `packages/nx/src/generators/shared-kernel/shared-kernel.ts` that creates
  `shared/infrastructure`, when its runner is jest (amended 2026-12-21).
  `shared-kernel.spec.ts` asserts the library's `jest.config.*` names
  `@tactical-ddd/core` and that an existing library's config is unchanged. The returned
  install callback goes into the generator's `tasks`.
- `packages/nx/src/utils/jest-container-transform.spec.ts` keeps a
  `describe` for the kernel case that covers these behaviours: the superset
  entry on the workspace preset, a second run that writes nothing, an
  unchanged default call, the `babel-jest` transform entry, a config that
  names the kernel by hand, and the warning for an existing
  `transformIgnorePatterns`. `composition-root.spec.ts` asserts that a jest
  application's `jest.config.ts` names `@tactical-ddd/core` once the spec is
  written.
- A run-time package other than `@tactical-ddd/core` that an application's
  root imports as a value and that ships ESM only goes into the same
  superset pattern. A library that needs it would need a new record.
- `packages/nx/src` still never imports `@tactical-ddd/core`. The helper uses
  only the package name string (TD-0007).
- The generated `AGENTS.md` says nothing about jest transforms, and this
  record adds nothing to it. The user-facing fact, that an application's jest
  config may carry its own list, is a dated amendment to TD-0017, which does
  not cite this record.

## Signals you are violating it

- `@tactical-ddd/core` (or `CORE_PACKAGE`) inside `CONTAINER_PACKAGES_PATTERN`,
  `CONTAINER_TRANSFORM_IGNORE_PATTERN`, `IGNORE_COMMENT` or the string
  `ensureContainerJestPreset` writes into `jest.preset.*`.
- `applyContainerJestTransform(` with `kernel: true` in
  `packages/nx/src/generators/domain/**` or
  `packages/nx/src/generators/init/**`, or in `shared-kernel/**` for any
  library other than the `shared/infrastructure` it creates.
- A literal `inversify|@inversifyjs|@tactical-ddd/core` (or
  `@tactical-ddd[\\/]core`) in a generator outside `jest-container-transform.ts`.
- A `tree.write` of a `jest.config.*` that replaces an existing
  `transformIgnorePatterns` or a framework `preset:` list instead of calling
  `warning(…)`.
- A `vitest.config.*` edit, or `transformIgnorePatterns`, written by
  `writeRootSpec` for a vitest application.
- `jest.mock('@tactical-ddd/core'` in
  `packages/nx/src/generators/composition-root/files/spec/**`.
- A domain or init spec expectation that a library's `jest.config.*` or the
  workspace's `jest.preset.js` contains `@tactical-ddd/core`, or a
  shared-kernel spec expectation that the workspace preset or a library other
  than the `shared/infrastructure` it creates contains it. _(Amended
  2026-12-21.)_

## Related

- [TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md) — the container's jest entry in the workspace preset and in a library without one; this record adds the application's own entry, and TD-0017 carries the user-facing amendment
- [TD-0003](../../packages/nx/adr/TD-0003-cross-domain-through-contracts.md) — the root spec this entry lets jest run
- [TD-0022](../../packages/nx/adr/TD-0022-one-event-bus-per-composition-root.md) — the live bus that makes the root import the kernel as a value
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — the generator writes the test configuration of what it scaffolds, and dev-time code names the kernel only as a string
- [ADR-0003](./0003-lit-preset-generates-with-nx-js.md) — rejected widening the transform pattern for Lit's packages; this record widens it for one application config and one package the generators own
- [ADR-0006](./0006-shared-web-design-system-is-tested-in-jsdom.md) — the other test-configuration choice a generator makes in the user's workspace
