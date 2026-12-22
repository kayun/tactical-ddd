# ADR-0011 — Libraries and applications that bind classes get the decorator compiler settings and the container's jest transform

- **Status:** accepted
- **Date:** 2026-12-21
- **Scope:** how this repository's generators make a generated project compile and test the `@injectable()` classes [TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md) asks for: `applyDecoratorCompilerOptions` and `applyExportsAwareResolution` (`packages/nx/src/utils/decorator-compiler-options.ts`), `ensureContainerJestPreset` and `applyContainerJestTransform` (`packages/nx/src/utils/jest-container-transform.ts`), and the projects `init`, `domain`, `shared-kernel` and `composition-root` call them on. Which libraries bind classes is TD-0017's decision and is not restated here. A repository record: it describes how the generators are built and is not shipped to scaffolded workspaces

## Context

[TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md)
decides the workspace side: classes carry `@injectable()` and
`@inject(Token.$)`, nothing imports `reflect-metadata`, and a project that
compiles such classes builds with decorator support, resolves `inversify`
through its `exports` map, and lets jest compile the ESM-only container and
kernel. It does not say how a generator gets there.

Three facts of the toolchain shape the answer:

- An Nx library's tsconfigs come from `@nx/js`, `@nx/react`, `@nx/vue` or
  `@nx/react-native`, and none turns on `experimentalDecorators` or
  `emitDecoratorMetadata`. A library built or tested with SWC reads `.swcrc`
  instead.
- inversify 8 publishes an `exports` map only. The classic `node` resolution an
  integrated workspace inherits cannot find it — nor the kernel, which ships
  the same way, for the type-only `ServiceToken` import of a `contracts` or
  `ports` library — and
  `bundler` is rejected next to `module: commonjs` (TS5095).
- Jest runs CommonJS and skips `node_modules`, so the first spec that imports
  a module or a facade fails with "Cannot use import statement outside a
  module". A framework jest preset (`react-native`) comes with its own
  `transformIgnorePatterns`, which an override would silently drop, and
  `babel-jest` with the React presets cannot parse the container without a
  transform of its own.

## Decision

**Two compiler helpers, both idempotent sets, never appends.**

- `applyExportsAwareResolution(tree, root, files?)` gives the lib and spec
  tsconfigs (an application's `tsconfig.app.json` and `tsconfig.spec.json`
  with `APPLICATION_TSCONFIGS`) a `moduleResolution` that reads `exports`,
  following the `extends` chain to see what the file inherits: `bundler`
  beside an ES module kind; `module` and `moduleResolution` both `nodenext`
  beside `commonjs` or no `module` — it still emits CommonJS for a
  `"type": "commonjs"` library, and TypeScript ≥ 5.8 accepts a `require()` of
  an ESM-only package under it. A spec tsconfig switched to `nodenext` also
  gets `isolatedModules: true`, because ts-jest compiles such a config only in
  transpile mode. A chain that already reads `exports` is left alone.
- `applyDecoratorCompilerOptions(tree, root, files?)` sets
  `experimentalDecorators` and `emitDecoratorMetadata`, raises a `target` the
  file sets itself below `es2022` to `es2022` (an inherited one is left to the
  base config), sets the decorator options of `.swcrc` and `.spec.swcrc` when
  they exist, and calls `applyExportsAwareResolution`.

**Who gets which.**

| Project                                                                                                     | Generator                 | Compiler helper                               | Jest transform                              |
| ----------------------------------------------------------------------------------------------------------- | ------------------------- | --------------------------------------------- | ------------------------------------------- |
| `contracts`, `ports`, `shared/contracts`                                                                    | `domain`, `shared-kernel` | `applyExportsAwareResolution`                 | none                                        |
| a scaffolded `features`                                                                                     | `domain`                  | `applyDecoratorCompilerOptions`               | container, kernel and the preset's bindings |
| `core`, `infrastructure-<platform>`, `shared/infrastructure`, `shared/infrastructure-<platform>` it creates | `domain`, `shared-kernel` | `applyDecoratorCompilerOptions`               | container and kernel                        |
| the application, with a root it creates                                                                     | `composition-root`        | `applyDecoratorCompilerOptions` (app configs) | container and kernel                        |

`core` and the infrastructure libraries get the kernel entry because their
code loads the kernel as a value (an entity, a resolver, `HttpError`,
`interceptTransport`); the application gets it for the root spec; a
`features` library calls its bindings package (`useInjection`), which loads
the kernel
([ADR-0008](./0008-composition-root-writes-a-kernel-jest-transform-for-the-root-spec.md)).

**The container's jest transform.** `init` — and, for a project on the
workspace preset, `applyContainerJestTransform` itself — writes
`transformIgnorePatterns: ['node_modules/(?!(inversify|@inversifyjs)/)']` once
into the workspace's `jest.preset.*`, as the last entry of the exported object
so it follows the `...nxPreset` spread, and only when the preset has no list
of its own (one it has is reported, not rewritten).
`applyContainerJestTransform(tree, root, { kernel?, bindings? })` then edits the
project's `jest.config.{cts,ts,cjs,js,mjs}`:

- on the workspace preset that names the container, it writes no
  `transformIgnorePatterns`; without a preset it writes the pattern into the
  project config;
- with `kernel`, or `bindings`, it writes the superset entry naming the
  container, `@tactical-ddd/core` and the bindings package into the project
  config whatever the preset says, because the preset names the container
  only;
- a list of the config's own that is one negative lookahead over package
  names — the one `@nx/react-native` writes, or a hand-written one — gets the
  missing packages added to its last group;
- a config on a framework preset without a list of its own, or with a list of
  another shape, gets a warning naming the packages to add, and nothing is
  written;
- a `babel-jest` config also gets a `transform` entry for the `.js` files of
  the packages it lets through, compiled by `@babel/preset-env` with
  `babelrc: false` and `configFile: false`; `@babel/preset-env` is added to
  the workspace's `devDependencies` at `^7.23.2` only when it manages none,
  and the install callback is returned to the generator.

A config that already names what it needs is left alone.

## Rejected alternatives

- **`import 'reflect-metadata'` and design-time metadata.** inversify 8 does
  not need it, and every parameter carries `@inject` (TD-0017); a polyfill in
  every entry is one more thing a template must write.
- **Decorator options in `tsconfig.base.json`.** The base is the workspace's;
  changing it changes every project, including ones that compile no class.
- **`moduleResolution: bundler` everywhere.** TypeScript rejects it beside
  `module: commonjs`, which a Node library or an Nx 22 application inherits.
- **A `transformIgnorePatterns` written into every project config.** It
  duplicates the preset's entry, and an override in a project on a framework
  preset drops that preset's own list.
- **Replacing a framework preset's or a hand-written list.** The generator
  cannot know what the list must keep. It only adds names to the last group of
  a single negative lookahead, which keeps everything the list let through,
  and reports the packages to add for any other list.

## Consequences for code

- Every generator step that writes a `core`, a scaffolded `features`, an
  `infrastructure-<platform>`, a `shared/infrastructure` or a
  `shared/infrastructure-<platform>` calls `applyDecoratorCompilerOptions` and
  `applyContainerJestTransform` and pushes the returned install callback;
  the call for a `core` or an infrastructure library passes `kernel: true`,
  the call for a `features` library passes the preset's bindings package
  (ADR-0008).
- Every step that writes a `contracts`, `ports` or `shared/contracts` calls
  `applyExportsAwareResolution`.
- `composition-root` calls `applyDecoratorCompilerOptions` with
  `APPLICATION_TSCONFIGS` only when it creates the root, and the kernel
  transform only with the root spec (ADR-0008).
- The helpers' specs run on `createTreeWithEmptyWorkspace()` and cover a
  second run that changes nothing.

## Signals you are violating it

- A generator writing `experimentalDecorators`, `moduleResolution` or a
  `transformIgnorePatterns` itself instead of through these helpers.
- `reflect-metadata` in a template or a generated `package.json`.
- An `updateJson` on `tsconfig.base.json` for decorator options.
- A helper call that appends to an array a second run would append to again.
- A generated library that binds classes without the jest transform step.

## Related

- [TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md) — the decorators, the token shape and why nothing imports `reflect-metadata`; this record only decides how the generators set the projects up for them
- [TD-0026](../../packages/nx/adr/TD-0026-the-shared-kernel-scaffolds-a-fetch-http-transport.md) — the adapter that imports the kernel as a value
- [ADR-0008](./0008-composition-root-writes-a-kernel-jest-transform-for-the-root-spec.md) — the kernel entry of the projects that load the kernel as a value
