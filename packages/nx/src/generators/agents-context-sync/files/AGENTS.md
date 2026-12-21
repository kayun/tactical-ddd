# Architecture Guide for AI Agents

This workspace was scaffolded by **@tactical-ddd/nx** and follows a strict
Domain-Driven Design + Clean Architecture layout. The boundaries below are **not
conventions — they are enforced at lint time** by `@nx/enforce-module-boundaries`
(via project `tags`). Code that crosses a boundary fails `nx lint`.

Read this before adding or moving any file.

> Package names follow `<%= prefix ? prefix + '/' : '' %><domain>-<layer>`
> (e.g. `<%= prefix ? prefix + '/' : '' %>auth-core`). Examples below use that form.

---

## TL;DR — the rules that matter

1. **Never hand-roll a library or domain.** Use the generators (see [§8](#8-adding-things-use-the-generators)). They create the right folders, `tags`, tsconfig, and boundary rules.
2. **The dependency rule points inward and never sideways.** A domain may depend on the shared kernel and on *other domains' contracts only* — never on another domain's implementation.
3. **`contracts` = types only**, plus two kinds of inert constants: DI tokens and string `enum`s. No classes, no functions, no imports of implementations.
4. **`core` = framework-agnostic business logic.** No React, no DOM, no HTTP client instances — those are injected.
5. **A domain's only public surface is its facade** (declared in `contracts`, implemented in `core`). Consumers depend on the interface, never reach inside.
6. **When unsure where something goes, consult [§7](#7-where-do-i-put-) before writing it.**

### Allowed-dependency matrix

| From ↓ \ May import → | shared/contracts | shared/utils | `shared/infrastructure[-<p>]` | own contracts | own core | own ports | own `infrastructure-<p>` | another domain's **contracts** | another domain's core/ports/ui/features/infrastructure |
| --------------------- | :--------------: | :----------: | :---------------------------: | :-----------: | :------: | :-------: | :----------------------: | :----------------------------: | :----------------------------------------------------: |
| **shared/contracts** | — | ❌ | ❌ | — | — | — | — | — | — |
| **shared/utils** | ✅ | — | ❌ | — | — | — | — | — | — |
| **`shared/infrastructure[-<p>]`** | ✅ | ✅ | — | — | — | — | — | — | — |
| **`<domain>/contracts`** | ✅ | ❌ | ❌ | — | ❌ | ❌ | ❌ | ❌ | ❌ |
| **`<domain>/ports`** (`type:ports`) | ✅ | ❌ | ❌ | ✅ | ❌ | — | ❌ | ✅ | ❌ |
| **`<domain>/core`** | ✅ | ✅ | ❌ | ✅ | — | ✅ | ❌ | ✅ | ❌ |
| **`<domain>/ui[-<p>]`, `/features[-<p>]`** | ✅ | ✅ | ❌ | ✅ | ❌ | ❌ | ❌ | ✅ | ❌ |
| **`<domain>/infrastructure-<p>`** | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ | — | ✅ | ❌ |
| **`apps/<app>`** (`type:app`) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |

❌ = will fail `nx lint`. The shared kernel must stay business-agnostic; domains stay isolated from each other except through published contracts. On top of the matrix, a `platform:<p>` project only reaches projects of the same platform or of none (see [§3](#3-tags--boundaries-the-law)). `features` reaches its own domain through `<Name>Facade.$`; only the application — the composition root — imports a `core` or an infrastructure library. A `ports` library is imported only by its own `core` and `infrastructure-<p>`, by a `type:testing` library and by the application (TD-0024); it imports `contracts` and nothing else.

---

## 1. Philosophy

- **Bounded domains.** Each business domain (`auth`, `payments`, …) is a self-contained slice under `libs/<domain>/`. Domains don't know about each other's internals.
- **The Dependency Rule.** Dependencies point *inward*: UI → core → contracts. Inner layers never import outer ones; the framework lives at the edges.
- **Framework-agnostic core.** Business rules don't import React, the DOM, or concrete I/O. Anything external is an interface (a *port*) that gets an implementation injected via DI at the composition root.
- **Published language.** Domains talk to each other only through each other's `contracts` (interfaces, events, DTOs) — never by importing implementations.
- **Dev-time vs run-time.** Generators (`@tactical-ddd/nx`) scaffold and enforce; they are never imported by application code.

---

## 2. Workspace layout

```
apps/
  <app>/src/               # type:app  platform:<p> — the application itself
    composition-root.ts    # the one Container (initAppContainer)
    navigation/            # the root navigator and its root param list
    config/                # the config service implementing the config ports
libs/
  shared/                  # the Shared Kernel — global, business-agnostic
    contracts/             # scope:shared  type:contracts
    utils/                 # scope:shared  type:utils
    infrastructure/        # scope:shared  type:infrastructure                 (ports + pure JS only)
    infrastructure-<p>/    # scope:shared  type:infrastructure  platform:<p>   (shared-kernel --platforms)
    ui-<p>/                # scope:shared  type:ui  platform:<p>               (shared-kernel --platforms, web|native)
  <context>/               # one bounded context; the folder name is its domain:<name>
    contracts/             # scope:domain  domain:<name>  type:contracts
    ports/                 # scope:domain  domain:<name>  type:ports      (--layers=ports, or with --layers=infrastructure)
    core/                  # scope:domain  domain:<name>  type:core
    ui/                    # scope:domain  domain:<name>  type:ui  platform:<preset's>        (preset only)
    features/              # scope:domain  domain:<name>  type:features  platform:<preset's>  (preset only)
    ui-<p>/ features-<p>/  # scope:domain  domain:<name>  type:<layer>  platform:<p>         (--platform=<p>)
    infrastructure-<p>/    # scope:domain  domain:<name>  type:infrastructure  platform:<p>  (--layers=infrastructure)
```

`<p>` is `node`, `web` or `native`.

- Every directory directly under `libs/` is `shared` or a bounded context, and a
  context's folder name is its `domain:<name>` tag.
- Every library path has **exactly three segments** — `libs/<context>/<layer>` or
  `libs/shared/<layer>`. Run `domain` with `--directory=libs/<name>`.
- No `libs/web`, `libs/mobile`, `libs/server`, `libs/common` and no `libs/<app>`:
  a platform is a `-<p>` suffix on the layer, never a folder.
- **The application owns its own code.** The root navigator and its param list,
  the config service, the app's resources and `composition-root.ts` live in
  `apps/<app>/src`, not in a library. A library never imports from `apps/`.

The bounded contexts of this workspace are listed in
[`docs/context-map.md`](./docs/context-map.md), one row per `domain:<name>`.
The team keeps it: add the row in the change that creates the context, with
what it is responsible for, its libraries and who consumes it. No generator
edits it. Look there, not in this guide, for the
contexts that exist.

---

## 3. Tags & boundaries (the law)

Every library carries `tags` in its project manifest; the root ESLint config maps
them to import rules. The tag vocabulary:

- **Scope** — `scope:shared` (global infra) vs `scope:domain` (business logic).
- **Domain** — `domain:<name>` (e.g. `domain:auth`). A per-domain rule confines a
  domain to itself, the shared kernel, and other domains' `type:contracts`. This is
  what actually prevents `domain:auth` from importing `domain:payments` internals.
- **Type** — the layer: `type:contracts`, `type:ports`, `type:core`,
  `type:utils`, `type:infrastructure`, `type:ui`, `type:features`, and
  `type:app` for an application — the composition root, the only project that
  may import a `core` or an infrastructure library. `type:ports` is a context's
  `ports` library (TD-0024): it depends on `type:contracts` and `type:ports`
  only, and only `type:core`, `type:infrastructure`, `type:testing` and
  `type:app` may depend on it.
- **Platform** — `platform:node`, `platform:web` or `platform:native`, carried by
  every `<layer>-<platform>` library (`ui-web`, `features-native`,
  `infrastructure-node`, …), by a preset's unsuffixed `ui`/`features` (react, vue,
  lit → `platform:web`; react-native → `platform:native`; none → no platform tag)
  and by applications. `contracts`, `ports`, `core` and
  `shared/{contracts,utils,infrastructure}` never carry one: they run everywhere.

Platform rules:

- A `platform:*` project never depends on a project of another platform,
  directly or transitively (`notDependOnLibsWithTags` in the root ESLint config).
- An infrastructure library of a context is always `infrastructure-<platform>`,
  behind a port in its context's `ports` library (TD-0024); there is no
  unsuffixed `infrastructure` inside a context. Code that needs no platform SDK
  (ports and pure JS) stays in `core/src/lib/infrastructure/`.
- Every `platform:web` and `platform:native` project carries a `node:*`
  `no-restricted-imports` block in its own ESLint config. When code there needs a
  Node built-in, move it to a `-node` library behind a port — never relax the
  block.

**Do not edit tags by hand to "make a dependency work."** If you need a dependency
the rules forbid, the design is wrong — re-read [§6](#6-cross-domain-communication) and [§7](#7-where-do-i-put-).

---

## 4. The Shared Kernel (`libs/shared/*`)

Global building blocks reused everywhere. **No business logic.**

| Library | Put here | Never put here | May import |
| ------- | -------- | -------------- | ---------- |
| **shared/contracts** | Global interfaces & DI tokens: `HttpTransport` with its `HttpTransport.$` token, the `HttpInterceptor` type with its `HttpInterceptor.$` token and `HttpNext`, `HttpError` re-exported as a type from `@tactical-ddd/core`, the `EventBus` token, the port of any other business-agnostic shared adapter (there is no `libs/shared/ports`). Shared DTOs, API request/response shapes, global type aliases/enums. | Implementations, anything that imports another lib. | nothing |
| **shared/utils** | Pure, side-effect-free helpers: date/string/number/math, array/object transforms, type guards. | I/O, framework code, business rules. | shared/contracts |
| **shared/infrastructure** | Concrete adapters for cross-cutting tech that need no platform SDK (ports and pure JS): the `HttpTransport` adapter — `FetchHttpTransport` over the global `fetch` when the shared kernel scaffolded it, with its config port `FetchHttpTransportConfigPort` beside it (`fetch-http-transport-config.port.ts`, implemented by the application), or whatever already implements `HttpTransport` in an older workspace. `FetchHttpTransport` rejects with the kernel's `HttpError` and sends through every `HttpInterceptor.$` binding; a business-agnostic interceptor (`<x>.interceptor.ts`) lives here and is bound by the composition root (TD-0027). Query-client setup. | Types-only declarations, business/domain logic, a platform SDK or a Node built-in. | shared/contracts, shared/utils |
| **`shared/infrastructure-<p>`** | Adapters for cross-cutting tech that need the platform: storage over the device's API implementing a `shared/contracts` port, a Node HTTP agent. Tagged `platform:<p>`. | Business words, a re-export from `shared/infrastructure`. | shared/contracts, shared/utils, shared/infrastructure |
| **`shared/ui-<p>`** | The design system for one platform (web or native): presentational building blocks. Tagged `platform:<p>`. | Business words, imports of a domain library or of another platform. | shared/contracts, shared/utils, `shared/ui-<p>` |

---

## 5. Domain layers (`libs/<domain>/*`)

### `<domain>/contracts` — the domain's public boundary
- The domain's **facade interface** (`<Name>Facade`) and its DI token:
  `{ $: Symbol.for('<Name>Facade') as ServiceIdentifier<<Name>Facade> }`. The
  cast comes from a **type-only** import of `inversify` — the one thing a
  contracts library may import from the container package.
- **A facade carries no lifecycle.** Its interface declares no `initialize`,
  `start`, `stop`, `shutdown` or `dispose`; starting and stopping the domain is
  `start<Name>(container)` and the disposer it returns, called only by the
  composition root. A domain command that sounds like one (end the session) is
  its own facade command. Never inject `<Name>Facade.$` typed as
  `Core<Name>Facade`.
- A port another library implements (a platform adapter, the application's
  config) is **not** declared here: it goes to the context's `ports` library, described
  below (TD-0024). `contracts` is what other contexts and screens read.
- Domain events, DTOs, and the public types other domains are allowed to consume.
- **Types only**, plus DI tokens and string `enum`s (statuses, kinds — closed sets of published values). No behaviour. May import `shared/contracts`. Nothing may reach past this into `core`.

### `<domain>/ports` — the ports implemented outside core
*(created on demand: `--layers=ports`, or by a run that writes an infrastructure
layer when the context has none; a context with no platform adapter and no
config port has none)*

- The ports of this context that something **outside `core`** implements
  (TD-0024, TD-0025): a port an `infrastructure-<platform>` library implements
  (`src/lib/<x>.port.ts` — a storage, a device, a driver) and a config port the
  application implements (`src/lib/<x>-config.port.ts`). One port and its `$`
  token per file, re-exported from `src/index.ts`. A port whose adapter lives in
  `core/src/lib/infrastructure/` stays in `core/src/lib/application/ports/`.
- **Types and `$` tokens only**, as in `contracts`: no class, no function, no
  `*.spec.ts`. A port's signatures speak platform-neutral values (strings,
  numbers, DTOs from `contracts`) — never a domain object or a platform type.
- Tagged `scope:domain`, `domain:<name>`, `type:ports`: no `platform:*` tag, no
  platform suffix, at most one per context (`<%= prefix ? prefix + '/' : '' %><context>-ports`).
- May import `shared/contracts`, its own `contracts` and other domains'
  `contracts`, plus `import type { ServiceIdentifier } from 'inversify'` —
  nothing else.
- Imported only by its own `core` (which injects the port), its own
  `infrastructure-<platform>` (which implements it), a testing library and the
  application (which binds the adapter and implements the config ports) — never
  by `features`, `ui`, `utils`, `contracts`, the shared kernel or another
  context. The shared kernel has no `ports` library: the port of a
  business-agnostic shared adapter is declared in `shared/contracts`.
- A library's `package.json` declares `<%= prefix ? prefix + '/' : '' %><context>-ports` from the first file
  that imports it, not before: `@nx/dependency-checks` reports a declaration no
  file uses as well as a missing one, and `nx lint --fix` adds the missing one
  (TD-0024).

### `<domain>/core` — the business logic (framework-agnostic)
Pure domain logic + the facade implementation. Internally split into Clean
Architecture layers under `src/lib/`:

```
core/src/lib/
  domain/              # Entities, Value Objects, domain services — pure, no outward imports
  application/         # Use cases + the facade implementation (Core<Name>Facade)
    ports/             # <x>.port.ts — the ports core declares for itself, each with its $ token
  infrastructure/      # Adapters of application/ports that need only ports and pure JS
    resolvers/         # <x>.resolver.ts
    repositories/      # <x>.repository.ts
    adapters/          # <x>.adapter.ts
    interceptors/      # <x>.interceptor.ts — bound by <name>CoreModule, not exported
```

- **Inward only:** `domain` must not import `application` or `infrastructure`;
  `application` must not import `infrastructure`. Implementations are wired via DI
  at the composition root, not imported across layers. (Enforced by lint.)
- A **port** `core` needs (a repository, a gateway) is declared in
  `application/ports/<x>.port.ts` with its `$` token. Its adapter is
  `infrastructure/resolvers/<x>.resolver.ts`,
  `infrastructure/repositories/<x>.repository.ts` or
  `infrastructure/adapters/<x>.adapter.ts` when it uses only ports and pure JS.
- An adapter that needs a **platform SDK** (a browser API, a native module, a
  Node built-in) lives in `libs/<context>/infrastructure-<platform>`. It
  implements a port the context declares in `ports/src/lib/<x>.port.ts`,
  imported from `<%= prefix ? prefix + '/' : '' %><context>-ports` (TD-0024, TD-0025), imports no `core`,
  and is bound by `<name><Platform>InfrastructureModule`, which only the
  application's composition root loads. `core` injects the same token and never
  names the adapter.
- A **remote call** gets a port `type XPort = Resolver<In, Out>` in
  `application/ports/<x>.port.ts` and one resolver per endpoint in
  `infrastructure/resolvers/<x>.resolver.ts`. The resolver
  `extends HttpResolver` from `@tactical-ddd/core`, takes the transport by
  `@inject(HttpTransport.$)` — the token from `shared/contracts` — and passes
  it to `super` (TD-0016). Nothing outside `infrastructure` names a url, a verb
  or a status code.
- A failed `send` reaches the resolver as **`HttpError`** from
  `@tactical-ddd/core` (`status`, `body`, `method`, `url`). A resolver whose
  callers must tell failures apart overrides `failure(error, input)` and
  returns a failure its port file declares; `map` stays the success mapping.
  The use case turns that failure into an `Outcome` (TD-0010) and names no
  status code and no `HttpError` (TD-0027).
- An **HTTP interceptor that needs the domain's state** lives in
  `core/src/lib/infrastructure/interceptors/<x>.interceptor.ts`: it implements
  `HttpInterceptor` from `shared/contracts`, carries `@injectable()`, holds no
  session state (it reads it per request through a port), stays out of the
  barrel, and is bound by `<name>CoreModule` with
  `bind(HttpInterceptor.$).to(X).inSingletonScope()` — not by `start<Name>`.
  Interceptors run in binding order; that order changes by reordering
  bindings, never by a priority field (TD-0027). No generator writes one.
- **`Loadable` has one owner.** A value that must stay fresh is owned by a state
  or query port; that port's adapter in `core/src/lib/infrastructure/` creates
  every `Loadable`, in one mapping function, with `loading()`,
  `ready(value, stale?)` and `failed(reason, value?)` from `@tactical-ddd/core`
  — never an object literal. `catchError` belongs to that adapter and returns
  `failed(reason, lastValue)`, so a watch never ends on a failure. The facade
  returns the port's watch unchanged; use cases and repository ports never take
  or return a `Loadable` (TD-0008).
- **Dependency injection is inversify.** Classes carry `@injectable()`; every
  constructor parameter carries `@inject(Token.$)`, including class-typed ones;
  every binding is `.inSingletonScope()` unless a comment says why not.
- `core/src/lib/<name>-core.module.ts` holds **`<name>CoreModule`** — the
  domain's bindings (ports → adapters, use cases to themselves, `<Name>Facade.$`
  → `Core<Name>Facade`) as a deferred declaration the application loads — and
  **`start<Name>(container)`**, which starts long-lived actors (it attaches no
  interceptor) and returns the function that undoes it. **The `core` barrel exports
  those two things and nothing else**: `Core<Name>Facade`, use cases, ports and
  adapters stay inside the library.
- A module **never binds another domain's token**: it `@inject`s
  `OtherFacade.$` from that domain's `contracts` and the composition root
  satisfies it. A config port the application must implement is declared in
  this domain's `ports` as `src/lib/<x>-config.port.ts` (TD-0025).
- `core` never instantiates a `Container` (no `new Container()`, `load` or
  `get` outside the start hook and tests): bindings of one domain resolve
  against other domains' facades, so only one `Container`, at the
  application's composition root, can hold them all.
- A machine that models **business state** (a session, the stages of a sync run)
  lives in `core/src/lib/application`, its actor held by an application service
  and published through the facade as watches and commands.
- `core` may import `shared/contracts`, `shared/utils`, its own `contracts`, its
  own `ports`, and other domains' `contracts` — never `shared/infrastructure` or
  an infrastructure library: it reaches them through ports.

### `<domain>/ui` & `<domain>/features` *(generated only with `--preset`)*
- Under a preset they are unsuffixed `ui`/`features` with the preset's platform
  tag; with `--platform=<p>` they are `ui-<p>`/`features-<p>`, tagged
  `platform:<p>`. A context has at most one library per layer and platform.
- **ui**: presentational components/hooks — no business logic, no direct I/O.
- **features**: framework bindings — providers/context, hooks over the facade
  (`useWatch`), and **screen flows**: state that exists for a screen and dies with
  it (a wizard's steps, submit/retry), even when written as a machine. A screen
  flow reaches every domain, its own included, through facades from `contracts`;
  a business rule inside one is a leaked rule — the domain returns an outcome,
  the flow branches on it.
- **features never instantiates a `Container` either** — same rule as `core`.
  It exports **`<name>FeaturesModule`** (`src/lib/<name>-features.module.ts`),
  which binds only screen-flow factories resolved through facade tokens — never
  anything from `core` — and **`use<Name>Facade()`**, a hook (React) or
  composable (Vue) that resolves `<Name>Facade.$` through the bridge
  (`useInjection` from `@tactical-ddd/react` or `@tactical-ddd/vue`). Screens
  call it and hand the facade to `useWatch`. Under the `lit` preset the same
  job is done by **`<Name>FacadeController`**, a reactive controller over
  `InjectionController` from `@tactical-ddd/lit`: an element keeps it as a
  field and hands the facade to a `WatchController`.
- **Navigation stays in the app.** `features` exports from its barrel whatever
  the router needs about its own screens; a transition to a screen of another
  context is a prop or callback (`on<Event>`) the application wires. The root
  route list and the navigator live in `apps/<app>/src`.
- May import `shared/contracts`, `shared/utils`, `ui`, own `contracts`, and other
  domains' `contracts` — never own `core`: the domain is reached through `<Name>Facade.$`, and
  `<name>CoreModule` is loaded by the composition root only. `nx lint` rejects
  a `type:features` → `type:core` import.

### The composition root is the application
Exactly one `Container` per application, created by `initAppContainer()` in
`apps/<app>/src/composition-root.ts` (written by
`nx g @tactical-ddd/nx:composition-root <app>`): it binds the shared
infrastructure adapters (`HttpTransport.$` to the `HttpTransport` adapter —
`FetchHttpTransport` when the shared kernel scaffolded it) and the config
ports (`FetchHttpTransportConfigPort.$` beside that adapter, each context's
`<x>-config.port.ts`), then the business-agnostic interceptors of
`shared/infrastructure` on `HttpInterceptor.$`, so they run outermost (TD-0027),
loads every domain's `core`
module and the `features` module of the application's platform (a
`<name><Platform>InfrastructureModule` is loaded by hand, in an application on
that platform only) — the load order of the domain modules is the order of
their interceptors — calls each `start<Name>(container)` and returns
`{ container, dispose }` — `dispose` runs the disposers in reverse. **It is the
only file in the workspace that imports a `core` module or an infrastructure
adapter.** A React app mounts `<DIProvider container={container}>` from
`@tactical-ddd/react`; a Vue app installs `app.use(diPlugin, { container })` from
`@tactical-ddd/vue`; a Lit app calls `provideContainer(document.body, container)`
from `@tactical-ddd/lit` before the module that defines its root element is
loaded. Libraries declare bindings in `ContainerModule`s; only the
application instantiates the `Container` that resolves them.

---

## 6. Cross-domain communication

A domain may depend on another domain's **`contracts` only** (the published
language). Never import another domain's
`core`/`ports`/`ui`/`features`/`infrastructure`.

To use another domain:
1. Import its facade interface + token from `<%= prefix ? prefix + '/' : '' %><other>-contracts`.
2. Receive the implementation via **DI** — `@inject(PaymentsFacade.$)` in a
   `core` class, `useInjection(PaymentsFacade.$)` in a feature — and leave the
   binding to the composition root. Do not `new` it or import its `core`.

```ts
// ✅ allowed — depend on the abstraction
import { PaymentsFacade } from '<%= prefix ? prefix + '/' : '' %>payments-contracts';

@injectable()
export class CheckoutUseCase {
  constructor(@inject(PaymentsFacade.$) private readonly payments: PaymentsFacade) {}
}

// ❌ forbidden — importing another domain's implementation (fails nx lint);
// only apps/<app>/src/composition-root.ts loads a core module
import { paymentsCoreModule } from '<%= prefix ? prefix + '/' : '' %>payments-core';
```

For decoupled notifications, prefer **domain events** declared in `contracts` over
direct calls.

---

## 7. "Where do I put …?"

| You're adding… | Put it in | Notes |
| -------------- | --------- | ----- |
| An Entity / Value Object / domain service | `<domain>/core` → `src/lib/domain` | Pure; no framework/I/O. |
| A Use Case / application service | `<domain>/core` → `src/lib/application` | Orchestrates domain + ports. |
| The domain's public API (facade) **interface** | `<domain>/contracts` | `<Name>Facade` + DI token. |
| The facade **implementation** | `<domain>/core` → `src/lib/application` | `Core<Name>Facade implements <Name>Facade`. |
| A repository/gateway **port** `core` needs | `<domain>/core` → `src/lib/application/ports/<x>.port.ts` | With its `$` token; the adapter goes to `infrastructure`. |
| A resolver/repository/adapter using only ports and pure JS | `<domain>/core` → `src/lib/infrastructure/{resolvers,repositories,adapters}/` | `<x>.resolver.ts`, `<x>.repository.ts`, `<x>.adapter.ts`; wired via DI. |
| A remote call (one endpoint) | `<domain>/core` → `src/lib/infrastructure/resolvers/<x>.resolver.ts` | `extends HttpResolver` from `@tactical-ddd/core`, `@inject(HttpTransport.$)`; its port is `type XPort = Resolver<In, Out>` in `application/ports/<x>.port.ts` (TD-0016). A failure that callers tell apart comes from `failure(error, input)` as a failure the port declares; the use case names no status code (TD-0027). |
| An HTTP interceptor that needs the domain's state | `<domain>/core` → `src/lib/infrastructure/interceptors/<x>.interceptor.ts` | `@injectable()`, no session state, not exported; bound by `<name>CoreModule` on `HttpInterceptor.$`, not by `start<Name>`. No generator writes one (TD-0027). |
| A value that must stay fresh (a watch of `Loadable`) | `<domain>/core` → a state or query port in `src/lib/application/ports`, its adapter in `src/lib/infrastructure/` | The adapter creates `Loadable` with `loading()`/`ready()`/`failed()`; the facade returns the watch unchanged (TD-0008). |
| A **port** a platform adapter implements | `<domain>/ports` → `src/lib/<x>.port.ts` | With its `$` token, types only; `core` injects it. Never a `contracts` interface (TD-0024). |
| An adapter that needs a platform SDK | `<domain>/infrastructure-<platform>` | Its port is `libs/<context>/ports/src/lib/<x>.port.ts` (TD-0025); bound by `<name><Platform>InfrastructureModule`; imports no `core`. |
| A context's config **port** | `<domain>/ports` → `src/lib/<x>-config.port.ts` | Implemented by the application's config service in `apps/<app>/src`; bound by the composition root (TD-0025). |
| A domain-specific DTO / event / type | `<domain>/contracts` | If other domains consume it, it *must* live here. |
| A global DTO / API shape / interface | `shared/contracts` | Reused across domains. |
| A pure helper (format/parse/transform) | `shared/utils` | Or a domain-local helper inside `core` if domain-specific. |
| A global HTTP/WS adapter (no platform SDK) | `shared/infrastructure` | Implements a `shared/contracts` interface: the `HttpTransport` adapter (`FetchHttpTransport` when the shared kernel scaffolded it) implements `HttpTransport`; the composition root binds `HttpTransport.$` to it. |
| A business-agnostic HTTP interceptor | `shared/infrastructure` → `src/lib/<x>.interceptor.ts` | Implements `HttpInterceptor`; bound on `HttpInterceptor.$` by the composition root, before the domain modules load. No generator writes one (TD-0027). |
| A shared adapter's config **port** | beside the adapter, `<x>-config.port.ts`, exported from that library's `src/index.ts` | `FetchHttpTransportConfigPort` is one, when the shared kernel scaffolded `FetchHttpTransport`; implemented and bound by the application (TD-0025). |
| A global adapter that needs a platform SDK | `shared/infrastructure-<platform>` | Implements a `shared/contracts` interface; tagged `platform:<p>`. |
| A presentational component / hook | `<domain>/ui` | No business logic. |
| The root navigator, the config service, the app's resources | `apps/<app>/src` | Never moved into a library. |
| A screen transition into another context | a prop/callback (`on<Event>`) of the `features` screen | `features` exports what describes its own screens; the app composes the root. |
| A screen flow (wizard steps, submit/retry), a provider, a hook over the facade | `<domain>/features` | Talks to domains through facades only; no business rule inside. |
| A business-state machine (session, sync run) | `<domain>/core` → `src/lib/application` | Published through the facade as watches + commands. |
| A domain's DI bindings | `<domain>/core` → `src/lib/<name>-core.module.ts` | `<name>CoreModule` + `start<Name>`; `features` has `<name>FeaturesModule` for screen flows; neither instantiates a `Container`. |
| A hook/composable over the facade | `<domain>/features` | `use<Name>Facade()` over `useInjection(<Name>Facade.$)`. |
| The `Container` / composition root | `apps/<app>/src/composition-root.ts` | `initAppContainer()` loads every module, calls the start hooks, owns disposal. Generated by `composition-root`. |
| Something used by two domains | `shared/*` **or** each domain's `contracts` | If it's business language, prefer contracts + events; if it's generic infra, shared. |

If a piece doesn't fit any cell, the modeling is off — reconsider the boundary
rather than weakening a tag.

---

## 8. Adding things — use the generators

Do **not** create libraries by hand. The generators set up folders, tags,
tsconfig, boundary rules, and the facade scaffolding.

```bash
# A new bounded domain (libs/<name>/{contracts,core,...})
nx g @tactical-ddd/nx:domain <name> --directory=libs/<name>

# The ports library of an existing context (libs/<name>/ports)
nx g @tactical-ddd/nx:domain <name> --directory=libs/<name> --layers=ports

# A platform adapter library of an existing context (libs/<name>/infrastructure-<p>);
# it creates libs/<name>/ports when the context has none
nx g @tactical-ddd/nx:domain <name> --directory=libs/<name> --layers=infrastructure --platform=<node|web|native>

# (Re)scaffold the Shared Kernel, with platform libraries for web
nx g @tactical-ddd/nx:shared-kernel --platforms=web

# The application's composition root (one Container, every domain module loaded)
nx g @tactical-ddd/nx:composition-root <app> --preset=react
```

Add files *within* the generated layers by hand, following [§7](#7-where-do-i-put-).

---

## 9. Conventions

- **Barrels.** Each library's public surface is its `src/index.ts`. Export only
  what is meant to be public; consumers import from the package entry, never deep
  paths into another library.
- **Facade naming.** Interface `<Name>Facade` in `contracts`; implementation
  `Core<Name>Facade` in `core/src/lib/application`.
- **File roles (TD-0023).** A file's role is the last dotted segment of its name.
  The most used: `.interface.ts`, `.dto.ts`, `.event.ts`, `.enum.ts`, `.type.ts`
  (contracts); `.entity.ts`, `.value-object.ts`, `.error.ts` (domain);
  `.facade.ts`, `.use-case.ts`, `.port.ts`, `.event-handler.ts` (application);
  `.resolver.ts`, `.repository.ts`, `.adapter.ts`, `.interceptor.ts` (infrastructure); `.module.ts`;
  `.testing.ts`. No synonyms (`.types.ts`, `.usecase.ts`). A `.port.ts` is in
  `core/src/lib/application/ports/`, in the context's `ports` library, or
  beside the shared adapter it configures — never in `contracts`. This is the
  default the generators write; the
  workspace may record its own scheme instead. The full table is TD-0023 in the
  decision records linked under [Architecture decisions](#architecture-decisions).
- **Module naming.** `<name>CoreModule` + `start<Name>` in
  `core/src/lib/<name>-core.module.ts`; `<name>FeaturesModule` in
  `features/src/lib/<name>-features.module.ts`; `use<Name>Facade` next to it.
- **Dependencies.** A library's `package.json` declares a workspace sibling
  (`<context>-ports`, `<context>-contracts`, …) from the first file that
  imports it, and nothing its sources do not import: `@nx/dependency-checks`
  reports an unused declaration as well as a missing one, and `nx lint --fix`
  adds the missing one (TD-0024).
- **Decorators.** `core` compiles with `experimentalDecorators` and
  `emitDecoratorMetadata` (set by the generator); no `reflect-metadata` import.
- **Module format.** Match the workspace's module system in barrel re-exports
  (ESM workspaces use explicit `.js` import extensions; the generators already do
  this — keep it consistent).
- **Bundler/strict.** Libraries build with `tsc` and `strict: true`. Keep types
  honest; don't loosen `tsconfig` to dodge errors.
- **Tests.** Co-locate `*.spec.ts` with the code; `core` is framework-agnostic and
  unit-testable without mounting a UI.

---

## 10. Do / Don't

**Do**
- Run `nx lint <project>` after changes — it is the source of truth for boundaries.
- Depend on interfaces (`contracts`); inject implementations via DI.
- Keep `core` free of framework and I/O specifics.
- Add new domains/libs through the generators.

**Don't**
- Import another domain's `core`/`ui`/`features` (use its `contracts`).
- Put business logic in `shared/*`, or a `class`/`function` in any `contracts`.
- Import outer layers from inner ones inside `core`.
- Give a facade a lifecycle (`initialize`, `start`, `stop`, `shutdown`,
  `dispose`) — that is `start<Name>` and its disposer, called by the composition
  root.
- Read a status code or `HttpError` in a use case — the resolver's `failure`
  turns it into a failure the port declares.
- Attach an interceptor in `start<Name>` or give it a priority field — it is
  bound on `HttpInterceptor.$`, and the order of bindings is its order.
- Import a Node built-in in a `platform:web`/`platform:native` project, or create
  a library outside `libs/<context>/<layer>` and `libs/shared/<layer>`.
- Edit `tags` or relax ESLint boundaries to force a forbidden import.

---

<!-- tactical-ddd:adr-index:start -->
## Architecture decisions

The reasoning behind the rules above — the alternatives that were rejected, and
the signals that a rule has been broken — is recorded in
[`docs/adr/td`](./docs/adr/td/README.md).

Read the record that covers what you are about to change: what a layer may
import, what a facade exposes, where a shared module lives, or how boundaries are
enforced. Those files are generated from `@tactical-ddd/nx` and must not be
edited here; refresh them with `nx g @tactical-ddd/nx:agents-context-sync`.

Decisions specific to this product — which database is authoritative, how
sessions are secured, what the sync engine guarantees — belong in `docs/adr/`
without the `TD-` prefix, and may be revisited without touching the library.
<!-- tactical-ddd:adr-index:end -->

