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

The `@tactical-ddd/nx` generators will write the `@tactical-ddd/*` rule keys into the config block of each library they create, for that library's layer; the plugin ships no shared config.

## Rules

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
