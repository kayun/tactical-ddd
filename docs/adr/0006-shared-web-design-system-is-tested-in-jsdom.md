# ADR-0006 — The shared web design system is tested in jsdom; every other shared library, including the native one, is tested in node

- **Status:** proposed
- **Date:** 2026-12-17
- **Scope:** the `testEnvironment` the `shared-kernel` generator passes to `@nx/js`'s `libraryGenerator` for each library it creates under `libs/shared` — `utils`, `infrastructure`, `infrastructure-<platform>` and `ui-<platform>` — and the test-environment package that choice makes Nx install in the user's workspace. Which shared libraries exist, and their names and tags, is [TD-0020](../../packages/nx/adr/TD-0020-platform-specific-layers-are-separate-libraries.md)'s decision and is not restated here. A repository record: it describes how the generator is built and is not shipped to scaffolded workspaces

## Context

[TD-0020](../../packages/nx/adr/TD-0020-platform-specific-layers-are-separate-libraries.md)
gave `shared-kernel` a `--platforms` option that writes
`libs/shared/infrastructure-<platform>` for each platform and
`libs/shared/ui-<platform>` — "a design system with no business language" —
for `web` and `native`. The record says nothing about how those libraries are
tested.

Every library `shared-kernel` created before M2/t5 names `testEnvironment:
'node'` explicitly (`shared-kernel.ts`, `utils` and `infrastructure`), as
`domain` does for `core` and `infrastructure`: a programmatic call of
`libraryGenerator` gets no schema default, and the Vitest configuration it
delegates to then falls back to `jsdom`. The kernel needs no DOM, and the spec
"tests utils and infrastructure with Vitest in node" holds that line. The one
existing exception is the Lit preset's layers, which [ADR-0003](./0003-lit-preset-generates-with-nx-js.md)
tests in jsdom because a spec creates elements.

M2/t5 added `generateUiPlatform` with
`testEnvironment: platform === 'web' ? 'jsdom' : 'node'` and
`infrastructure-<platform>` with `node`
(`packages/nx/src/generators/shared-kernel/shared-kernel.ts`). The choice is
visible in the user's workspace: `@nx/vitest` adds `jsdom` (`^27.1.0` under
Nx 23) to `devDependencies` when the environment is `jsdom`, and `@nx/jest`
adds `jest-environment-${testEnvironment}` at the jest version — so
`jest-environment-jsdom` for `ui-web`, `jest-environment-node` for the rest.
The architecture review of M2/t5 (`tmp/td-milestone/M2/t5/04-arch-review.md`)
reported the implicit choice as a DECISION.

## Decision

**`libs/shared/ui-web` is generated with `testEnvironment: 'jsdom'`.** A web
design system renders to the DOM and its specs query, measure and dispatch on
DOM nodes; a `node` environment would make its first component spec fail on
`document` before it asserts anything. With `jest` the generated
`jest.config.*` carries no `testEnvironment` line (the Nx jest preset defaults
to jsdom); with `vitest` the config names `environment: 'jsdom'`.

**Every other shared library is generated with `testEnvironment: 'node'`, named
explicitly.** That is `utils`, `infrastructure`, every
`infrastructure-<platform>` (`node`, `web` and `native` alike) and
`ui-native`. An infrastructure adapter for the browser is tested against its
port with the browser API stubbed, not against a DOM; a native design system
does not render to a DOM, and jsdom would give its specs globals the device
never has. Testing React Native components in their own renderer is not
something `@nx/js` sets up and is left to the user.

**The environment follows the library, not the runner.** `unitTestRunner`
stays the one the caller chose for every shared library; `shared-kernel`
coerces no runner (unlike the Lit preset of ADR-0003), and with
`unitTestRunner: 'none'` no environment and no environment package is written.

**The environment package is Nx's to install.** `shared-kernel` adds neither
`jsdom` nor `jest-environment-jsdom` itself; it passes `testEnvironment` and
keeps the task `libraryGenerator` returns, so the version follows the
installed `@nx/jest` or `@nx/vitest`, as for every other test dependency of a
generated library.

## Rejected alternatives

- **`node` for `ui-web` too.** Keeps one environment and no extra package, but
  the first spec a user writes for a web component fails on a missing
  `document`, and every user has to rediscover the change to the config.
- **`jsdom` for every shared library.** Gives `utils` and the infrastructure
  libraries browser globals they must not rely on — a `platform:node` adapter
  would pass its specs while touching `window` — and undoes the explicit
  `node` the kernel's spec holds.
- **`jsdom` for `ui-native` as well, "because it is UI".** A native design
  system has no DOM at run time; jsdom would let a spec pass on code that
  cannot run on the device.
- **`happy-dom` for `ui-web`.** Lighter, but no other library this repository
  generates uses it, ADR-0003 already chose jsdom for DOM specs, and it would
  add a second DOM implementation to a workspace that has both.
- **Coercing the runner for `ui-web` (Vitest only, as ADR-0003 does for
  Lit).** Lit needs Vitest because its ES-module-only packages do not load
  under jest's CommonJS runtime; a framework-free design system has no such
  constraint, so the caller's runner is kept.

## Consequences for code

- `generateUiPlatform` in
  `packages/nx/src/generators/shared-kernel/shared-kernel.ts` passes
  `testEnvironment: 'jsdom'` for `web` and `'node'` for `native`; every other
  `libraryGenerator` call in that file passes `testEnvironment: 'node'`
  literally, with no ternary on the platform.
- `shared-kernel.ts` writes no `jsdom`, `happy-dom` or `jest-environment-*`
  entry itself (no `addDependenciesToPackageJson` with those names); the
  package comes from the task `libraryGenerator` returns, which is pushed to
  `tasks`.
- `shared-kernel.spec.ts` has, on `createTreeWithEmptyWorkspace()` with
  `unitTestRunner: 'vitest'` and `platforms: ['web', 'native']`, a spec showing
  that the `ui-web` Vitest config contains `environment: 'jsdom'` and that
  `ui-native` and every `infrastructure-<platform>` config contain
  `environment: 'node'` and no `jsdom`.
- A new shared library kind follows the same rule: `jsdom` only if it renders
  to a web DOM, otherwise `node` named explicitly; anything else needs a new
  record.
- When the generated `AGENTS.md` or `packages/nx/README.md` describes
  `libs/shared/ui-web`, it states that its specs run in jsdom; neither cites
  this record.

## Signals you are violating it

- `testEnvironment: 'jsdom'` (or a `platform === 'web' ? 'jsdom'` ternary) on
  a `libraryGenerator` call in `shared-kernel.ts` other than the one in
  `generateUiPlatform`.
- A `libraryGenerator` call in `shared-kernel.ts` with no `testEnvironment`
  key — Vitest then falls back to `jsdom` silently.
- `testEnvironment: 'node'` for `web` in `generateUiPlatform`, or `'jsdom'`
  for `native`.
- `'jsdom'`, `'happy-dom'` or `'jest-environment-jsdom'` as a key passed to
  `addDependenciesToPackageJson` in `packages/nx/src/generators/shared-kernel/**`.
- `unitTestRunner: options.unitTestRunner === 'vitest' ? …` in
  `generateUiPlatform` — a runner coercion this record rejects.
- A `shared-kernel.spec.ts` expectation of `environment: 'jsdom'` for
  `libs/shared/ui-native` or any `libs/shared/infrastructure-*`.

## Related

- [TD-0020](../../packages/nx/adr/TD-0020-platform-specific-layers-are-separate-libraries.md) — decides that `shared/ui-<platform>` and `shared/infrastructure-<platform>` exist; this record decides only how they are tested
- [TD-0021](../../packages/nx/adr/TD-0021-platform-boundaries-are-tag-rules.md) — keeps `node:*` out of `platform:web` and `platform:native` code; the `node` test environment of a web or native infrastructure library is not an exemption from it
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — the generator, not the user, writes the test configuration of what it scaffolds
- [ADR-0003](./0003-lit-preset-generates-with-nx-js.md) — the other place a generator chooses jsdom, for the Lit preset's layers, with a runner coercion this record does not copy
