# TD-0017 — inversify is the container, and the application is its composition root

- **Status:** accepted
- **Date:** 2026-11-05
- **Scope:** how a domain's classes are registered for dependency injection, what the `core` and `features` barrels export, where the one `Container` lives, and how React, Vue and Lit reach it

## Context

A domain's bindings have to be declared somewhere and resolved by something.
Left unnamed, every workspace answers the open questions on its own — which
container, which decorators, whether the barrel exports the facade class,
where the hooks over the facade come from — and the answers drift.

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

**A DI token is the `Symbol.for` + `$` constant of
[TD-0001](./TD-0001-contracts-contain-types-only.md), typed as
`ServiceToken<T>` from `@tactical-ddd/core`, the shape of inversify's
`ServiceIdentifier<T>`.** The cast lives beside the token, in the `contracts`
or `ports` file of the type it keys, and imports the type from the kernel
those libraries already declare, so neither depends on the container
package; `container.bind`, `container.get` and `@inject` take the token as
inversify's own identifier and infer `T` from it.

**From 0.6.0 the key names its owner: `Symbol.for('<context>/<Name>')`, where
`<context>` is the `domain:` tag of the library that declares the token
([TD-0019](./TD-0019-libraries-are-organised-by-bounded-context.md)), and
`Symbol.for('shared/<Name>')` in the shared kernel** — `orders/OrdersFacade`,
`orders/ClockPort`, `shared/HttpTransport`, `shared/EventBus`. `Symbol.for`
reads one registry global to the JavaScript realm: two contexts that each
declare a `ClockPort` with the bare key `'ClockPort'` would hold the same
symbol, and binding one would answer the other's `container.get`. The prefix
keeps the tokens of two contexts apart while every file that names a token
still gets the same symbol:

```ts
import type { Facade, ServiceToken } from '@tactical-ddd/core';

export type OrdersFacade = Facade<{ … }>;

export const OrdersFacade = {
  $: Symbol.for('orders/OrdersFacade') as ServiceToken<OrdersFacade>,
};
```

The import is type-only and emits nothing, so a `contracts` or `ports` library
keeps holding no behaviour.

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
module binds ports to adapters, use cases to themselves, the domain's HTTP
interceptors on `HttpInterceptor.$`
([TD-0027](./TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md))
and `<Name>Facade.$` from `contracts` to `Core<Name>Facade`. With the class
bound to the token inside the module, no consumer needs it:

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

The hook starts the domain's long-lived actors and returns the function that
stops them, in reverse order; calling it twice stops nothing twice. It
attaches nothing to the transport. The generated hook also resolves
`<Name>Facade.$` once, so a missing binding fails at start-up rather than on
the first screen. The module is named for its library (`<name>CoreModule`,
`<name>FeaturesModule`) because a domain may have two.

**A facade carries no lifecycle.** Starting, stopping, initialising and
disposing a domain belong to `start<Name>` and the disposer it returns, which
only the composition root calls. A facade interface in `contracts` declares no
`initialize`, `start`, `stop`, `shutdown` or `dispose`: every consumer of the
facade could otherwise start or stop the domain. A real domain command that
sounds like one ("restart the device", "end the session") is its own facade
command, returning nothing or an outcome
([TD-0010](./TD-0010-commands-return-no-data.md)). The facade token is never
injected with a concrete class type
(`@inject(OrdersFacade.$) facade: CoreOrdersFacade`) to reach such a method.

**A domain module never binds another domain's token.** It injects
`OtherFacade.$` from that domain's `contracts` and leaves the binding to the
composition root, which loads both modules into one container
([TD-0003](./TD-0003-cross-domain-through-contracts.md)). A config port the
application implements is declared in the domain's `ports` library
([TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md);
[TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md),
row 4), so the application binds its config service to it without importing
`core` for a type.

**`features` may export `<name>FeaturesModule`** from
`features/src/lib/<name>-features.module.ts`, binding only screen-flow
factories that take facade tokens from `contracts`. It binds nothing from
`core`: what it needs from the domain it gets through the facade.

**Exactly one `Container` per application, created by `initAppContainer()` in
`composition-root.ts` at the application's source root.** The function
creates the container and binds, before any module is loaded, the event bus
([TD-0022](./TD-0022-one-event-bus-per-composition-root.md)), the shared
infrastructure adapters, the config ports and the business-agnostic
interceptors of `shared/infrastructure` (TD-0027). It then loads the domains'
modules, calls each `start<Name>(container)` and returns
`{ container, dispose }`, where `dispose` runs the disposers in reverse and is
idempotent. The order in which it loads the domain modules is the order of
their interceptors (TD-0027).

The `composition-root` generator writes this file and never overwrites one
that exists; for an existing root it lists, in a warning, the modules that
root does not load. In a root it creates:

- it loads every domain's `<name>CoreModule`, by context name, then, of each
  domain's `features` libraries, the one of the application's platform, else a
  platform-free one
  ([TD-0020](./TD-0020-platform-specific-layers-are-separate-libraries.md),
  [TD-0021](./TD-0021-platform-boundaries-are-tag-rules.md)); a `features`
  library of another platform is left out and logged, and an application with
  no platform tag and several candidates gets none, with a warning;
- it binds `HttpTransport.$` to `FetchHttpTransport` and
  `FetchHttpTransportConfigPort.$` to a config whose `baseUrl` the application
  sets, when the workspace has the shared contracts and its
  `shared/infrastructure` holds and exports that adapter; otherwise the two
  bindings are written as comments
  ([TD-0026](./TD-0026-the-shared-kernel-scaffolds-a-fetch-http-transport.md));
- it loads no `infrastructure-<platform>` module and binds no domain config
  port: those are the application's to add.

The composition root is the only non-testing file in the workspace that
imports a `core` module or an infrastructure adapter; a `features` library or
a screen reaches a domain through the facade token
([TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md)).

**The framework bridges are thin and live in the runtime packages.**
`@tactical-ddd/react` exports `DIProvider` (the container in an immutable
context), `useInjection(token)` (resolution memoised on the container and the
token) and `useContainer(select?)` — the container itself, or what `select`
makes of it, computed once per mount: a value read off a resolved service, or a
screen flow's machine built from its factory, which no single token answers.
The selector resolves; it never binds or loads. `@tactical-ddd/vue` exports
`diPlugin` (provides the container under the `DI_CONTAINER` injection key) and
`useInjection(token)`. `@tactical-ddd/lit` exports
`provideContainer(element, container)` (the container as a context for the
element and everything below it, across shadow roots) and
`InjectionController` (a reactive controller that resolves the token when its
`value` is read). The bridges type their tokens with `ServiceToken<T>` from
`@tactical-ddd/core`, the type the tokens are cast to; all three keep
`inversify` as a peer dependency and import only its types. The generated
`features` library wraps the bridge once and resolves `<Name>Facade.$` there:
under React and Vue in `use<Name>Facade()`, under Lit in
`<Name>FacadeController`. A screen hands what the facade publishes to
`useWatch` or a `WatchController`
([TD-0008](./TD-0008-value-and-freshness-are-one-state.md)). Under the
framework-agnostic preset (`none`) the generator writes nothing into
`features`: there is no bindings package to build the hook on.

**The compiler and test-runner settings are part of the shape.** A project
that compiles `@injectable()` classes builds with `experimentalDecorators` and
`emitDecoratorMetadata`, and resolves `inversify`, which publishes an
`exports` map only, with an `exports`-aware `moduleResolution`. inversify and
`@tactical-ddd/*` packages ship ESM only, so a jest project compiles
inversify — and the kernel and the framework bindings, where the project
imports them as values — instead of skipping them with the rest of
`node_modules`. The generators write these settings into what
they create; nothing imports `reflect-metadata`.

**Every module has a spec beside it that loads it into a fresh container.**
A library that declares a `*.module.ts` has `<module-file>.spec.ts` beside it
— `orders-core.module.ts` has `orders-core.module.spec.ts`,
`orders-infrastructure-web.module.ts` has
`orders-infrastructure-web.module.spec.ts`
([TD-0023](./TD-0023-a-files-role-is-in-its-name.md)). The spec builds a
`new Container()`, calls `container.load(<module>)` and resolves what the
module binds; the `core` spec resolves the facade:

```ts
const container = new Container();
container.load(ordersCoreModule);
expect(container.get(OrdersFacade.$)).toBeInstanceOf(CoreOrdersFacade);
```

A module that binds nothing yet asserts that `load` does not throw. The
change that adds a binding to a module adds the line that resolves it to the
module's spec. A dependency the module does not bind itself (`HttpTransport.$`,
`EventBus.$`, a config port) is bound in the spec as a double with
`toConstantValue`; the spec never loads another library's module or the
composition root. It is a test fixture, not a second root: one container per
test, only the module beside it, imported by nothing. It is therefore the one
file outside `composition-root.ts` and a `type:testing` library that may
import a `*.module.ts`, call `container.load(` and call `container.get(`,
including in a `features` library. A module library never needs
`passWithNoTests`; a library with a test runner and no code yet (`shared/utils`,
a shared `ui-<platform>`) keeps it.

## Rejected alternatives

- **React Context or Vue `provide`/`inject` as the container.** No lifecycle,
  no scopes, and the business logic becomes tied to the framework's render
  tree; a use case could not be tested or run without it.
- **TSyringe.** Smaller, but no module concept: every application would list
  every binding of every domain, which is the file the modules exist to avoid.
- **Awilix.** Modules by convention and no decorators, but resolution by
  parameter name breaks under minification and a string key is not a
  `ServiceToken<T>`, so the token loses its type.
- **A home-grown container.** More code than the domains it would serve, and
  no framework's lifecycle hooks map onto it.
- **Type tokens with inversify's `ServiceIdentifier<T>`.** The same shape,
  but `contracts` and `ports` would import from, and declare, the container
  package to type an inert constant; the kernel's `ServiceToken<T>` keeps
  them on the one package they already depend on.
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
- **A start hook that attaches transport policies.** It would reach the
  interceptor point only through the concrete adapter class, which `core` may
  not name, and make teardown part of every domain's lifecycle for something
  the container composes (TD-0027).
- **`inversify-react` and a Vue equivalent as dependencies.** They pin a
  container major, add hooks the architecture has no use for, and the bridge is
  fifteen lines.
- **Keep the container unnamed in the records.** The workspaces that tried
  diverged on every question this record answers.

- **No spec for a module until the team writes one** (`passWithNoTests` on
  every library created without a spec). The module is a real subject from the
  first run; a dropped facade binding or an adapter bound to the wrong port
  surfaced only in an application's root spec, or never when no application
  loads the module yet, and the key would also hide a module spec deleted by
  mistake.
- **A module spec that loads the other modules its bindings depend on.** It
  would test the wiring of several libraries and import modules across
  library boundaries
  ([TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md));
  a constant double keeps it about one module.

## Consequences for code

- A token is cast `as ServiceToken<X>` with
  `import type { ServiceToken } from '@tactical-ddd/core'`, merged into the
  file's type import of the kernel when it has one. `contracts` and `ports`
  import nothing from `inversify`; a value import of it in either is also a
  violation of TD-0001.
- Inside `core`: classes carry `@injectable()`; every constructor parameter
  carries `@inject(Token.$)` (or `@inject(Class)`); every binding ends in
  `.inSingletonScope()` unless a comment says why not.
- `core/src/index.ts` is `export * from './lib/<name>-core.module'` and
  nothing else. Ports, adapters, use cases, interceptors and
  `Core<Name>Facade` stay inside the library.
- `start<Name>(container)` is called once per application, after the modules
  are loaded and before the first screen; its disposer is kept and called on
  teardown.
- `features/src/index.ts` exports `<name>FeaturesModule` and the hook or
  composable `use<Name>Facade` — under Lit, the controller
  `<Name>FacadeController`; the module binds no class from `core`. Under the
  `none` preset the generator writes neither.
- `composition-root.ts` is the only file that imports `<name>CoreModule`,
  `start<Name>`, `<name>FeaturesModule`, an `infrastructure-<platform>` module
  or an adapter from `shared/infrastructure`. A React application mounts
  `DIProvider` with the container; a Vue application installs `diPlugin` with
  it; a Lit application calls `provideContainer` with it before the module
  that defines its root element is loaded.
- A library declares in its `package.json` what its files import. `contracts`
  declares `@tactical-ddd/core`; `core` its `contracts`,
  `@tactical-ddd/core` and `inversify`; a scaffolded `features` its
  `contracts`, `inversify` and the bindings package; an
  `infrastructure-<platform>` library `inversify`. A `ports` library declares
  nothing until its first port, which brings `@tactical-ddd/core`. A generator
  never removes an `inversify` an earlier release declared there; a library that
  imports its context's `ports` declares it from its first file that does
  (TD-0024).
- The workspace declares `inversify` once, added by the generators only when
  it is absent, so a pinned range is never bumped. A declared major below 8 is
  reported as a warning, and the libraries then declare the supported range
  rather than copy it: the generated code uses the v8 API
  (`ContainerModuleLoadOptions`, synchronous `load`).
- A sibling library is declared through the workspace protocol (`workspace:*`,
  or `*` under npm, which has no such protocol), never at its manifest
  version. In a package-manager workspace the `composition-root` generator
  declares in the application's `package.json` what a root it creates imports
  — `inversify`, every `core` and `features` library it loads, the kernel and
  the shared contracts with the live bus, the shared infrastructure with the
  live transport — and, with the root spec
  ([TD-0003](./TD-0003-cross-domain-through-contracts.md)), each domain
  `contracts` package that spec imports a facade token from. Beside an
  existing root it declares nothing: what that root imports is the
  application's.
- `@tactical-ddd/react`, `@tactical-ddd/vue` and `@tactical-ddd/lit` list
  `inversify` in `peerDependencies` and import only types from it.
- A token key is `'<context>/<Name>'` in a library tagged `domain:<context>`
  and `'shared/<Name>'` in a library tagged `scope:shared`; the generators
  write it so. A workspace created before 0.6.0 is moved by the migration
  `context-scoped-tokens`: it prefixes each unprefixed declaration in a tagged
  library and every other `Symbol.for(` of that key in the workspace, specs
  and applications included; a bare key declared by two owners is prefixed at
  each declaration and its other uses are logged, not guessed.
- A workspace created before 0.6.0 typed its tokens with inversify's
  `ServiceIdentifier`; the migration `kernel-service-token` moves every file
  of a `scope:domain` or `scope:shared` library (its `contracts`, `ports`, a
  port in `core`, the shared infrastructure's config port) whose type-only `ServiceIdentifier`
  import serves only token casts to the kernel's `ServiceToken` (merged into
  an existing kernel type import) and declares `@tactical-ddd/core` where the
  manifest lacks it, keeping `inversify` and logging the `nx lint --fix`
  that removes it from a library none of whose files imports it. A file that uses `ServiceIdentifier`
  otherwise is logged and left.
- Specs construct classes with `new` and hand-written doubles; decorators do
  not change how a class is tested. A spec that needs the container builds a
  fresh one and binds constants.
- Every `libs/**/src/lib/*.module.ts` in a library with a test target has a
  sibling `*.module.spec.ts` of the same base name that imports `Container`
  from `inversify` and the module from its sibling file, calls
  `new Container()`, `container.load(<module>)` and at least one `expect`;
  the `core` one resolves `<Name>Facade.$`. Every token a module binds is
  resolved in its spec once it is bound. A module library's jest or vitest
  config carries no `passWithNoTests`. A module added to a library comes with
  its spec in the same change; a deleted module takes its spec with it.

## Signals you are violating it

- `new Container(` outside `composition-root.ts`, a spec or a `type:testing`
  library.
- `container.load(` or `toDynamicValue(` in a `features` library,
  `container.get(` there outside a `useContainer` selector — a
  `*.module.spec.ts` loading the module beside it excepted — or
  `new SomeCoreClass(` outside that class's `core` library.
- A `core` barrel exporting a `.facade`, `.use-case`, `.port`, `.repository`,
  `.resolver` or `.interceptor` file.
- `bind(<Other>Facade.$)` in a module of a different domain.
- A constructor parameter in `core` without `@inject` beside it.
- Any import from `inversify` in a `contracts` or `ports` library.
- A `*ConfigPort` declared in a `contracts` library.
- `import 'reflect-metadata'` anywhere, or `inversify-react` in a
  `package.json`.
- A `Symbol.for(` token without `as ServiceToken<`.
- `useInjection(` or `new InjectionController(` with an explicit type
  argument: the token already carries it.
- An `inversify` range below `^8` in a generated `package.json`.
- `initialize`, `start`, `stop`, `shutdown` or `dispose` declared on a
  `<Name>Facade` interface in `contracts` or on a role it is the intersection of, or a facade token injected with a
  concrete class type.
- A start hook or its disposer that names `HttpInterceptor` or the transport.
- A `Symbol.for('<Name>')` token key without its owner prefix (`<context>/`
  or `shared/`).

- A `*.module.ts` under `libs/**` with no sibling `*.module.spec.ts` in a
  library that has a `test` target; a `*.module.spec.ts` without
  `container.load(` or without `expect(`; a `core` module spec without
  `container.get(<Name>Facade.$)`.
- A diff adding `bind(` to a `*.module.ts` without touching its
  `*.module.spec.ts`.
- A `*.module.spec.ts` importing a `*.module` other than its sibling, or
  `composition-root`; `container.load(` or an import of a `*.module` in any
  other `libs/**` file outside a `type:testing` library.
- `passWithNoTests` in the jest or vitest config of a library that has a
  `*.module.ts`.

## Related

- [TD-0001](./TD-0001-contracts-contain-types-only.md) — the token, and the type-only import
- [TD-0003](./TD-0003-cross-domain-through-contracts.md) — why a module never binds another domain's token; the root spec
- [TD-0008](./TD-0008-value-and-freshness-are-one-state.md) — what a screen does with what the facade publishes
- [TD-0010](./TD-0010-commands-return-no-data.md) — a lifecycle-sounding command is a facade command
- [TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md) — the tag rule that makes the composition root the only consumer of `core`
- [TD-0019](./TD-0019-libraries-are-organised-by-bounded-context.md) — the `domain:` tag whose value prefixes a token key
- [TD-0020](./TD-0020-platform-specific-layers-are-separate-libraries.md), [TD-0021](./TD-0021-platform-boundaries-are-tag-rules.md) — which `features` library an application of a platform loads
- [TD-0022](./TD-0022-one-event-bus-per-composition-root.md) — the bus the root binds first
- [TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md) — the `ports` library that declares a domain's config port
- [TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md) — which module, or the composition root, binds each port
- [TD-0026](./TD-0026-the-shared-kernel-scaffolds-a-fetch-http-transport.md) — the transport the root binds
- [TD-0027](./TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md) — interceptors bound by the core module or the root
