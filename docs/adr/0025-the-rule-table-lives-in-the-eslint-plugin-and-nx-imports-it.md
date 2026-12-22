# ADR-0025 — The rule-to-layer table lives in the eslint plugin, and the nx package imports it

- **Status:** accepted
- **Date:** 2026-12-22
- **Scope:** where the data the two dev-time packages share is kept and how the copies stay in step — the rule table (`RULE_LAYERS`, `RULE_TABLE` in `packages/eslint-plugin/src/rule-table.ts`), the `./rule-table` entry point through which `packages/nx` imports it, and `packages/nx/src/utils/lint-rules.ts`, which derives from it the `@tactical-ddd/*` keys of each layer for the generators and the migration; the record slugs (`RECORD_SLUGS` in `packages/eslint-plugin/src/utils/create-rule.ts`) copied from the file names of `packages/nx/adr`; the spec that compares that copy with its source and the `test` input that makes it run. Which rules exist and which layer a key belongs to is [TD-0028](../../packages/nx/adr/TD-0028-a-signal-one-file-decides-is-a-lint-rule.md); what the plugin may import and export is [ADR-0013](./0013-lint-rules-ship-as-their-own-eslint-plugin-package.md). A repository record: it describes how this repository builds two packages it ships and is not shipped to scaffolded workspaces

## Context

TD-0028 puts the `@tactical-ddd/*` keys of a library's layer into that
library's own `eslint.config.*` block, written by a generator or a migration
that adds a missing key and nothing else. The generators live in
`@tactical-ddd/nx`; the rules live in `@tactical-ddd/eslint-plugin`
(ADR-0013). Something in `packages/nx` therefore has to know, for each layer,
which rule keys go into its block.

Milestone A4.1 (task t3) wrote that knowledge where the rules are:
`packages/eslint-plugin/src/rule-table.ts` exports `RULE_LAYERS` (the layers
of `utils/file-path.ts` plus `'application'`) and `RULE_TABLE`, one row per
rule with the records and Signals bullets it cites and the layers it is
enabled in. `rule-table.spec.ts` checks the table against the plugin's `rules`
both ways. The file's comment proposed that A4.7 copy the literal into
`packages/nx/src/utils/lint-rules.ts` and compare the copy with it as text;
no record said so, and the architecture review of A4.1/t3 reported it as a
`DECISION`. The owner rejected the copy: a second text of the table is a
second list, which is what ADR-0013 rejects `configs` for.

The same task wrote the opposite direction: `RECORD_SLUGS` in
`create-rule.ts` is a hand-kept list of the `TD-NNNN-<slug>.md` file names of
`packages/nx/adr`, from which `recordUrl` builds a rule's `meta.docs.url`.
`packages/eslint-plugin/test/rule-harness.spec.ts` reads the directory and
compares it with the list both ways.

What constrains the choice:

- ADR-0013: `packages/eslint-plugin/src/**` imports no `@tactical-ddd/*`
  package, and the plugin's default export is `{ meta, rules }`, with no
  `configs`, because a preset "would be a second list that drifts" from the
  blocks the generators write.
- `packages/nx/package.json` lists `@nx/devkit`, `@nx/eslint`, `@nx/js` and
  `@swc/helpers` as `dependencies` and nothing of `@tactical-ddd/*`; a `.ts`
  file of `packages/nx` that imports a package gives `@tactical-ddd/nx` a
  dependency in the Nx graph, which `nx sync` turns into a project reference
  (td-conventions, "Boundaries").
- `nx affected` follows a project's `test` inputs: the plugin's `test` target
  lists `{workspaceRoot}/packages/nx/adr/TD-*.md`, and
  `nx show projects --affected --files=packages/nx/adr/TD-0001-contracts-contain-types-only.md`
  lists `@tactical-ddd/eslint-plugin`. With no such input,
  `--files=packages/eslint-plugin/src/rule-table.ts` lists the plugin alone.

- `packages/nx/package.json` already lists `@nx/eslint` under
  `dependencies`, and `@nx/eslint` peers on `eslint`
  (`^8.0.0 || ^9.0.0 || ^10.0.0` in Nx 23): every workspace that installs
  `@tactical-ddd/nx` already resolves an `eslint` peer, so the plugin's own
  `eslint` peer ([ADR-0024](./0024-eslint-plugin-peers-on-the-eslint-majors-the-supported-nx-range-installs.md))
  asks nothing new of it.
- `packages/nx` is CommonJS; the plugin is an ES module (`"type": "module"`).

## Decision

**The rule table is owned by the plugin, and there is one text of it.**
`RULE_LAYERS` and `RULE_TABLE` in `packages/eslint-plugin/src/rule-table.ts`
are the only place a rule's records and layers are written: a rule, its row
and its layers change together in the plugin, where `rule-table.spec.ts` ties
every row to a rule of `rules`. No other file of this repository holds a copy
of either literal.

**The plugin exposes the table through one more entry point, `./rule-table`.**
`exports` of `packages/eslint-plugin/package.json` gets
`"./rule-table"` beside `"."`, pointing at the built `rule-table.js` and its
`.d.ts`. The module is plain data plus the types of its rows: it imports
nothing — not `@typescript-eslint/utils`, not `eslint`, not a rule — so
loading it never loads ESLint. The default export of `"."` stays
`{ meta, rules }` (ADR-0013); `./rule-table` is not a preset either, as it
holds no rule options and no config block.

**`@tactical-ddd/nx` depends on `@tactical-ddd/eslint-plugin` and imports the
table.** `packages/nx/package.json` lists the plugin under `dependencies` at
the one version of `packages/*` (`nx release` moves it with the rest).
`packages/nx/src/utils/lint-rules.ts` imports `RULE_LAYERS` and `RULE_TABLE`
from `@tactical-ddd/eslint-plugin/rule-table` and only derives from them what
the generators need, for example:

```ts
export function ruleKeysFor(layer: LintLayer): readonly string[]; // '@tactical-ddd/<rule>' keys, sorted
```

Every generator and migration that writes a `@tactical-ddd/*` key takes it
from `lint-rules.ts`. The import must load from the CommonJS generators on
every Node version the supported Nx range runs on (a `require` condition in
`./rule-table`, or a dynamic `import()` the build keeps); the e2e suite
proves it on the published packages. Inside this repository the import
resolves to the plugin's sources the way the other workspace packages do
(the `@tactical-ddd/source` condition), so `packages/nx`'s tests need no
prior build of the plugin, and the import gives `@tactical-ddd/nx` a graph
dependency on the plugin that `nx sync` records as a project reference.

**The workspace still declares the plugin itself.** A workspace's
`eslint.config.*` imports `@tactical-ddd/eslint-plugin`, so the generators
keep declaring it in the root `devDependencies` through
`eslint-plugin-runtime.ts` (ADR-0013); the transitive copy under
`@tactical-ddd/nx` is not something a config may rely on.

**The record slugs are the one checked copy, in the other direction.** The
plugin imports no `@tactical-ddd/*` package (ADR-0013), and `packages/nx`
now depends on the plugin, so the plugin cannot read the record file names
from `packages/nx`. The file names of `packages/nx/adr` are the source;
`RECORD_SLUGS` in `create-rule.ts` is the plugin's copy;
`packages/eslint-plugin/test/rule-harness.spec.ts` compares them both ways,
and the plugin's `test` inputs keep `{workspaceRoot}/packages/nx/adr/TD-*.md`.
A record added in `packages/nx/adr` gets its `RECORD_SLUGS` entry in the same
change.

**No other data is shared between the two packages without a record.** A fact
both need is owned by the plugin and imported by `packages/nx` through an
entry point that loads no ESLint, or it needs a record of its own.

## Rejected alternatives

- **A text copy of the table in `packages/nx/src/utils/lint-rules.ts`,
  compared with the source by a spec.** It keeps `packages/nx` free of the
  plugin, but it is a second list of which rule goes into which layer — the
  drift ADR-0013 rejects `configs` for — and every rule change becomes two
  edits that only a spec keeps in step.
- **The table lives in `packages/nx` and the plugin imports it.** ADR-0013
  forbids `@tactical-ddd/*` imports in the plugin: the rules would bring the
  whole generator package and `@nx/devkit` into a workspace that wants only
  the rules, and the layers of a rule would be written away from the rule.
- **A build step that generates `lint-rules.ts` from `rule-table.ts`.** The
  generated file would not be in review, and the build would gain a code
  generator that a plain import makes unnecessary.
- **The generators read the table from the workspace's installed plugin at
  run time.** The result would depend on what the workspace installed and at
  which version, and a generator that declares the plugin would run before it
  is installed; the dependency of `@tactical-ddd/nx` pins the table to the
  generator's own version.
- **Exporting the table from the plugin's main entry.** Loading the table
  would load every rule and `@typescript-eslint/utils`, and the default export
  would stop being `{ meta, rules }`.
- **`configs` presets per layer in the plugin.** ADR-0013 rejects them: a
  second list beside the blocks the generators write.
- **Hand-written key lists per generator.** Each generator would hold its own
  list, and a rule added in the plugin would reach no workspace until someone
  remembered every list; TD-0007 fixes such an artifact in the generator, once.

## Consequences for code

- A rule's row in `RULE_TABLE` is added, changed or removed in
  `packages/eslint-plugin/src/rule-table.ts` only.
- `packages/eslint-plugin/src/rule-table.ts` imports nothing at run time;
  `exports` of `packages/eslint-plugin/package.json` has `"."`,
  `"./rule-table"` and `"./package.json"`, nothing else.
- `packages/nx/package.json` lists `@tactical-ddd/eslint-plugin` under
  `dependencies` at the version of `packages/*`; `packages/nx/src/**` imports
  from it only `@tactical-ddd/eslint-plugin/rule-table`, and only in
  `utils/lint-rules.ts`.
- A generator, migration or template under `packages/nx/src/**` writes a
  `@tactical-ddd/*` key only through `lint-rules.ts`.
- The generators declare the plugin in a workspace's root `devDependencies`
  through `eslint-plugin-runtime.ts`, as before.
- A new `packages/nx/adr/TD-NNNN-*.md` comes with its `RECORD_SLUGS` entry in
  `packages/eslint-plugin/src/utils/create-rule.ts`; the plugin's `test`
  target lists `{workspaceRoot}/packages/nx/adr/TD-*.md` in its inputs.

## Signals you are violating it

- A `RULE_TABLE`, `RULE_LAYERS` or per-layer list of `@tactical-ddd/<rule>`
  keys written as a literal anywhere outside
  `packages/eslint-plugin/src/rule-table.ts`.
- `from '@tactical-ddd/eslint-plugin'` (the main entry) or a relative path
  into `packages/eslint-plugin/` in a file under `packages/nx/src/**`, or an
  import of `@tactical-ddd/eslint-plugin/rule-table` outside
  `packages/nx/src/utils/lint-rules.ts`.
- An `import` of `@typescript-eslint/utils`, `eslint` or a rule file in
  `packages/eslint-plugin/src/rule-table.ts`, or `RULE_TABLE` / `RULE_LAYERS`
  in `packages/eslint-plugin/src/index.ts`.
- `@tactical-ddd/eslint-plugin` missing from `dependencies` of
  `packages/nx/package.json` while `lint-rules.ts` imports it, or listed there
  at a version other than `packages/*`'s.
- A `'@tactical-ddd/<rule>'` string literal in a generator, migration or
  `files/**` template of `packages/nx/src` outside `lint-rules.ts` and
  `*.spec.ts`.
- A new `TD-NNNN-*.md` under `packages/nx/adr` with no `'TD-NNNN'` entry added
  to `RECORD_SLUGS`, `it.skip` in `test/rule-harness.spec.ts`, or
  `{workspaceRoot}/packages/nx/adr/TD-*.md` missing from the plugin's `test`
  inputs.

## Related

- [ADR-0013](./0013-lint-rules-ship-as-their-own-eslint-plugin-package.md) — the plugin package, its imports and its `{ meta, rules }` export; `./rule-table` is its one other entry point
- [ADR-0012](./0012-generators-edit-the-boundary-rule-through-the-eslint-ast.md) — how a generator writes the keys `lint-rules.ts` gives it, append-only
- [ADR-0024](./0024-eslint-plugin-peers-on-the-eslint-majors-the-supported-nx-range-installs.md) — the plugin's `eslint` peer, which `@nx/eslint` already brings into every workspace that installs `@tactical-ddd/nx`
- [TD-0028](../../packages/nx/adr/TD-0028-a-signal-one-file-decides-is-a-lint-rule.md) — which keys go into which layer's block, the fact the table records
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — the dev-time side both packages belong to, and fixing an artifact in the generator once
