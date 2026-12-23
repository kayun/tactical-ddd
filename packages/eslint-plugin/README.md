# @tactical-ddd/eslint-plugin

`@tactical-ddd/eslint-plugin` holds the lint rules of the `@tactical-ddd` ecosystem: the signals of the architecture records that one file's syntax and its path decide, reported by `nx lint` while you write the code.

- **Dev-time, not run-time.** Install it as a `devDependency` next to `@tactical-ddd/nx`; no application code imports it.
- **Syntax only.** A rule reads the file it lints (its AST and its path) and nothing else: no type information, no project graph. Facts that need more belong to the workspace check of `@tactical-ddd/nx`.
- **One message per record.** Each report names the one record it enforces and why, in that record's terms.

## Usage

Register the plugin once in the root `eslint.config.*`:

```js
import tacticalDdd from '@tactical-ddd/eslint-plugin';

export default [{ plugins: { '@tactical-ddd': tacticalDdd } }];
```

The `@tactical-ddd/nx` generators that create a library or the application (`shared-kernel`, `domain`, `composition-root`) write that layer's `@tactical-ddd/*` keys as `'error'` into the project's own config block, register the plugin in the root config and declare it in the root `devDependencies` when missing; `init` registers it in the root config of a new workspace. The keys of each layer come from `RULE_TABLE`, exported as `@tactical-ddd/eslint-plugin/rule-table` ([ADR-0025](https://github.com/kayun/tactical-ddd/blob/main/docs/adr/0025-the-rule-table-lives-in-the-eslint-plugin-and-nx-imports-it.md)). The plugin ships no shared config.

In an existing workspace, `nx migrate` runs the `0-6-0-lint-rules` migration of `@tactical-ddd/nx`: every library tagged `type:contracts`, `type:ports`, `type:core`, `type:ui`, `type:features`, `type:infrastructure` or `type:utils` and every `type:app` project gets its layer's keys as `'error'` in its own ESLint config, the root config registers the plugin and the root `package.json` declares it in `devDependencies` when missing. A key already present at any severity is kept as written, by a generator and by the migration alike ([TD-0028](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0028-a-signal-one-file-decides-is-a-lint-rule.md)); to depart from a rule, see the **Opting out** paragraph of its section.

## Rules

### `@tactical-ddd/bind-own-facade-only`

A domain's module binds its own facade and no other. It reports, with one message:

- [TD-0017](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0017-inversify-is-the-container.md), Signals #4: `bind(<Other>Facade.$)` in a module of a different domain. The `domain` generator binds `<Context>Facade.$` in `libs/<context>/core/src/lib/<context>-core.module.ts`; another domain's facade is reached through its contracts token. A `shared` library belongs to no domain and binds no facade at all.

The reported construct is a call of `bind(…)` or `x.bind(…)` whose first argument is `<Name>Facade.$`, where `<Name>Facade` is the identifier or the name it was imported under (aliased imports included). The file's domain is the directory above the library (TD-0019); its facade is that name in PascalCase plus `Facade` (`order-history` → `OrderHistoryFacade`).

**Where it is enabled:** every library layer (`contracts`, `ports`, `core`, `ui`, `features`, `infrastructure`, `utils`), source files only; specs, `*.testing.*` files and ESLint configs are not checked.

**What it leaves alone:** a spec or a `*.testing.*` file binding a `toConstantValue` double of another facade, a library sitting directly under `libs/` (it has no domain to compare with), applications, and a token reached under another local name without an import. A `type:testing` library is a tag the rule cannot read, so such a library gets no block for this key rather than an exception inside the rule.

```ts
// libs/orders/core/src/lib/orders-core.module.ts
options.bind(PaymentsFacade.$).to(CorePaymentsFacade); // reported: TD-0017
```

```ts
// libs/orders/core/src/lib/orders-core.module.ts
options.bind(OrdersFacade.$).to(CoreOrdersFacade).inSingletonScope(); // allowed
```

**Opting out:** set `'@tactical-ddd/bind-own-facade-only': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/config-port-bound-by-root`

A config port is bound by the application in its composition root, never by a library's module. It reports, with one message per bullet:

- [TD-0025](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0025-a-port-and-its-adapter-have-one-placement-table.md), Signals #6: `ConfigPort.$` in a `bind(` call of a `*.module.ts` under `libs/**`. A context's config port is implemented and bound by the application in `apps/<app>/src/composition-root.ts`; a module spec binds a `toConstantValue` double.
- [TD-0005](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0005-shared-kernel-stays-business-agnostic.md), Signals #6: a config port bound by a shared library's module instead of the composition root. A shared adapter's config port is bound by the application as well.

The reported construct is a call of `bind(…)` or `x.bind(…)` whose first argument is `<Name>.$`, where `<Name>` — or the name it was imported under (aliased imports included) — ends in `ConfigPort`.

**Precedence and token split:** both bullets match one node, which is reported once. A module of a library under `libs/shared/` gets TD-0005 (the shared-kernel record); any other library, a context's or one directly under `libs/`, gets TD-0025. `FetchHttpTransportConfigPort` is left to `@tactical-ddd/transport-bound-by-root` (TD-0026 Signals #4), so a bind of it is reported there and not here.

**Where it is enabled:** every library layer (`contracts`, `ports`, `core`, `ui`, `features`, `infrastructure`, `utils`), source files whose name ends in `.module.ts` only; specs (`*.module.spec.ts` included), `*.testing.*` files and ESLint configs are not checked.

**What it leaves alone:** the application (its composition root binds every config port), a library file that is not a `*.module.ts`, a namespace access (`P.XConfigPort.$`), a token reached under another local name without an import, and `rebind(…)`.

```ts
// libs/orders/core/src/lib/orders-core.module.ts
options.bind(PaymentConfigPort.$).toConstantValue({ url: '/pay' }); // reported: TD-0025
```

```ts
// apps/web/src/composition-root.ts
container.bind(PaymentConfigPort.$).toConstantValue({ url: '/pay' }); // allowed
```

**Opting out:** set `'@tactical-ddd/config-port-bound-by-root': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/container-in-composition-root-only`

The one inversify `Container` is created in the application's composition root. It reports, with one message:

- [TD-0017](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0017-inversify-is-the-container.md), Signals #1: `new Container(…)` outside the application's `src/composition-root.ts`, a spec or a `*.testing.*` file. The `composition-root` generator writes that file; it creates the container and loads every module. A spec may build a fresh container and bind constants.

The reported construct is a `new` expression whose callee is `Container` imported from `inversify` (aliased imports included), or `ns.Container` where `ns` is the namespace or default import of `inversify`.

**Where it is enabled:** every library layer (`contracts`, `ports`, `core`, `ui`, `features`, `infrastructure`, `utils`) and the application. Specs, `*.testing.*` files, ESLint configs and `apps/<app>/src/composition-root.ts` are not checked.

**What it leaves alone:** a `Container` imported from anywhere but `inversify` or declared locally, and type-only imports. A `type:testing` library is a tag the rule cannot read, so such a library gets no block for this key rather than an exception inside the rule.

```ts
// libs/orders/core/src/lib/orders.module.ts
import { Container } from 'inversify';
export const container = new Container(); // reported: TD-0017
```

```ts
// apps/web/src/composition-root.ts
import { Container } from 'inversify';
const container = new Container(); // allowed
```

**Opting out:** set `'@tactical-ddd/container-in-composition-root-only': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/contracts-types-only`

A `contracts` library holds types, DI tokens and string enums only. It reports, with one message per bullet:

- [TD-0001](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0001-contracts-contain-types-only.md), Signals #1, its value-import half: a value import from `@tactical-ddd/core` (or a subpath). The other half, an import of a non-contracts library, is `@nx/enforce-module-boundaries`'s (TD-0006 tags), not this rule's.
- [TD-0001](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0001-contracts-contain-types-only.md), Signals #2: a value import of `inversify`, including a side-effect `import 'inversify'`.
- [TD-0001](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0001-contracts-contain-types-only.md), Signals #3: the `class` or `function` keyword — a class declaration or expression (`declare class` included), a function declaration, a `function` expression, a `declare function`.
- [TD-0001](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0001-contracts-contain-types-only.md), Signals #4: an enum member with no initializer or a numeric literal one, and an enum merged with a `namespace` of the same name.
- [TD-0011](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0011-one-primitive-per-concept.md), Signals #7, its lint half: an exported class that `extends ValueObject`. It gets this message instead of the TD-0001 one. The other half, a DTO that grew methods, is left to review.
- [TD-0017](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0017-inversify-is-the-container.md), Signals #6, its contracts clause: a type-only import from `inversify`. A value import of `inversify` is reported under TD-0001 #2 instead, as TD-0017's Consequences say, so one import never gets both messages. The ports clause is `@tactical-ddd/ports-types-only`'s.

The reported constructs are `import` declarations, `export … from` and `export * from` declarations of those two packages, class and function nodes, enum members and namespaces merged with an enum.

**Where it is enabled:** the `contracts` layer (`contracts` and `contracts-<platform>` libraries), source files under `src/` only, `*.testing.*` files included; specs and ESLint configs are not checked.

**What it leaves alone:** string enums, `type` and `interface` declarations, `Symbol.for(…) as ServiceToken<…>` tokens, type-only imports and re-exports of `@tactical-ddd/core` (`import type`, `export type`, or inline `type` specifiers only), arrow functions and method signatures, a namespace not merged with an enum, an enum initializer only types could decide (an identifier, an expression), `import()` expressions, `@inversifyjs/*` packages and imports of other contracts libraries.

```ts
// libs/orders/contracts/src/lib/orders.contract.ts
import { injectable } from 'inversify'; // reported: TD-0001
export class Order {} // reported: TD-0001
export enum Status {
  Open, // reported: TD-0001
}
```

```ts
// libs/orders/contracts/src/lib/orders.contract.ts
import type { ServiceToken } from '@tactical-ddd/core'; // allowed
export enum Status {
  Open = 'open', // allowed
}
export interface OrdersFacade {
  readonly status: Status;
}
export const OrdersFacade = {
  $: Symbol.for('orders/OrdersFacade') as ServiceToken<OrdersFacade>, // allowed
};
```

**Opting out:** set `'@tactical-ddd/contracts-types-only': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/core-barrel-exports-the-module`

The barrel of a `core` library exports the container module file and its start hook, and nothing else. It reports, with one message per bullet:

- [TD-0002](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0002-facade-is-the-only-public-surface.md), Signals #4: a re-export whose specifier ends `.facade`, `.use-case` or `.port`, any other specifier that is not a `.module` (a bare package included), a local declaration (`export const`, `export class`, `export type`, `export default <expression>`, `export =`) and a local `export { a }` of a name not imported from a module specifier.
- [TD-0017](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0017-inversify-is-the-container.md), Signals #3: a re-export whose specifier ends `.repository` or `.resolver`; the adapter is bound to its port in `<name>-core.module.ts`.
- [TD-0027](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md), Signals #4: a re-export whose specifier ends `.interceptor`; the interceptor is bound with `bind(HttpInterceptor.$)` in `<name>-core.module.ts`.

The bullets overlap, and the more specific one wins, so each export gets one report: TD-0027 #4 takes `.interceptor`, TD-0002 #4 takes `.facade`, `.use-case`, `.port` and every other export, and TD-0017 #3 keeps `.repository` and `.resolver`, which no other bullet names. A specifier is read by its last `/` segment with one `.js`, `.ts`, `.mjs`, `.cjs`, `.mts` or `.cts` removed; an import specifier is not a file name, so this is not a TD-0023 name signal.

**Where it is enabled:** the `core` layer (`core` and `core-<platform>` libraries), the barrel `src/index.ts` only; specs, `*.testing.*` files and ESLint configs are not checked.

**What it leaves alone:** a side-effect `import './x'`, every file that is not the barrel, the barrel of a library of another layer, and the names inside a re-export of a `.module` specifier, which are not inspected.

```ts
// libs/orders/core/src/index.ts
export * from './lib/orders-core.module';
export * from './lib/application/orders.facade'; // reported: TD-0002
export * from './lib/infrastructure/orders.repository'; // reported: TD-0017
export * from './lib/infrastructure/interceptors/auth.interceptor'; // reported: TD-0027
```

```ts
// libs/orders/core/src/index.ts
export * from './lib/orders-core.module'; // allowed
```

**Opting out:** set `'@tactical-ddd/core-barrel-exports-the-module': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/domain-imports-kernel-only`

The domain model of a `core` library imports nothing from outside the library but the kernel, types from contracts and the shared utils. It reports, with one message:

- [TD-0004](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0004-inward-dependencies-inside-core.md), Signals #2: a `domain/` file that imports, re-exports or `import()`s a specifier that is none of the accepted forms below — a client library, `node:*`, the shared infrastructure, a value from contracts. Put the I/O behind a port in `application/ports/` and its adapter under `infrastructure/`.

**Where it is enabled:** the `core` layer (`core` and `core-<platform>` libraries), source files under `src/lib/domain/` only; specs, `*.testing.*` files and ESLint configs are not checked. The folder decides, never a `*.entity.ts` file name.

**Accepted specifiers:** the rule decides from the specifier alone — no tsconfig paths, no project graph (TD-0028):

- (a) a relative path (`./…`, `../…`) that, resolved against the file's directory, stays inside the library root (`../application/ports/…` included);
- (b) `@tactical-ddd/core` or one of its subpaths;
- (c) a type-only import or re-export (`import type`, every specifier an inline `type`, `export type … from`, `export type *`) from a specifier whose last segment ends `contracts` (`orders-contracts`, `@org/shared-contracts`); an `import()` is never type-only;
- (d) a specifier whose last segment is `shared-utils` (`shared-utils`, `@org/shared-utils`), the alias the `shared-kernel` generator writes; a deep `shared-utils/x` import is reported.

An absolute path and a relative path climbing out of the library root are reported. A `node:*` import is reported here through Signals #2, whatever another rule says about it.

**What it leaves alone:** `require()`, an `import()` whose source is not a string literal, imports between folders of the same library (TD-0004 Signals #1, `no-restricted-imports`) and files outside `domain/`.

```ts
// libs/orders/core/src/lib/domain/order.entity.ts
import { injectable } from 'inversify'; // reported: TD-0004
```

```ts
// libs/orders/core/src/lib/domain/order.entity.ts
import { AggregateRoot } from '@tactical-ddd/core'; // allowed
import type { OrderDto } from 'orders-contracts'; // allowed
```

**Opting out:** set `'@tactical-ddd/domain-imports-kernel-only': 'off'` in the config block of the library concerned (for instance a workspace that renamed its shared utils library) and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/domain-throws-domain-error`

The domain model of a `core` library throws `DomainError` subclasses, never a plain `Error`. It reports, with one message:

- [TD-0011](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0011-one-primitive-per-concept.md), Signals #4, its lint clause: a `throw new Error(…)` or `throw Error(…)` in a `domain/` file, where `Error` resolves to no local binding. Declare a `DomainError` subclass (from `@tactical-ddd/core`) in `domain/` and throw it.

**Where it is enabled:** the `core` layer (`core` and `core-<platform>` libraries), source files under `src/lib/domain/` only; specs, `*.testing.*` files and ESLint configs are not checked.

**What it leaves alone:** the review clause of TD-0011 Signals #4 (a `DomainError` used for an infrastructure failure needs a reader, TD-0028), `TypeError`, `RangeError` and the other built-ins the bullet does not name, `globalThis.Error`, a local class or import named `Error`, an `Error` created but not thrown, a rethrown variable and files outside `domain/`.

```ts
// libs/orders/core/src/lib/domain/order.entity.ts
throw new Error('the order has no lines'); // reported: TD-0011
```

```ts
// libs/orders/core/src/lib/domain/order.entity.ts
export class OrderNotPlaced extends DomainError {}
throw new OrderNotPlaced('the order has no lines'); // allowed
```

**Opting out:** set `'@tactical-ddd/domain-throws-domain-error': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/event-bus-reports-errors`

The application's event bus reports a failed handler together with the type of the event it failed on. It reports, with one message:

- [TD-0022](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0022-one-event-bus-per-composition-root.md), Signals #4 (the lint half): `new DomainEventBus()` (imported from `@tactical-ddd/core`) with no argument; `new DomainEventBus({ … })` whose object literal has no `onError` key and no spread; an inline `onError` (arrow function, function expression or method shorthand) with no second parameter, with a second parameter that is never used or only read for fields other than `type` (`event.id`), or destructured without a `type` key (`(error, { id }) => …`).

A second parameter read as `.type` or `['type']`, destructured with `type`, or used in any other way (passed on whole to a logger, for instance) counts as reporting `event.type`.

**The review half:** an `onError` that is an identifier (`{ onError }`), a call result (`makeReporter()`) or any other expression, options that are not an object literal (`new DomainEventBus(options)`), an object literal with a spread and no `onError` key, and a rest parameter cannot be decided from one file (TD-0028) and are left to review.

**Where it is enabled:** every library layer (`contracts`, `ports`, `core`, `ui`, `features`, `infrastructure`, `utils`) and the application. Specs (`*.spec.*`, `*.test.*`), `*.testing.*` files and ESLint configs are not checked: a bus a spec builds is a fixture, not the application's error reporting.

**What it leaves alone:** the review half above, a bus built in a spec or a `*.testing.*` file, a `DomainEventBus` imported from elsewhere, and a name reached without an import.

```ts
// apps/web/src/composition-root.ts
const bus = new DomainEventBus<AppEvent>({
  onError: (error) => console.error(error), // reported: TD-0022
});
```

```ts
// apps/web/src/composition-root.ts
const bus = new DomainEventBus<AppEvent>({
  onError: (error: unknown, event: DomainEvent) => {
    console.error({ eventType: event.type, error }); // allowed
  },
});
```

**Opting out:** set `'@tactical-ddd/event-bus-reports-errors': 'off'` in the config block of the library or application concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/event-type-prefixed`

A fact a context publishes carries the context's name as the prefix of its `type`. It reports, with one message:

- [TD-0022](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0022-one-event-bus-per-composition-root.md), Signals #6 (the prefix clause): the first type argument of `DomainEvent<'…', …>` (imported from `@tactical-ddd/core`, under any local name) is a string literal type that does not start with `<context>.`, where `<context>` is the directory above the contracts library (TD-0019).

**The other clauses of the bullet:** a `type` that no `.on('` call handles is the workspace check `event-has-handler`, and a payload field typed `Date`, a class, a value object or an entity is left to review (TD-0028).

**Where it is enabled:** the `contracts` libraries of a context (`libs/<context>/contracts`). Shared contracts hold no fact (TD-0005), and specs (`*.spec.*`, `*.test.*`) and ESLint configs are not checked. The file name is not read: every source file of the library is checked.

**What it leaves alone:** a template literal type or a type alias as the first argument, a qualified `core.DomainEvent`, a `DomainEvent` imported from elsewhere, and any other event shape.

```ts
// libs/orders/contracts/src/lib/events/order-placed.event.ts
export type OrderPlaced = DomainEvent<'OrderPlaced', { id: string }>; // reported: TD-0022
```

```ts
// libs/orders/contracts/src/lib/events/order-placed.event.ts
export type OrderPlaced = DomainEvent<'orders.OrderPlaced', { id: string }>; // allowed
```

**Opting out:** set `'@tactical-ddd/event-type-prefixed': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/facade-is-a-type-alias`

A facade is a `type` alias, never an `interface`. It reports, with one message:

- [TD-0002](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0002-facade-is-the-only-public-surface.md), Signals #6, its last clause: `interface <Name>Facade` instead of `type <Name>Facade =`. Every interface whose name ends in `Facade` (bare `Facade` excepted) is reported on its name, `declare interface` and `interface … extends` included. Declare the facade as `type <Name>Facade = Facade<{…}>` or as the intersection of its roles, as `nx g @tactical-ddd/nx:domain` writes it.

**Where it is enabled:** the `contracts` layer (`contracts`, `contracts-<platform>` and `libs/shared/contracts`); specs, `*.testing.*` files and ESLint configs are not checked.

**What it leaves alone:** a role written as an `interface` (not the bullet), the kernel's bare `Facade`, a second facade token and a second `Core*Facade` class in one context (the workspace check's `one-facade-token-per-context` and `one-facade-class-per-context`), and a role with its own token (`@tactical-ddd/facade-role-without-token`).

```ts
// libs/orders/contracts/src/lib/interfaces/orders-facade.interface.ts
export interface OrdersFacade {
  // reported: TD-0002
  list(): Query<Order[]>;
}
```

```ts
// libs/orders/contracts/src/lib/interfaces/orders-facade.interface.ts
export type OrdersFacade = Facade<{
  queries: { list(): Query<Order[]> };
}>; // allowed
```

**Opting out:** set `'@tactical-ddd/facade-is-a-type-alias': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/facade-role-without-token`

A role of a facade carries no token of its own; only the facade carries `$`. It reports, with one message:

- [TD-0002](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0002-facade-is-the-only-public-surface.md), Signals #6, its role clause: a role interface with its own token (`Symbol.for(` beside a role, or `<Role>.$`). A role is a type that a `<Name>Facade` alias intersects and that the same file declares. In such a file it reports a companion `const <Role> = { $: … }` (on its `$`), a `<Role>.$` member access, and every other `Symbol.for(…)` call except the facade's own `<Name>Facade.$`. Drop the role's token and inject `<Name>Facade.$` into a field typed by the role.

**Where it is enabled:** the `contracts` layer (`contracts`, `contracts-<platform>` and `libs/shared/contracts`); specs, `*.testing.*` files and ESLint configs are not checked.

**What it leaves alone:** the facade's own `<Name>Facade.$`, a file that declares no same-file role (the shared contracts, a facade without roles), a role imported from another file, a port's `$` token in `core` or `ports` (another layer), and a second facade token or a second `Core*Facade` class in one context (the workspace check's `one-facade-token-per-context` and `one-facade-class-per-context`).

```ts
// libs/orders/contracts/src/lib/interfaces/orders-facade.interface.ts
export type OrdersCatalog = Facade<{ queries: { list(): Query<Order[]> } }>;
export type OrdersCheckout = Facade<{ commands: { placeOrder(): Command } }>;
export type OrdersFacade = OrdersCatalog & OrdersCheckout;
export const OrdersCatalog = {
  $: Symbol.for('orders/OrdersCatalog') as ServiceToken<OrdersCatalog>, // reported: TD-0002
};
```

```ts
// libs/orders/contracts/src/lib/interfaces/orders-facade.interface.ts
export type OrdersFacade = OrdersCatalog & OrdersCheckout;
export const OrdersFacade = {
  $: Symbol.for('orders/OrdersFacade') as ServiceToken<OrdersFacade>, // allowed
};
```

**Opting out:** set `'@tactical-ddd/facade-role-without-token': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/http-transport-in-shared-infrastructure`

The workspace's one HTTP transport lives in `libs/shared/infrastructure`; no `core` or `infrastructure-<platform>` library implements another. It reports, with one message:

- [TD-0026](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0026-the-shared-kernel-scaffolds-a-fetch-http-transport.md), Signals #1, its lint half: a class that `implements HttpTransport` under `libs/*/core/**` or `libs/*/infrastructure-*/**`. The workspace's one transport is `FetchHttpTransport` in `libs/shared/infrastructure` (shared-kernel generator); change that class instead of adding another.

The reported construct is an `implements` entry of a class declaration or class expression that names `HttpTransport`, or a local name imported as `HttpTransport`.

**Split with the workspace check:** the bullet's other clause, a second `implements HttpTransport` under `libs/shared/infrastructure/**`, needs more than one file and is the workspace check's (`one-http-transport`), so plain `libs/shared/infrastructure` is never reported here. The glob `libs/*/infrastructure-*/**` also matches `libs/shared/infrastructure-<platform>`, which is reported.

**Where it is enabled:** the `core` layer (`core` and `core-<platform>` libraries) and the `infrastructure` layer, source files only; in the latter only `infrastructure-<platform>` libraries are checked. Specs, `*.testing.*` files and ESLint configs are not checked: TD-0017 Consequences have specs construct classes with hand-written doubles, and the scaffolded resolver spec declares a `RecordingTransport implements HttpTransport`.

**What it leaves alone:** `libs/shared/infrastructure` itself, a different name (`implements HttpTransportConfig`), and namespace access (`implements C.HttpTransport`).

```ts
// libs/orders/infrastructure-web/src/lib/orders-transport.ts
export class OrdersTransport implements HttpTransport {} // reported: TD-0026
```

```ts
// libs/shared/infrastructure/src/lib/fetch-http-transport.adapter.ts
export class FetchHttpTransport implements HttpTransport {} // allowed
```

**Opting out:** set `'@tactical-ddd/http-transport-in-shared-infrastructure': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/inject-every-constructor-parameter`

Every constructor parameter of an `@injectable()` class in a `core` library carries `@inject(Token.$)` (or `@inject(Class)`). It reports, with one message:

- [TD-0017](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0017-inversify-is-the-container.md), Signals #5: a constructor parameter, plain or parameter property, of a class decorated `@injectable()` with no `@inject(…)` decorator. Decorate it with `@inject(Token.$)`, or `@inject(Class)` for a parameter typed by a class.

**Where it is enabled:** the `core` layer (`core` and `core-<platform>` libraries), source files only; specs, `*.testing.*` files and ESLint configs are not checked.

**What it leaves alone:** a class without `@injectable()`, such as an entity or value object built with `new`, is not checked, because the container never builds it. It also leaves alone a parameter decorated `@multiInject(…)` (a multi-binding, TD-0027), aliased imports of `inject`/`injectable`, the member form `inversify.inject(…)`, constructor overload signatures and files outside `core`. `@optional()` or `@unmanaged()` alone is reported.

```ts
// libs/orders/core/src/lib/application/use-cases/place-order.use-case.ts
@injectable()
export class PlaceOrderUseCase {
  constructor(private readonly repository: OrderRepository) {} // reported: TD-0017
}
```

```ts
// libs/orders/core/src/lib/application/use-cases/place-order.use-case.ts
@injectable()
export class PlaceOrderUseCase {
  constructor(
    @inject(OrderRepository.$) private readonly repository: OrderRepository, // allowed
  ) {}
}
```

**Opting out:** set `'@tactical-ddd/inject-every-constructor-parameter': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/interceptors-bound-by-the-module`

An HTTP interceptor is bound by a domain's core module or by the application's composition root. It reports, with one message:

- [TD-0027](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md), Signals #3: `bind(HttpInterceptor.$)` outside `libs/<context>/core/src/lib/<context>-core.module.ts`, an application's `src/composition-root.ts`, a spec and a testing library. `nx g @tactical-ddd/nx:interceptor --domain` appends a domain interceptor's binding to the core module; a business-agnostic interceptor is bound by the composition root.

The reported construct is a call of `bind(…)` or `x.bind(…)` whose first argument is `HttpInterceptor.$`, or `<Alias>.$` where `<Alias>` was imported as `HttpInterceptor`. The core module is a file directly in `src/lib/` of a `core` or `core-<platform>` library whose name ends in `-core.module.ts`.

**Where it is enabled:** every library layer (`contracts`, `ports`, `core`, `ui`, `features`, `infrastructure`, `utils`) and the application, source files only. Specs, `*.testing.*` files and ESLint configs are not checked: a spec may bind interceptor doubles on a fresh container.

**What it leaves alone:** every other token, and a token reached under another local name without an import. A `type:testing` library is a tag the rule cannot read, so such a library gets no block for this key rather than an exception inside the rule.

```ts
// libs/orders/core/src/lib/application/place-order.use-case.ts
container.bind(HttpInterceptor.$).to(AuthInterceptor); // reported: TD-0027
```

```ts
// libs/orders/core/src/lib/orders-core.module.ts
options.bind(HttpInterceptor.$).to(AuthInterceptor).inSingletonScope(); // allowed
```

**Opting out:** set `'@tactical-ddd/interceptors-bound-by-the-module': 'off'` in the config block of the library or application concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/loadable-by-constructors`

A `Loadable` is built with `loading()`, `ready()` or `failed()` of `@tactical-ddd/core`, never written as an object literal. It reports, with one message:

- [TD-0008](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0008-value-and-freshness-are-one-state.md), Signals #4: an object literal with a `status` property (identifier or string key) whose value is a `LoadStatus.<member>` member expression. Build it with `loading()`, `ready()` or `failed()` of `@tactical-ddd/core`.

**Where it is enabled:** every library layer that holds code: `core`, `ui`, `features`, `infrastructure` and `utils` (`contracts` and `ports` hold types only and their own rules guard them); source files only; specs, `*.testing.*` files and ESLint configs are not checked.

**What it leaves alone:** `{ status: LoadStatus.Ready }` in a type position, comparisons, `case LoadStatus.Ready:`, destructuring patterns, `status: 'ready'` string literals (the bullet names `LoadStatus.…`), an aliased `LoadStatus` import, computed keys, `contracts`/`ports` files and the application.

```ts
// libs/orders/core/src/lib/infrastructure/order.adapter.ts
return { status: LoadStatus.Ready, value: order, stale: false }; // reported: TD-0008
```

```ts
// libs/orders/core/src/lib/infrastructure/order.adapter.ts
return ready(order); // allowed
```

**Opting out:** set `'@tactical-ddd/loadable-by-constructors': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/module-spec-loads-its-sibling`

A container module is imported and loaded only by its sibling `*.module.spec.ts` and by the composition root. It reports, with one message:

- [TD-0017](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0017-inversify-is-the-container.md), Signals #17: a `*.module.spec.ts` importing a `*.module` other than its sibling, or `composition-root`; `container.load(` or a value import of a `*.module` in any other library file. Each `libs/**/src/lib/<base>.module.ts` is imported and loaded by `<base>.module.spec.ts` beside it (`./<base>.module`) and by `apps/<app>/src/composition-root.ts`; a barrel re-exports it with `export * from './lib/<base>.module'`.

The reported constructs: in a module spec (`<base>.module.spec.*` or `<base>.module.test.*`), a value import whose specifier ends in `composition-root`, or ends in `.module` and is not `./<base>.module` (with or without an extension); in any other non-spec library file, a value `import … from` or an `import()` with a string literal source whose specifier ends in `.module`, and `.load(…)` on a container receiver (an identifier named `container` or ending in `Container`, `this.container`, or `useContainer()`).

**Where it is enabled:** every library layer (`contracts`, `ports`, `core`, `ui`, `features`, `infrastructure`, `utils`).

**What it leaves alone:** `export * from` and `export { … } from` a module (a barrel re-exports it, as `core-barrel-exports-the-module` asks); `container.load(` in a module spec; every other spec and every `*.testing.*` file (a spec may build its own container); a library whose directory names no layer, such as `libs/<x>/testing`, which stands in for a `type:testing` library whose tag the rule cannot read; `container.load(` in a `features` library, which `@tactical-ddd/no-container-in-features` reports so that one node gets one report; `import type`; a module reached through a package barrel (`from '@acme/orders-core'`); a container under another name; and applications, where the composition root loads the modules. The other clauses of TD-0017 that need more than one file (rows 15, 16 and 18 of the TD-0028 appendix) belong to the workspace check of `@tactical-ddd/nx`, not to this plugin.

```ts
// libs/orders/features/src/lib/orders-features.module.spec.ts
import { ordersCoreModule } from './orders-core.module'; // reported: TD-0017
```

```ts
// libs/orders/features/src/lib/orders-features.module.spec.ts
import { ordersFeaturesModule } from './orders-features.module'; // allowed
container.load(ordersFeaturesModule); // allowed
```

**Opting out:** set `'@tactical-ddd/module-spec-loads-its-sibling': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/no-boundary-rule-disable`

A boundary is fixed by moving code or introducing a contract, never by switching the rule that enforces it off inline. It reads every `eslint-disable`, `eslint-disable-line` and `eslint-disable-next-line` directive, in a line or a block comment, and reports each rule it names, with one message per clause:

- [TD-0006](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0006-boundaries-enforced-by-tags.md), Signals #2: a directive naming `@nx/enforce-module-boundaries`, anywhere, or naming `no-restricted-imports` outside the libraries below.
- [TD-0021](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0021-platform-boundaries-are-tag-rules.md), Signals #3: a directive naming `no-restricted-imports` in a library kept free of Node built-ins, read from its directory: a `core`, `contracts` or `ports` library, or a library with the `-web` or `-native` suffix. An application's platform is a tag, not a path fact, so a directive in an application file cites TD-0006.

**Where it is enabled:** every library layer (`contracts`, `ports`, `core`, `ui`, `features`, `infrastructure`, `utils`) and the application; every file of those blocks is checked, specs, `*.testing.*` files and ESLint configs included.

**What it leaves alone:** a bare `eslint-disable` with no rule list (the bullets name the rules), a directive naming any other rule, `eslint-enable`, a JSDoc block and a plain comment that only mentions a rule name. A directive naming this rule itself in the `eslint-disable` or `eslint-disable-line` form suppresses its own report, since it covers its own position; closing that gap is a matter for the generated config (`linterOptions`), not this rule.

```ts
// libs/orders/features/src/lib/orders-page.tsx
// eslint-disable-next-line @nx/enforce-module-boundaries
import { OrdersRepository } from '@org/orders-core'; // reported: TD-0006
```

```ts
// libs/orders/core/src/lib/application/export-orders.ts
/* eslint-disable no-restricted-imports -- needs the file system */ // reported: TD-0021
import { writeFile } from 'node:fs/promises';
```

```ts
// libs/orders/features/src/lib/orders-page.tsx
import { OrdersFacade } from '@org/orders-contracts'; // allowed
```

**Opting out:** set `'@tactical-ddd/no-boundary-rule-disable': 'off'` in the config block of the library or application concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/no-bus-in-repository`

A repository writes; announcing the write is the use case's job. It reports, with one message:

- [TD-0015](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0015-announcing-is-not-part-of-the-write.md), Signals #1: in a repository class, a constructor parameter (a parameter property included) typed `EventBus` or `EventBus<…>`, or injected with `@inject(EventBus.$)`, reported once per parameter; and every `.publish(…)` or `.publishAll(…)` call inside its `save` method or `save` arrow property, a transaction callback included. `EventBus` is the name imported from `@tactical-ddd/core` or from a contracts package (a bare specifier whose last segment ends in `contracts`, such as `@org/shared-contracts`), under any local name. A class is a repository when its name ends in `Repository` or `RepositoryAdapter`, or when it `implements` a type named `Repository` or ending in `Repository` or `RepositoryPort` ([TD-0012](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0012-what-a-repository-is.md) names the port `<X>RepositoryPort`).

**Where it is enabled:** the `core` and `infrastructure` layers, where a repository port's adapter lives, specs and `*.testing.*` files included: an in-memory repository that publishes from `save` would hide a use case that forgets to. ESLint configs are not checked.

**What it leaves alone:** a use case that injects `EventBus.$` and calls `publishAll` after `await repository.save(…)` (TD-0015, Decision); an outbox adapter that drains `pullEvents()` into its store inside `save`; `publish` in a repository method other than `save` or in a class nested inside `save`; an `EventBus` imported from elsewhere, declared locally, or reached through a namespace (`core.EventBus`); and a class that is a repository only through `extends`.

```ts
// libs/orders/core/src/lib/infrastructure/adapters/order-repository.adapter.ts
export class OrderRepositoryAdapter implements OrderRepositoryPort {
  constructor(
    @inject(EventBus.$) private readonly bus: EventBus<OrdersEvent>, // reported: TD-0015
  ) {}
  async save(order: Order): Promise<void> {
    await this.store.put(order);
    this.bus.publishAll(order.pullEvents()); // reported: TD-0015
  }
}
```

```ts
// libs/orders/core/src/lib/application/place-order.use-case.ts
export class PlaceOrderUseCase {
  constructor(
    @inject(OrderRepositoryPort.$)
    private readonly repository: OrderRepositoryPort,
    @inject(EventBus.$) private readonly bus: EventBus<OrdersEvent>, // allowed
  ) {}
  async execute(command: PlaceOrder): Promise<void> {
    const order = Order.place(command);
    await this.repository.save(order);
    this.bus.publishAll(order.pullEvents()); // allowed
  }
}
```

**Opting out:** set `'@tactical-ddd/no-bus-in-repository': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/no-bus-subclass`

The kernel's event bus is used as it is, behind the port it implements. It reports, with one message per clause:

- [TD-0022](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0022-one-event-bus-per-composition-root.md), Signals #5: a class declaration or expression that `extends DomainEventBus` (imported from `@tactical-ddd/core`, under any local name).
- [TD-0022](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0022-one-event-bus-per-composition-root.md), Signals #5: a class that `implements EventBus` (imported from `@tactical-ddd/core` or from a contracts package, a bare specifier whose last segment ends in `contracts` such as `@org/shared-contracts`) and declares a public method the port does not have: a method, or a property holding an arrow or function expression, named other than `publish`, `publishAll` and `on`. Each such member is reported.

**Where it is enabled:** every library layer (`contracts`, `ports`, `core`, `ui`, `features`, `infrastructure`, `utils`) and the application, specs and `*.testing.*` files included. ESLint configs are not checked.

**What it leaves alone:** constructors, accessors, static members, `private`, `protected` and `#private` members, computed keys and data properties of a class implementing the port, so a test double with only the port's methods is allowed; an `EventBus` or a `DomainEventBus` imported from elsewhere or declared locally, a namespace (`core.EventBus`), an interface that extends `EventBus`, and a name reached without an import.

```ts
// libs/shared/infrastructure/src/lib/logging-event-bus.ts
export class LoggingBus extends DomainEventBus<AppEvent> {} // reported: TD-0022
```

```ts
// libs/orders/core/src/lib/orders.testing.ts
export class FakeBus implements EventBus<OrderEvent> {
  readonly published: OrderEvent[] = [];
  publish(event: OrderEvent): void {
    this.published.push(event);
  } // allowed
  publishAll(events: readonly OrderEvent[]): void {
    /* … */
  } // allowed
  on(type: string, handler: () => void) {
    return () => undefined;
  } // allowed
  flush(): void {} // reported: TD-0022
}
```

**Opting out:** set `'@tactical-ddd/no-bus-subclass': 'off'` in the config block of the library or application concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/no-config-port-in-contracts`

A config port is not declared in a `contracts` library. It reports, with one message:

- [TD-0017](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0017-inversify-is-the-container.md), Signals #7: a `*ConfigPort` declared in a `contracts` library. A declaration is an `interface`, a `type` alias or a token (`const`, `export const`, `declare const`) whose name ends in `ConfigPort`; each is reported on its name. The config port the application implements goes in the context's `ports` library, at `libs/<context>/ports/src/lib/<x>-config.port.ts`, which `nx g @tactical-ddd/nx:port --placement=config` writes, or, for a shared adapter, beside that adapter in `libs/shared/infrastructure*` ([TD-0024](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0024-a-contexts-ports-live-in-its-ports-library.md), [TD-0025](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0025-a-port-and-its-adapter-have-one-placement-table.md)).

**Where it is enabled:** the `contracts` layer (`contracts`, `contracts-<platform>` and `libs/shared/contracts`), every file, `*.testing.*` files included; specs and ESLint configs are not checked.

**What it leaves alone:** imports of a config port, `export { … } from`, `export * from` and local `export { X }` lists (a `ConfigPort` exported from a contracts barrel is TD-0024 #4, the workspace check's `port-exported-from-contracts`), file names (a `*.port.ts` or `*-config.port.ts` under contracts is TD-0024 #3 and TD-0025 #2, review), which library an import reaches (TD-0024 #2, `@nx/enforce-module-boundaries`), a class `XConfigPort` (a class in contracts is TD-0001's, `@tactical-ddd/contracts-types-only`), and names that do not end in `ConfigPort`.

```ts
// libs/orders/contracts/src/lib/orders.facade.ts
export interface PaymentConfigPort {
  // reported: TD-0017
  getPaymentConfig(): PaymentConfig;
}
```

```ts
// libs/orders/ports/src/lib/payment-config.port.ts
import type { ServiceToken } from '@tactical-ddd/core';
export type PaymentConfigPort = Readonly<{
  getPaymentConfig(): PaymentConfig;
}>; // allowed
export const PaymentConfigPort = {
  $: Symbol.for('orders/PaymentConfigPort') as ServiceToken<PaymentConfigPort>, // allowed
};
```

**Opting out:** set `'@tactical-ddd/no-config-port-in-contracts': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/no-container-in-features`

A `features` library neither loads modules, nor binds dynamic values, nor resolves from the container. It reports, with one message:

- [TD-0017](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0017-inversify-is-the-container.md), Signals #2, its first clause: `container.load(` or `toDynamicValue(` in a `features` library, or `container.get(` there outside a `useContainer` selector. Bind in the features module with `options.bind(…).to…`, resolve the facade through `useInjection`/`InjectionController` or a `useContainer` selector, and leave loading the modules to the composition root. The bullet's other clause, `new SomeCoreClass(` outside that class's `core` library, is `@nx/enforce-module-boundaries`'s (TD-0006 tags), not this rule's.

The reported constructs are calls through a member callee: `<anything>.toDynamicValue(…)`, and `.load(…)` or `.get(…)` on a container receiver. A container receiver is recognised by its syntax, since a rule has no type information: an identifier named `container` or ending in `Container`, `this.container`, or `useContainer()` called with no argument. `.get(…)` is allowed inside the function passed as the first argument of `useContainer(…)`. Only `@tactical-ddd/react` exports `useContainer`; in Vue and Lit features, `container.get(` is always reported.

**Where it is enabled:** the `features` layer, source files only; specs (the sibling `*.module.spec.ts` included), `*.testing.*` files and ESLint configs are not checked.

**What it leaves alone:** a container under any other name, `.get(` and `.load(` on other receivers (a `Map`, a loader), computed members such as `container['get']`, and every other layer.

```ts
// libs/orders/features/src/lib/hooks/use-orders-facade.ts
export const useOrdersFacade = () => useContainer().get(OrdersFacade.$); // reported: TD-0017
```

```ts
// libs/orders/features/src/lib/hooks/use-orders-facade.ts
export const useOrdersFacade = () =>
  useContainer((container) => container.get(OrdersFacade.$)); // allowed
```

**Opting out:** set `'@tactical-ddd/no-container-in-features': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/no-dev-time-import`

Library and application source code does not import the dev-time packages of the ecosystem. It reports, one message per record:

- [TD-0007](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0007-generators-own-scaffolding.md), Signals #1: application or library code imports `@tactical-ddd/nx` or one of its subpaths. That package is a generator installed as a `devDependency`; what it produces belongs to a generator run, not to a library.
- [TD-0028](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0028-a-signal-one-file-decides-is-a-lint-rule.md), Signals #8: a source file under `libs/**/src/**` or `apps/**/src/**` imports `@tactical-ddd/eslint-plugin`. Only `eslint.config.*` files import it.

The reported constructs are an `import` declaration (type-only included), an `export … from` and an `import()` whose source is a string literal.

**Where it is enabled:** every library layer (`contracts`, `ports`, `core`, `ui`, `features`, `infrastructure`, `utils`) and the application. It reads files under a project's `src/`, specs and `*.testing.*` files included.

**What it leaves alone:** `eslint.config.*` files, files outside `libs/` and `apps/` (`tools/`, root scripts), project-root configs such as `jest.config.ts`, and imports of the run-time packages such as `@tactical-ddd/core`.

```ts
// libs/orders/core/src/lib/application/place-order.ts
import { domainGenerator } from '@tactical-ddd/nx'; // reported: TD-0007
```

```ts
// libs/orders/core/src/lib/domain/order.ts
import { AggregateRoot } from '@tactical-ddd/core'; // allowed
```

**Opting out:** set `'@tactical-ddd/no-dev-time-import': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/no-explicit-injection-type`

The facade is resolved through its token alone. It reports, with one message:

- [TD-0017](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0017-inversify-is-the-container.md), Signals #10: `useInjection(` or `new InjectionController(` with an explicit type argument. The token `<Name>Facade.$` is a `ServiceToken` and carries the type; the `features` generator writes `useInjection(<Name>Facade.$)` and `super(host, <Name>Facade.$)`.

The reported constructs: a call `useInjection<…>(…)`, where `useInjection` is the identifier or the name it was imported under (`useInjection as inject`), or a member `x.useInjection<…>(…)`; and `new InjectionController<…>(…)` under the same callee test. The rule does not check which package the name comes from.

**Where it is enabled:** the `features` and `ui` layers and the application, specs included (the bullet names no exception).

**What it leaves alone:** `class … extends InjectionController<X>`, a superclass type argument that the Lit `features` template writes for `<Name>FacadeController`; other hooks with a type argument (`useWatch<X>(…)`); computed members such as `di['useInjection']<X>(…)`; and every other layer.

```ts
// libs/orders/features/src/lib/hooks/use-orders-facade.ts
export const useOrdersFacade = () => useInjection<OrdersFacade>(OrdersFacade.$); // reported: TD-0017
```

```ts
// libs/orders/features/src/lib/hooks/use-orders-facade.ts
export const useOrdersFacade = () => useInjection(OrdersFacade.$); // allowed
```

**Opting out:** set `'@tactical-ddd/no-explicit-injection-type': 'off'` in the config block of the library or application concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/no-facade-in-use-case`

A use case composes use cases and ports, never the facade of its own domain. It reports, with one message:

- [TD-0002](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0002-facade-is-the-only-public-surface.md), Signals #5: a use case that injects `<Name>Facade`. A use case is a class whose name ends `UseCase` (for a nameless class expression, the variable it is bound to) or that implements or extends `UseCase` / `x.UseCase`, the kernel use-case type. A parameter of its constructor (parameter properties and defaults included) is reported once when its type is `<Name>Facade` or `Core<Name>Facade` (`x.<Name>Facade` included), or when it is decorated with `@inject(<Name>Facade.$)`. Inject the use cases and ports it needs by their tokens; only features and the composition root resolve the facade.

**Where it is enabled:** the `core` layer (`core` and `core-<platform>` libraries), source files under `src/` only; specs, `*.testing.*` files and ESLint configs are not checked. The decision comes from identifiers, never from the `use-cases/` folder name.

**What it leaves alone:** class properties, `@multiInject`, `Symbol.for(…)` tokens, the kernel role helper `Facade<…>`, role types whose name does not end `Facade`, classes that are not use cases (a saga, the facade itself) and the folder a class sits in.

```ts
// libs/orders/core/src/lib/application/use-cases/place-order.use-case.ts
@injectable()
export class PlaceOrderUseCase implements UseCase<[], Promise<void>> {
  constructor(@inject(OrdersFacade.$) private readonly orders: OrdersFacade) {} // reported: TD-0002
}
```

```ts
// libs/orders/core/src/lib/application/use-cases/place-order.use-case.ts
@injectable()
export class PlaceOrderUseCase implements UseCase<[], Promise<void>> {
  constructor(
    @inject(PaymentGatewayPort.$) private readonly payments: PaymentGatewayPort, // allowed
  ) {}
}
```

**Opting out:** set `'@tactical-ddd/no-facade-in-use-case': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/no-foreign-event-emitter`

A `core` or `contracts` library publishes and subscribes through the kernel's `EventBus`, never through a framework emitter. It reports, with one message:

- [TD-0022](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0022-one-event-bus-per-composition-root.md), Signals #9: the module specifier `eventemitter2`, `events` or `mitt`, or a subpath of one (`events/…`), in `import … from` (`import type` included), `export … from`, `export * from`, `import('…')` and `require('…')` with a string literal, and `import x = require('…')`.

**Where it is enabled:** the `core` and `contracts` libraries, shared contracts included. Specs and `*.testing.*` files are checked too, since the bullet exempts neither; ESLint configs are not.

**What it leaves alone:** `node:events`, which the `no-restricted-imports` `node:*` block the `domain` and `shared-kernel` generators write into every `contracts`, `ports` and `core` library already rejects (TD-0021), so one import gives one report; a `typeof import('…')` type query; a specifier that is not a string literal; and a package that only starts with one of the names (`events-utils`).

```ts
// libs/orders/core/src/lib/application/place-order.use-case.ts
import { EventEmitter2 } from 'eventemitter2'; // reported: TD-0022
```

```ts
// libs/orders/core/src/lib/application/place-order.use-case.ts
import { EventBus } from '@org/shared-contracts'; // allowed
```

**Opting out:** set `'@tactical-ddd/no-foreign-event-emitter': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/no-http-error-in-application`

HTTP stays under `infrastructure/`: the application and the domain of a `core` library see neither an `HttpError`, nor a status code, nor an HTTP client. It reports, with one message per bullet:

- [TD-0027](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md), Signals #5: under `application/`, the `HttpError` import specifier and every other `HttpError` identifier or type reference, and every status check. Map the `HttpError` to a failure the port declares in the resolver under `infrastructure/`, or handle it in an `HttpInterceptor` under `infrastructure/interceptors/`.
- [TD-0016](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0016-one-resolver-per-endpoint.md), Signals #4, its lint clause: a status check under `domain/`, and, under `application/` or `domain/`, an import (type-only included), `export … from`, `export * from` or string `import()` of an HTTP client package — `axios`, `ky`, `got`, `node-fetch`, `undici`, `superagent`, `cross-fetch`, `ofetch`, `@angular/common/http` or a subpath of one — or a call of a global `fetch` (no local binding) or of `globalThis.fetch`. Keep the HTTP call and its status codes in an `HttpResolver` under `infrastructure/resolvers/`; the domain throws a `DomainError` subclass.

Under `application/`, a status check is `===`, `!==`, `==` or `!=` with a `.status` member on either side; `>=`, `<=`, `>` or `<` with `.status` or the identifier `status` on either side; an equality with an integer literal from 100 to 599 on either side; or a `switch` over `.status`/`status` or with such a literal as a `case` label (reported once, on the discriminant). Under `domain/`, where TD-0016 Signals #4 names a status code and not an entity's own `status` field, it is only a `.status` or `status` operand compared with an integer literal from 100 to 599, or a `switch` over `.status`/`status` with such a literal as a `case` label; `this.status === 'shipped'` and `lines.length === 100` are left alone.

**Precedence:** under `application/` a status check matches both bullets; TD-0027 Signals #5 is the specific one for that folder, so the node is reported once, citing TD-0027.

**Where it is enabled:** the `core` layer (`core` and `core-<platform>` libraries), source files under `src/lib/application/` and `src/lib/domain/` only; specs, `*.testing.*` files and ESLint configs are not checked.

**What it leaves alone:** `infrastructure/` (resolvers, interceptors, adapters) and every other folder, the url clause of TD-0016 Signals #4 (review, TD-0028), `HttpError` under `domain/` (TD-0016 Signals #4 names no error class), a relational comparison with a literal and no `status` operand (`items.length > 100`), and a local function named `fetch`. The client list is fixed in the rule; a new client is a change of the rule.

```ts
// libs/orders/core/src/lib/application/use-cases/place-order.use-case.ts
if (error instanceof HttpError && error.status === 401) {
} // reported twice: TD-0027
```

```ts
// libs/orders/core/src/lib/infrastructure/resolvers/place-order.resolver.ts
if (error instanceof HttpError && error.status === 401) {
} // allowed
```

**Opting out:** set `'@tactical-ddd/no-http-error-in-application': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/no-http-in-start-hook`

A domain's start hook starts the long-lived actors its facade publishes and nothing else: HTTP policy is bound in the core module, the transport in the composition root. It reports, with one message per bullet:

- [TD-0017](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0017-inversify-is-the-container.md), Signals #13: `HttpInterceptor`, `HttpTransport` or `FetchHttpTransport` named in a start hook or its disposer, as an identifier (`HttpInterceptor.$` included) or a type reference, or under a local name imported as one of them. Bind HTTP policy on `HttpInterceptor.$` in `<name>-core.module.ts` and the transport in `apps/<app>/src/composition-root.ts`.
- [TD-0027](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md), Signals #2: a call of `addInterceptor(…)` or `interceptTransport(…)`, or of a `.addInterceptor(…)`, `.interceptTransport(…)` or `.use(…)` member, in a start hook or its disposer. Bind the interceptor with `bind(HttpInterceptor.$).to(X).inSingletonScope()` in `<name>-core.module.ts` (interceptor generator); order is module load order in the composition root.

A start hook is an exported function named `start<Name>` (`start` then a capital letter): `export const start<Name> = (…) => …` or a function expression, `export function start<Name>(…)`, or a top-level function re-exported under such a name through `export { … }`. Its disposer is every function nested in it and, when the hook returns an identifier that resolves to a top-level function or `const` arrow of the same file, that function.

**Precedence:** both bullets name `HttpInterceptor`. A wiring call is the more specific match, so it is reported once, citing TD-0027, and an HTTP name inside it (callee or arguments) is not reported again. A name outside a wiring call is reported citing TD-0017. One report per node.

**Where it is enabled:** the `core` layer (`core` and `core-<platform>` libraries), source files only; specs, `*.testing.*` files and ESLint configs are not checked. The application is not a layer of this rule: the composition root calls the start hooks and declares none.

**What it leaves alone:** `HttpInterceptor.$` bound in the module's `ContainerModule` callback, a function that is not exported or not named `start<Name>` (`starter`), a top-level function the hook does not return, namespace access (`C.HttpInterceptor`), a hook assembled dynamically and a disposer imported from another file. `.use(` is reported on any receiver, as the bullet states.

```ts
// libs/orders/core/src/lib/orders-core.module.ts
export const startOrders = (container: Container): (() => void) => {
  interceptTransport(transport, [auth]); // reported: TD-0027
  container.get(HttpTransport.$); // reported: TD-0017
  return () => {};
};
```

```ts
// libs/orders/core/src/lib/orders-core.module.ts
export const ordersCoreModule = new ContainerModule((options) => {
  options.bind(HttpInterceptor.$).to(AuthInterceptor).inSingletonScope(); // allowed
});
```

**Opting out:** set `'@tactical-ddd/no-http-in-start-hook': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/no-inline-disable`

A `@tactical-ddd/*` report is fixed by moving or rewriting the code; a team that opts out does it in the library's ESLint config, with a line in its `docs/adr/`, never inline. It reports, with one message:

- [TD-0028](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0028-a-signal-one-file-decides-is-a-lint-rule.md), Signals #1: an `eslint-disable`, `eslint-disable-line` or `eslint-disable-next-line` directive, in a line or a block comment, naming a `@tactical-ddd/` rule in a file under `libs/**` or `apps/**`. Each `@tactical-ddd/` name in a comma list is reported on its own; the `-- reason` suffix is not read as a name.

**Where it is enabled:** every library layer (`contracts`, `ports`, `core`, `ui`, `features`, `infrastructure`, `utils`) and the application; every file under `libs/**` and `apps/**` is checked, specs, `*.testing.*` files and ESLint configs included. A file elsewhere (`tools/**`, the workspace root) is not.

**What it leaves alone:** a bare `eslint-disable` with no rule list (the bullet names the rule), a directive naming another plugin's rule, `eslint-enable`, a JSDoc block and a plain comment that only mentions a rule name. A directive naming this rule itself in the `eslint-disable` or `eslint-disable-line` form suppresses its own report, since it covers its own position; closing that gap is a matter for the generated config (`linterOptions`), not this rule.

```ts
// libs/orders/contracts/src/lib/orders.facade.ts
// eslint-disable-next-line @tactical-ddd/contracts-types-only
export const DEFAULT_PAGE_SIZE = 20; // reported: TD-0028
```

```ts
// libs/orders/contracts/eslint.config.mjs: the opt-out, with its line in docs/adr/
rules: { '@tactical-ddd/contracts-types-only': 'off' } // allowed
```

**Opting out:** set `'@tactical-ddd/no-inline-disable': 'off'` in the config block of the library or application concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/no-lifecycle-on-facade`

A facade carries no lifecycle. It reports, with one message:

- [TD-0017](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0017-inversify-is-the-container.md), Signals #12, its lint half: `initialize`, `start`, `stop`, `shutdown` or `dispose` declared on a `<Name>Facade` type, or on a role that the facade's alias intersects and that the same file declares. The members read are the declaration's own (a type literal, an interface body, a type literal of its intersection) and those of the `queries`, `watches` and `commands` groups of an inline `Facade<{…}>`; each is reported on its key. Start and stop the domain in `start<Name>` and the disposer it returns, which only `composition-root.ts` calls; a domain command that sounds like one is a facade command named for what it does.

**Where it is enabled:** the `contracts` layer (`contracts`, `contracts-<platform>` and `libs/shared/contracts`); specs, `*.testing.*` files and ESLint configs are not checked.

**What it leaves alone:** a role imported from another file and a named spec (`Facade<OrdersSpec>`), members nested deeper (a parameter or DTO field named `dispose`), names that only contain a lifecycle word (`restartDevice`, `start$`, `startedAt`), the same names on a type that is not a facade, and a facade token injected with a concrete class type (TD-0017 #12's other half, review).

```ts
// libs/orders/contracts/src/lib/interfaces/orders-facade.interface.ts
export type OrdersFacade = Facade<{
  commands: {
    start(): Command; // reported: TD-0017
  };
}>;
```

```ts
// libs/orders/contracts/src/lib/interfaces/orders-facade.interface.ts
export type OrdersFacade = Facade<{
  commands: {
    restartDevice(): Command; // allowed
  };
}>;
```

**Opting out:** set `'@tactical-ddd/no-lifecycle-on-facade': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/no-platform-reexport`

The platform-free shared infrastructure re-exports no platform variant. It reports, with one message:

- [TD-0020](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0020-platform-specific-layers-are-separate-libraries.md), Signals #6, its lint half: an `export … from` (type-only included) or an `export * from` in `libs/shared/infrastructure/src/index.ts` whose specifier names a package ending with `shared-infrastructure-node`, `shared-infrastructure-web` or `shared-infrastructure-native`, under any scope or none (a syntax rule does not know the workspace prefix). Import the platform library in an application on its platform; the shared barrel exports only code every platform can load. The bullet's other half, a `./node`-style entry in a shared library's `package.json` `exports`, is the workspace check's (`no-platform-entry-point`), not this rule's.

**Where it is enabled:** the `infrastructure` layer; the rule checks one file, the barrel (`src/index.ts`) of `libs/shared/infrastructure`, the shared library without a platform suffix.

**What it leaves alone:** a platform barrel (`libs/shared/infrastructure-node/src/index.ts`) and every other file, an `import` followed by a local `export { x }`, relative paths (`@nx/enforce-module-boundaries` owns which library a path reaches), packages such as `@acme/shared-infrastructure` or `@acme/shared-infrastructure-nodes`, and the `./node` entry of a `package.json` (the `no-platform-entry-point` check).

```ts
// libs/shared/infrastructure/src/index.ts
export * from '@acme/shared-infrastructure-node'; // reported: TD-0020
```

```ts
// libs/shared/infrastructure/src/index.ts
export * from './lib/fetch-http-transport.adapter'; // allowed
```

**Opting out:** set `'@tactical-ddd/no-platform-reexport': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/no-reflect-metadata`

No file imports `reflect-metadata`. It reports, with one message:

- [TD-0017](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0017-inversify-is-the-container.md), Signals #8, its import half: `import 'reflect-metadata'` anywhere. inversify 8 needs no metadata polyfill; the `experimentalDecorators` and `emitDecoratorMetadata` settings the generators write into the tsconfig are all `@injectable()` needs, so the import is deleted and nothing takes its place. The other half of the bullet, `inversify-react` in a `package.json`, is the workspace check's (`no-inversify-react`), not this rule's.

The reported construct is an `import` declaration whose source is exactly `reflect-metadata`, of any kind: side-effect, default, named or type-only.

**Where it is enabled:** every library layer (`contracts`, `ports`, `core`, `ui`, `features`, `infrastructure`, `utils`) and the application. It reads no path: every file the block lints is checked, specs and `*.testing.*` files included.

**What it leaves alone:** `inversify` imports, `require('reflect-metadata')`, `import('reflect-metadata')`, `export … from` and subpaths such as `reflect-metadata/lite`.

```ts
// apps/web/src/composition-root.ts
import 'reflect-metadata'; // reported: TD-0017
import { Container } from 'inversify';
```

```ts
// apps/web/src/composition-root.ts
import { Container } from 'inversify'; // allowed
```

**Opting out:** set `'@tactical-ddd/no-reflect-metadata': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/no-resolver-port-outside-core`

The port of a remote call is declared in the context's `core`. It reports, with one message:

- [TD-0025](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0025-a-port-and-its-adapter-have-one-placement-table.md), Signals #3: `Resolver<` in a file under `libs/*/ports/**` or `libs/*/contracts/**`. `Resolver<` is the name `Resolver` (or `x.Resolver`) with type arguments, as a type reference, an `implements` or an interface `extends`; each occurrence is reported. The port goes in `libs/<context>/core/src/lib/application/ports/<x>.port.ts`, which `nx g @tactical-ddd/nx:resolver` writes with its resolver (ADR-0020 of this repository).

**Where it is enabled:** the `contracts` and `ports` layers (any platform suffix, `libs/shared/contracts` included), every file, `*.testing.*` files included; specs and ESLint configs are not checked.

**What it leaves alone:** a bare `Resolver` (`import type { Resolver }`), other names such as `HttpResolver<` or `CachedResolver<`, `Resolver` imported under another name, file names (a `*.port.ts` under contracts is TD-0025 #2, review; a `*.resolver.ts` outside core is TD-0025 #1) and which library an import reaches (`@nx/enforce-module-boundaries`).

```ts
// libs/orders/ports/src/lib/sign-in.port.ts
import type { Resolver } from '@tactical-ddd/core';
export type SignInPort = Resolver<SignInInput, SignInOutput>; // reported: TD-0025
```

```ts
// libs/orders/core/src/lib/application/ports/sign-in.port.ts
import type { Resolver, ServiceToken } from '@tactical-ddd/core';
export type SignInPort = Resolver<SignInInput, SignInOutput>; // allowed
export const SignInPort = {
  $: Symbol.for('orders/SignInPort') as ServiceToken<SignInPort>,
};
```

**Opting out:** set `'@tactical-ddd/no-resolver-port-outside-core': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/no-runtime-platform-switch`

A `ui` or `features` library does not choose at run time which module to load for its platform. It reports, with one message:

- [TD-0020](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0020-platform-specific-layers-are-separate-libraries.md), Signals #9: `Platform.OS`, `typeof window` or `typeof process` in the test of an `if`, of a conditional expression or of a `switch` (its discriminant or a case test), when a branch of that statement holds an `import()` or a `require()` call. Each such load is reported once, on the call, anywhere inside the branch. Put each variant in its own `ui-<platform>` or `features-<platform>` library and let the application on that platform load it.

**Where it is enabled:** the `ui` and `features` layers (any platform suffix), files under `<root>/src/`, specs included.

**What it leaves alone:** a probe whose branch loads nothing (`if (typeof window === 'undefined') return;`), a load outside a probed statement or in its test, `Platform.select`, `.native.tsx` files, `Platform['OS']`, `typeof globalThis.window` and `require` reached under another name.

```ts
// libs/orders/features/src/lib/orders.view.ts
if (Platform.OS === 'ios') {
  require('./orders.ios'); // reported: TD-0020
}
```

```ts
// libs/orders/features/src/lib/orders.view.ts
const storage = typeof window !== 'undefined' ? window.localStorage : undefined; // allowed
```

**Opting out:** set `'@tactical-ddd/no-runtime-platform-switch': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/no-testing-import-in-source`

A test double is a `*.testing.ts`, imported only by specs, other `*.testing.ts` files and `type:testing` libraries. It reports, with one message:

- [TD-0023](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0023-a-files-role-is-in-its-name.md), Signals #7: an import declaration (type-only included), an `export … from`, an `export * from`, an `import()`, a `require()` or an `import x = require()` whose string-literal specifier ends in a segment `<name>.testing` or `<name>.testing.<[cm]?[jt]sx?>`, in a file that is neither a spec nor a `*.testing.*` file. Give source code the real implementation, bound in its module; keep the double for the specs.

**Where it is enabled:** every library layer (`contracts`, `ports`, `core`, `ui`, `features`, `infrastructure`, `utils`) and the application, files under `<root>/src/` only; specs (`*.spec.*`, `*.test.*`), `*.testing.*` files and ESLint configs are not checked. A `type:testing` library gets no key in the generated config, so the rule never reads the tag. It decides from the specifier alone — no tsconfig paths, no project graph (TD-0028).

**What it leaves alone:** `testing` anywhere but the last segment's `.testing` suffix (`@acme/testing-utils`, `@acme/orders/testing`, `./testing/helpers`, `./orders.testing-data`, `./orders.testing.json`), `typeof import('…')`, a specifier that is not a string literal, and `require` reached under another name.

```ts
// libs/orders/core/src/lib/application/orders.facade.ts
import { InMemoryOrders } from './in-memory-orders.testing'; // reported: TD-0023
```

```ts
// libs/orders/core/src/lib/application/orders.facade.spec.ts
import { InMemoryOrders } from './in-memory-orders.testing'; // allowed
```

**Opting out:** set `'@tactical-ddd/no-testing-import-in-source': 'off'` in the config block of the library or application concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/no-use-case-in-adapter`

An adapter under `infrastructure/` does not import the use cases of its own library. It reports, with one message:

- [TD-0004](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0004-inward-dependencies-inside-core.md), Signals #5: an `infrastructure/` file that imports (type-only included), re-exports or `import()`s a relative specifier which, resolved against the file's directory, is `<root>/src/lib/application/use-cases` or a path below it — a driving port's implementation filed as an adapter. Move the class to `application/` beside the facade; an adapter holds a wire format, a storage layout, a protocol or an SDK call.

**Where it is enabled:** the `core` layer (`core` and `core-<platform>` libraries), source files under `src/lib/infrastructure/` only; specs, `*.testing.*` files and ESLint configs are not checked. It decides from the specifier alone — no tsconfig paths, no project graph (TD-0028).

**What it leaves alone:** bare specifiers (an own-alias import is `@nx/enforce-module-boundaries`'s job), absolute paths, `require()`, an `import()` whose source is not a string literal, the other folders of `application/` (`ports/`) and files outside `infrastructure/`.

```ts
// libs/orders/core/src/lib/infrastructure/place-order.adapter.ts
import { PlaceOrderUseCase } from '../application/use-cases/place-order.use-case'; // reported: TD-0004
```

```ts
// libs/orders/core/src/lib/infrastructure/payment.adapter.ts
import type { PaymentPort } from '../application/ports/payment.port'; // allowed
```

**Opting out:** set `'@tactical-ddd/no-use-case-in-adapter': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/one-event-bus`

An application has one event bus: the composition root builds it and binds it under the one token of the shared contracts. It reports, with one message per bullet:

- [TD-0022](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0022-one-event-bus-per-composition-root.md), Signals #1: `new DomainEventBus(` (imported from `@tactical-ddd/core`) in a library file that is neither a spec (`*.spec.*`, `*.test.*`) nor a `*.testing.*` file, or a `new DomainEventBus(` in an application file other than its `src/composition-root.ts` that is neither a spec nor a `*.testing.*` file, or a second `new DomainEventBus(` in one application `src/composition-root.ts`.
- [TD-0022](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0022-one-event-bus-per-composition-root.md), Signals #2: `Symbol.for('shared/EventBus')` anywhere but `libs/shared/contracts/src/lib/interfaces/event-bus.interface.ts`, and the lint half of "a second bus token": a variable whose name ends in `EventBus` and whose initialiser is a token (`{ $: … }`, `Symbol(…)`, `Symbol.for(…)`, a `… as ServiceToken<…>` cast included) declared in an application or a domain library (`AppEventBus`, `<Name>EventBus.$`). A second token of another shape is left to review.
- [TD-0022](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0022-one-event-bus-per-composition-root.md), Signals #3: `bind(EventBus.$)` or `x.bind(EventBus.$)` anywhere but the application's `src/composition-root.ts`, `<Alias>.$` included when `<Alias>` was imported under the name `EventBus`.

**The module-spec exception:** a `bind(EventBus.$)` in a `*.module.spec.*` file that is the object of a called `.toConstantValue(…)` is a double and is not reported; TD-0017 prescribes it for a token the module does not bind. A `.to(Fake)` in a module spec, a double in any other spec and any bind in a `*.testing.*` file are reported.

**`type:testing` libraries:** TD-0022 #1 allows a bus in a `type:testing` library, a tag the rule cannot read (TD-0028: a file's AST and path only). The rule has no block there, and a `*.testing.*` file of any library stands in for it.

**Where it is enabled:** every library layer (`contracts`, `ports`, `core`, `ui`, `features`, `infrastructure`, `utils`) and the application. ESLint configs are not checked.

**What it leaves alone:** one `new DomainEventBus(` in the root, a bus built in a spec or a `*.testing.*` file, a `DomainEventBus` imported from elsewhere, type aliases and import aliases named `…EventBus`, a `<Name>EventBus` token in a shared library, a module spec's `toConstantValue` double, and a name reached without an import.

```ts
// libs/orders/core/src/lib/application/place-order.use-case.ts
const bus = new DomainEventBus({ onError }); // reported: TD-0022
```

```ts
// apps/web/src/composition-root.ts
const bus = new DomainEventBus<AppEvent>({ onError }); // allowed
container.bind(EventBus.$).toConstantValue(bus); // allowed
```

**Opting out:** set `'@tactical-ddd/one-event-bus': 'off'` in the config block of the library or application concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/platform-free-layers`

The layers every platform loads — `contracts`, `ports`, `core` and the unsuffixed `libs/shared/infrastructure` — import no platform SDK, driver, HTTP client or `infrastructure-*` library, and a port names no platform or driver type. It reports, with one message per bullet:

- [TD-0020](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0020-platform-specific-layers-are-separate-libraries.md), Signals #5: `react-native`, `react-dom`, `lit`, `vue` or a package whose name, without its scope, contains `-infrastructure-` (`@acme/orders-infrastructure-node`), imported in a file under `src/` of a `contracts` or `ports` library, or `react-dom`, `lit`, `vue` or an `infrastructure-*` package in a file under `src/` of a `core` library. Move it to an `infrastructure-<platform>` library behind a port.
- [TD-0020](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0020-platform-specific-layers-are-separate-libraries.md), Signals #10: in a file under `src/` of a `ports` library or of `libs/shared/contracts`, a type reference to `Buffer` or `File` that the file neither declares nor imports, a type-only `import`/`export … from` of a driver (`import type`, or inline `type` specifiers only), or an `import('<driver>')` type; in `libs/shared/contracts`, any import of a driver, value imports included. Declare a platform-free type in the port; the adapter converts.
- [TD-0004](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0004-inward-dependencies-inside-core.md), Signals #6: `react-native` or a driver imported in any file of a `core` library. Put the adapter in `libs/<context>/infrastructure-<platform>`.
- [TD-0025](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0025-a-port-and-its-adapter-have-one-placement-table.md), Signals #4, its shared infrastructure half: `node:`, `react-native`, `react-dom` or a driver imported in a file of `libs/shared/infrastructure`. Move it to `libs/shared/infrastructure-<platform>`. The bullet's `core` half is reported under TD-0004 #6 or TD-0020 #5, the bullets written for `core`.
- [TD-0026](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0026-the-shared-kernel-scaffolds-a-fetch-http-transport.md), Signals #2: `node:` or an HTTP client (`axios`, `ky`, `got`, `node-fetch`, `undici`, `superagent`, `cross-fetch`, `ofetch`, `@angular/common/http`) imported in `fetch-http-transport.adapter.ts` of `libs/shared/infrastructure`. The transport calls the global `fetch` only. A driver, `react-native` or `react-dom` in that file is reported under TD-0025 #4.

Each import is reported once, with the record its path chooses first and its specifier second. The specifiers read are those of `import` (type-only included), `export … from`, `export * from`, a string-literal `import()`, an `import('…')` type and `import x = require('…')`.

The drivers are a fixed list: `pg`, `pg-promise`, `mysql`, `mysql2`, `mongodb`, `mongoose`, `redis`, `ioredis`, `better-sqlite3`, `sqlite3`, `@prisma/client`, `typeorm`, `knex`, `sequelize`, `drizzle-orm`, `@aws-sdk/client-s3`, `@google-cloud/storage` and `@azure/storage-blob`, each with its subpaths. A new driver is a change of the rule, not an option.

**Where it is enabled:** the `contracts`, `ports`, `core` and `infrastructure` layers. In `infrastructure` the rule checks only `libs/shared/infrastructure`, the shared library without a platform suffix. Specs and `*.testing.*` files are checked, since no bullet exempts them. ESLint configs are not checked.

**What it leaves alone:** `node:` in `core`, `contracts` and `ports`, which the generated `no-restricted-imports` `node:*` block already reports (TD-0021); every `infrastructure-<platform>` library and every other suffixed library; a value import of a driver in `ports` (`@tactical-ddd/ports-types-only`'s); an HTTP client, `lit` or `vue` in a shared infrastructure file other than the fetch transport; `Buffer` and `File` in the contracts of a context; a `Buffer` or `File` the file declares or imports itself; relative paths; and packages such as `@acme/shared-infrastructure`. An entity or value object that imports a driver under `core/src/lib/domain/` may also be reported by `@tactical-ddd/domain-imports-kernel-only` (TD-0004 #2): that is another bullet, and each report still names one record.

```ts
// libs/orders/core/src/lib/infrastructure/orders.repository.ts
import { Pool } from 'pg'; // reported: TD-0004
// libs/orders/ports/src/lib/draft-storage.port.ts
export type DraftStoragePort = Readonly<{ save(data: Buffer): Promise<void> }>; // reported: TD-0020
```

```ts
// libs/orders/infrastructure-node/src/lib/pg-orders.adapter.ts
import { Pool } from 'pg'; // allowed
// libs/orders/ports/src/lib/draft-storage.port.ts
export type DraftStoragePort = Readonly<{
  save(data: Uint8Array): Promise<void>;
}>; // allowed
```

**Opting out:** set `'@tactical-ddd/platform-free-layers': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/ports-types-only`

A `ports` library holds port types and their `$` tokens only. It reports, with one message per bullet:

- [TD-0024](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0024-a-contexts-ports-live-in-its-ports-library.md), Signals #6: `class`, `function`, `@injectable` or an import without `type` from a package. `class` and `function` are the keywords: a class declaration or expression, a function declaration, a `function` expression, a `declare function`. `@injectable` sits on a class, so it is reported once, through that class (`an @injectable class`). A package is any bare specifier; an `import`, `export … from` or `export * from` of one that is not type-only is reported, and the message names the source.
- [TD-0017](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0017-inversify-is-the-container.md), Signals #6, its ports clause: any import from `inversify`, value or type-only. A value import of `inversify` also fits TD-0024 #6, but TD-0017 #6 is the bullet that names `inversify`, so it is reported there only and one import never gets both messages. The contracts clause is `@tactical-ddd/contracts-types-only`'s.

**Where it is enabled:** the `ports` layer, every source file under `src/`, specs and `*.testing.*` files included (TD-0024 #6 names no exemption, and the library has no `*.spec.ts`); the ESLint config is not checked.

**What it leaves alone:** `type` and `interface` declarations, the `$` token object (`{ $: Symbol.for(…) as ServiceToken<…> }`), arrow functions and method signatures, type-only imports and re-exports (`import type`, `export type`, or inline `type` specifiers only), relative imports such as the barrel's `export * from './lib/x.port'`, `import()` expressions, `import x = require()`, `@inversifyjs/*` packages, file names (TD-0024 #3 is review) and which library an import reaches: a cross-context `-ports` import is `@nx/enforce-module-boundaries`'s (TD-0024 #1, #2).

```ts
// libs/orders/ports/src/lib/draft-storage.port.ts
import { injectable } from 'inversify'; // reported: TD-0017
import { ServiceToken } from '@tactical-ddd/core'; // reported: TD-0024
@injectable()
export class DraftStorage {} // reported: TD-0024
```

```ts
// libs/orders/ports/src/lib/draft-storage.port.ts
import type { ServiceToken } from '@tactical-ddd/core'; // allowed
export type DraftStoragePort = Readonly<{
  save(draft: string): Promise<void>;
}>;
export const DraftStoragePort = {
  $: Symbol.for('orders/DraftStoragePort') as ServiceToken<DraftStoragePort>, // allowed
};
```

**Opting out:** set `'@tactical-ddd/ports-types-only': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/token-key-names-its-owner`

A token key starts with the prefix of the library that owns it. It reports, with one message:

- [TD-0017](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0017-inversify-is-the-container.md), Signals #14: a `Symbol.for('<Name>')` token key without its owner prefix (`<context>/` or `shared/`). The key is the first argument of `Symbol.for(…)` when it is a string literal or a template literal without `${}`; it is reported, on the argument, when it has no `<segment>/` prefix. The message suggests the prefix the path names: `shared/` in `libs/shared/*`, `<context>/` in `libs/<context>/*` (nested context directories included). The generators write the prefixed key; the migration `context-scoped-tokens` prefixes the keys of a workspace created before 0.6.0.

**Where it is enabled:** the layers that declare tokens, `contracts`, `ports`, `core` and `infrastructure` (any platform suffix, `libs/shared/*` included), in a library under a context or `shared` directory. Specs, `*.testing.*` files and ESLint configs are not checked.

**What it leaves alone:** non-literal keys (`Symbol.for(key)`, ``Symbol.for(`${owner}/X`)``), a key that already has a prefix even when it names another owner (TD-0017 defines the owner by the `domain:` tag, which a rule cannot read, and a file may use another owner's key), the cast (TD-0017 #9, `@tactical-ddd/token-typed-as-service-token`), libraries directly under `libs/`, the other layers and the application.

```ts
// libs/orders/ports/src/lib/clock.port.ts
export const ClockPort = {
  $: Symbol.for('ClockPort') as ServiceToken<ClockPort>, // reported: TD-0017
};
```

```ts
// libs/orders/ports/src/lib/clock.port.ts
export const ClockPort = {
  $: Symbol.for('orders/ClockPort') as ServiceToken<ClockPort>, // allowed
};
```

**Opting out:** set `'@tactical-ddd/token-key-names-its-owner': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/token-typed-as-service-token`

A DI token is cast `as ServiceToken<X>`. It reports, with one message:

- [TD-0017](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0017-inversify-is-the-container.md), Signals #9: a `Symbol.for(` token without `as ServiceToken<`. Every `Symbol.for(…)` call that is not directly cast `as ServiceToken<…>` is reported on the call: a bare call, `as ServiceIdentifier<X>`, `satisfies ServiceToken<X>`, `<ServiceToken<X>>Symbol.for(…)` and `as unknown as ServiceToken<X>` alike, whatever the key. The cast uses `import type { ServiceToken } from '@tactical-ddd/core'`, as `nx g @tactical-ddd/nx:domain` and `nx g @tactical-ddd/nx:port` write it; the migration `kernel-service-token` moves a workspace created before 0.6.0.

**Where it is enabled:** the layers that declare tokens, `contracts`, `ports`, `core` and `infrastructure` (any platform suffix, `libs/shared/*` included). Specs, `*.testing.*` files and ESLint configs are not checked.

**What it leaves alone:** the key and its owner prefix (TD-0017 #14, `@tactical-ddd/token-key-names-its-owner`), `Symbol(…)`, `Symbol.iterator` and `Symbol['for'](…)`, the `ServiceToken` import, the other layers (`ui`, `features`, `utils`) and the application.

```ts
// libs/orders/contracts/src/lib/orders.facade.ts
export const OrdersFacade = {
  $: Symbol.for('orders/OrdersFacade'), // reported: TD-0017
};
```

```ts
// libs/orders/contracts/src/lib/orders.facade.ts
import type { ServiceToken } from '@tactical-ddd/core';
export const OrdersFacade = {
  $: Symbol.for('orders/OrdersFacade') as ServiceToken<OrdersFacade>, // allowed
};
```

**Opting out:** set `'@tactical-ddd/token-typed-as-service-token': 'off'` in the config block of the library concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).

### `@tactical-ddd/transport-bound-by-root`

The HTTP transport and its config are bound by the application's composition root only. It reports, with one message:

- [TD-0026](https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0026-the-shared-kernel-scaffolds-a-fetch-http-transport.md), Signals #4: `bind(FetchHttpTransportConfigPort.$)` or `bind(HttpTransport.$)` outside an application's `src/composition-root.ts`. The root binds `HttpTransport.$` to `FetchHttpTransport` and `FetchHttpTransportConfigPort.$` to its config.

The reported construct is a call of `bind(…)` or `x.bind(…)` whose first argument is `HttpTransport.$` or `FetchHttpTransportConfigPort.$`, or `<Alias>.$` where `<Alias>` was imported under one of those names.

**The spec exception:** a call in a spec (`*.spec.*`, `*.test.*`) that is the object of a called `.toConstantValue(…)` is a double and is not reported. The bullet excepts a double in a spec, after TD-0017 Consequences ("a spec that needs the container builds a fresh one and binds constants"); the scaffolded `fetch-http-transport.adapter.spec.ts` binds `FetchHttpTransportConfigPort.$` that way. A `.to(Fake)` in a spec and any bind in a `*.testing.*` file are reported.

**Token split:** `@tactical-ddd/config-port-bound-by-root` leaves `FetchHttpTransportConfigPort` to this rule, so one node is reported once.

**Where it is enabled:** every library layer (`contracts`, `ports`, `core`, `ui`, `features`, `infrastructure`, `utils`) and the application. The application's `src/composition-root.ts` and ESLint configs are not checked.

**What it leaves alone:** every other token, a spec's `toConstantValue` double, and a token reached under another local name without an import.

```ts
// libs/shared/infrastructure/src/lib/shared-infrastructure.module.ts
options.bind(HttpTransport.$).to(FetchHttpTransport); // reported: TD-0026
```

```ts
// apps/web/src/composition-root.ts
container.bind(HttpTransport.$).to(FetchHttpTransport).inSingletonScope(); // allowed
```

**Opting out:** set `'@tactical-ddd/transport-bound-by-root': 'off'` in the config block of the library or application concerned and record why in the workspace's `docs/adr/`. Never use an inline `eslint-disable` (TD-0028).
