# ADR-0004 — `@tactical-ddd/nx` supports Nx 22, 23 and 24, and a major enters the range only on a green e2e run

- **Status:** accepted
- **Date:** 2026-11-30
- **Scope:** the Nx versions `@tactical-ddd/nx` declares it works with — the range in the manifests, the legs of the generator e2e suite, how a generator deals with a difference between majors, and the Nx version this repository itself is built with. A repository record: it describes how the plugin is built and verified and is not shipped to scaffolded workspaces

## Context

The plugin declares a range of Nx majors and the e2e suite runs once per
major; the range has to say what it promises and what has to be true before
it grows. Nx 24 showed why. None of the devkit APIs the generators call
was removed, and the unit tests — which run on `createTreeWithEmptyWorkspace()`
against the Nx this repository is built with — stayed green. The generators
still produced broken workspaces:

- Nx 24 scaffolds on TypeScript 6, which loads no `@types` package a config
  does not name, so the `jest.config.cts` that `@nx/jest` writes no longer
  compiled against a library's `tsconfig.json` (TS2591) and every generated
  jest target failed before a spec ran.
- The lint config of a React library loads plugins that `@nx/react` declares
  behind the `skipPackageJson` the `domain` generator passes; Nx 24.1 then
  moved the workspace to ESLint 10 and changed which plugins those are.
- Nx 24 prints a summary instead of a failed task's log, so the e2e
  assertions on lint output saw nothing.

The older legs fail on their own terms as well: the `lit` preset's `features`
library did not build on Nx 22 only, because an integrated workspace of that
major inherits the classic `node` resolution and
[ADR-0011](./0011-generated-libraries-get-decorator-settings-and-the-container-jest-transform.md)
then puts a CommonJS library on `nodenext`.

So "the API is still there" and "the unit tests pass" say little about a major.
Only a workspace created by that major's `create-nx-workspace`, with the
packages that major installs, does.

## Decision

**The supported range is `^22.0.0 || ^23.0.0 || ^24.0.0`, and it is written
the same everywhere.** `packages/nx/package.json` declares it for
`@nx/devkit`, `@nx/eslint` and `@nx/js`; the root `package.json` repeats it
for `@nx/devkit`; the prerequisites of the documentation site
(`getting-started.mdx`, both languages) quote it. A range is a list of
majors that were verified, never an open one (`>=22`).

**A major enters the range only in a change whose e2e run on that major is
green.** The run is the whole generator suite (`apps/nx-e2e`) on both
workspace types, started with `E2E_NX_VERSION=<major>`. Whatever the
generators need in order to pass it lands before, or together with, the
manifest change — never after.

**Every major in the range is a leg of the e2e suite.** The
`E2E_NX_VERSION` matrix of `.github/workflows/e2e.yml` lists each of them,
and the root `package.json` has a `generators:e2e:nx<major>` script per major,
all chained by `generators:e2e:all`. The default of `E2E_NX_VERSION`
(`apps/nx-e2e/src/test-utils.ts`) is the newest major in the range. A
major leaves the range in the same change that removes its leg.

**A generator installs Nx packages at the version the workspace runs.**
`NX_VERSION` from `@nx/devkit` is the only source: `init` pins the `@nx/*`
plugins it adds to it, and `ensurePackage('@nx/react', NX_VERSION)` loads a
framework plugin at it. No generator carries an Nx version of its own.

**A difference between majors is handled by asking for the capability, not by
comparing versions.** `reactLintDependencies` calls
`getExtraEslintDependencies(tree)` when the loaded `@nx/react` exports it and
falls back to the static list otherwise; `applyJestConfigNodeTypes` names the
`node` types wherever a TypeScript jest config exists, whichever TypeScript
the workspace has. The change that broke the React lint config arrived in a
minor (24.1), which no comparison of majors would have caught.

**This repository is built with one Nx major, chosen independently of the
range.** It is Nx 23 today (`nx` and the `@nx/*` devDependencies in the root
`package.json`). Moving it is a toolchain change of its own. The repository
uses no executor that Nx 24 removes: the `compile` targets of
`packages/react`, `packages/vue` and `packages/lit` are inferred by
`@nx/vite/plugin` (`buildTargetName: "compile"`), and the `e2e` target of
`apps/nx-e2e` by a second `@nx/jest/plugin` entry scoped to it
(`targetName: "e2e"`), which the general entry excludes.

**The e2e suite runs on npm 11.** The npm 10 bundled with Node 22 crashes
while resolving the Vitest that Nx installs into a scaffolded workspace
(`Cannot read properties of null (reading 'edgesOut')`), on every major in
the range. The workflow upgrades npm after `npm ci`, so the repository's own
install stays on the npm its lock file was written by.

## Rejected alternatives

- **Supporting the newest major only.** A workspace on Nx 22 or 23 could not
  take a new version of the plugin without migrating Nx first, and the
  architecture the generators scaffold does not depend on the Nx major.
- **An open range (`>=22.0.0`).** It claims a major no run has seen. Nx 24
  removed nothing the generators call and still broke two of their paths.
- **Widening the range first and fixing what users report.** The failures
  appear in the user's first `nx test` or `nx lint`, far from the generator
  that caused them.
- **Trusting the unit tests for a new major.** They run against the Nx this
  repository is built with and a virtual tree; none of the Nx 24 failures
  was visible there.
- **`if (major(NX_VERSION) >= 24)` in the generators.** A table of versions
  goes stale with the next minor, and the plugin set for ESLint 10 depends on
  the workspace's ESLint, not on its Nx.
- **Testing only the oldest and the newest major.** The legs fail
  independently: the `lit` build on 22 alone, the lint plugins on 24.1 alone.
- **Moving the repository to each new major together with the range.** It
  ties a compatibility claim about the plugin to a migration of the build
  targets of three other packages.

## Consequences for code

- The Nx range of `@nx/devkit`, `@nx/eslint` and `@nx/js` in
  `packages/nx/package.json` is one string, and `@nx/devkit` in the root
  `package.json` carries the same one.
- A change that adds or removes a major edits, together: those manifests and
  `package-lock.json`, the `E2E_NX_VERSION` matrix in
  `.github/workflows/e2e.yml`, the `generators:e2e:nx<major>` scripts and
  `generators:e2e:all`, the default in `apps/nx-e2e/src/test-utils.ts`,
  the prerequisite line of both `getting-started.mdx` pages, and
  `.claude/skills/td-conventions/SKILL.md`.
- That change reports the e2e result per major; a leg that was not run is
  said so.
- Generators and utilities under `packages/nx/src` take an Nx version from
  `NX_VERSION` only, and decide between two behaviours by what the loaded
  plugin exports or by what is in the tree.
- A fix for one major is written so that it is a no-op on the others and has
  a unit test for both paths (`jest-config-types.spec.ts`, the two
  `reactLintDependencies` cases in `domain.spec.ts`).
- `apps/nx-e2e/src/test-utils.ts` pins the workspace's `@nx/*` packages
  back to `E2E_NX_VERSION` after installing the plugin, and runs targets with
  `--output-style=static` so that assertions read the task's own output.
- The e2e workflow installs npm 11 before the suite and after `npm ci`.
- The root `nx` and `@nx/*` devDependencies stay on one exact version; they
  are not widened when the range is.

## Signals you are violating it

- Two different Nx ranges among `@nx/devkit`, `@nx/eslint` and `@nx/js` in
  `packages/nx/package.json`, or a root `@nx/devkit` range that differs from
  them.
- A major in those ranges that is missing from `matrix.E2E_NX_VERSION` in
  `.github/workflows/e2e.yml` or has no `generators:e2e:nx<major>` script —
  or a leg for a major the range does not name.
- `>=` or `*` in an `@nx/*` range of `packages/nx/package.json`.
- `major(`, `gte(`, `lt(` or `satisfies(` applied to `NX_VERSION` or
  `nxVersion` anywhere under `packages/nx/src/generators` or
  `packages/nx/src/utils`.
- A literal Nx version (`'24.1.0'`, `'^23.0.0'`) passed to `ensurePackage` or
  written into `devDependencies` by a generator.
- A diff that touches the range and neither `.github/workflows/e2e.yml` nor
  the `generators:e2e:*` scripts.
- The prerequisite line of `getting-started.mdx` naming a range other than
  the one in `packages/nx/package.json`.
- `npm install -g npm@` removed from `.github/workflows/e2e.yml` while a
  suite still scaffolds with Vitest.

## Related

- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — generators own the structure; what they install into a workspace is theirs to keep working on every supported major
- [ADR-0011](./0011-generated-libraries-get-decorator-settings-and-the-container-jest-transform.md) — the resolution a library gets depends on the base config a major scaffolds, which is why the legs fail independently
- [ADR-0003](./0003-lit-preset-generates-with-nx-js.md) — the `lit` preset delegates to `@nx/js` so that it follows every Nx major without a generator of its own
