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
