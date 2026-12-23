[![npm version](https://img.shields.io/npm/v/@tactical-ddd/nx)](https://www.npmjs.com/package/@tactical-ddd/nx)
[![npm downloads](https://img.shields.io/npm/dm/@tactical-ddd/nx)](https://www.npmjs.com/package/@tactical-ddd/nx)
[![license](https://img.shields.io/npm/l/@tactical-ddd/nx)](https://github.com/kayun/tactical-ddd/blob/main/LICENSE)
[![CI](https://github.com/kayun/tactical-ddd/actions/workflows/ci.yml/badge.svg)](https://github.com/kayun/tactical-ddd/actions/workflows/ci.yml)
[![codecov](https://codecov.io/gh/kayun/tactical-ddd/branch/main/graph/badge.svg)](https://codecov.io/gh/kayun/tactical-ddd)

# @tactical-ddd/nx

`@tactical-ddd/nx` is a collection of Nx generators for scaffolding and enforcing Domain-Driven Design (DDD) architectures inside your Nx monorepo.

The suite is being built out incrementally. Generators currently available:

- [`init`](#init-generator) — the recommended starting point: bootstraps the whole workspace (generator defaults, module-boundary lint rules, the Shared Kernel, and an optional framework preset — React, React Native or Vue) in one step.
- [`shared-kernel`](#shared-kernel-generator) — scaffolds the Shared Kernel, the agnostic foundation reused by every other module.
- [`domain`](#domain-generator) — scaffolds a bounded business domain (its `contracts`/`core`/`ui`/`features`/`infrastructure` layers) and wires up cross-domain isolation.
- [`composition-root`](#composition-root-generator) — writes an application's composition root: the one inversify `Container` that loads every domain's modules.

## Init Generator

The `init` generator is the **one-shot bootstrap** for a Tactical DDD workspace. Run it once, right after creating your Nx workspace, and it wires up everything the rest of the ecosystem relies on. It is a composing generator — it does not duplicate logic, but orchestrates the lower-level pieces:

1. **Workspace generator defaults** — persists shared options into `nx.json` so they are configured **once** and Nx injects them automatically into later generator invocations, so you never have to retype them. Two groups are written: the organization `prefix` plus `linter`/`unitTestRunner` for our own `@tactical-ddd/nx` generators, and the same `bundler`/`linter`/`unitTestRunner` choices for the built-in `@nx/js:library` generator — so even a hand-rolled `nx g @nx/js:library` already matches the conventions. The matching framework library defaults are added only under the corresponding preset: `@nx/react:library` for `react`, `@nx/react-native:library` for `react-native` (without a `bundler` — Metro is fixed — and with `jest`/`none` as the only test runners), and `@nx/vue:library` for `vue` (whose `bundler` is `vite`/`none` and whose only test runners are `vitest`/`none`, so anything else you chose is coerced). The `lit` preset writes no defaults of its own — Nx ships no Lit plugin, so its libraries are `@nx/js:library` ones:

   ```jsonc
   // nx.json
   {
     "generators": {
       "@tactical-ddd/nx": {
         "shared-kernel": {
           "prefix": "@my-org",
           "linter": "eslint",
           "unitTestRunner": "jest",
         },
       },
       "@nx/js:library": {
         "bundler": "none",
         "linter": "eslint",
         "unitTestRunner": "jest",
       },
       // Added only with `--preset=react`:
       "@nx/react:library": {
         "bundler": "none",
         "linter": "eslint",
         "unitTestRunner": "jest",
       },
       // Added only with `--preset=react-native` (no `bundler` — Metro is fixed):
       "@nx/react-native:library": {
         "linter": "eslint",
         "unitTestRunner": "jest",
       },
       // Added only with `--preset=vue` (`bundler`: vite/none, runner: vitest/none):
       "@nx/vue:library": {
         "bundler": "none",
         "linter": "eslint",
         "unitTestRunner": "vitest",
       },
     },
   }
   ```

2. **Module-boundary lint rules** — populates `@nx/enforce-module-boundaries` in the root ESLint config with the full Tactical DDD dependency graph (`depConstraints`). This enforces the allowed dependency directions between scopes/layers _and_ the absence of circular dependencies. Both flat config (`eslint.config.*`) and legacy `.eslintrc.*` are detected and updated via AST manipulation. See [Module Boundaries & Isolation Rules](#module-boundaries--isolation-rules).

3. **Shared Kernel** — invokes the [`shared-kernel`](#shared-kernel-generator) generator to scaffold `libs/shared/{contracts,utils,infrastructure}`.

4. **Framework preset** _(optional)_ — configures the workspace for a UI framework:

   - `--preset=react` sets it up for React (web): the `@nx/react:library` defaults above are written, the `@nx/react` generator plugin is added, and the React runtime — `react`, `react-dom` and the [`@tactical-ddd/react`](https://www.npmjs.com/package/@tactical-ddd/react) bindings — is installed as a production dependency.
   - `--preset=react-native` sets it up for React Native: the `@nx/react-native:library` defaults above are written, the `@nx/react-native` generator plugin is added, and the native runtime — `react` and `react-native` — is installed as a production dependency. No `react-dom` (React Native renders to native views, not the DOM) and no `@tactical-ddd/react` web bindings.
   - `--preset=vue` sets it up for Vue 3: the `@nx/vue:library` defaults above are written, the `@nx/vue` generator plugin is added, and the Vue runtime — `vue` and the [`@tactical-ddd/vue`](https://www.npmjs.com/package/@tactical-ddd/vue) bindings — is installed as a production dependency. Vue ships compiler and runtime in the one package, so there is no second half to keep in step.
   - `--preset=lit` sets it up for Lit web components: no generator plugin is added — Nx ships none for Lit, and its libraries come from `@nx/js` — and the Lit runtime — `lit`, `@lit/context` and the [`@tactical-ddd/lit`](https://www.npmjs.com/package/@tactical-ddd/lit) bindings — is installed as a production dependency. `lit` and `@lit/context` are checked one by one, so a workspace that already uses Lit only gains the context package.

   With the default `--preset=none` the workspace stays framework-agnostic and no framework tooling is pulled in. In every case the framework runtime is added only when the workspace manages none of it yet, so an existing (possibly pinned) `react`/`react-dom`/`react-native`/`vue`/`lit` is never re-resolved or overwritten.

5. **Dependency check & install** — ensures the packages the configured and invoked generators rely on are present in the workspace `package.json`, installing any that are missing (via `addDependenciesToPackageJson`). Nx plugin versions are pinned to the workspace's Nx version. The set is scoped to your choices: `@nx/js` always; `@nx/eslint` + `@nx/eslint-plugin` when `linter: eslint`; `@nx/jest` or `@nx/vite` to match `unitTestRunner`; and the framework packages above when `preset: react` / `preset: react-native` / `preset: vue` / `preset: lit`. Already-installed packages are left untouched (never downgraded).

> Order matters and is handled for you: the Shared Kernel is generated first (in a fresh workspace the root ESLint config only exists after the first library is created), then the module-boundary rules are applied to it.

### Usage

```bash
nx g @tactical-ddd/nx:init --prefix=@my-org --linter=eslint --unitTestRunner=jest
```

For a React workspace, add the preset to also install `@tactical-ddd/react` and the React tooling:

```bash
nx g @tactical-ddd/nx:init --prefix=@my-org --linter=eslint --unitTestRunner=jest --preset=react
```

For a React Native workspace, use the `react-native` preset instead — it installs the `@nx/react-native` tooling and the `react`/`react-native` runtime:

```bash
nx g @tactical-ddd/nx:init --prefix=@my-org --linter=eslint --unitTestRunner=jest --preset=react-native
```

For a Vue 3 workspace, use the `vue` preset — it installs the `@nx/vue` tooling, `vue` and the `@tactical-ddd/vue` bindings. Vue libraries are tested with Vitest, so pair it with `--unitTestRunner=vitest`:

```bash
nx g @tactical-ddd/nx:init --prefix=@my-org --linter=eslint --unitTestRunner=vitest --preset=vue
```

For a Lit workspace, use the `lit` preset — it installs `lit`, `@lit/context` and the `@tactical-ddd/lit` bindings. Lit libraries are tested with Vitest too, so pair it with `--unitTestRunner=vitest`:

```bash
nx g @tactical-ddd/nx:init --prefix=@my-org --linter=eslint --unitTestRunner=vitest --preset=lit
```

When run interactively (or via Nx Console), the generator prompts for any required option that is not passed on the command line.

### Options

| Option            | Type     | Default       | Required | Description                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ----------------- | -------- | ------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `prefix`          | `string` | —             | Yes      | Organization prefix used for the generated library names, e.g. `@my-org`. Set once, reused by all generators.                                                                                                                                                                                                                                                                                                                              |
| `skillsDirectory` | `string` | —             | No       | Directory the plugin's agent skills are copied into, relative to the workspace root (e.g. `.claude/skills`). Passed to `agents-context-sync`, which records it in `nx.json` as its default so later syncs and migrations keep the skills current. Omitted or empty: no skill is written.                                                                                                                                                   |
| `sharedDirectory` | `string` | `libs/shared` | No       | Root folder the Shared Kernel libraries are generated into.                                                                                                                                                                                                                                                                                                                                                                                |
| `linter`          | `string` | —             | Yes      | Linter to configure for the generated libraries. One of `eslint`, `none`.                                                                                                                                                                                                                                                                                                                                                                  |
| `unitTestRunner`  | `string` | —             | Yes      | Unit test runner to set up. One of `jest`, `vitest`, `none`.                                                                                                                                                                                                                                                                                                                                                                               |
| `bundler`         | `string` | `none`        | No       | Bundler used to build the libraries. One of `none`, `swc`, `tsc`, `rollup`, `vite`, `esbuild`.                                                                                                                                                                                                                                                                                                                                             |
| `preset`          | `string` | `none`        | No       | Framework preset. `react` installs `@tactical-ddd/react` + the React (web) runtime and generator defaults; `react-native` installs `@nx/react-native` + the `react`/`react-native` runtime and generator defaults; `vue` installs `@nx/vue` + `@tactical-ddd/vue` + the `vue` runtime and generator defaults; `lit` installs `@tactical-ddd/lit` + the `lit`/`@lit/context` runtime. One of `none`, `react`, `react-native`, `vue`, `lit`. |

> The generator is idempotent: re-running it refreshes the `nx.json` defaults and module-boundary rules and safely skips Shared Kernel libraries that already exist.
>
> If the linter is set to `none` (no ESLint config in the workspace), the module-boundary step is skipped with a warning — there is no linter to enforce the graph.

## Shared Kernel Generator

The `shared-kernel` generator is designed to automatically deploy the **Shared Kernel** within your Nx monorepo. This forms the absolute foundation of the entire application architecture, containing completely agnostic (not tied to any specific business domain) code that is reused across all other modules in the system.

### Usage

To run the generator, execute the following command in the root of your workspace:

```bash
nx g @tactical-ddd/nx:shared-kernel
```

The generator checks for the existence of libraries before creating them, making it safe to run multiple times to restore missing kernel layers.

### Options

| Option           | Type       | Default       | Required | Description                                                                                                                                                                                                                                                                                                                                       |
| ---------------- | ---------- | ------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `directory`      | `string`   | `libs/shared` | Yes      | Root folder the shared kernel libraries are generated into. Keeping `libs/shared` is recommended.                                                                                                                                                                                                                                                 |
| `prefix`         | `string`   | —             | No       | Organization prefix used for the generated import paths, e.g. `@my-org`.                                                                                                                                                                                                                                                                          |
| `linter`         | `string`   | —             | Yes      | Linter to configure for the generated libraries. One of `eslint`, `none`.                                                                                                                                                                                                                                                                         |
| `unitTestRunner` | `string`   | —             | Yes      | Unit test runner to set up. One of `jest`, `vitest`, `none`.                                                                                                                                                                                                                                                                                      |
| `bundler`        | `string`   | `none`        | No       | Bundler used to build the libraries. One of `none`, `swc`, `tsc`, `rollup`, `vite`, `esbuild`.                                                                                                                                                                                                                                                    |
| `platforms`      | `string[]` | `[]`          | No       | Run-time platforms that get a shared infrastructure library (`libs/shared/infrastructure-<platform>`) and, for `web` and `native`, a shared design system (`libs/shared/ui-<platform>`), tagged `platform:<platform>` (TD-0020, TD-0021). A second run with another platform adds only that platform's libraries. Any of `node`, `web`, `native`. |

When run interactively (or via Nx Console), the generator prompts for any required option that is not passed on the command line. `platforms` is a multiselect prompt — "Which run-time platforms need shared infrastructure (and a shared ui for web/native)? Select none for a platform-agnostic kernel." — with three items:

- `node — Node.js adapters (shared/infrastructure-node)`
- `web — browser adapters and design system (shared/infrastructure-web, shared/ui-web)`
- `native — React Native adapters and design system (shared/infrastructure-native, shared/ui-native)`

Selecting none (the default) keeps the kernel platform-agnostic. Example with explicit flags:

```bash
nx g @tactical-ddd/nx:shared-kernel \
  --directory=libs/shared \
  --prefix=@my-org \
  --linter=eslint \
  --unitTestRunner=jest \
  --bundler=none \
  --platforms=web,native
```

> A second run with another platform (say `--platforms=node` later) adds only that platform's libraries; the ones that exist are left as they are.

> Note: the `contracts` library is always generated without a unit test runner — it holds only compile-time types — regardless of the `unitTestRunner` value, which applies to `utils` and `infrastructure`.

## Architecture & Folder Structure

The generator creates three core libraries inside the `libs/shared/` directory, plus one or two platform libraries per `--platforms` value:

```
libs/shared/
├── contracts/                  # Global types, DTOs, interfaces and DI tokens (no implementation)
├── utils/                      # Pure helpers and utility functions
├── infrastructure/             # Platform-free adapters (fetch wrappers, query-core configuration)
├── infrastructure-<platform>/  # Adapters over a platform SDK — one per --platforms value (node, web, native)
└── ui-<platform>/              # Shared design system — for web and native only
```

### 1. 📦 contracts

**Nx Tags:** `scope:shared`, `type:contracts`

This is the lowest and most abstract layer of the application. It establishes the "social contracts" between different parts of the system and the backend.

- **What's inside:** Global TypeScript interfaces, data types, validation schemas (Zod/Yup), API response shapes (DTOs), and global domain event structures.
- **Default Interfaces:** Ships with two foundational contracts — `HttpTransport` and `EventBus` (see [Default Contracts](#default-contracts) below).
- **Features:** This library is generated without a unit test runner (`unitTestRunner: 'none'`) because it contains strictly compile-time types and interfaces that carry no executable logic.
- **Import Rule:** It is strictly forbidden to import anything into this library from any other modules in the workspace. It depends on no workspace library; its type-only imports of `@tactical-ddd/core` (kernel types and the `ServiceToken` of its tokens) are declared in its `package.json`, and it imports nothing from `inversify`.

#### Default Contracts

The `contracts` library is not generated empty — it is seeded with two foundational contracts that the rest of the architecture (notably `libs/shared/infrastructure` and the composition root) is expected to implement or bind; the HTTP one also carries the `HttpInterceptor` type and its token (TD-0027). Each is an alias of a kernel type from `@tactical-ddd/core`, paired with a DI token (`Symbol.for(...)` cast to the kernel's `ServiceToken`), so it can be bound and resolved through the application's inversify container without leaking the concrete implementation. All are re-exported from the library barrel (`index.ts`):

```ts
import {
  EventBus,
  HttpInterceptor,
  HttpTransport,
} from '@my-org/shared-contracts';
import type {
  EventHandler,
  HttpError,
  HttpMethod,
  HttpNext,
  HttpQuery,
  HttpRequest,
} from '@my-org/shared-contracts';
```

| Interface         | DI Token            | Purpose                                                                                                                                                                                  |
| ----------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HttpTransport`   | `HttpTransport.$`   | The workspace's one transport port (TD-0016): the kernel port every `HttpResolver` speaks to, implemented once by [`FetchHttpTransport`](#3--infrastructure) in `shared/infrastructure`. |
| `HttpInterceptor` | `HttpInterceptor.$` | One policy on every request of the transport (TD-0027): multi-bound by a domain's core module or by the composition root; binding order, the first bound is the outermost.               |
| `EventBus`        | `EventBus.$`        | The application's one event bus (TD-0022): the kernel port, bound once by the [composition root](#composition-root-generator).                                                           |

No generic store is generated: a repository over platform storage is declared in a context's `core` and its storage port in the context's `ports` library, implemented by an `infrastructure-<platform>` adapter (TD-0025 row 3; TD-0012 rejects a generic `Store<TValue>` keyed by string).

An existing contracts library is never rewritten: when it lacks `http-transport.interface.ts` or `event-bus.interface.ts`, the generator prints an `info` hint naming what to add by hand, and an `http-client.interface.ts` or `store.interface.ts` of an earlier release may stay.

##### `HttpTransport`

`src/lib/interfaces/http-transport.interface.ts` holds the `HttpTransport` alias of the kernel port, the type-only re-export of the request types a resolver hands to it and the `HttpTransport.$` token (TD-0016). It also holds the `HttpInterceptor` alias of the kernel interceptor, its multi-bound `HttpInterceptor.$` token and the type-only re-exports of `HttpError` — the one error every transport rejects with — and `HttpNext`, the continuation an interceptor calls (TD-0027). Contracts hold types only (TD-0001): code that needs a value of `HttpMethod` imports the enum, and code that tests `instanceof HttpError` imports the class, from `@tactical-ddd/core`.

```ts
import type {
  HttpError,
  HttpInterceptor as KernelHttpInterceptor,
  HttpNext,
  HttpTransport as KernelHttpTransport,
  ServiceToken,
} from '@tactical-ddd/core';

/** What a resolver hands to the transport (TD-0016). Types only. */
export type { HttpRequest, HttpMethod, HttpQuery } from '@tactical-ddd/core';

/** The workspace's one transport port (TD-0016). */
export type HttpTransport = KernelHttpTransport;

/** DI token of the port (TD-0001, TD-0017). */
export const HttpTransport = {
  $: Symbol.for('shared/HttpTransport') as ServiceToken<HttpTransport>,
};

/** The continuation and the one error of the transport (TD-0027). Types only. */
export type { HttpError, HttpNext };

/** One policy applied to every request of the transport (TD-0027). */
export type HttpInterceptor = KernelHttpInterceptor;

/** DI token of the interceptors: multi-bound, every binding runs, in binding order. */
export const HttpInterceptor = {
  $: Symbol.for('shared/HttpInterceptor') as ServiceToken<HttpInterceptor>,
};
```

##### `EventBus`

`src/lib/interfaces/event-bus.interface.ts` holds the `EventBus` alias (the kernel port, narrowed by the facts a publisher or a subscriber deals with), the `EventHandler` re-export and the `EventBus.$` token, and nothing else (TD-0022). A class that publishes or subscribes injects `@inject(EventBus.$)`; it never constructs a bus.

```ts
import type {
  DomainEvent,
  EventBus as KernelEventBus,
  ServiceToken,
} from '@tactical-ddd/core';

export type { EventHandler } from '@tactical-ddd/core';

export type EventBus<TEvent extends DomainEvent = DomainEvent> =
  KernelEventBus<TEvent>;

/** DI token of the bus (TD-0022), typed like `HttpTransport.$`. */
export const EventBus = {
  $: Symbol.for('shared/EventBus') as ServiceToken<EventBus>,
};
```

### 2. 🛠 utils

**Nx Tags:** `scope:shared`, `type:utils`

A layer of general-purpose utilities designed to solve purely technical computation and data transformation tasks.

- **What's inside:** Pure functions for strings, arrays, date formatting, mathematical calculations, and custom domain-agnostic RxJS operators.
- **Features:** Functions in this library must not have side effects and must remain decoupled from the application state.
- **Import Rule:** Can only import types from `libs/shared/contracts`.

### 3. 🌐 infrastructure

**Nx Tags:** `scope:shared`, `type:infrastructure`

The platform-free I/O implementation layer: adapters for ports declared in `libs/shared/contracts`, written with pure-JS packages that run on every platform (TD-0020). It carries no `platform:*` tag and re-exports nothing from a platform variant.

- **What's inside:**
  - `FetchHttpTransport` (`src/lib/fetch-http-transport.adapter.ts`) — the workspace's one implementation of [`HttpTransport`](#httptransport), over the global `fetch` (TD-0016). It resolves the request's url against the configured base url with `new URL`, the base treated as a directory, and rejects with a `TypeError` — before any interceptor and before `fetch` — an absolute or `//` url and one that resolves outside the base (another origin, a path above the base path); it serialises the query and a JSON body, parses the response, and rejects with the kernel `HttpError` — status, body, method and the url without its query, never headers — when the server answers outside 2xx, or with an `HttpError` whose `cause` is the parse error when the body is not the JSON it claims to be. A network failure passes through as `fetch` threw it. The constructor receives every `HttpInterceptor.$` binding by optional multi-injection and `send` runs through `interceptTransport` in binding order, the first bound being the outermost; `meta` reaches the interceptors and is never sent. A resolver that must tell failures apart overrides its `failure` hook and translates the `HttpError` into a failure declared in its port file; the use case turns that into an outcome and names no status code (TD-0016, TD-0027, TD-0026).
  - A business-agnostic interceptor (`src/lib/<x>.interceptor.ts`, `@injectable()`, stateless) may be added here by hand and is bound by the composition root; no generator writes one (TD-0027).
  - `FetchHttpTransportConfigPort` (`src/lib/fetch-http-transport-config.port.ts`) — the adapter's config port, `getFetchHttpTransportConfig(): { baseUrl: string; headers?: Record<string, string> }`, declared beside the adapter and implemented by the application over its own config service. It is read on every request.
  - Further platform-free configurations, e.g. `@tanstack/query-core` / base cache providers.
- **Bindings:** nothing here binds itself; the composition root binds both tokens:

  ```ts
  container.bind(HttpTransport.$).to(FetchHttpTransport).inSingletonScope();
  container.bind(FetchHttpTransportConfigPort.$).toConstantValue({
    getFetchHttpTransportConfig: () => ({ baseUrl: 'https://api.example.com' }),
  });
  // a shared interceptor, bound before the domain modules load (outermost):
  // container.bind(HttpInterceptor.$).to(<X>Interceptor).inSingletonScope();
  ```

- **Dependencies:** its `package.json` declares the shared contracts library, `inversify` and `@tactical-ddd/core` — what the generated files import. The adapter's spec is deleted when `unitTestRunner` is `none`.
- **Existing library:** the two files are written only into a library this run creates. An existing `libs/shared/infrastructure` is not written to; the generator prints an `info` hint naming the files to add by hand, or the library keeps the transport it has (TD-0026). A new `shared/infrastructure` next to a contracts library of an earlier release that has no `http-transport.interface.ts` still gets both files, and the generator prints a `warning` that the library will not compile until that file is added with `HttpTransport.$` and `HttpInterceptor.$` and exported from the barrel (TD-0016, TD-0027).
- **Import Rule:** Can freely import contracts from `libs/shared/contracts`, pure helpers from `libs/shared/utils` and other shared infrastructure.

### 4. 🔌 `infrastructure-<platform>` / `ui-<platform>`

**Nx Tags:** `scope:shared`, `type:infrastructure` (or `type:ui`), `platform:<platform>`

Written only for the platforms passed to `--platforms`. Code that needs a platform SDK lives here, never in the platform-free libraries above (TD-0020):

- **`libs/shared/infrastructure-<platform>`** (`node`, `web`, `native`) — adapters over a platform SDK (browser storage such as `localStorage`/`IndexedDB`, a keychain, Sentry-style SDK wrappers, Node.js modules), each implementing a port from `libs/shared/contracts`, with no business word in a file name or export. They are bound in one `ContainerModule`, `shared<Platform>InfrastructureModule` (e.g. `sharedWebInfrastructureModule` in `src/lib/shared-infrastructure-web.module.ts`), which only the composition root of an application on that platform loads.
- **`libs/shared/ui-<platform>`** (`web`, `native`) — the shared presentational components (design system) of that platform.

### Layout, context map and file roles

- **Layout by context** (TD-0019): every folder directly under `libs/` is `shared` or a bounded context, which is the `domain:<name>` tag of every library below it. Library paths have exactly three segments — `libs/<context>/<layer>`, `libs/shared/<layer>` — and a platform is a `-<platform>` suffix of the layer (`infrastructure-web`, `ui-native`), never a folder.
- **Context map** (TD-0019): `docs/context-map.md` is created once by the `agents-context-sync` generator (which `init` runs), with a title, a link to TD-0019 and the table header `Context | Responsible for | Libraries | Consumers`. The rows — one per context — belong to the team: a map that already has content is never rewritten, and no generator run, `domain` included, adds or edits a row.
- **File roles** (TD-0023): every file a generator writes ends in a role suffix — `.interface.ts`, `.port.ts`, `.facade.ts`, `.use-case.ts`, `.module.ts`, `.adapter.ts`, `.testing.ts`, … — or is `index.ts`, `use-*.ts` or `.gitkeep`. The full table is in [TD-0023](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0023-a-files-role-is-in-its-name.md); it is the default convention, and a workspace may record its own scheme in its `docs/adr/`.

## Module Boundaries & Isolation Rules

The generator automatically tags these projects with `scope:shared`. In your root linter configuration (`eslint.config.js`), strict boundaries are enforced for these tags:

1. **Isolation from Business Logic:** Code inside `libs/shared/*` never and under no circumstances can import code from business domains (`libs/auth/*`, `libs/payments/*`, etc.). The shared kernel is completely isolated from business logic.
2. **Linear Layer Dependencies:** A strict hierarchy is maintained within the kernel itself:
   - `contracts` knows about no one.
   - `utils` only knows about `contracts`.
   - `infrastructure` knows about both `contracts` and `utils`.
   - In a context, `ports` knows only `contracts`; `core` and `infrastructure-<platform>` meet in it (TD-0024).

Every project carries one `scope:*` and one `type:*` tag; a domain library also carries `domain:<name>`, and a platform-bound project carries one `platform:*` tag. These are the rules `init`, `shared-kernel`, `domain` and `composition-root` write into `@nx/enforce-module-boundaries`; every boundary between projects is a tag rule.

### Type tags

Each type tag may depend only on the listed types (`onlyDependOnLibsWithTags`):

| Source tag            | May depend on                                                                                                                                                                                       |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `type:contracts`      | `type:contracts`                                                                                                                                                                                    |
| `type:ports`          | `type:contracts`, `type:ports` — the types and tokens of ports an adapter outside `core` implements (TD-0024)                                                                                       |
| `type:utils`          | `type:contracts`, `type:utils`                                                                                                                                                                      |
| `type:infrastructure` | `type:contracts`, `type:utils`, `type:ports`, `type:infrastructure`                                                                                                                                 |
| `type:core`           | `type:contracts`, `type:utils`, `type:ports`, `type:core` — infrastructure only through the ports of its context's `ports` library (TD-0018, TD-0024)                                               |
| `type:ui`             | `type:contracts`, `type:utils`, `type:ui`                                                                                                                                                           |
| `type:features`       | `type:contracts`, `type:utils`, `type:ui`, `type:testing`, `type:features` — the lint boundary forbids `core` and infrastructure; the domain is reached through `<Name>Facade.$` (TD-0017, TD-0018) |
| `type:testing`        | `type:contracts`, `type:utils`, `type:ports`, `type:infrastructure`, `type:core`, `type:ui`, `type:testing` — a test-time composition root                                                          |
| `type:app`            | every type except `type:app`: the application, whose `src/composition-root.ts` is the only non-testing code that depends on `core` and infrastructure (TD-0018)                                     |

### Platform tags

`platform:web`, `platform:native` and `platform:node` (TD-0020, TD-0021) are carried by `<layer>-<platform>` libraries, by the unsuffixed `ui`/`features` a framework preset writes (`react`, `vue`, `lit` → `platform:web`; `react-native` → `platform:native`; `none` → no tag) and by applications. `contracts`, `ports`, `core`, `shared/contracts`, `shared/utils` and `shared/infrastructure` never carry one. A project carries at most one platform tag: a library meant for two platforms carries none, which already means "every platform".

Three constraints keep the platforms apart. They use `notDependOnLibsWithTags` only, so they are checked transitively — a web library cannot reach a Node library through an agnostic one either:

```js
// depConstraints of @nx/enforce-module-boundaries
[
  {
    sourceTag: 'platform:web',
    notDependOnLibsWithTags: ['platform:node', 'platform:native'],
  },
  {
    sourceTag: 'platform:native',
    notDependOnLibsWithTags: ['platform:node', 'platform:web'],
  },
  {
    sourceTag: 'platform:node',
    notDependOnLibsWithTags: ['platform:web', 'platform:native'],
  },
];
```

Every generator that writes a `platform:*` project also writes these constraints, each only when no constraint with its source tag exists yet — so a workspace's own extension of an entry (for example `bannedExternalImports: ['react-native', 'react-native-*']` on `platform:web`) survives every later run. The generators write no `bannedExternalImports`; that list is the workspace's to keep.

### Node built-ins in web, native and platform-free projects

The project graph cannot see a Node built-in, so it is the one boundary that is a path rule. Every `platform:web` and `platform:native` project with an ESLint config gets this block in its own flat config, through the `@nx/eslint` AST helpers. So does every platform-free `type:core`, `type:contracts` and `type:ports` library — a context's (written by `domain`) and `shared/contracts` (written by `shared-kernel`) — since each is imported on every platform; `shared/infrastructure` does not get it (TD-0021):

```js
{
  files: ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx'],
  ignores: ['**/*.spec.*', '**/*.test.*'],
  rules: {
    'no-restricted-imports': ['error', { patterns: [{
      group: ['node:*'],
      message: 'Node built-in: not available in a browser or React Native bundle (TD-0021).',
    }] }],
  },
}
```

Specs run in Node and are left out, and bare names (`fs`, `crypto`) are not rejected because bundlers alias them to polyfills. In flat config the later block replaces the rule's options, so the block goes first in the project's config and the generator joins the `node:*` group into every source block of the project that already turns `no-restricted-imports` on (`core`'s layering blocks included). A block the user adds later over the same files must repeat the `node:*` pattern. A Node built-in needed by browser, React Native or platform-free code belongs in a `-node` library behind a port in the context's `ports` or in `shared/contracts`.

### Upgrading to 0.6.0

Workspaces created with an earlier version get the new boundaries through a migration:

```bash
nx migrate @tactical-ddd/nx@0.6.0
nx migrate --run-migrations
```

`0-6-0-boundaries-by-tags` removes `type:core` and `type:infrastructure` from the `type:features` constraint and `type:infrastructure` from the `type:core` constraint, adds the `type:app` constraint when it is missing and tags `type:app` on the applications that own a `src/composition-root.ts`. It adds the `type:ports` constraint when missing and appends `type:ports` to the `type:core`, `type:infrastructure`, `type:testing` and `type:app` lists without replacing them; it moves no port and logs where TD-0024 puts them — `libs/<context>/ports/src/lib/<x>.port.ts`, a library `nx g @tactical-ddd/nx:domain <context> --layers=ports` creates (ADR-0007). It then adds the `platform:web`/`native`/`node` constraints when missing, tags `platform:<p>` on `-node`/`-web`/`-native` libraries, on preset `ui`/`features` libraries and on classifiable composition-root apps, and adds the `node:*` block to the own ESLint config of every `platform:web` and `platform:native` project and every `type:core`, `type:contracts` and `type:ports` library (projects without one are logged). It never removes a tag, a second run changes nothing, and a workspace without a module boundary rule is skipped. Run `nx run-many -t lint` afterwards: an import of `core` or infrastructure from a `features` library is now an error. A composition root written before 0.6.0 is not rewritten — add the event bus lines by hand (see [Composition Root Generator](#composition-root-generator)).

## Domain Generator

The `domain` generator scaffolds a single **bounded business domain** (e.g. `auth`, `payments`, `beneficiaries`) under `libs/[domain-name]/`. Each domain is isolated from every other domain and depends only on the Shared Kernel and — for collaboration — the **public contracts** of other domains.

It generates one library per selected layer, tags each with `scope:domain` plus its layer type and a domain tag (`domain:<name>`), and registers a per-domain module-boundary constraint that enforces the isolation described below.

### Layers

The `--layers` option selects which layers to generate — any of `contracts`, `core`, `ui`, `features`, `infrastructure`, `ports` (default: `contracts,core`):

| Layer            | Tags                                                         | Purpose                                                                                                                                                                                                 |
| ---------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contracts`      | `scope:domain`, `type:contracts`                             | Domain-specific types and events. The domain's **public surface**: the `<Name>Facade` type and its typed DI token. No `platform:*` tag.                                                                 |
| `core`           | `scope:domain`, `type:core`                                  | Pure business logic — entities, value objects, use cases, private ports — plus the domain's `ContainerModule` and `start<Name>` — the domain's lifecycle; the facade has none. No `platform:*` tag.     |
| `ui`             | `scope:domain`, `type:ui`, the preset's `platform:*`         | Presentational components. Generated with the framework matching `--preset` (see below); `ui-<platform>` with `--platform=<platform>`.                                                                  |
| `features`       | `scope:domain`, `type:features`, the preset's `platform:*`   | Framework bindings over the facade (`use<Name>Facade`), screen flows and their `ContainerModule`. Generated with the framework matching `--preset`; `features-<platform>` with `--platform=<platform>`. |
| `infrastructure` | `scope:domain`, `type:infrastructure`, `platform:<platform>` | Adapters over a platform SDK, each implementing a port from the context's `ports`. Always written as `infrastructure-<platform>`; a context has no unsuffixed `infrastructure` (TD-0020).               |
| `ports`          | `scope:domain`, `type:ports`                                 | The types and tokens of the ports a platform adapter or the application implements (TD-0024). Created when `--layers` has `ports` or `infrastructure` and the library is missing. No `platform:*` tag.  |

#### What the domain generator writes

Dependency injection is [inversify](https://inversify.io/) (v8), per TD-0017:

- `contracts/src/lib/interfaces/<name>-facade.interface.ts` — the `<Name>Facade` type and its token `{ $: Symbol.for('<name>/<Name>Facade') as ServiceToken<<Name>Facade> }` (a type-only import of `@tactical-ddd/core`; `contracts` imports nothing from `inversify`).
- `core/src/lib/application/<name>.facade.ts` — `@injectable() class Core<Name>Facade implements <Name>Facade`.
- `core/src/lib/<name>-core.module.ts` — `<name>CoreModule`, a `ContainerModule` binding `<Name>Facade.$` to `Core<Name>Facade` in singleton scope (ports → adapters and use cases go in the same callback), and `start<Name>(container)`, which starts the domain's long-lived actors and returns the function that stops them. `start<Name>` and its disposer are the domain's lifecycle, called only by the composition root; the `<Name>Facade` interface declares no `initialize`/`start`/`stop`/`shutdown`/`dispose` method (TD-0017). An HTTP interceptor that needs the domain's state is bound in the same callback on `HttpInterceptor.$` and lives in `core/src/lib/infrastructure/interceptors/<x>.interceptor.ts`, outside the barrel; no generator writes it, and `start<Name>` attaches no interceptor (TD-0027, TD-0017).
- `core/src/index.ts` — exports the module and the hook, **nothing else**: the facade class, use cases, ports and adapters stay inside the library.
- `infrastructure-<platform>/src/lib/<name>-infrastructure-<platform>.module.ts` — `<name><Platform>InfrastructureModule` (e.g. `paymentsNodeInfrastructureModule`), the one `ContainerModule` binding the context's platform adapters (`*.adapter.ts`) to the ports its `ports` library declares. It never imports `core`, and only the composition root of an application on that platform loads it.
- `ports/src/index.ts` — an empty barrel; the library's `package.json` declares nothing until the first port is written by hand in `ports/src/lib/<x>.port.ts`, and its tsconfig gets the exports-aware `moduleResolution` of `contracts` (ADR-0007).
- Every `platform:web` and `platform:native` library and every `core`, `contracts` and `ports` library the run writes gets the [`node:*` block](#node-built-ins-in-web-native-and-platform-free-projects) in its own ESLint config, and the platform constraints are added to the root config when missing.
- `features/src/lib/<name>-features.module.ts` (React, React Native and Vue presets) — `<name>FeaturesModule`, an empty `ContainerModule` for screen-flow factories bound over facade tokens; `features/src/lib/hooks/use-<name>-facade.ts` (React) or `features/src/lib/composables/use-<name>-facade.ts` (Vue) — `use<Name>Facade()`, built on `useInjection` from `@tactical-ddd/react`/`@tactical-ddd/vue`.
- `inversify` is declared in each library's `package.json` and added to the workspace only when it manages no version yet (a major below 8 is reported, not rewritten); the `@tactical-ddd/react`/`vue`/`lit` bindings are added for a `features` layer on the same terms.
- The `core` (and `features`) tsconfigs get `experimentalDecorators`, `emitDecoratorMetadata`, a `moduleResolution` that honours `exports` (`bundler` next to an ES `module`, `nodenext` for both options next to `commonjs`) and, when set below it, a `target` of `es2022`; an SWC-built library gets the matching `.swcrc` flags, and the workspace's `jest.preset.js` lets jest compile `inversify` (ESM only) through `transformIgnorePatterns` — written once, by `init` or the first `domain` run, so every library on the preset inherits it (a library in a workspace without the preset gets the entry in its own `jest.config`); a `babel-jest` library gets a transform entry for it as well, and `@babel/preset-env` is added to the workspace's `devDependencies` when it declares none. The `contracts` tsconfigs get the same `moduleResolution`: their type-only `ServiceToken` import of the kernel has to resolve too.

> The `--preset` chosen (inherited from the `nx.json` defaults written by [`init`](#init-generator)) decides how the `ui`/`features` layers are generated:
>
> - `react` — React (web) libraries via `@nx/react`; a DOM lib is left in the library `tsconfig`.
> - `react-native` — React Native libraries via `@nx/react-native` (native views, no DOM lib).
> - `vue` — Vue 3 libraries via `@nx/vue` (SFCs, Vitest). Its two options are narrower than the workspace-wide ones, so `unitTestRunner` becomes `vitest` or `none` and `bundler` becomes `vite` or `none`.
> - `lit` — Lit web-component libraries via `@nx/js` (Nx ships no Lit plugin), with a DOM lib in the lib and spec `tsconfig`s and a jsdom Vitest environment. `lit` ships ES modules only, which jest does not load, so `unitTestRunner` becomes `vitest` or `none`. The `features` library gets a `<Name>FacadeController` — a reactive controller over `InjectionController` from `@tactical-ddd/lit` — where the other presets get `use<Name>Facade()`. The generator writes no Lit-specific compiler option: an element that uses Lit's decorators sets `useDefineForClassFields: false` itself.
> - `none` (default) — framework-agnostic `@nx/js` libraries, with a DOM lib added to the `tsconfig` for browser globals.
>
> The framework generator (`@nx/react` / `@nx/react-native` / `@nx/vue`) is loaded lazily only when its preset is selected, so the plugin never hard-depends on any of them. For the React presets the matching runtime (`react`/`react-dom` or `react`/`react-native`) is added centrally, only when the workspace manages none of it yet; under `vue` the runtime is left to `@nx/vue:library`, which declares `vue` itself and keeps an existing version; under `lit` there is no framework generator, so `lit` and `@lit/context` are added centrally, each only when the workspace manages none yet.

### Platforms

`--platform` selects the run-time platform of the `ui`, `features` and `infrastructure` libraries a run writes (TD-0020). It is one of `preset`, `node`, `web`, `native` and has no default. The interactive prompt — "Which run-time platform are the ui, features and infrastructure libraries for?" — lists:

- `preset` — "The preset's platform (unsuffixed ui and features)"
- `node` — "Node.js (server, CLI, worker)"
- `web` — "Web (browser, web components)"
- `native` — "Native (React Native)"

The value decides the libraries (`preset` is offered first and behaves exactly like omitting the option, ADR-0005):

- **Omitted or `preset`** (the same thing): the preset's platform, with unsuffixed `ui` and `features` libraries (`react`, `vue`, `lit` → `web`; `react-native` → `native`; `none` → no platform).
- **`node`, `web`, `native`**: suffixed `ui-<platform>` and `features-<platform>` libraries, tagged `platform:<platform>`.
- `infrastructure` is always written as `infrastructure-<platform>` with the effective platform, never unsuffixed.
- A value that contradicts the preset while `ui` or `features` is written is rejected, and so is `infrastructure` with no effective platform (no `--platform` under `--preset=none`).
- A rerun adds only the libraries that are missing: a context has at most one library per layer and platform.

```bash
nx g @tactical-ddd/nx:domain payments --directory=libs/payments --layers=contracts,core,infrastructure --platform=node
```

### Cross-domain isolation (published-language)

The generator injects a per-domain `@nx/enforce-module-boundaries` constraint so that a `domain:<name>` library may depend only on:

- its **own** domain (`domain:<name>`),
- the **Shared Kernel** (`scope:shared`),
- and the **public contracts of any other domain** (`type:contracts`).

This is the **published-language** pattern: a domain may depend on another domain's _abstraction_ (its contracts), but never on its _implementation_ (`core`/`ui`/`features`/`infrastructure-<platform>`). The implementation stays hidden inside the domain and is provided across boundaries via dependency injection wired up in the composition root. Importing another domain's `core` fails the lint boundary check.

### Usage

```bash
nx g @tactical-ddd/nx:domain payments --directory=libs/payments
```

`prefix`, `linter`, `unitTestRunner` and `preset` are inherited from the `nx.json` defaults written by [`init`](#init-generator), so in a bootstrapped workspace only the domain name (and directory) are needed. Example with explicit flags:

```bash
nx g @tactical-ddd/nx:domain payments \
  --directory=libs/payments \
  --prefix=@my-org \
  --layers=contracts,core,features \
  --preset=react \
  --linter=eslint \
  --unitTestRunner=jest \
  --bundler=tsc
```

### Options

| Option           | Type       | Default          | Required | Description                                                                                                                                                                                                                                                                           |
| ---------------- | ---------- | ---------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`           | `string`   | —                | Yes      | Domain name, also the `domain:<name>` tag. Passed as the first positional argument.                                                                                                                                                                                                   |
| `directory`      | `string`   | —                | Yes      | Root folder the domain libraries are generated into, e.g. `libs/payments`.                                                                                                                                                                                                            |
| `layers`         | `string[]` | `contracts,core` | Yes      | Architectural layers to generate. Any of `contracts`, `core`, `ui`, `features`, `infrastructure`, `ports`. `infrastructure` is a platform adapter library and needs a platform: `--platform`, or the preset's (TD-0020); a run that writes it creates `ports` when missing (TD-0024). |
| `platform`       | `string`   | —                | No       | Run-time platform of this run's `ui`, `features` and `infrastructure` libraries (TD-0020). One of `preset`, `node`, `web`, `native`; omitted is the same as `preset`. See [Platforms](#platforms).                                                                                    |
| `prefix`         | `string`   | —                | No       | Organization prefix used for the generated library names, e.g. `@my-org`.                                                                                                                                                                                                             |
| `preset`         | `string`   | `none`           | No       | Framework preset for the `ui`/`features` layers. `react` uses `@nx/react` (web); `react-native` uses `@nx/react-native` (native); `vue` uses `@nx/vue` (web); `lit` uses `@nx/js` with the DOM lib (web components). One of `none`, `react`, `react-native`, `vue`, `lit`.            |
| `linter`         | `string`   | —                | Yes      | Linter to configure for the generated libraries. One of `eslint`, `none`.                                                                                                                                                                                                             |
| `unitTestRunner` | `string`   | —                | No       | Unit test runner to set up. One of `jest`, `vitest`, `none`. (`contracts` is always generated without one.)                                                                                                                                                                           |
| `bundler`        | `string`   | `tsc`            | No       | Bundler used to build the libraries. One of `none`, `swc`, `tsc`, `rollup`, `vite`, `esbuild`.                                                                                                                                                                                        |

> The generator is idempotent: it checks for each layer's library before creating it, so re-running it safely fills in only the layers that are missing.
>
> If `libs/shared/contracts` does not exist yet, the generator warns you to run [`init`](#init-generator) (or [`shared-kernel`](#shared-kernel-generator)) first, since domain libraries depend on the Shared Kernel.

## Composition Root Generator

The `composition-root` generator writes `apps/<app>/src/composition-root.ts` for an application project. The file exports `type AppEvent = never` — every fact delivered in the application; each publisher's fact union is added in the change that adds its first `bus.on(` — and `initAppContainer()`, which:

1. creates the **one** inversify `Container` of the application;
2. constructs the one event bus, `new DomainEventBus<AppEvent>({ onError })`, and binds it with `container.bind(EventBus.$).toConstantValue(bus)` before any `container.load` (TD-0022) — `EventBus.$` is the token from [`shared/contracts`](#eventbus);
3. binds the workspace's one HTTP transport when `shared/infrastructure` holds and exports `FetchHttpTransport` — `container.bind(HttpTransport.$).to(FetchHttpTransport).inSingletonScope()` and `container.bind(FetchHttpTransportConfigPort.$).toConstantValue(...)` with a placeholder `baseUrl` the application replaces (TD-0026); without the adapter or the shared contracts the two lines are comments. A commented line shows where a domain's config port from its `ports` library is bound, then the shared interceptors, `container.bind(HttpInterceptor.$).to(<X>Interceptor).inSingletonScope()`, before the domain modules load, so the first bound is the outermost (TD-0027). Infrastructure modules — `shared<Platform>InfrastructureModule`, `<name><Platform>InfrastructureModule` — are loaded here by hand, and only in an application on that platform;
4. loads the `core` module of every domain in the workspace, by context name — the order of the interceptors they bind, which you may change — and then, of each domain's `features` libraries, the one for the application's platform;
5. calls each domain's `start<Name>(container)` — the domain's lifecycle, which starts long-lived actors only and attaches no interceptor; a facade has none — and returns `{ container, dispose }`, where `dispose` runs the disposers in reverse and is safe to call twice.

When `libs/shared/contracts` is missing, the bus lines and their imports are written commented out (with a warning), so the root still compiles; uncomment them after running [`shared-kernel`](#shared-kernel-generator). `new DomainEventBus` appears nowhere else in the workspace but specs and `type:testing` libraries.

The generator also tags the application `type:app` and `platform:<platform>`, idempotently, in `project.json` or `package.json` `nx.tags`, and adds the `type:app` and platform constraints to the root ESLint config when missing. The platform is classified from the application's own configuration, in this order (TD-0021): React Native signs (`@nx/react-native:*`/`@nx/expo:*` executors, `metro.config.*`, `react-native` or `expo` in its manifest) → `native`; Node signs (`@nx/node:*`, `@nx/js:node`, a webpack/rspack/esbuild build for `node`, a `webpack.config.*`/`rspack.config.*` with `target: 'node'`, `@nestjs/core`) → `node`; browser signs (`@nx/vite:*`, `@nx/web:*`, a webpack/rspack web build or config, `vite.config.*`, an `index.html`) → `web`; otherwise `--preset` (`react-native` → `native`; `react`, `vue`, `lit` → `web`). When nothing classifies it, no platform tag is added and a warning names the three tags to add by hand. A tag is never removed, and an existing `platform:*` tag is kept. A `web` or `native` application gets the [`node:*` block](#node-built-ins-in-web-native-and-platform-free-projects) in its own ESLint config.

Domains are discovered through project tags: every library tagged `type:core` or `type:features` plus `domain:<name>` whose barrel exports a `-core.module`/`-features.module` file. A tagged library without a module (hand-written, or generated before TD-0017) is skipped. A `features` library tagged with another platform than the application's is skipped too and named in the log — the platform constraint would reject its import (TD-0021) — so a Node application loads no `platform:web` or `platform:native` features, and of `features` and `features-<platform>` in one context the application gets the one of its platform. When nothing classifies the application, a context's only `features` library is loaded and several are left out with a warning. The import path is the library's `package.json` name, or — in an integrated workspace — the alias the root tsconfig `paths` registers for its barrel (the project name only when there is neither). When the application has a `package.json`, the generator declares in it what a root it creates imports: `inversify`, `@tactical-ddd/core` and the shared contracts library (when the bus is live), the shared infrastructure library (when the transport is bound) and every loaded library, the libraries through the workspace protocol (`workspace:*`, or `*` under npm). Beside an existing root it declares nothing.

The composition root is the only file allowed to import a `core` module or an infrastructure adapter; everything else reaches a domain through its facade token. An existing `composition-root.ts` is never overwritten — the generator warns and lists the modules it does not load. A root written before 0.6.0 is therefore not rewritten either: add the `AppEvent` type and the bus lines above by hand.

Beside a root this run creates, the generator also writes `composition-root.spec.ts`: it calls `initAppContainer()`, resolves every `<Name>Facade.$` the root loads and calls `dispose`, so a missing binding or two facades injecting each other fail in CI (TD-0003). It is written only when the application has a `jest.config.*`, a `vitest.config.*` or a `vite.config.*` with a `test` block, never over an existing spec and never beside an existing root; a skipped spec gets one `info` line. With the spec, the application's `package.json` declares the domain `contracts` packages the spec imports (`workspace:*`, or `*` under npm), and a jest application's config gets the `transformIgnorePatterns` entry that lets jest compile the kernel (TD-0003, TD-0017). An application without the spec covers the same cycle with a spec of its own (TD-0003).

### Usage

```bash
nx g @tactical-ddd/nx:composition-root web --preset=react
```

For a React or React Native application the generator prints how to mount `DIProvider` from `@tactical-ddd/react`; for Vue, how to install `diPlugin` from `@tactical-ddd/vue`. The application's entry file is never edited.

### Options

| Option    | Type     | Default | Required | Description                                                                                                                  |
| --------- | -------- | ------- | -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `project` | `string` | —       | Yes      | The application project that owns the composition root. Passed as the first positional argument.                             |
| `preset`  | `string` | `none`  | No       | Framework of the application, used only to print the mounting snippet. One of `none`, `react`, `react-native`, `vue`, `lit`. |

## Troubleshooting

Two environment notes; neither is caused by a generator, and the generated files are correct in both cases.

- **`@nx/dependency-checks` reports `inversify` or `@tactical-ddd/core` as "not used" right after `shared-kernel`.** With the Nx daemon on, the project graph cached while the generator's install runs can miss the libraries' npm imports. Run `nx reset` and lint again. CI, where Nx turns the daemon off, is unaffected.
- **`nx test` cannot load `jest.config.cts` in an `@nx/node` application (`TS2591: Cannot find name 'module'`).** On Node < 22.18 jest loads a `.cts` config through ts-node, which type-checks it against the application's `tsconfig.json`; under TypeScript 6 that file, as `@nx/node` writes it, includes no `@types/node`. Add `"compilerOptions": { "types": ["node"] }` to the application's `tsconfig.json`. Node ≥ 22.18 loads the config without ts-node and is unaffected.
