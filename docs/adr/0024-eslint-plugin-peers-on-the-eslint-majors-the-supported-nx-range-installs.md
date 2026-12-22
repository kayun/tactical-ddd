# ADR-0024 — The eslint plugin peers on the ESLint majors the supported Nx range installs

- **Status:** accepted
- **Date:** 2026-12-22
- **Scope:** the `eslint` range in `peerDependencies` of `packages/eslint-plugin/package.json` — which ESLint majors it lists, what has to be true before a major enters or leaves it, how it relates to the Nx range of [ADR-0004](./0004-nx-range-is-widened-only-on-a-green-e2e-run.md) and to the `eslint` peer of `@typescript-eslint/utils`, and which ESLint rule-context API the rules under `packages/eslint-plugin/src/rules/**` may call. Which package carries the rules and what it depends on is [ADR-0013](./0013-lint-rules-ship-as-their-own-eslint-plugin-package.md); what each rule reports is [TD-0028](../../packages/nx/adr/TD-0028-a-signal-one-file-decides-is-a-lint-rule.md). A repository record: it describes how this repository builds a package it ships and is not shipped to scaffolded workspaces

## Context

ADR-0013 puts `eslint` under the plugin's `peerDependencies` and says no more.
The package's first manifest (milestone A4.1, task t1) chose
`"eslint": "^8.57.0 || ^9.0.0"`: the repository's own toolchain runs ESLint
8.57.1 (root `package.json`), and a workspace created by Nx 23 installs ESLint
`^9.8.0`. The range decides which workspaces can install the plugin at all: a
workspace whose ESLint the range does not name gets a peer conflict on
install, not a lint finding.

The plugin is installed into the workspaces that `@tactical-ddd/nx` supports,
and ADR-0004 fixes those as Nx 22, 23 and 24. Which ESLint a workspace runs is
decided by its Nx major, not by this repository:

- `@nx/eslint` 23 (`dist/src/utils/versions.js`) installs `eslintVersion`
  `^9.8.0` into a workspace that declares no ESLint, and keeps `~8.57.0` (its
  `versionMap[8]`) in one that already declares ESLint 8.
- ADR-0004 records that Nx 24.1 moved a scaffolded workspace to ESLint 10.
- The e2e suite pins the workspace's `@nx/eslint` to `E2E_NX_VERSION`
  (`apps/nx-e2e/src/test-utils.ts`), so each leg runs the ESLint its Nx major
  installs.

`@typescript-eslint/utils` 8.67.0, the plugin's only dependency, peers on
`eslint ^8.57.0 || ^9.0.0 || ^10.0.0`, so the dependency does not stop the
plugin from running on ESLint 10; the t1 range does. Which ESLint Nx 22
installs has not been read from its `@nx/eslint`; the Decision below makes
that a check of the change that relies on it.

The ESLint 8.57 rule context (`node_modules/eslint/lib/linter/linter.js`,
`runRules`) carries both the property forms (`sourceCode`, `filename`,
`physicalFilename`, `cwd`) and the method forms (`getSourceCode()`,
`getFilename()`, `getScope()`, `getAncestors()`, …). A rule written against
the method forms ties the plugin to the older majors of the range.

## Decision

**The `eslint` peer range is the set of ESLint majors that a workspace on an Nx
major of ADR-0004's range runs.** For each Nx major in the range, the majors
are the one its `@nx/eslint` installs into a fresh workspace and the one it
keeps for a workspace that already declares an older ESLint. With Nx 22, 23
and 24 this is 8, 9 and 10:

```json
"peerDependencies": {
  "eslint": "^8.57.0 || ^9.0.0 || ^10.0.0"
}
```

One caret per major, joined by `||`; the floor of 8 is `8.57.0`, the line
`@nx/eslint` keeps for ESLint 8. A range is a list of majors, never an open one.

**The peer range is never wider than the `eslint` peer of
`@typescript-eslint/utils`.** A major the dependency does not admit enters the
plugin's range only in a change that first moves `@typescript-eslint/utils` to
a version that admits it. A bump of `@typescript-eslint/utils` that drops a
major still in the plugin's range is not taken.

**A major enters the range only with a lint run on it.** The change that adds
a major reports a green run of the plugin on that ESLint major: the ADR-0004 e2e
leg of an Nx major that installs it, once the generators register the plugin in
a workspace; until then, the plugin's own specs run with that major installed
(`npm install --no-save eslint@<major>`, then
`npx nx test @tactical-ddd/eslint-plugin`). A major that was not run is said
so, as ADR-0004 asks for a leg.

**The range follows the Nx range in both directions.** The change that adds an
Nx major to ADR-0004's range reads the `versions.js` of that major's
`@nx/eslint` and adds any ESLint major it installs to the plugin's range in the
same change. A major leaves the plugin's range in the change that removes the
last Nx major installing it.

**Rules call only the rule-context API every major in the range has.** A rule
reads `context.sourceCode`, `context.filename`, `context.physicalFilename` and
`context.cwd`, and asks `context.sourceCode.getScope(node)` and
`context.sourceCode.getAncestors(node)` — all present on the ESLint 8.57 rule
context — and never the `context.get*()` method forms. No rule branches on the
ESLint version; a difference between majors is handled by asking for the
capability, as ADR-0004 prescribes for Nx.

**This repository's own ESLint stays a toolchain choice.** The root `eslint`
(8.57.1 today) is not widened with the peer range and is moved as a toolchain
change of its own; the plugin's specs run on it by default, which is the floor
of the range.

## Rejected alternatives

- **The repository's ESLint plus the one Nx 23 installs (`^8.57.0 || ^9.0.0`,
  the t1 manifest).** A workspace on Nx 24.1 runs ESLint 10 (ADR-0004) and
  could not install the plugin without overriding peers, although ADR-0004
  supports that workspace and the plugin's dependency already runs there.
- **Copying the `eslint` peer of `@typescript-eslint/utils` verbatim.** The
  range would follow a third party's release cadence and could name a major no
  supported Nx installs and no run has seen.
- **An open range (`>=8.57.0`).** It claims majors no run has seen, the
  reason ADR-0004 rejects `>=22.0.0` for Nx.
- **ESLint 9 and later only.** `@nx/eslint` keeps ESLint 8.57 for a workspace
  that declares it, and this repository's own specs run on 8.57.1; dropping 8
  excludes both.
- **A version table or an `ESLint.version` check inside the plugin.** A table
  goes stale with the next minor; the property forms of the rule context
  already work on every major in the range.

## Consequences for code

- `peerDependencies.eslint` in `packages/eslint-plugin/package.json` is
  `^8.57.0 || ^9.0.0 || ^10.0.0` while ADR-0004's range is Nx 22, 23 and 24:
  one `^<major>.<minor>.0` per major, joined by `||`, with no `>=`, `*` or
  `x`.
- Every major in that range is admitted by the `eslint` peer of the installed
  `@typescript-eslint/utils`
  (`node_modules/@typescript-eslint/utils/package.json`).
- `eslint` stays out of `dependencies` and `devDependencies` of
  `packages/eslint-plugin/package.json` (ADR-0013); `peerDependenciesMeta`
  does not mark it optional.
- A change that adds or removes an Nx major (the list in ADR-0004's
  Consequences) also reads that major's `@nx/eslint` `versions.js` and edits
  the plugin's peer range in the same change, or states that it needs no edit.
- A change that adds an ESLint major to the peer range reports the lint run on
  that major, and names a major it did not run.
- Rules under `packages/eslint-plugin/src/rules/**` use `context.sourceCode`,
  `context.filename`, `context.physicalFilename`, `context.cwd` and
  `context.sourceCode.getScope(node)` / `getAncestors(node)`.
- `packages/eslint-plugin/src/**` reads no ESLint version.

## Signals you are violating it

- `peerDependencies.eslint` in `packages/eslint-plugin/package.json` without
  `^10.0.0` while `packages/nx/package.json` names `^24.0.0`, or with a major
  no Nx major of that range installs.
- `>=`, `*` or `.x` in `peerDependencies.eslint` of
  `packages/eslint-plugin/package.json`.
- A major in that range that the `eslint` peer of the `@typescript-eslint/utils`
  version in `package-lock.json` does not list.
- A diff that changes the `@nx/*` range in `packages/nx/package.json` and
  neither touches `packages/eslint-plugin/package.json` nor states which ESLint
  majors the added or removed Nx major installs.
- `context.getSourceCode(`, `context.getFilename(`,
  `context.getPhysicalFilename(`, `context.getCwd(`, `context.getScope(` or
  `context.getAncestors(` in `packages/eslint-plugin/src/**`.
- `ESLint.version`, `eslint/package.json`, `semver` or `satisfies(` in
  `packages/eslint-plugin/src/**`.
- An `eslint` entry in `dependencies` or `devDependencies` of
  `packages/eslint-plugin/package.json`, or a root `eslint` bumped in the same
  change as the peer range.

## Related

- [ADR-0013](./0013-lint-rules-ship-as-their-own-eslint-plugin-package.md) — the package and its `eslint` peer whose range this record sets
- [ADR-0004](./0004-nx-range-is-widened-only-on-a-green-e2e-run.md) — the Nx range the ESLint majors are derived from, and the rule that a major enters on a green run
- [TD-0028](../../packages/nx/adr/TD-0028-a-signal-one-file-decides-is-a-lint-rule.md) — the rules the plugin carries and how a workspace registers it
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — the dev-time side the plugin belongs to
