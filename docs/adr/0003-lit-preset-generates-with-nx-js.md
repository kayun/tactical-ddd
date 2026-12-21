# ADR-0003 — The `lit` preset generates its layers with `@nx/js`, tests them with Vitest, and scaffolds a facade controller

- **Status:** accepted
- **Date:** 2026-11-13
- **Scope:** the `lit` value of `--preset` in the `init`, `domain` and `composition-root` generators — which generator produces a Lit `ui` or `features` library, which test runner it gets, which packages are added to the workspace, and what the `features` scaffolding contains; completes [ADR-0002](./0002-lit-bindings-are-reactive-controllers.md), which fixed the run-time package only. A repository record: it describes how the generators are built and is not shipped to scaffolded workspaces

## Context

[ADR-0002](./0002-lit-bindings-are-reactive-controllers.md) added
`@tactical-ddd/lit` and left the preset to a record of its own, because the
other presets all rest on something Lit does not have: a framework generator
to delegate to. `react` hands the `ui` and `features` libraries to
`@nx/react`, `react-native` to `@nx/react-native`, `vue` to `@nx/vue`
(CLAUDE §3, composition over duplication). Nx ships no plugin for Lit.

Three more things differ from the existing presets:

- the `features` scaffolding of the other presets is a function,
  `use<Name>Facade()`, and ADR-0002 decided that Lit bindings are reactive
  controllers and that nothing named `use*` is exported;
- `lit`, `@lit/context` and `@tactical-ddd/lit` publish ES modules only, and
  the workspace-wide jest support the generators write
  ([ADR-0011](./0011-generated-libraries-get-decorator-settings-and-the-container-jest-transform.md))
  lets exactly one ESM package through — the container;
- `@nx/dependency-checks` counts a type-only import, so every package a
  generated file imports has to be declared in that library's manifest.

## Decision

**`lit` is a framework preset.** `FrameworkPreset` is
`'none' | 'react' | 'react-native' | 'vue' | 'lit'`, the three `schema.json`
files list it with an `x-prompt` item, and `bindingsPackage('lit')` is
`@tactical-ddd/lit`.

**A Lit layer is an `@nx/js` library with the DOM lib.** Under `lit` the
`domain` generator creates `ui` and `features` with `@nx/js:library`
(`addPlugin: true`, the layer's tags, the `bundler` and `linter` the caller
chose) and adds `DOM` to the `lib` of `tsconfig.lib.json` and of
`tsconfig.spec.json` — a spec defines elements too, and the spec config does
not inherit the lib one. A Lit element is plain TypeScript over the DOM, so
there is nothing a framework generator would add. `init` installs no generator
plugin for the preset and writes no library defaults beyond the
`@nx/js:library` ones it always writes.

**Lit layers are tested with Vitest in jsdom, or not at all.** The generator
passes `unitTestRunner: 'vitest'` with `testEnvironment: 'jsdom'` when the
caller chose Vitest and `none` otherwise — the same coercion the `vue` preset
applies. The `contracts` and `core` layers keep the runner the caller chose.

**The runtime is `lit`, `@lit/context` and the bindings, each added only when
absent.** `litRuntimeDependencies` (`utils/lit-runtime.ts`) returns `lit` at
`^3.3.0` and `@lit/context` at `^1.1.6`, checking the two one by one: a
workspace that already uses Lit without the context protocol gains only the
second. `init` adds them with `@tactical-ddd/lit` at the plugin's own version;
`domain` adds the runtime when it generates a `ui` or `features` layer and the
bindings when it generates `features` — the generator has no framework plugin
to leave that to, as it does under `vue`. A version the workspace already
declares is never rewritten.

**The `features` scaffolding is a facade controller, not a `use*` function.**
The `lit` template group writes

```ts
// libs/<name>/features/src/lib/controllers/<name>-facade.controller.ts
export class <Name>FacadeController extends InjectionController<<Name>Facade> {
  constructor(host: InjectionHost) {
    super(host, <Name>Facade.$);
  }
}
```

next to the same `<name>FeaturesModule` every preset gets, and the barrel
exports exactly those two. An element keeps the controller as a field
(`new <Name>FacadeController(this)`) and hands what `value` publishes to a
`WatchController`. The `@nx/js` sample file and its spec are removed, as the
framework samples are.

**`@tactical-ddd/lit` exports the host type the generated controller needs.**
`InjectionHost` is `ReactiveControllerHost & HTMLElement`, so the generated
file imports from `@tactical-ddd/lit` and its `contracts` only, and the
`features` manifest declares the same three packages as under the other
presets: its `contracts`, `inversify` and the bindings.

**The generators write no Lit-specific compiler option.** Neither the package
nor the templates use a Lit decorator. An element that does use them needs
`useDefineForClassFields: false`, which is the project's choice to make; the
`experimentalDecorators` a `features` library already gets is the container's
(ADR-0011).

**`composition-root --preset=lit` prints the provider call and the import
order.** `provideContainer(document.body, app.container)` comes before the
dynamic import of the module that defines the root element (ADR-0002). As for
the other presets, the entry file is never edited.

## Rejected alternatives

- **A Lit library generator of our own.** It would duplicate what `@nx/js`
  already does — project, tsconfigs, lint, build, test targets — for the sake
  of two `lib` entries, and would have to follow every Nx major by hand.
- **Refusing the preset until Nx ships a Lit plugin.** A Lit workspace would
  keep `--preset=none`, which generates the same `@nx/js` libraries and then
  skips the `features` scaffolding and the runtime.
- **Supporting jest by widening the transform pattern.** The pattern that
  lets `inversify` through would have to name `lit`, `lit-html`,
  `lit-element`, `@lit/*` and `@tactical-ddd/lit`, in the workspace preset and
  in every library without one, and follow Lit's packaging from then on. The
  `vue` preset already established that a preset may have one runner.
- **Keeping the caller's runner and letting the first spec fail.** A library
  generated with jest could not import an element; the failure would appear
  in the user's first test, far from the generator that caused it.
- **`use<Name>Facade(host)`.** ADR-0002: a function that takes a host and
  returns an object with a lifecycle is a controller under a misleading name.
- **A factory, `inject<Name>Facade(host)`.** It hides the `new` that every
  other controller in an element is created with, for no shorter call site.
- **Importing `ReactiveControllerHost` from `lit` in the template.** Every
  generated `features` library would then declare `lit` in its manifest for
  the sake of one type.
- **Adding the runtime in `init` only.** `domain` also runs in workspaces
  initialised without the preset, or by hand; it adds what it needs on the
  same only-when-absent terms as the kernel and the container.
- **Setting `useDefineForClassFields: false` in the generated tsconfigs.** It
  changes how every class in the library is emitted to support a decorator
  style the generated code does not use.

## Consequences for code

- `packages/nx/src/utils/bindings-runtime.ts` maps `lit` to
  `TACTICAL_DDD_LIT`; `packages/nx/src/utils/lit-runtime.ts` owns the `lit`
  and `@lit/context` ranges, which stay inside the peer ranges of
  `@tactical-ddd/lit`.
- `generateLayerLibrary` has a `lit` branch that calls `jsLibraryGenerator`
  and never `ensurePackage`; `init` adds no `@nx/*` devDependency for the
  preset.
- The `lit` branch passes `unitTestRunner` as `vitest` or `none` only, and
  `testEnvironment: 'jsdom'`.
- `files/features/lit/` holds the module, the facade controller and the
  barrel; the controller template imports `@tactical-ddd/lit` and the
  domain's `contracts`, nothing else, and exports no function.
- `scaffoldFeatures` removes `<name>-features.ts` and its spec, and declares
  `contracts`, `inversify` and `@tactical-ddd/lit` in the library's manifest.
- `packages/lit/src/lib/di/di-context.ts` exports `InjectionHost`, and
  `InjectionController` takes it.
- Each generator spec covers the preset on `createTreeWithEmptyWorkspace()`:
  the tags, the DOM lib in both tsconfigs, the jsdom Vitest config, the
  coercion of a non-Vitest runner, the generated files, the dependencies
  added and left alone, and a second run that changes nothing.
  `apps/nx-e2e/src/domain-lit.spec.ts` lints and builds the result in a
  real workspace.
- `CLAUDE.md` §7.2, the generated `AGENTS.md`, `packages/nx/README.md` and the
  documentation site name the preset and the controller wherever they name
  `use<Name>Facade()`.

## Signals you are violating it

- `ensurePackage(` with a Lit package name, or `@nx/lit`, anywhere in
  `packages/nx/src`.
- `unitTestRunner: options.unitTestRunner` (passed through) inside the `lit`
  branch of `generateLayerLibrary`, or `jest` in a Lit layer's project.
- `export const use` or `export function use` under
  `packages/nx/src/generators/domain/files/features/lit/`.
- `from 'lit'` in a file under `files/features/lit/`.
- `useDefineForClassFields` written by a generator.
- A `lit` or `@lit/context` range in `lit-runtime.ts` outside the
  `peerDependencies` of `packages/lit/package.json`.
- `lit` or `@lit/context` added by `addDependenciesToPackageJson` without the
  only-when-absent check of `litRuntimeDependencies`.
- A `schema.json` whose `preset` enum lists `lit` while its `schema.d.ts`
  does not, or the reverse.

## Related

- [ADR-0002](./0002-lit-bindings-are-reactive-controllers.md) — the run-time package this preset installs and the controllers its scaffolding extends
- [TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md) — the features module and the facade token
- [ADR-0011](./0011-generated-libraries-get-decorator-settings-and-the-container-jest-transform.md) — the decorator settings and the jest support that covers the container only
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — generators own the structure; dev-time stays out of the run-time package
- [TD-0002](../../packages/nx/adr/TD-0002-facade-is-the-only-public-surface.md) — the facade the generated controller resolves
- [TD-0006](../../packages/nx/adr/TD-0006-boundaries-enforced-by-tags.md) — the tags a Lit layer carries, the same as under every preset
