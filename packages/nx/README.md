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
- [`domain`](#domain-generator) — scaffolds a bounded business domain (its `contracts`/`core`/`ui`/`features` layers) and wires up cross-domain isolation.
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

## Usage

To run the generator, execute the following command in the root of your workspace:

```bash
nx g @tactical-ddd/nx:shared-kernel
```

The generator checks for the existence of libraries before creating them, making it safe to run multiple times to restore missing kernel layers.

## Options

| Option           | Type     | Default       | Required | Description                                                                                       |
| ---------------- | -------- | ------------- | -------- | ------------------------------------------------------------------------------------------------- |
| `directory`      | `string` | `libs/shared` | Yes      | Root folder the shared kernel libraries are generated into. Keeping `libs/shared` is recommended. |
| `prefix`         | `string` | —             | No       | Organization prefix used for the generated import paths, e.g. `@my-org`.                          |
| `linter`         | `string` | —             | Yes      | Linter to configure for the generated libraries. One of `eslint`, `none`.                         |
| `unitTestRunner` | `string` | —             | Yes      | Unit test runner to set up. One of `jest`, `vitest`, `none`.                                      |
| `bundler`        | `string` | `none`        | No       | Bundler used to build the libraries. One of `none`, `swc`, `tsc`, `rollup`, `vite`, `esbuild`.    |

When run interactively (or via Nx Console), the generator prompts for any required option that is not passed on the command line. Example with explicit flags:

```bash
nx g @tactical-ddd/nx:shared-kernel \
  --directory=libs/shared \
  --prefix=@my-org \
  --linter=eslint \
  --unitTestRunner=jest \
  --bundler=none
```

> Note: the `contracts` library is always generated without a unit test runner — it holds only compile-time types — regardless of the `unitTestRunner` value, which applies to `utils` and `infrastructure`.

## Architecture & Folder Structure

The generator creates three core libraries inside the `libs/shared/` directory:

```
libs/shared/
├── contracts/       # Global types, DTOs, and interfaces (no implementation)
├── utils/           # Pure helpers and utility functions
└── infrastructure/  # API clients, storage adapters, and loggers
```

### 1. 📦 contracts

**Nx Tags:** `scope:shared`, `type:contracts`

This is the lowest and most abstract layer of the application. It establishes the "social contracts" between different parts of the system and the backend.

- **What's inside:** Global TypeScript interfaces, data types, validation schemas (Zod/Yup), API response shapes (DTOs), and global domain event structures.
- **Default Interfaces:** Ships with two foundational infrastructure contracts — `HttpClient` and `Store` (see [Default Contracts](#default-contracts) below).
- **Features:** This library is generated without a unit test runner (`unitTestRunner: 'none'`) because it contains strictly compile-time types and interfaces that carry no executable logic.
- **Import Rule:** It is strictly forbidden to import anything into this library from any other modules in the workspace.

#### Default Contracts

The `contracts` library is not generated empty — it is seeded with two foundational infrastructure contracts that the rest of the architecture (notably `libs/shared/infrastructure`) is expected to implement. Each interface is paired with a DI token (`Symbol.for(...)`), so it can be bound and resolved through a dependency-injection container (e.g. Inversify) without leaking the concrete implementation. Both are re-exported from the library barrel (`index.ts`):

```ts
import { HttpClient, HttpClientOptions, Store } from '@my-org/shared-contracts';
```

| Interface    | DI Token       | Purpose                                                                         |
| ------------ | -------------- | ------------------------------------------------------------------------------- |
| `HttpClient` | `HttpClient.$` | Transport-agnostic HTTP contract (`get` / `post` / `put` / `patch` / `delete`). |
| `Store`      | `Store.$`      | Async key/value persistence contract (`set` / `get` / `delete`).                |

##### `HttpClient`

A framework- and library-agnostic HTTP boundary. Concrete implementations (Axios, Fetch, etc.) live in `libs/shared/infrastructure`; consumers depend only on this interface. The companion `HttpClientOptions` type carries per-request settings (e.g. `timeout`).

```ts
export type HttpClientOptions = {
  timeout: number;
};

export interface HttpClient {
  get<T>(url: string, options?: HttpClientOptions): Promise<T>;
  post<T, K = unknown>(
    url: string,
    data?: K,
    options?: HttpClientOptions,
  ): Promise<T>;
  put<T, K = unknown>(
    url: string,
    data?: K,
    options?: HttpClientOptions,
  ): Promise<T>;
  patch<T, K = unknown>(
    url: string,
    data?: K,
    options?: HttpClientOptions,
  ): Promise<T>;
  delete<T>(url: string, options?: HttpClientOptions): Promise<T>;
}

// DI token — bind your concrete client to this symbol.
export const HttpClient = {
  $: Symbol.for('HttpClient'),
};
```

##### `Store`

A generic, async key/value persistence boundary. Back it with `localStorage`, `IndexedDB`, an in-memory map, or any remote store — the contract stays the same.

```ts
export interface Store {
  set<T>(key: string, value: T): Promise<boolean>;
  get<T>(key: string): Promise<T | null>;
  delete(service: string): Promise<boolean>;
}

// DI token — bind your concrete store to this symbol.
export const Store = {
  $: Symbol.for('Store'),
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

The I/O (Input/Output) implementation layer that integrates your system with the outside world. This is the technical heart of your application's infrastructure.

- **What's inside:**
  - HTTP/WebSocket client configurations (Axios instances, Fetch wrappers).
  - Base wrappers for browser storage (localStorage, IndexedDB).
  - Third-party service integrations (Sentry clients for logging, analytics trackers).
  - State management configurations (`@tanstack/query-core` / base cache providers).
- **Import Rule:** Can freely import contracts from `libs/shared/contracts` and pure helpers from `libs/shared/utils`.

## Module Boundaries & Isolation Rules

The generator automatically tags these projects with `scope:shared`. In your root linter configuration (`eslint.config.js`), strict boundaries are enforced for these tags:

1. **Isolation from Business Logic:** Code inside `libs/shared/*` never and under no circumstances can import code from business domains (`libs/auth/*`, `libs/payments/*`, etc.). The shared kernel is completely isolated from business logic.
2. **Linear Layer Dependencies:** A strict hierarchy is maintained within the kernel itself:
   - `contracts` knows about no one.
   - `utils` only knows about `contracts`.
   - `infrastructure` knows about both `contracts` and `utils`.

## Domain Generator

The `domain` generator scaffolds a single **bounded business domain** (e.g. `auth`, `payments`, `beneficiaries`) under `libs/[domain-name]/`. Each domain is isolated from every other domain and depends only on the Shared Kernel and — for collaboration — the **public contracts** of other domains.

It generates one library per selected layer, tags each with `scope:domain` plus its layer type and a domain tag (`domain:<name>`), and registers a per-domain module-boundary constraint that enforces the isolation described below.

### Layers

The `--layers` option selects which layers to generate (default: `contracts,core`):

| Layer       | Tags                             | Purpose                                                                                                                                             |
| ----------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contracts` | `scope:domain`, `type:contracts` | Domain-specific types, events, and ports/API boundaries. The domain's **public surface**: the `<Name>Facade` type and its typed DI token.           |
| `core`      | `scope:domain`, `type:core`      | Pure business logic — entities, value objects, use cases, repository interfaces — plus the domain's `ContainerModule` and start hook.               |
| `ui`        | `scope:domain`, `type:ui`        | Presentational components. Generated with the framework matching `--preset` (see below).                                                            |
| `features`  | `scope:domain`, `type:features`  | Framework bindings over the facade (`use<Name>Facade`), screen flows and their `ContainerModule`. Generated with the framework matching `--preset`. |

#### What the domain generator writes

Dependency injection is [inversify](https://inversify.io/) (v8), per TD-0017:

- `contracts/src/lib/interfaces/<name>-facade.interface.ts` — the `<Name>Facade` type and its token `{ $: Symbol.for('<Name>Facade') as ServiceIdentifier<<Name>Facade> }` (a type-only import of `inversify`).
- `core/src/lib/application/<name>.facade.ts` — `@injectable() class Core<Name>Facade implements <Name>Facade`.
- `core/src/lib/<name>-core.module.ts` — `<name>CoreModule`, a `ContainerModule` binding `<Name>Facade.$` to `Core<Name>Facade` in singleton scope (ports → adapters and use cases go in the same callback), and `start<Name>(container)`, which starts the domain's long-lived actors and returns the function that stops them.
- `core/src/index.ts` — exports the module and the hook, **nothing else**: the facade class, use cases, ports and adapters stay inside the library.
- `features/src/lib/<name>-features.module.ts` (React, React Native and Vue presets) — `<name>FeaturesModule`, an empty `ContainerModule` for screen-flow factories bound over facade tokens; `features/src/lib/hooks/use-<name>-facade.ts` (React) or `features/src/lib/composables/use-<name>-facade.ts` (Vue) — `use<Name>Facade()`, built on `useInjection` from `@tactical-ddd/react`/`@tactical-ddd/vue`.
- `inversify` is declared in each library's `package.json` and added to the workspace only when it manages no version yet (a major below 8 is reported, not rewritten); the `@tactical-ddd/react`/`vue`/`lit` bindings are added for a `features` layer on the same terms.
- The `core` (and `features`) tsconfigs get `experimentalDecorators`, `emitDecoratorMetadata`, a `moduleResolution` that honours `exports` (`bundler` next to an ES `module`, `nodenext` for both options next to `commonjs`) and, when set below it, a `target` of `es2022`; an SWC-built library gets the matching `.swcrc` flags, and the workspace's `jest.preset.js` lets jest compile `inversify` (ESM only) through `transformIgnorePatterns` — written once, by `init` or the first `domain` run, so every library on the preset inherits it (a library in a workspace without the preset gets the entry in its own `jest.config`); a `babel-jest` library gets a transform entry for it as well, and `@babel/preset-env` is added to the workspace's `devDependencies` when it declares none. The `contracts` tsconfigs get the same `moduleResolution`: their type-only `ServiceIdentifier` import has to resolve too.

> The `--preset` chosen (inherited from the `nx.json` defaults written by [`init`](#init-generator)) decides how the `ui`/`features` layers are generated:
>
> - `react` — React (web) libraries via `@nx/react`; a DOM lib is left in the library `tsconfig`.
> - `react-native` — React Native libraries via `@nx/react-native` (native views, no DOM lib).
> - `vue` — Vue 3 libraries via `@nx/vue` (SFCs, Vitest). Its two options are narrower than the workspace-wide ones, so `unitTestRunner` becomes `vitest` or `none` and `bundler` becomes `vite` or `none`.
> - `lit` — Lit web-component libraries via `@nx/js` (Nx ships no Lit plugin), with a DOM lib in the lib and spec `tsconfig`s and a jsdom Vitest environment. `lit` ships ES modules only, which jest does not load, so `unitTestRunner` becomes `vitest` or `none`. The `features` library gets a `<Name>FacadeController` — a reactive controller over `InjectionController` from `@tactical-ddd/lit` — where the other presets get `use<Name>Facade()`. The generator writes no Lit-specific compiler option: an element that uses Lit's decorators sets `useDefineForClassFields: false` itself.
> - `none` (default) — framework-agnostic `@nx/js` libraries, with a DOM lib added to the `tsconfig` for browser globals.
>
> The framework generator (`@nx/react` / `@nx/react-native` / `@nx/vue`) is loaded lazily only when its preset is selected, so the plugin never hard-depends on any of them. For the React presets the matching runtime (`react`/`react-dom` or `react`/`react-native`) is added centrally, only when the workspace manages none of it yet; under `vue` the runtime is left to `@nx/vue:library`, which declares `vue` itself and keeps an existing version; under `lit` there is no framework generator, so `lit` and `@lit/context` are added centrally, each only when the workspace manages none yet.

### Cross-domain isolation (published-language)

The generator injects a per-domain `@nx/enforce-module-boundaries` constraint so that a `domain:<name>` library may depend only on:

- its **own** domain (`domain:<name>`),
- the **Shared Kernel** (`scope:shared`),
- and the **public contracts of any other domain** (`type:contracts`).

This is the **published-language** pattern: a domain may depend on another domain's _abstraction_ (its contracts), but never on its _implementation_ (`core`/`ui`/`features`/`infrastructure`). The implementation stays hidden inside the domain and is provided across boundaries via dependency injection wired up in the composition root. Importing another domain's `core` fails the lint boundary check.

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

| Option           | Type       | Default          | Required | Description                                                                                                                                                                                                                                                                |
| ---------------- | ---------- | ---------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`           | `string`   | —                | Yes      | Domain name, also the `domain:<name>` tag. Passed as the first positional argument.                                                                                                                                                                                        |
| `directory`      | `string`   | —                | Yes      | Root folder the domain libraries are generated into, e.g. `libs/payments`.                                                                                                                                                                                                 |
| `layers`         | `string[]` | `contracts,core` | Yes      | Architectural layers to generate. Any of `contracts`, `core`, `ui`, `features`.                                                                                                                                                                                            |
| `prefix`         | `string`   | —                | No       | Organization prefix used for the generated library names, e.g. `@my-org`.                                                                                                                                                                                                  |
| `preset`         | `string`   | `none`           | No       | Framework preset for the `ui`/`features` layers. `react` uses `@nx/react` (web); `react-native` uses `@nx/react-native` (native); `vue` uses `@nx/vue` (web); `lit` uses `@nx/js` with the DOM lib (web components). One of `none`, `react`, `react-native`, `vue`, `lit`. |
| `linter`         | `string`   | —                | Yes      | Linter to configure for the generated libraries. One of `eslint`, `none`.                                                                                                                                                                                                  |
| `unitTestRunner` | `string`   | —                | No       | Unit test runner to set up. One of `jest`, `vitest`, `none`. (`contracts` is always generated without one.)                                                                                                                                                                |
| `bundler`        | `string`   | `tsc`            | No       | Bundler used to build the libraries. One of `none`, `swc`, `tsc`, `rollup`, `vite`, `esbuild`.                                                                                                                                                                             |

> The generator is idempotent: it checks for each layer's library before creating it, so re-running it safely fills in only the layers that are missing.
>
> If `libs/shared/contracts` does not exist yet, the generator warns you to run [`init`](#init-generator) (or [`shared-kernel`](#shared-kernel-generator)) first, since domain libraries depend on the Shared Kernel.

## Composition Root Generator

The `composition-root` generator writes `apps/<app>/src/composition-root.ts` for an application project: `initAppContainer()` creates the **one** inversify `Container` of the application, leaves a commented block for the shared infrastructure bindings, loads the `core` and `features` modules of every domain in the workspace, calls each domain's `start<Name>(container)` and returns `{ container, dispose }`, where `dispose` runs the disposers in reverse and is safe to call twice.

Domains are discovered through project tags: every library tagged `type:core` or `type:features` plus `domain:<name>` whose barrel exports a `-core.module`/`-features.module` file. A tagged library without a module (hand-written, or generated before TD-0017) is skipped. The import path is the library's `package.json` name, or — in an integrated workspace — the alias the root tsconfig `paths` registers for its barrel (the project name only when there is neither). When the application has a `package.json`, the generator declares `inversify` and every loaded library in it, the libraries through the workspace protocol (`workspace:*`, or `*` under npm).

The composition root is the only file allowed to import a `core` module or an infrastructure adapter; everything else reaches a domain through its facade token. An existing `composition-root.ts` is never overwritten — the generator warns and lists the modules it does not load.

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
