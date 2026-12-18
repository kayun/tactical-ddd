# ADR-0009 — The composition-root generator writes the root spec only beside a root it creates and only for an application with a jest or vitest config, and the application declares the contracts the spec imports

- **Status:** proposed
- **Date:** 2026-12-18
- **Scope:** when `writeRootSpec` (`packages/nx/src/generators/composition-root/composition-root.ts`) writes `apps/<app>/src/composition-root.spec.ts`, which `<Name>Facade.$` tokens the spec resolves (`facadesToResolve`, the `contracts` entry of `discoverDomains`), how the runner is read (`appTestRunner`), and which `contracts` packages the generator adds to the application's `package.json` for the spec. The jest transform entry the spec needs is [ADR-0008](./0008-composition-root-writes-a-kernel-jest-transform-for-the-root-spec.md). A repository record: it describes how the generator is built and is not shipped to scaffolded workspaces; the user-facing rules are dated amendments to [TD-0003](../../packages/nx/adr/TD-0003-cross-domain-through-contracts.md) and [TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md)

## Context

[TD-0003](../../packages/nx/adr/TD-0003-cross-domain-through-contracts.md),
amended 2026-12-18, says that two `core` libraries whose facades inject each
other form no project cycle. Lint and `nx graph` therefore stay silent, and
the container fails only when it resolves the first of the two facades. The
record names the guard: the spec the `composition-root` generator writes
beside the root resolves every `<Name>Facade.$` the root loads, so the cycle
fails in CI.

M8/t4 implemented that spec (`files/spec/composition-root.spec.ts.template`).
It imports `initAppContainer` from `./composition-root`, imports each facade's
token from the domain's `contracts` package, calls `container.get(<Name>Facade.$)`
for each, and calls `dispose` in a `finally`. The implementation made four
choices that no record states:

- The generator never rewrites an existing `composition-root.ts`. It warns
  about the modules that root does not load. The spec was written only on the
  branch that creates the root.
- An application can have no test runner. Nx creates applications with
  `--unitTestRunner=none`, and some presets create no `test` target.
- A domain's facade token is known only from its `contracts` barrel. A domain
  loaded for its `features` module only binds no facade.
- [TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md) lists
  what the application's manifest declares: `inversify`, every `core` and
  `features` library the root loads, the shared contracts and the kernel when
  the bus is live, and a context's `ports` when the application imports it.
  The root imports no domain `contracts`. The spec is the first application
  file that does, and `@nx/dependency-checks` reports an undeclared import.

The architecture review (`tmp/td-milestone/M8/t4/04-arch-review.md`) reported
these choices as a DECISION. It also reported as a MINOR that the code comment
at the call site cites TD-0003 for the skip rule, which TD-0003 does not hold.

## Decision

**The spec is written only in the run that creates the root.** When
`apps/<app>/src/composition-root.ts` already exists, the generator writes no
spec beside it. The existing root is the application's own wiring and may bind
what a fresh one would not, so a generated spec could fail for reasons the
generator cannot see. The warning the generator already logs for an existing
root stays as it is.

**The spec is written only when the application has a jest or vitest
configuration.** `appTestRunner` reads the configuration through the `Tree`,
in this order: a `jest.config.*` among `JEST_CONFIG_FILES`, then a
`vitest.config.*`, then a `vite.config.*` with a `test` block. Jest wins when
both runners are configured. Without any of them the generator writes nothing
and logs one `info` line that names the application and the skipped path. It
never adds a test target, a runner or a config to make room for the spec.

**The generator never writes over an existing spec.** A
`composition-root.spec.ts` that is already there is left untouched, with one
`info` line. A second run of the generator therefore writes nothing new.

**The spec resolves one token per domain whose `core` module the root loads
and whose `contracts` barrel re-exports a `-facade.interface` file.** The
`core` module binds `<Name>Facade.$`, and the `contracts` barrel exports the
token. A domain with only a `features` module, or with a `contracts` library
whose barrel does not export the facade interface, is left out. A `contracts`
library never makes a domain discovered by itself. With no token to resolve,
the spec still builds the container and disposes it.

**The application's `package.json` declares every `contracts` package the
spec imports.** The packages are declared through the workspace protocol
(`workspace:*`, or `*` under npm), the same way TD-0017 declares `core` and
`features`. They are written only together with the spec and only when the
application has a `package.json` (`declareDependencies`). `type:app` already
may depend on `type:contracts` (`APP_DEP_CONSTRAINT`), so no tag or constraint
changes.

## Rejected alternatives

- **Write the spec beside an existing root too.** The existing root may
  register bindings by hand or skip a module on purpose. A generated spec
  could fail on a root the user considers correct, and that root would need
  an edit before CI turns green again. Naming the facades in the existing
  warning keeps the generator from editing a file it does not own.
- **Add a test target or a runner config when the application has none.**
  That chooses a test runner for the application, a choice Nx and the user
  already made with `--unitTestRunner=none`. TD-0007 makes the generator own
  what it scaffolds, and the test setup of an application it did not create
  is not part of that.
- **Resolve the tokens by name without reading the `contracts` barrel.** An
  import of `<Name>Facade` from a package that does not export it fails to
  compile. The spec would then break CI on a domain whose `contracts` library
  was written by hand.
- **Import the tokens from `core` instead of `contracts`.** `core` does not
  export the facade token. Exporting it from `core` would widen the barrel
  that TD-0002 and TD-0017 restrict to the container module and the start
  hook.
- **Leave the `contracts` packages out of the manifest.** `@nx/dependency-checks`
  then reports the spec's imports, and the first lint run after the generator
  fails.

## Consequences for code

- `writeRootSpec` is called from one place: the branch of
  `compositionRootGenerator` that writes a new `composition-root.ts`. The
  branch for an existing root does not call it.
- `writeRootSpec` returns before `generateFiles` when the spec exists or when
  `appTestRunner` returns `undefined`. In both cases it logs through `info`
  from `utils/logger.ts`, not through `warning`.
- `appTestRunner` reads files through `tree.isFile`/`tree.read` only. It
  recognises jest by the `JEST_CONFIG_FILES` names that
  `applyContainerJestTransform` edits, so a spec is never written for a jest
  config that ADR-0008's entry cannot reach.
- `facadesToResolve` keeps both conditions: `corePackage` and
  `contractsPackage` are both defined. `discoverDomains` records
  `contractsPackage` only from a barrel that contains `-facade.interface`, and
  its final filter still requires a `core` or `features` package.
- The `contracts` packages go into the application's `dependencies` through
  `declareDependencies` with `workspacePackageRange(tree)`. That happens only
  inside `writeRootSpec`, after the spec is written.
- The comment at the `writeRootSpec` call site cites this record for the skip
  rules, not TD-0003. TD-0003 states the purpose of the spec, not when it is
  written.
- `composition-root.spec.ts` covers each rule: no spec beside an existing
  root; no spec and an `info` for an application without a runner; a jest
  application and a vitest application (with and without `globals`); an
  existing spec left untouched; a `features`-only domain left out of the
  facade list; the `contracts` packages in the application's
  `package.json` as `workspace:*`/`*`.
- The user-facing facts go into a dated amendment of TD-0003 (the spec comes
  with a new root and a configured runner; an application without it covers
  the cycle by hand) and of TD-0017 (the application declares the `contracts`
  packages its root spec imports). Neither amendment cites this record. The
  generated `AGENTS.md` is not changed by this record.

## Signals you are violating it

- A `writeRootSpec(` call in the `tree.exists(target)` branch of
  `compositionRootGenerator`, or a `generateFiles(` with `files/spec` outside
  `writeRootSpec`.
- A `tree.write` or `generateFiles` of `composition-root.spec.ts` without a
  preceding `tree.exists(specPath)` check.
- `addProjectConfiguration`, `updateProjectConfiguration` with a `test`
  target, or a new `jest.config.*`/`vitest.config.*` written by the
  `composition-root` generator for an application that had none.
- `facadesToResolve` returning an entry whose `contractsPackage` or
  `corePackage` is `undefined`, or an `import { <Name>Facade } from` a `core`
  package in `files/spec/**`.
- A `contracts` package added to the application's `package.json` outside
  `writeRootSpec`, or at a version other than `workspacePackageRange(tree)`.
- A `composition-root.ts` comment that cites `TD-0003` for "a missing spec is
  the application's choice".

## Related

- [TD-0003](../../packages/nx/adr/TD-0003-cross-domain-through-contracts.md) — the cycle the spec guards against; carries the user-facing amendment on when the spec exists
- [TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md) — what the application's manifest declares; carries the amendment that adds the `contracts` packages of the spec
- [ADR-0008](./0008-composition-root-writes-a-kernel-jest-transform-for-the-root-spec.md) — the jest transform entry the spec needs; this record decides when the spec exists
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — the generator owns the configuration of what it scaffolds, and nothing else
- [TD-0018](../../packages/nx/adr/TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md) — the `type:app` constraint that already admits `type:contracts`
- [TD-0023](../../packages/nx/adr/TD-0023-a-files-role-is-in-its-name.md) — the `.spec.ts` name beside the file it tests
