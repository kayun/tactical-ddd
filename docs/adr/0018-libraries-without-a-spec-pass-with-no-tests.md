# ADR-0018 — A library a generator creates with a test runner and no spec has `passWithNoTests` in its own test config

- **Status:** proposed
- **Date:** 2026-12-22
- **Scope:** the jest and vitest configs of the libraries `domain` and `shared-kernel` create with a test runner and leave without a spec — a domain's `core`, `infrastructure-<platform>` and `features[-<platform>]`, the shared `utils`, `infrastructure-<platform>` and `ui-<platform>` — and the helper `packages/nx/src/utils/pass-with-no-tests.ts` that writes the option. Which libraries exist and their layout is [TD-0020](../../packages/nx/adr/TD-0020-platform-specific-layers-are-separate-libraries.md); their test environment is [ADR-0006](./0006-shared-web-design-system-is-tested-in-jsdom.md).

## Context

Both generators create their libraries with `@nx/js`'s `libraryGenerator` (or
a framework one for `features`) and the caller's `unitTestRunner`, then delete
the sample file and its spec that generator writes: the library's content is
the generator's own template — a `ContainerModule` and a barrel for an
infrastructure library (TD-0020), the layer folders and the facade for `core`,
an empty barrel and a README for `utils` and `ui-<platform>`. None of those
templates brings a spec, so the library has a test target and nothing for it
to run.

The A2 end-to-end run found the result: `nx test` on a fresh
`infrastructure-<platform>` fails with "No tests found, exiting with code 1",
and vitest fails the same way with "No test files found". A workspace that
runs `nx run-many -t test` right after `shared-kernel` or `domain` is red
before anyone has written code.

Libraries created with `unitTestRunner: 'none'` (`contracts`, `ports`) have no
test target and are not affected. `libs/shared/infrastructure` brings
`fetch-http-transport.adapter.spec.ts` (TD-0026), and `ui[-<platform>]` of a
domain keeps the framework generator's sample component and its spec; both
already have a test to run.

## Decision

**A library a generator creates with a test runner and leaves without a spec
gets `passWithNoTests: true` in its own test config.** For jest the key goes
into the object its `jest.config.{cts,ts,cjs,js,mjs}` exports
(`module.exports = {` / `export default {`); for vitest into the `test` block
of its `vitest.config.*`, or of its `vite.config.*` when that is where the
`test` block lives. The entry carries a one-line comment saying it stands in
for the first spec.

**The key is added, never rewritten.** A config that already sets
`passWithNoTests`, with any value, is left as it is, so a second run of the
generator writes nothing. A library with no test config is left alone. A test
config with no export or `test` block the generator recognises is reported
with the line to add by hand, and left unchanged; the generator does not
create a `test` block.

**One helper writes it.** `applyPassWithNoTests(tree, root)` in
`packages/nx/src/utils/pass-with-no-tests.ts` edits the file through the
`Tree`, reads the jest file names from `JEST_CONFIG_FILES`
(`jest-container-transform.ts`), and works in either order with
`applyContainerJestTransform`, which inserts into the same object (ADR-0011,
ADR-0008).

**Only the libraries with no spec get it.** `domain`: `core`,
`infrastructure-<platform>`, `features[-<platform>]`. `shared-kernel`: `utils`,
every `infrastructure-<platform>`, every `ui-<platform>`. Not
`libs/shared/infrastructure`, not a domain's `ui[-<platform>]`, not
`contracts` or `ports`.

**Existing workspaces are not migrated.** A spec-less library created before
this change keeps failing `nx test` until it has a spec or the key is added by
hand; the 0.6.0 migration is not extended.

## Rejected alternatives

- **A placeholder spec template.** A file with nothing to test, which the
  user deletes or keeps as noise, and an extra file in an
  `infrastructure-<platform>` library whose layout TD-0020 fixes as a module
  and a barrel.
- **`passWithNoTests` in `nx.json` `targetDefaults` or as an option of the
  inferred test target.** It would apply to every project of the user's
  workspace and hide a spec deleted by mistake anywhere, not only in the
  libraries the generator just created.
- **Setting it on every library the generators create.** It would also hide a
  deleted sample spec in `ui`, and in `libs/shared/infrastructure` a deleted
  adapter spec.
- **Extending the 0.6.0 migration.** Out of scope for the generators' fix;
  an existing workspace adds one line by hand.

## Consequences for code

- `domain.ts` calls `applyPassWithNoTests` for `coreRoot` and
  `infrastructureRoot` after `applyJestConfigNodeTypes`, and for
  `featuresRoot` after `scaffoldFeatures`; never for `uiRoot`.
- `shared-kernel.ts` calls it for `utilsRoot`, in
  `generateInfrastructurePlatform` and in `generateUiPlatform`; never for the
  `infrastructure` or `contracts` root.
- A change that deletes the sample spec of `ui[-<platform>]`, or removes the
  spec a template brings, adds the call for that library in the same change.
- A template under `domain/files/**` or `shared-kernel/files/**` that adds a
  spec to one of these libraries removes the call for it in the same change.
- The specs of both generators, on `createTreeWithEmptyWorkspace()`, assert
  `passWithNoTests` exactly once in the config of each such library for
  `jest` and `vitest`, none in `libs/shared/infrastructure` or `ui`, no test
  config for `contracts` and `ports`, and identical configs after a second
  run.
- `packages/nx/src/migrations/**` does not write `passWithNoTests`.

## Signals you are violating it

- A `*.spec.ts.template` with no assertion under
  `packages/nx/src/generators/{domain,shared-kernel}/files/**`.
- `passWithNoTests` written into `nx.json` or a `project.json`
  (`targetDefaults`, a `test` target's `options`).
- `passWithNoTests` asserted for `libs/shared/infrastructure`, `contracts`,
  `ports` or a domain's `ui`.
- Two `passWithNoTests` keys in one generated config, or a spec that runs the
  generator twice and does not compare the configs.
- `applyPassWithNoTests` or `passWithNoTests` in a diff under
  `packages/nx/src/migrations/**`.
- A `tree.write` of a jest or vitest config in `domain.ts` or
  `shared-kernel.ts` that inserts `passWithNoTests` itself instead of calling
  the helper.

## Related

- [ADR-0006](./0006-shared-web-design-system-is-tested-in-jsdom.md) — the
  environment of each shared library; the edit leaves `environment:` alone.
- [ADR-0011](./0011-generated-libraries-get-decorator-settings-and-the-container-jest-transform.md),
  [ADR-0008](./0008-composition-root-writes-a-kernel-jest-transform-for-the-root-spec.md)
  — the container and kernel transform written into the same jest object.
- [ADR-0007](./0007-domain-creates-the-ports-library-on-demand.md) — `ports`
  is created with no test runner.
- [TD-0020](../../packages/nx/adr/TD-0020-platform-specific-layers-are-separate-libraries.md)
  — the layout of the platform libraries the option keeps spec-free.
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — dev-time
  generator code writing a file into the user's workspace.
