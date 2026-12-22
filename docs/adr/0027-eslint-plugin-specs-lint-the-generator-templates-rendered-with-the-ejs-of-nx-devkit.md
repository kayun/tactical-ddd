# ADR-0027 — The eslint-plugin specs lint the generator templates rendered with the ejs version @nx/devkit uses

- **Status:** accepted
- **Date:** 2026-12-22
- **Scope:** how `@tactical-ddd/eslint-plugin` proves that the code the generators write passes its rules — the test helper `packages/eslint-plugin/test/render-template.ts`, its spec `render-template.spec.ts` and every rule spec that takes a `valid` case from it; the `ejs` and `@types/ejs` entries of the root `devDependencies`; the template globs and the `ejs` external dependency in the `test` inputs of `packages/eslint-plugin/project.json`; the sample outputs the `packages/nx` generator specs assert for the same templates. Which rules exist and what they report is [TD-0028](../../packages/nx/adr/TD-0028-a-signal-one-file-decides-is-a-lint-rule.md); what the plugin may import and ship is [ADR-0013](./0013-lint-rules-ship-as-their-own-eslint-plugin-package.md). A repository record: it describes how this repository tests a package it ships and is not shipped to scaffolded workspaces

## Context

Milestone A4.2 requires that the generated `contracts`, `ports` and
`shared/contracts` code, "rendered with `ejs` in the spec", are valid cases of
the rules it adds (tasks t2–t7). A rule that reports a file the generators
themselves write would fail every scaffolded workspace on its first lint, and
TD-0028 makes every such rule an error in the layer's `eslint.config.*` block.

The generators write those files with `generateFiles` of `@nx/devkit`, which
renders each file of a `files/**` directory with `ejs`, drops a trailing
`.template` and replaces every `__<key>__` in the path. The installed
`@nx/devkit` (23.1.1) and `nx` both list `"ejs": "5.0.1"` as an exact
dependency, and the lock resolves one hoisted `node_modules/ejs` at that
version.

What constrains how the plugin's specs reach that code:

- [ADR-0013](./0013-lint-rules-ship-as-their-own-eslint-plugin-package.md):
  `packages/eslint-plugin/src/**` imports no `@nx/*` and no `@tactical-ddd/*`
  package, and the plugin's `dependencies` is `@typescript-eslint/utils`
  alone. The `@nx/dependency-checks` block of the plugin ignores
  `{projectRoot}/test/**`, whose imports come from the root `devDependencies`.
- [ADR-0025](./0025-the-rule-table-lives-in-the-eslint-plugin-and-nx-imports-it.md):
  `@tactical-ddd/nx` depends on the plugin, so the plugin cannot depend on
  `@tactical-ddd/nx` without a cycle. The plugin already reads one thing of
  `packages/nx` from disk: `test/rule-harness.spec.ts` compares
  `RECORD_SLUGS` with the file names of `packages/nx/adr`, and the `test`
  inputs list `{workspaceRoot}/packages/nx/adr/TD-*.md`.
- A file read from disk is no edge in the project graph. With the template
  globs in the plugin's `test` inputs,
  `nx show projects --affected --files=packages/nx/src/generators/port/files/port/__fileName__.port.ts.template`
  lists `@tactical-ddd/eslint-plugin` beside `@tactical-ddd/nx`, as the
  `packages/nx/adr` input already does for a record.
- The substitutions a generator passes to `generateFiles` are computed in
  `domain.ts`, `shared-kernel.ts` and `port.ts` (`names()`, `portNames`,
  `tokenOwner`), which the plugin may not import. The architecture review of
  A4.2/t1 reported the hand-kept copy of them as a drift risk (MINOR) and the
  whole arrangement as a `DECISION`.

## Decision

**The plugin's specs take generated code from the generator templates
themselves.** `packages/eslint-plugin/test/render-template.ts` is the one
renderer: it reads a template under `packages/nx/src/generators/<g>/files/**`
from disk (relative to `__dirname`, as `TEMPLATES_ROOT`), renders it with
`ejs.render`, applies the path rules of `generateFiles` (trailing `.template`
dropped, `__<key>__` replaced) and returns `{ code, filename }`, `filename`
being the workspace path the generator writes (`libs/orders/contracts/src/…`).
A rule spec passes `code` and `filename` to `RuleTester` as a `valid` case;
it never writes a hand-made copy of a template's output as "what the
generator produces". The template groups are listed once, in
`TEMPLATE_DIRECTORIES` (`domain-contracts`, `shared-contracts`, `port`,
`config-port` today); a group is added there when a rule must accept the files
of another template directory.

**`ejs` is the version `@nx/devkit` renders with.** The root
`devDependencies` pin `ejs` exactly to the version the installed `@nx/devkit`
lists in its `dependencies` (`5.0.1`), and `@types/ejs` exactly as well. A
bump of `@nx/*` that moves devkit's `ejs` moves the root pin in the same diff,
so the lock keeps one `ejs`. Neither package goes into
`packages/eslint-plugin/package.json`: the renderer is test-only and is not in
the lib build.

**The plugin's tests depend on the template tree through their inputs.** The
`test` target of `packages/eslint-plugin/project.json` lists, for every
directory in `TEMPLATE_DIRECTORIES`,
`{workspaceRoot}/packages/nx/src/generators/<g>/files/<dir>/**/*`, and `ejs` in
its `externalDependencies`, so a template edit or an `ejs` bump re-runs the
plugin's specs and marks the plugin affected. No `implicitDependencies` entry
is added: after ADR-0025 it would be a cycle.

**The substitutions are copied from the generators and pinned on both
sides.** `targetOf` in `render-template.ts` holds, per group, the target
directory and the substitutions of the generator's `generateFiles` call,
computed for one sample: context `orders`, port `payment-gateway`, config port
`payment`. `render-template.spec.ts` asserts the rendered paths, the names and
the `Symbol.for('orders/…')` tokens of that sample, and the exact list of
TypeScript templates in each directory. The generator specs in `packages/nx`
(`domain.spec.ts`, `shared-kernel.spec.ts`, `port.spec.ts`) assert the same
sample paths and tokens on the `Tree`, so a generator change to a value's
form, a target directory or a file name fails a spec on the side that changed
and is carried to the other side in the same diff.

## Rejected alternatives

- **Run the generators in the plugin's specs on `createTreeWithEmptyWorkspace()`.**
  The plugin would import `@nx/devkit` and `@tactical-ddd/nx`, which ADR-0013
  forbids, and `@tactical-ddd/nx` already depends on the plugin (ADR-0025).
- **Lint the rendered templates from a spec in `packages/nx`.** The rules'
  valid cases would live away from the rules, and `packages/nx` would import
  the plugin's main entry, which ADR-0025 allows only for `./rule-table` in
  `lint-rules.ts`.
- **Hand-written valid cases that imitate the templates.** They drift silently
  from what the generators write; a template that starts breaking a rule would
  only show up in a user's workspace or in the slow e2e suite.
- **Render with an unpinned or caret `ejs`, or a template engine of our own.**
  A second `ejs` in the lock, or a renderer that only mimics `ejs`, can accept
  a template that `generateFiles` renders differently or rejects.
- **Lint the output of the e2e suite instead.** The e2e suite is outside the
  gate and runs only when a generator's output changes; a rule change would
  not be checked against the templates until then.

## Consequences for code

- A rule spec takes the generated code it accepts from `renderGroup` or
  `renderTemplate` of `packages/eslint-plugin/test/render-template.ts`; no
  other file under `packages/eslint-plugin/` renders a template or reads
  `packages/nx/src/generators/**`.
- `render-template.ts` imports only `node:fs`, `node:path` and `ejs`; it stays
  under `test/`, outside `src/**` and the lib build.
- The root `package.json` lists `ejs` at exactly the version the installed
  `@nx/devkit` lists, and `@types/ejs` at an exact version, under
  `devDependencies`; `packages/eslint-plugin/package.json` lists neither.
- Every directory of `TEMPLATE_DIRECTORIES` has its glob in the `test` inputs
  of `packages/eslint-plugin/project.json`, and `ejs` is in that input's
  `externalDependencies`.
- A generator change that alters a substitution, a target directory or the
  file list of a template directory the plugin renders updates `targetOf` and
  `render-template.spec.ts` in the same diff, and the generator's own spec
  keeps asserting the `orders` sample path and token.

## Signals you are violating it

- `"ejs"` in the root `package.json` at a version other than the one in
  `node_modules/@nx/devkit/package.json`, a `^`/`~` on it, or two `ejs`
  entries in `package-lock.json` after an `@nx/*` bump.
- `ejs` or `@types/ejs` in `packages/eslint-plugin/package.json`, or
  `from 'ejs'` / `readFileSync(` of a template in a file under
  `packages/eslint-plugin/src/**`.
- `import … from '@nx/devkit'`, `from '@tactical-ddd/nx'` or a relative
  import of `packages/nx/src/**` in `packages/eslint-plugin/test/**`.
- A new key in `TEMPLATE_DIRECTORIES` with no matching
  `{workspaceRoot}/packages/nx/src/generators/…/files/…` glob in the plugin's
  `test` inputs, or `"ejs"` missing from its `externalDependencies`.
- A rule spec whose `valid` array holds a pasted `export type …Facade` or
  `Symbol.for('…/…Port')` source standing for generated code instead of a
  `renderGroup(…)` result.
- A diff to `domain.ts`, `shared-kernel.ts` or `port.ts` that changes a
  `generateFiles` substitution or target directory with no change to
  `packages/eslint-plugin/test/render-template.ts`, or a generator spec that
  drops its `libs/orders/…` path or `Symbol.for('orders/…')` assertion.

## Related

- [ADR-0013](./0013-lint-rules-ship-as-their-own-eslint-plugin-package.md) — what the plugin may import and list; the renderer stays in `test/` to keep it that way
- [ADR-0025](./0025-the-rule-table-lives-in-the-eslint-plugin-and-nx-imports-it.md) — `@tactical-ddd/nx` depends on the plugin, so the plugin reads `packages/nx` from disk through its `test` inputs, as it does for `packages/nx/adr`
- [ADR-0004](./0004-nx-range-is-widened-only-on-a-green-e2e-run.md) — the Nx range whose `@nx/devkit` fixes the `ejs` version
- [TD-0028](../../packages/nx/adr/TD-0028-a-signal-one-file-decides-is-a-lint-rule.md) — the rules whose valid cases the rendered templates are
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — the generators own what they write; the specs check that output, not a copy of it
