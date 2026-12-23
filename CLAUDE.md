# Agent Context: @tactical-ddd Ecosystem

You are an expert AI assistant specializing in Node.js, TypeScript, and the Nx ecosystem (v18+). Your primary goal is to help build `@tactical-ddd`, a suite of tools for generating and enforcing Domain-Driven Design (DDD) architectures within Nx monorepos.

## 1. Project Architecture & Philosophy

This repository is an Nx monorepo configured for publishing NPM packages. It strictly separates **Dev-Time** (generators/CLI tools) from **Run-Time** (application code/classes).

- **`packages/nx`**: Contains all Nx generators (DevKit, AST manipulations, schema files, EJS templates). This is a `devDependency` for users.
- **`packages/eslint-plugin`**: The `@tactical-ddd/*` ESLint rules (`@typescript-eslint/utils`, `eslint` as a peer). Dev-time, a `devDependency` for users; only `eslint.config.*` files import it. It imports no `@nx/*` and no `@tactical-ddd/*` package. `packages/nx` depends on it and imports only `@tactical-ddd/eslint-plugin/rule-table` (ADR-0013, ADR-0025).
- **`packages/core`**: Contains framework-agnostic runtime TypeScript classes (e.g., Entity, AggregateRoot, DomainError). This is a `dependency` for users.
- **`packages/react`** / **`packages/angular`**: Framework-specific bindings and adapters.

**CRITICAL RULE:** Never mix Dev-Time dependencies (like `@nx/devkit`, `typescript`, `fs`) into Run-Time packages.

## 2. Nx Development Standards (Modern API Only)

When writing code for generators, you must adhere to the latest Nx paradigms (Project Crystal):

- **Inferred Tasks:** Do not manually generate massive `targets` inside `project.json`. Rely on Nx inferring tasks from configuration files (e.g., `jest.config.ts`, `eslint.config.js`).
- **ESLint Flat Config:** The ecosystem uses `eslint.config.js`. Do not use `updateJson` to modify `.eslintrc.json`. You must use AST manipulation functions (e.g., from `@nx/eslint/src/generators/utils/flat-config`) to add module boundaries or rules.
- **Virtual File System (Tree):** Always use `@nx/devkit`'s `Tree` for file operations (`tree.write`, `tree.read`, `generateFiles`, `updateJson`). NEVER use the native Node.js `fs` module inside generators.
- **Formatting:** Always call `formatFiles(tree)` at the very end of every generator function.

## 3. Generator Composition & UI

- **Composition:** Do not duplicate code. If a framework-specific generator needs domain structures, it should programmatically invoke the base `domain` generator first. Among the element generators, only `port` creates a library: a missing `ports` library, through `domain` ([ADR-0016](docs/adr/0016-port-generator-takes-the-placement-row-and-creates-a-missing-ports-library.md)).
- **Element generators:** `use-case`, `port`, `adapter`, `resolver`, `interceptor` and `event` add files inside a layer that already exists ([TD-0007](packages/nx/adr/TD-0007-generators-own-scaffolding.md)); §7.4 lists what each writes.
- **`check`:** reports what one file cannot decide and never writes ([TD-0029](packages/nx/adr/TD-0029-the-workspace-check-reports-what-one-file-cannot-decide.md)).
- **`agents-context-sync`:** re-renders the agent context (records, the root guide section, library guides, skills); `--check` fails CI on drift (TD-0007).
- **Add, never rewrite:** an element generator never overwrites a file and edits a workspace file (boundary rule, module, module spec) only by appending through the AST helpers ([ADR-0012](docs/adr/0012-generators-edit-the-boundary-rule-through-the-eslint-ast.md), [ADR-0014](docs/adr/0014-generators-append-bindings-to-a-module-through-the-typescript-ast.md)).
- **Find by tags:** element generators find a context's libraries and the shared kernel only through `packages/nx/src/utils/resolve-context.ts` ([ADR-0015](docs/adr/0015-element-generators-locate-a-contexts-libraries-by-their-tags.md), [ADR-0019](docs/adr/0019-element-generators-locate-the-shared-kernel-by-its-tags.md)).
- **Schema & UI:** Every generator must have a `schema.json` with `x-prompt` metadata to automatically build a graphical interface for Nx Console (JetBrains/VS Code). Keep property names camelCase and descriptions clear.

## 4. ESLint Module Boundaries

Generators must automatically apply `tags` to `project.json` and enforce `@nx/enforce-module-boundaries` in the root ESLint config. Every project carries one `scope:*` and one `type:*` tag; a domain library also carries `domain:<name>`, and a platform-bound project carries one `platform:*` tag. The lists below are the `depConstraints` that `init`, `domain`, `shared-kernel` and `composition-root` write (`packages/nx/src/generators/init/module-boundaries.ts`). A generator only adds to the rule — the rows and the tags it lacks — and never removes or replaces a row, a tag or a key a workspace wrote; one that finds a root config without the rule writes the whole table, not only its own rows (ADR-0012). When `domain` creates a `ports` library in a workspace whose boundary rule predates it, it runs the same append-only `type:ports` edit as the 0.6.0 migration: it adds the `type:ports` entry when missing and appends `type:ports` to the existing `type:core`, `type:infrastructure`, `type:testing` and `type:app` lists, replacing nothing (ADR-0007).

- **`scope:shared`**: Global infrastructure. Cannot import from `scope:domain`.
- **`scope:domain`**: Business logic. Can import from `scope:shared`.
- **`domain:<name>`**: Written by `domain` for each context: its libraries depend only on `domain:<name>`, `scope:shared` and `type:contracts` — another context is reached through its `contracts`, never its implementation. The list never names `type:ports`, so another context's `ports` library is unreachable (TD-0024).

Type tags (`onlyDependOnLibsWithTags`):

- **`type:contracts`**: Interfaces, types, DI tokens and string enums only → `type:contracts`.
- **`type:ports`**: Port interfaces and their `$` tokens of one context (TD-0024) → `type:contracts`, `type:ports`.
- **`type:utils`**: Pure helpers → `type:contracts`, `type:utils`.
- **`type:infrastructure`**: Adapters → `type:contracts`, `type:utils`, `type:ports`, `type:infrastructure`. An adapter implements a port of its context's `ports` library (TD-0024).
- **`type:core`**: Business logic → `type:contracts`, `type:utils`, `type:ports`, `type:core`. It reaches infrastructure only through ports declared in its context's `ports` library (TD-0024); ports only its own adapters implement stay in `core` (TD-0025); never an infrastructure library (TD-0018).
- **`type:ui`**: Presentational components → `type:contracts`, `type:utils`, `type:ui`.
- **`type:features`**: Framework bindings and screen flows → `type:contracts`, `type:utils`, `type:ui`, `type:testing`, `type:features`. Never `type:core` or `type:infrastructure`: the domain is reached through `<Name>Facade.$` (TD-0017, TD-0018).
- **`type:testing`**: A test-time composition root → `type:contracts`, `type:utils`, `type:ports`, `type:infrastructure`, `type:core`, `type:ui`, `type:testing`.
- **`type:app`**: The application, whose `src/composition-root.ts` is the only non-testing code that depends on `core` and infrastructure → `type:contracts`, `type:utils`, `type:ports`, `type:infrastructure`, `type:core`, `type:ui`, `type:features`, `type:testing`. The `composition-root` generator adds the tag (idempotently, in `project.json` or `package.json` `nx.tags`) and the constraint (TD-0018).

Platform tags (TD-0020, TD-0021):

- **`platform:web`**, **`platform:native`**, **`platform:node`**: Carried by `<layer>-<platform>` libraries, by the unsuffixed `ui`/`features` a framework preset writes (`react`, `vue`, `lit` → `platform:web`; `react-native` → `platform:native`; `none` → no tag) and by applications (`composition-root` classifies the app from its configuration, then from `--preset`, and logs a warning when it cannot; it never removes a tag). Never carried by `contracts`, `ports`, `core`, `shared/contracts`, `shared/utils` or `shared/infrastructure`.
- Constraints, `notDependOnLibsWithTags` only (checked transitively): `platform:web` ↛ `platform:node`, `platform:native`; `platform:native` ↛ `platform:node`, `platform:web`; `platform:node` ↛ `platform:web`, `platform:native`. Each is added only when its source tag is missing, so a workspace's own extension of the entry (e.g. `bannedExternalImports`) is never replaced.
- **`node:*` block**: Every `platform:web` and `platform:native` project, and every `type:core`, `type:contracts` and `type:ports` library (`domain` and `shared-kernel` write it on creation, the 0.6.0 migration on existing ones), with an ESLint config gets, in its own flat config and through the AST helpers, a `no-restricted-imports` block forbidding the `node:*` group on `**/*.{ts,tsx,js,jsx}` (specs and tests excluded). A project block that already sets `no-restricted-imports` gets `node:*` joined to its patterns, since in flat config the later block replaces the rule's options. In a `core` library, the TD-0004 layering blocks for the sources of `src/lib/domain/**` and `src/lib/application/**` carry `node:*` beside their own patterns, and neither set replaces the other; each layer's specs and tests have a layering block of their own without `node:*`. A Node built-in needed by browser or React Native code, or by a `core`, `contracts` or `ports` library, is not allowed: the code moves to a `-node` library behind a port in its context's `ports` or in `shared/contracts` (TD-0021).

**Lint rules:** the root config registers `@tactical-ddd/eslint-plugin`, the dev-time package of §1, whose rules live only under `packages/eslint-plugin/src/rules/**` ([ADR-0013](docs/adr/0013-lint-rules-ship-as-their-own-eslint-plugin-package.md)). Each library's `eslint.config.*` holds the `@tactical-ddd/*` keys of its layer ([TD-0028](packages/nx/adr/TD-0028-a-signal-one-file-decides-is-a-lint-rule.md)). Generators and the 0.6.0 migration write those keys only through `packages/nx/src/utils/lint-rules.ts`, the one importer of `@tactical-ddd/eslint-plugin/rule-table` ([ADR-0025](docs/adr/0025-the-rule-table-lives-in-the-eslint-plugin-and-nx-imports-it.md)).

## 5. Testing

- Every generator must have unit tests using `createTreeWithEmptyWorkspace()`.
- Tests must verify file creation, tag assignment in `project.json`, and proper AST updates in `eslint.config.js` without writing to the physical disk.
- An element generator that binds an element also adds its resolution to the module's existing `*.module.spec.ts` through `packages/nx/src/utils/module-spec-resolutions.ts`, so the module spec stays in step with the module; its spec asserts both on the tree ([ADR-0018](docs/adr/0018-libraries-without-a-spec-pass-with-no-tests.md), ADR-0014, [TD-0017](packages/nx/adr/TD-0017-inversify-is-the-container.md)).

## 6. Communication Style

- Provide concise, exact code snippets.
- When making AST modifications, explain which node is being targeted.
- If a user asks to implement something that violates the Dev-Time/Run-Time separation, warn them immediately.

## 7. Target Workspace Architecture & Library Hierarchy

When building generators, you must strictly enforce the following target workspace structure. This is the exact hierarchy that `@tactical-ddd/nx` generators must produce in the user's target repository.

### 7.1 Shared Kernel (`shared-kernel` generator)

The global, foundational layer. It contains no business logic. It must be generated under the `libs/shared/` directory.

- **`libs/shared/contracts`**
  - _Purpose_: Global TypeScript interfaces, DTOs, types, DI tokens and API response shapes. The generator writes two port files and no other: `src/lib/interfaces/http-transport.interface.ts` holds the `HttpTransport` alias of the kernel port, the `HttpTransport.$` token and the type re-exports `HttpRequest`, `HttpMethod` and `HttpQuery` (TD-0016), and also the `HttpInterceptor` alias of the kernel interceptor, the multi-bound `HttpInterceptor.$` token (`ServiceToken<HttpInterceptor>`) and the type-only re-exports `HttpError` and `HttpNext` — code that tests `instanceof HttpError` imports the class from `@tactical-ddd/core` (TD-0027, TD-0001); `src/lib/interfaces/event-bus.interface.ts` holds the `EventBus` alias (the kernel port narrowed by the facts it handles), the `EventHandler` re-export and the `EventBus.$` token (`ServiceToken<EventBus>`) (TD-0022). The barrel exports both. Business-agnostic shared ports go here (TD-0025); `libs/shared/ports` does not exist (TD-0024).
  - _Tags_: `scope:shared`, `type:contracts`
  - _Dependencies_: No workspace library. Declares `@tactical-ddd/core` in its `package.json` for the type-only imports, `ServiceToken` among them; nothing here imports `inversify` (TD-0017).
- **`libs/shared/infrastructure`**
  - _Purpose_: Platform-free adapters — ports from `shared/contracts` implemented with pure-JS packages (fetch wrappers, `@tanstack/query-core` configuration). It re-exports nothing from a platform variant (TD-0020). When the run creates the library, it writes `src/lib/fetch-http-transport.adapter.ts` (`FetchHttpTransport implements HttpTransport` over the global `fetch`) and, beside it, `src/lib/fetch-http-transport-config.port.ts` (`FetchHttpTransportConfigPort`, which the application implements and binds); the barrel exports both and the manifest declares `<prefix>/shared-contracts`, `inversify` and `@tactical-ddd/core`. The adapter receives every `HttpInterceptor.$` binding by optional multi-injection and sends through `interceptTransport` in binding order (first bound = outermost); `meta` reaches the interceptors and is never sent; it rejects with the kernel `HttpError` (status, body, method, url without its query) for a non-2xx response and for a body that is not the JSON it claims to be (the parse error as `cause`). A business-agnostic interceptor is `src/lib/<x>.interceptor.ts` here, bound by the composition root; it comes from an element generator or is written by hand (TD-0027). An existing library is never rewritten: the generator writes nothing into it and logs a hint (TD-0026, TD-0027).
  - _Tags_: `scope:shared`, `type:infrastructure`
  - _Dependencies_: `libs/shared/contracts`, `libs/shared/utils` and other shared infrastructure.
- **`libs/shared/infrastructure-<platform>`** _(one per `--platforms` value: `node`, `web`, `native`)_
  - _Purpose_: Adapters over a platform SDK, implementing ports from `shared/contracts`; no business word in a file name or export.
  - _Tags_: `scope:shared`, `type:infrastructure`, `platform:<platform>`
- **`libs/shared/ui-<platform>`** _(for `web` and `native` among `--platforms`)_
  - _Purpose_: Shared presentational components of that platform.
  - _Tags_: `scope:shared`, `type:ui`, `platform:<platform>`
- **`libs/shared/utils`**
  - _Purpose_: Pure, framework-agnostic helper functions (date formatters, string manipulators, math helpers).
  - _Tags_: `scope:shared`, `type:utils`
  - _Dependencies_: Can only import from `libs/shared/contracts`.

`--platforms` defaults to none; a second run adds only the platform libraries that are missing.

### 7.2 Business Domains (`domain` generator)

Every business domain (bounded context, e.g. `auth`, `payments`, `beneficiaries`) is bounded and isolated. It must be generated under the `libs/[domain-name]/` directory; every library carries `domain:[domain-name]`. `--layers` picks among `contracts`, `ports`, `core`, `ui`, `features`, `infrastructure` (default `contracts,core`); a run that writes `infrastructure` also creates `ports` when the context has none (ADR-0007), and a run that writes `core` or a framework `features` also creates `contracts` when the context has none (TD-0007). `--platform` (`preset` | `node` | `web` | `native`) selects the platform of the platform-bound layers: `preset` (or no value) takes it from `--preset`, an explicit value that contradicts the preset while `ui` or `features` is written is rejected, and `infrastructure` without an effective platform is rejected. A rerun adds only the libraries that are missing; a context has at most one library per layer and platform.

- **`libs/[domain-name]/contracts`**
  - _Purpose_: Domain-specific types, events, DI tokens and the `<Name>Facade` interface. No `*.port.ts`: ports live in `core` or `ports` (TD-0024, TD-0025).
  - _Tags_: `scope:domain`, `type:contracts` (no `platform:*`)
  - _Dependencies_: Can import from `libs/shared/contracts`.
- **`libs/[domain-name]/ports`** _(Created on demand: when `ports` is among `--layers`, or when the run writes `infrastructure` and the context has none; at most one per context — ADR-0007)_
  - _Purpose_: The ports the context's `infrastructure-<platform>` adapters implement, and its config ports: `src/lib/<x>.port.ts`, each holding one port and its `$` token. No class, no spec; the barrel is empty on creation, and the library gets the `node:*` block (§4).
  - _Tags_: `scope:domain`, `domain:[domain-name]`, `type:ports` (no `platform:*`)
  - _Dependencies_: `contracts` libraries only (plus the kernel's `ServiceToken` type). Imported only by its own `core`, its own `infrastructure-<platform>`, `type:testing` libraries and the application (TD-0024, TD-0025).
- **`libs/[domain-name]/core`**
  - _Purpose_: Pure business logic (Entities, Value Objects, Use Cases, private ports in `application/ports/*.port.ts`), business-state machines behind the facade, and the domain's inversify bindings: `src/lib/[domain-name]-core.module.ts` with `<name>CoreModule` (a `ContainerModule`; it never instantiates a `Container`) and `start<Name>(container)` returning its disposer — the domain's lifecycle; the facade itself carries none (TD-0017). The barrel exports exactly those two. Classes are `@injectable()`, parameters `@inject(Token.$)`. Adapters that need only ports and pure-JS packages live in `core/src/lib/infrastructure/`. A class that publishes or subscribes injects `@inject(EventBus.$)` and never constructs a bus (TD-0022). An HTTP interceptor that needs the domain's state lives in `core/src/lib/infrastructure/interceptors/<x>.interceptor.ts`, is `@injectable()`, reads that state through a port on each request, stays out of the barrel and is bound by `<name>CoreModule` with `bind(HttpInterceptor.$).to(<X>Interceptor).inSingletonScope()`; `start<Name>` starts long-lived actors only and attaches no interceptor. A resolver that must tell failures apart overrides `protected failure(error, input)` and turns an `HttpError` into a failure declared in its port file; the use case maps that failure to an `Outcome` and names no status code and no `HttpError` (TD-0027, TD-0016, TD-0010). Framework-agnostic.
  - _Tags_: `scope:domain`, `type:core` (no `platform:*`)
  - _Dependencies_: `libs/shared/contracts`, `libs/shared/utils`, `libs/[domain-name]/contracts` and `libs/[domain-name]/ports` (declared from the first file that imports it); never an infrastructure library (TD-0018).
- **`libs/[domain-name]/ui`** _(Generated when `ui` is among `--layers`; `--preset` selects the framework)_
  - _Purpose_: Presentational components and hooks — no business logic, no I/O.
  - _Tags_: `scope:domain`, `type:ui`, and the preset's `platform:*` tag. With `--platform=<platform>` the library is `ui-<platform>` and carries `platform:<platform>`.
  - _Dependencies_: Can import from `libs/shared/contracts`, `libs/shared/utils`, shared `ui` and `libs/[domain-name]/contracts`.
- **`libs/[domain-name]/features`** _(Generated when `features` is among `--layers`; `--preset` selects the framework — `react`, `react-native`, `vue` or `lit` — and `none` writes no features scaffolding)_
  - _Purpose_: Framework bindings over the facade — the generated `use<Name>Facade()` hook/composable built on `useInjection` from `@tactical-ddd/react`/`@tactical-ddd/vue` (under `lit`, a `<Name>FacadeController` built on `InjectionController` from `@tactical-ddd/lit`) — screen flows and UI state (wizard steps, submit/retry — XState/Zustand allowed, business rules not), and `<name>FeaturesModule` (`src/lib/[domain-name]-features.module.ts`), which binds only screen-flow factories over facade tokens, never anything from `core`. Like `core`, it never instantiates a `Container`.
  - _Tags_: `scope:domain`, `type:features`, and the preset's `platform:*` tag. With `--platform=<platform>` the library is `features-<platform>` and carries `platform:<platform>`.
  - _Dependencies_: Can import from `libs/shared/contracts`, `libs/shared/utils`, `ui`, `libs/[domain-name]/contracts`, and other domains' `contracts`. It never imports `core` or infrastructure, and the lint boundary forbids both: the domain is reached through `<Name>Facade.$`, and `<name>CoreModule` is loaded by the composition root only (TD-0017, TD-0018).
- **`libs/[domain-name]/infrastructure-<platform>`** _(Generated when `infrastructure` is among `--layers`; needs an effective platform)_
  - _Purpose_: Adapters over a platform SDK. Each implements a port from the context's `ports` library (`<x>.port.ts`), imports no `core`, and is bound through the one `<name><Platform>InfrastructureModule` by the composition root of an application on that platform only. A context has no unsuffixed `infrastructure` library (TD-0020).
  - _Tags_: `scope:domain`, `type:infrastructure`, `platform:<platform>`
  - _Dependencies_: `libs/[domain-name]/ports`, `libs/[domain-name]/contracts`, shared `contracts`, `utils` and infrastructure of the same platform.

**The composition root is the application** (`apps/<app>/src/composition-root.ts`, written by the `composition-root` generator with `--project` and `--preset`). The generator adds `type:app` and `platform:<platform>` to the application and the `node:*` block for a web or native app (§4). The root holds `export type AppEvent = never` (each publisher's fact union is added in the change that adds its first `bus.on(`), and `initAppContainer()` creates the one `Container`, constructs the one `new DomainEventBus<AppEvent>({ onError })`, binds it with `container.bind(EventBus.$).toConstantValue(bus)` before `container.load(…)`, loads every domain's `core` module (by context name) and then the `features` module of the application's platform (a `features` library of another platform is left out and logged, TD-0021), calls the start hooks and returns `{ container, dispose }`. `new DomainEventBus` appears nowhere else but specs and `type:testing` libraries. An existing root is never rewritten; when `libs/shared/contracts` is missing the bus lines are written commented out (TD-0022). When `shared/infrastructure` holds and exports `FetchHttpTransport` and `libs/shared/contracts` exists, a new root binds `HttpTransport.$` to it and `FetchHttpTransportConfigPort.$` to a config whose placeholder `baseUrl` the application replaces, and the application's `package.json` declares the shared infrastructure package; otherwise those two lines are comments (TD-0026). The application binds the config ports declared in its contexts' `ports` libraries (TD-0024, TD-0025) and the shared interceptors on `HttpInterceptor.$` before it loads the domain modules, so they are outermost; among the domains, module load order is interceptor order, and the start hooks attach no interceptor (TD-0027). When the generator creates the root and the application has a jest or vitest config, it writes `src/composition-root.spec.ts` beside it: the spec builds the container, resolves each loaded domain's `<Name>Facade.$` and disposes it. The generator never writes over an existing spec and never writes one beside an existing root, and it declares the `contracts` packages the spec imports in the application's `package.json` (ADR-0009; jest entry ADR-0008). Beside an existing root it declares nothing in the application's manifest (TD-0017). `init` stores the workspace preset as the `composition-root` default.

### 7.3 Enforcement Rules for Generators

1. **Implicit Existence Check**: Before running the `domain` generator, verify if `libs/shared/contracts` exists. If not, log a warning advising the user to run `shared-kernel` first, or orchestrate its creation.
2. **Bundler Standard**: Every generated library compiles with `strict: true` in `tsconfig.json`. `domain`, `init` and `shared-kernel` default to `bundler: none`, which `init` also writes as the `@nx/js:library` default in `nx.json`: a context's and the kernel's libraries are internal and the application builds them; `--bundler` is for a library that is published (ADR-0037).
3. **No Cross-Domain Imports**: Ensure that `libs/domain-A/*` can NEVER import from `libs/domain-B/*`. Cross-domain communication must happen exclusively via independent entry points, global events, or shared contracts.
4. **Layout by Context**: Every directory directly under `libs/` is `shared` or a context name, which is the `domain:<name>` tag of every library below it. Library paths have exactly three segments (`libs/<context>/<layer>`, `libs/shared/<layer>`); a platform is a `-<platform>` suffix of the layer, never a folder (TD-0019, TD-0020).
5. **Context Map**: `docs/context-map.md` is created once by `agents-context-sync`, with its header only, and never rewritten. Its rows — one per context — are kept by the team; no generator run, `domain` included, changes them (TD-0019).
6. **File Roles**: Every file a template writes ends in a TD-0023 role suffix (`.interface.ts`, `.port.ts`, `.facade.ts`, `.use-case.ts`, `.module.ts`, `.adapter.ts`, `.testing.ts`, …) or is `index.ts`, `use-*.ts` or `.gitkeep`; generator specs assert it. The TD-0023 table is the default convention the generators write; a workspace may record its own scheme in its `docs/adr/`.

### 7.4 Files inside a layer, agent context and the workspace check

Element generators write these files inside an existing layer; a file written by hand in the same place stays valid (TD-0007 as amended for 0.6.0):

- **`use-case`**: `core/src/lib/application/use-cases/<x>.use-case.ts` and its spec, bound in `<name>CoreModule`.
- **`port`**: `core/src/lib/application/ports/<x>.port.ts`, or `ports/src/lib/<x>.port.ts` / `<x>-config.port.ts` ([ADR-0016](docs/adr/0016-port-generator-takes-the-placement-row-and-creates-a-missing-ports-library.md)).
- **`adapter`**: `core/src/lib/infrastructure/adapters/<x>.adapter.ts` bound in `<name>CoreModule`, or `infrastructure-<platform>/src/lib/<x>.adapter.ts` bound in `<name><Platform>InfrastructureModule` ([ADR-0017](docs/adr/0017-adapter-generator-places-an-adapter-by-the-placement-row-of-an-existing-port.md)).
- **`resolver`**: a port in `core/src/lib/application/ports/` and `core/src/lib/infrastructure/resolvers/<x>.resolver.ts` with its spec ([ADR-0020](docs/adr/0020-resolver-generator-writes-a-core-resolver-port-and-its-http-resolver.md)).
- **`interceptor`**: `core/src/lib/infrastructure/interceptors/<x>.interceptor.ts` with `--domain`, otherwise `shared/infrastructure/src/lib/<x>.interceptor.ts` ([ADR-0021](docs/adr/0021-interceptor-generator-places-an-interceptor-by-its-domain-option.md)).
- **`event`**: `contracts/src/lib/events/<x>.event.ts` in the publisher and `core/src/lib/application/event-handlers/<x>.event-handler.ts` in the subscriber ([ADR-0023](docs/adr/0023-event-generator-declares-a-contexts-fact-and-its-union-in-contracts.md)).

- **Library guide**: a guide at the root of each tagged library, written by `domain`, `shared-kernel` and `agents-context-sync` ([ADR-0031](docs/adr/0031-library-guide-is-rendered-per-layer-from-tags-and-the-boundary-table.md), [ADR-0032](docs/adr/0032-a-custom-guide-name-gives-library-guides-named-agents-md.md), [ADR-0033](docs/adr/0033-library-guides-are-written-only-under-a-root-guide-with-the-guide-markers.md); TD-0007).
- **Skills**: the `tactical-ddd-*` skill folders copied by `agents-context-sync --skillsDirectory`, which `init` asks for and records as the sync default ([ADR-0034](docs/adr/0034-init-asks-for-the-skills-directory-and-passes-it-to-agents-context-sync.md); TD-0007).
- **Workspace check**: `npx nx g @tactical-ddd/nx:check` runs in CI beside `agents-context-sync --check` (TD-0029; finding ids [ADR-0030](docs/adr/0030-workspace-check-finding-ids-equal-the-check-column-of-the-td-0028-appendix.md)).

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:

- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).

## Development pipeline (td-\*)

Project rules for agents live in `.claude/skills/td-conventions/SKILL.md`; every `td-*` agent reads it first. Accepted decisions are `packages/nx/adr/TD-*.md` (the architecture the library produces and the kernel) and, for this repository itself (its toolchain and how its own packages and generators are built), `docs/adr/*.md`; the ADR map (`.claude/skills/td-conventions/references/adr-map.md`) is updated in the same change as any new record.

Commands:

- `/td-feature "<task>" [--commit] [--security] [--resume <slug>]` — runs the `td-feature-pipeline` workflow (`.claude/workflows/td-feature-pipeline.js`): plan → implement → gate → code/arch/security review → one fix round → report. Autonomous, no checkpoints; commits only with `--commit`, never pushes.
- `/td-milestone <milestone> [--plan <path>] [--dry-run] [--no-commit] [--from <taskId>]` — decomposes a milestone of the given plan file into tasks, runs `td-feature-pipeline` per task, verifies end to end, commits once per task at the end (no trailers, no mention of an AI). Resumable across sessions.
- `/td-gate`, `/td-review [target]`, `/td-arch-review [target]`, `/td-security-review [target]`, `/td-adr "<decision>"` — the same agents by hand.

Agents (`.claude/agents/`): `td-planner`, `td-implementer`, `td-gate`, `td-code-reviewer`, `td-architect-reviewer`, `td-security-reviewer`, `td-verifier`. Reviewers write only their reports. Pipeline state lives in `tmp/td-pipeline/<slug>/` and `tmp/td-milestone/<M>/` (git-ignored). Product plans live in `tmp/plans/` (git-ignored, never committed); the pipeline reads them from there.
