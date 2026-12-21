# TD-0017 — inversify is the container, and the application is its composition root

- **Status:** accepted; amended 2026-11-13 (the Lit bridge: `provideContainer` and `InjectionController` from `@tactical-ddd/lit`, wrapped by `<Name>FacadeController`), 2026-12-01 (the framework-agnostic preset scaffolds nothing in `features`, so that library gets no module, no hook and none of the compiler settings), 2026-12-10 (`useContainer` in `@tactical-ddd/react`: the container, or what a selector makes of it once per mount; the bridges type their tokens with `ServiceToken<T>` from `@tactical-ddd/core`, the shape of `ServiceIdentifier<T>`), 2026-12-17 (a facade carries no lifecycle: no `initialize`/`start`/`stop`/`shutdown`/`dispose` on a facade interface; that is `start<Name>` and its disposer), 2026-12-18 (a domain config port is declared in the context's `ports` library, not `contracts`; a workspace that declared one in `contracts` moves it; `ports` takes the type-only `inversify` import and the workspace-protocol declaration, see TD-0024), 2026-12-21 (by [TD-0027](./TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md): `start<Name>` starts long-lived actors only; a domain interceptor is bound on `HttpInterceptor.$` by `<name>CoreModule`, a shared one by the composition root before it loads the domain modules); amendment proposed 2026-12-18 (an application whose generated `composition-root.spec.ts` runs under jest and whose root imports the kernel carries its own `transformIgnorePatterns` for the container and `@tactical-ddd/core`; the application declares, the same way as `core` and `features`, each domain `contracts` package its generated `composition-root.spec.ts` imports a facade token from)
- **Date:** 2026-11-05
- **Scope:** how a domain's classes are registered for dependency injection, what the `core` and `features` barrels export, where the one `Container` lives, and how React, Vue and Lit reach it

## Context

The records so far say that a domain's bindings are declared in a
`ContainerModule` and resolved by one `Container` in the application
([TD-0002](./TD-0002-facade-is-the-only-public-surface.md),
[TD-0004](./TD-0004-inward-dependencies-inside-core.md)), but they never name
the container. The `domain` generator produced a facade class and a token and
left the wiring to the reader; the generated guide described a composition root
no generator wrote. Every workspace answered the open questions on its own —
which library, which decorators, whether the barrel exports the facade class,
where the hooks over the facade come from — and the answers drifted.

The field evidence is one workspace that ran the shape for a year: its `core`
libraries carry `@injectable()` classes bound in a `ContainerModule`, the
application creates one `Container`, loads every module, calls a
`start<Name>(container)` hook per domain and keeps the disposer for teardown.
Its domain-bindings record shows what survived contact with a real app: the
start hook returning a disposer, singleton scope on every binding, and the
config port a domain needs implemented by the application.

## Decision

**inversify (the `^8` line) is the container.** It is framework-agnostic, ships
`ContainerModule` for per-domain bindings, has singleton, transient and request
scopes, and version 8 needs no `reflect-metadata` import. Other containers were
weighed (see below); none offered modules and scopes together at a size that
matters less than the isolation they buy.

**A DI token is the `Symbol.for` + `$` constant from TD-0001, typed as
`ServiceIdentifier<T>`.** The cast lives beside the token, in the same
`contracts` or `ports` file as the type it keys _(amended 2026-12-18)_:

```ts
import type { ServiceIdentifier } from 'inversify';

export type OrdersFacade = Facade<{ … }>;

export const OrdersFacade = {
  $: Symbol.for('OrdersFacade') as ServiceIdentifier<OrdersFacade>,
};
```

A type-only import emits nothing, so TD-0001's rule — no behaviour, not no
emitted JavaScript — is kept; the record is amended to say so. `contracts`
declares `inversify` in its `package.json` because `@nx/dependency-checks`
counts type-only imports.

**Classes in `core` carry `@injectable()`; every constructor parameter carries
`@inject(Token.$)`.** That includes parameters typed by a class: writing
`@inject(SomeClass)` means an `import type` cannot silently break the binding,
and esbuild, SWC and vitest resolve the graph without design-time metadata.

**Every binding is in singleton scope.** A domain's use cases, adapters and
facade are stateless or own long-lived state; a transient scope would duplicate
the actors a facade publishes. A binding that must be transient says so in a
comment.

**`core/src/lib/<name>-core.module.ts` holds `<name>CoreModule` and
`start<Name>`, and the `core` barrel exports those two things only.** The
module binds ports to adapters, use cases to themselves and `<Name>Facade.$`
from `contracts` to `Core<Name>Facade`:

```ts
export const ordersCoreModule = new ContainerModule(
  (options: ContainerModuleLoadOptions) => {
    options
      .bind(OrderRepositoryPort.$)
      .to(HttpOrderRepository)
      .inSingletonScope();
    options.bind(PlaceOrderUseCase).toSelf().inSingletonScope();
    options.bind(OrdersFacade.$).to(CoreOrdersFacade).inSingletonScope();
  },
);

export const startOrders = (container: Container): (() => void) => {
  const session = container.get(OrderSessionService);
  session.start();
  return () => session.stop();
};
```

The hook attaches transport policies and starts long-lived actors; it returns
the function that undoes exactly that, in reverse order.

_(Amended 2026-12-21 by TD-0027.)_ The hook starts long-lived actors only, and
its disposer stops them. It attaches no transport policy: an interceptor that
needs the domain's state is bound by `<name>CoreModule` with
`options.bind(HttpInterceptor.$).to(X).inSingletonScope()`, and the
`HttpTransport` adapter receives every such binding by multi-injection. The
`core` barrel still exports the module and the hook only.

This narrows TD-0002,
which let the barrel export `Core<Name>Facade`: with the class bound to the
token inside the module, no consumer needs it. The article's
`<name>ContainerModule` was not kept because a domain may have two modules
(`core` and `features`), and the name must say which.

**A facade carries no lifecycle.** _(Amended 2026-12-17.)_
Starting, stopping, initialising and disposing a domain belong to
`start<Name>` and the disposer it returns, which only the composition root
calls. A facade interface in `contracts` declares no `initialize`, `start`,
`stop`, `shutdown` or `dispose`: every consumer of the facade could otherwise
start or stop the domain. A real domain command that sounds like one ("restart
the device", "end the session") is its own facade command, returning nothing
or an outcome ([TD-0010](./TD-0010-commands-return-no-data.md)). The facade
token is never injected with a concrete class type
(`@inject(OrdersFacade.$) facade: CoreOrdersFacade`) to reach such a method.

**A domain module never binds another domain's token.** It injects
`OtherFacade.$` from that domain's `contracts` and leaves the binding to the
composition root, which loads both modules into one container (TD-0003). A
domain config port the application must implement (`OrdersConfigPort`) is
declared in that domain's `ports` library, as
`libs/orders/ports/src/lib/orders-config.port.ts`
([TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md);
[TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md),
row 4): the application imports it from `<prefix>/orders-ports` and binds its
config service to it without importing `core` for a type (TD-0005). A
workspace that declared the port in `contracts` moves the file and the import
path; the token's `Symbol.for` key and the bindings stay. _(Amended
2026-12-18: the port was declared in the domain's `contracts`.)_

**`features` may export `<name>FeaturesModule`** from
`features/src/lib/<name>-features.module.ts`, binding only screen-flow
factories that take facade tokens from `contracts`. It binds nothing from
`core`: what it needs from the domain it gets through the facade.

**Exactly one `Container` per application, created by `initAppContainer()` in
`apps/<app>/src/composition-root.ts`.** The function binds the shared
infrastructure adapters and the config ports, loads every domain's `core` and
`features` modules, calls each `start<Name>(container)` and returns
`{ container, dispose }`, where `dispose` runs the disposers in reverse and is
idempotent. The composition root is the only file in the workspace that imports
a `core` module or an infrastructure adapter; a `features` library or a screen
reaches a domain through the facade token. The `composition-root` generator
writes this file; it never overwrites one that exists.
_(Amended 2026-12-21 by TD-0027.)_ The root also binds the business-agnostic
interceptors of `shared/infrastructure` on `HttpInterceptor.$` before it loads
the domain modules, so they are the outermost; the order in which it loads
the domain modules is the order of their interceptors.

**The framework bridges are thin and live in the runtime packages.**
`@tactical-ddd/react` exports `DIProvider` (the container in an immutable
context), `useInjection(token)` (resolution memoised on the container and
the token) and `useContainer(select?)` — the container itself, or what
`select` makes of it, computed once per mount: a value read off a resolved
service, or a screen flow's machine built from its factory, which no single
token answers. The selector resolves; it never binds or loads. `@tactical-ddd/vue` exports `diPlugin` (provides the container
under the `DI_CONTAINER` injection key) and `useInjection(token)`.
`@tactical-ddd/lit` exports `provideContainer(element, container)` (the
container as a context for the element and everything below it, across shadow
roots) and `InjectionController` (a reactive controller that resolves the
token when its `value` is read). All three keep `inversify` as a peer
dependency and import only its types. The generated `features` library wraps
the bridge once and resolves `<Name>Facade.$` there: under React and Vue in
`use<Name>Facade()`, which screens call before handing the facade to
`useWatch`; under Lit in `<Name>FacadeController`, which an element keeps as a
field before handing the facade to a `WatchController` (TD-0008).

**The compiler, bundler and test-runner settings are part of the shape.** They
go to the generated `core` library and to a `features` library the generator
scaffolds — under the `react`, `react-native`, `vue` and `lit` presets. The
framework-agnostic preset (`none`) scaffolds nothing in `features`: there is
no bindings package to build the hook on, so the library gets no module, no
hook and none of the settings below. These libraries (screen-flow factories
are `@injectable()` classes too) set `experimentalDecorators` and
`emitDecoratorMetadata` in their `tsconfig.lib.json` and `tsconfig.spec.json`,
and a `target` below `es2022` is raised to it; an SWC-built library gets
`jsc.parser.decorators`, `jsc.transform.legacyDecorator` and
`jsc.transform.decoratorMetadata` in its `.swcrc` files. inversify 8 publishes
an `exports` map and nothing else, so `moduleResolution` must be one that
reads it (`bundler`, `node16`, `nodenext`); a library that inherits the
classic `node` resolution — the `contracts` libraries included, whose
type-only `ServiceIdentifier` import resolves the same way — gets `bundler`
next to an ES `module` kind, and `module: nodenext` with
`moduleResolution: nodenext` next to `commonjs` (TypeScript rejects `bundler`
there — TS5095 — and, from 5.8, accepts a `require()` of an ESM-only package
under `nodenext`); the spec config of that shape also sets `isolatedModules`,
which is how ts-jest compiles a `nodenext` config. inversify ships ESM only
and jest runs CommonJS, so the workspace's `jest.preset.js` lets `inversify`
and `@inversifyjs/*` through `transformIgnorePatterns` — written once, by
`init` or the first `domain` run, as the last entry of the preset object so
the Nx preset spread cannot override it; every library on the workspace preset
inherits it, and only a library in a workspace without the preset gets the
entry in its own `jest.config`. An application whose root spec runs under
jest and whose root imports `@tactical-ddd/core` as a value (its bus is live,
TD-0022) carries a list of its own in its `jest.config`: the container and the
kernel in one lookahead, a superset of the preset's, because a config's list
replaces the preset's rather than adding to it; the preset keeps naming the
container only, since no library imports the kernel as a value. Removing the
kernel from that list breaks the root spec. _(Amendment proposed
2026-12-18.)_ A `babel-jest` library compiles the two
packages with `@babel/preset-env` in a transform entry of its own — the preset
is added to the workspace's `devDependencies` when it manages no version of
it. esbuild and vitest need only `experimentalDecorators`, because every
parameter carries `@inject`. Nothing imports `reflect-metadata`.

## Rejected alternatives

- **React Context or Vue `provide`/`inject` as the container.** No lifecycle,
  no scopes, and the business logic becomes tied to the framework's render
  tree; a use case could not be tested or run without it.
- **TSyringe.** Smaller, but no module concept: every application would list
  every binding of every domain, which is the file the modules exist to avoid.
- **Awilix.** Modules by convention and no decorators, but resolution by
  parameter name breaks under minification and a string key is not a
  `ServiceIdentifier<T>`, so the token loses its type.
- **A home-grown container.** More code than the domains it would serve, and
  no framework's lifecycle hooks map onto it.
- **Keep the token untyped and cast at the resolution site.** Every
  `container.get` and every `useInjection` would repeat the generic, and a
  wrong one would compile.
- **Export `Core<Name>Facade` from the barrel next to the module.** A
  consumer that can import the class will `new` it, and the module stops being
  the one place the domain is wired.
- **`features` binds what it needs from `core` itself.** Tried in the field: the
  constructors were written twice, the `core` barrel had to export its
  internals, and the feature library became the composition root of a domain it
  should only consume.
- **`inversify-react` and a Vue equivalent as dependencies.** They pin a
  container major, add hooks the architecture has no use for, and the bridge is
  fifteen lines.
- **Keep the container unnamed in the records.** The workspaces that tried
  diverged on every question this record answers.

## Consequences for code

- `contracts` and `ports` may
  `import type { ServiceIdentifier } from 'inversify'` and nothing else from
  it; a value import of `inversify` in either is a violation of TD-0001.
  _(Amended 2026-12-18.)_
- Inside `core`: classes carry `@injectable()`; every constructor parameter
  carries `@inject(Token.$)` (or `@inject(Class)`); every binding ends in
  `.inSingletonScope()` unless a comment says why not.
- `core/src/index.ts` is `export * from './lib/<name>-core.module'` and
  nothing else. Ports, adapters, use cases and `Core<Name>Facade` stay inside
  the library.
- `start<Name>(container)` is called once per application, after the modules
  are loaded and before the first screen; its disposer is kept and called on
  teardown.
- `features/src/index.ts` exports `<name>FeaturesModule` and the hook or
  composable `use<Name>Facade` — under Lit, the controller
  `<Name>FacadeController`; the module binds no class from `core`. Under the
  `none` preset the generator writes neither.
- `apps/<app>/src/composition-root.ts` is the only file that imports
  `<name>CoreModule`, `start<Name>`, `<name>FeaturesModule` or an adapter from
  `shared/infrastructure`. A React application mounts `DIProvider` with the
  container; a Vue application installs `diPlugin` with it; a Lit application
  calls `provideContainer` with it before the module that defines its root
  element is loaded.
- A domain's `package.json` (`contracts`, `ports`, `core`, `features`) declares
  `inversify`; the workspace declares it once, added by the generators only
  when it is absent, so a pinned range is never bumped. A declared major below
  8 is reported as a warning, and the libraries then declare the supported
  range rather than copy it: the generated code uses the v8 API
  (`ContainerModuleLoadOptions`, synchronous `load`).
- A sibling library is declared through the workspace protocol, never at its
  manifest version: `core` and `features` declare their domain's `contracts`,
  `core` and `infrastructure-<platform>` declare their context's `ports`
  from the first file that imports it (TD-0024),
  and in a package-manager workspace the `composition-root` generator declares
  `inversify` and every `core` and `features` library it loads in the
  application's `package.json`, as `workspace:*` (`*` under npm, which has no
  such protocol). An application that imports a context's `ports` declares it
  the same way (TD-0024). _(Amended 2026-12-18.)_ The root spec
  (TD-0003) is the one application file that imports a domain's `contracts`,
  for the `<Name>Facade.$` token; the application declares each such
  `contracts` package the same way, and the generator adds it with the spec.
  _(Amendment proposed 2026-12-18.)_
- `@tactical-ddd/react`, `@tactical-ddd/vue` and `@tactical-ddd/lit` list
  `inversify` in `peerDependencies` and import only types from it.
- Specs construct classes with `new` and hand-written doubles; decorators do
  not change how a class is tested. A spec that needs the container builds a
  fresh one and binds constants.

## Signals you are violating it

- `new Container(` outside `apps/*/src/composition-root.ts` or a spec.
- `container.load(` or `toDynamicValue(` in a `features` library,
  `container.get(` there outside a `useContainer` selector, or
  `new SomeCoreClass(` outside that class's `core` library.
- A `core` barrel exporting a `.facade`, `.use-case`, `.port`, `.repository`
  or `.resolver` file.
- `bind(<Other>Facade.$)` in a module of a different domain.
- A constructor parameter in `core` without `@inject` beside it.
- `import { … } from 'inversify'` (a value import) in a `contracts` or `ports`
  library. _(Amended 2026-12-18.)_
- A `*ConfigPort` declared in a `contracts` library. _(Amended 2026-12-18.)_
- `import 'reflect-metadata'` anywhere, or `inversify-react` in a
  `package.json`.
- A `Symbol.for(` token without `as ServiceIdentifier<`.
- `useInjection(` or `new InjectionController(` with an explicit type
  argument: the token already carries it.
- An `inversify` range below `^8` in a generated `package.json`.
- `initialize`, `start`, `stop`, `shutdown` or `dispose` declared on a
  `<Name>Facade` interface in `contracts`, or a facade token injected with a
  concrete class type. _(Amended 2026-12-17.)_

## Related

- [TD-0001](./TD-0001-contracts-contain-types-only.md) — the token, and the type-only import this record allows
- [TD-0002](./TD-0002-facade-is-the-only-public-surface.md) — the barrel this record narrows to the module and the start hook
- [TD-0003](./TD-0003-cross-domain-through-contracts.md) — why a module never binds another domain's token
- [TD-0004](./TD-0004-inward-dependencies-inside-core.md) — the module is the one file in `core` that names ports and adapters
- [TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md) — the config port the application implements
- [TD-0007](./TD-0007-generators-own-scaffolding.md) — the generators that write the module, the hook and the composition root
- [TD-0008](./TD-0008-value-and-freshness-are-one-state.md) — what a screen does with the facade `use<Name>Facade` returns
- [TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md) — the `ports` library that declares a domain's config port and takes the type-only `inversify` import
- [TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md) — the placement table: which module, or the composition root, binds each port
- [TD-0027](./TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md) — interceptors bound on `HttpInterceptor.$` by the core module or the root, not attached by the hook; amends the lifecycle text
