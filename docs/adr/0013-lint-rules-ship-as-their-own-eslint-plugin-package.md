# ADR-0013 — The lint rules ship as their own dev-time package, @tactical-ddd/eslint-plugin

- **Status:** accepted
- **Date:** 2026-12-22
- **Scope:** the package that carries this repository's ESLint rules — `packages/eslint-plugin/**` (its manifest, its dependencies, its default export), how `packages/nx` declares it in a workspace (`packages/nx/src/utils/eslint-plugin-runtime.ts`), and which packages may import it. Which signals of the TD records become rules, and what each rule reports, is the lint-rules record (TD-0028) and is not stated here. A repository record: it describes how this repository packages what it ships and is not shipped to scaffolded workspaces

## Context

Lint in a scaffolded workspace decides import boundaries only: the
`@nx/enforce-module-boundaries` rows and the `no-restricted-imports` blocks the
generators write ([ADR-0012](./0012-generators-edit-the-boundary-rule-through-the-eslint-ast.md)).
Several signals of the TD records are syntax, not imports — a class in a
`contracts` library, a facade member that is not a read or a command — and
only a rule of our own can report them. Those rules need a package.

`packages/*` holds one dev-time package, `nx` (generators, migrations, the
records), and four run-time ones, `core`, `react`, `vue` and `lit`
([TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md),
`CLAUDE.md` §1). `nx.json` → `release.projects` covers `packages/*` under one
version, without groups. The generators declare a sibling package in a
workspace through a `*-runtime.ts` helper: the range the workspace already
declares, else a caret over `@tactical-ddd/nx`'s own version, added only when
absent (`core-runtime.ts`,
[ADR-0011](./0011-generated-libraries-get-decorator-settings-and-the-container-jest-transform.md)).

## Decision

**The rules live in `packages/eslint-plugin`, published as
`@tactical-ddd/eslint-plugin`, a dev-time package.** It runs inside ESLint in a
workspace's toolchain and never in an application; it belongs to the
dev-time side of TD-0007 with `@tactical-ddd/nx`.

**It is released with the one version of `packages/*`.** No release group, no
version line of its own: `release.projects` already includes it, and its
version always equals `@tactical-ddd/nx`'s.

**Its dependencies are `eslint` as a peer and `@typescript-eslint/utils` as the
only `dependencies` entry.** It imports no `@nx/*` package, no
`@tactical-ddd/*` package and not `typescript`; [ADR-0004](./0004-nx-range-is-widened-only-on-a-green-e2e-run.md)'s
Nx range therefore does not constrain it.

**The default export is `{ meta, rules }` under the namespace `@tactical-ddd`.**
`meta` carries `name` and `version`; there is no `configs` and no
`processors` key. A config registers it as

```js
import tacticalDdd from '@tactical-ddd/eslint-plugin';

export default [{ plugins: { '@tactical-ddd': tacticalDdd } }];
```

and every rule id is `@tactical-ddd/<rule>`.

**The rules are syntax-only.** No rule asks for type information, so a
workspace needs no `parserOptions.project` to run them.

**The generators declare it in the workspace's root `devDependencies`.** The
generators and the 0.6.0 migration add it through
`packages/nx/src/utils/eslint-plugin-runtime.ts`, which follows `core-runtime.ts`:
the declared range first, else a caret over `@tactical-ddd/nx`'s own version,
and only when the workspace does not declare it yet. They register the plugin
and its rules through the `@nx/eslint` AST helpers, append-only, as ADR-0012
prescribes.

**Only ESLint config files import it, and `@tactical-ddd/nx` imports its rule
table.** No run-time package of this repository and no library or application
a generator writes imports `@tactical-ddd/eslint-plugin`. `@tactical-ddd/nx`
lists it under `dependencies` and imports `@tactical-ddd/eslint-plugin/rule-table`,
the one entry point besides `"."`, which loads no ESLint
([ADR-0025](./0025-the-rule-table-lives-in-the-eslint-plugin-and-nx-imports-it.md)).

## Rejected alternatives

- **A subpath of `@tactical-ddd/nx` (`@tactical-ddd/nx/eslint-plugin`).** A
  workspace that only wants the rules would install `@nx/devkit` and the whole
  generator package with them, and the rules would be unusable without the
  generators.
- **Local rules written into each workspace (`tools/eslint-rules`).** Every
  workspace would hold a copy no release can correct, against TD-0007's rule
  that a wrong artifact is fixed in the generator.
- **A version line of its own.** The `*-runtime.ts` helpers declare a sibling
  as a caret over `@tactical-ddd/nx`'s own version; a second line breaks that.
- **Shipping `configs` presets.** Which rule applies to which library is the
  per-library block the generators write; a preset would be a second list
  that drifts from it.

## Consequences for code

- `packages/eslint-plugin/package.json` has `name`
  `@tactical-ddd/eslint-plugin`, `eslint` under `peerDependencies`,
  `@typescript-eslint/utils` as its only `dependencies` key, and the version of
  `packages/nx/package.json`.
- `packages/eslint-plugin/src/**` imports only `@typescript-eslint/utils`,
  `eslint` types and its own files.
- Every rule lives under `packages/eslint-plugin/src/rules/**`; none lives in
  `packages/nx`.
- The default export of `packages/eslint-plugin/src/index.ts` is
  `{ meta, rules }`, with `meta.name` and `meta.version`.
- A generator or migration declares the plugin only through
  `eslint-plugin-runtime.ts`, only in the workspace's root `devDependencies`,
  and never bumps a range the workspace already declares.
- `CLAUDE.md` §1 lists `packages/eslint-plugin` with `packages/nx` as a
  dev-time package (added with the package).
- The e2e local registry publishes the plugin together with the other
  packages of `packages/*`.

## Signals you are violating it

- `@nx/devkit`, `nx`, `@nx/` or `@tactical-ddd/` in
  `packages/eslint-plugin/package.json`, or an import of them in
  `packages/eslint-plugin/src/**`.
- A `dependencies` key other than `@typescript-eslint/utils` in
  `packages/eslint-plugin/package.json`, or `eslint` outside its
  `peerDependencies`.
- A rule (`RuleCreator`, `create(context)`) under `packages/nx/src/**`, or an
  `./eslint-plugin` entry in the `exports` of `packages/nx/package.json`.
- `@tactical-ddd/eslint-plugin` imported from or listed in
  `packages/{core,react,vue,lit}/**`, imported in `packages/nx/src/**` other
  than as `@tactical-ddd/eslint-plugin/rule-table` in `utils/lint-rules.ts`, or in a template under
  `packages/nx/src/generators/*/files/**` other than an ESLint config.
- A generator or migration that writes `@tactical-ddd/eslint-plugin` into
  `dependencies`, or with a literal version instead of the range
  `eslint-plugin-runtime.ts` returns.
- A `configs` or `processors` key on the plugin's default export, or a rule id
  outside the `@tactical-ddd/` namespace.
- A `release.groups` entry or a `version` in `packages/eslint-plugin` that
  differs from `packages/nx`.

## Related

- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — the dev-time side the plugin belongs to, and fixing an artifact in the generator
- [ADR-0011](./0011-generated-libraries-get-decorator-settings-and-the-container-jest-transform.md) — the `*-runtime.ts` helpers `eslint-plugin-runtime.ts` follows
- [ADR-0012](./0012-generators-edit-the-boundary-rule-through-the-eslint-ast.md) — how a generator registers the plugin in a config, append-only
- [ADR-0004](./0004-nx-range-is-widened-only-on-a-green-e2e-run.md) — the Nx range the plugin is outside of
- [ADR-0002](./0002-lit-bindings-are-reactive-controllers.md) — the run-time peer exception (`@lit/context`) the plugin's `eslint` peer does not widen
- [ADR-0025](./0025-the-rule-table-lives-in-the-eslint-plugin-and-nx-imports-it.md) — the `./rule-table` entry point `@tactical-ddd/nx` imports
