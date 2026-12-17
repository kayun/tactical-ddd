# ADR map — which records a diff must be checked against

Built from the "Read it before…" column of `packages/nx/adr/README.md` and the
`Scope` line of each record. When a record is added or superseded, update this
table in the same change.

How to use: for every file in the diff, match the rows whose pattern fits,
union the records, then read each record's **Consequences for code** and
**Signals you are violating it** (extract with Grep/`sed` by heading, not the
whole file) and walk the diff against them. The records describe the
architecture the library _produces_; a generator, a template or a kernel
primitive is judged by whether it still produces or embodies that
architecture.

## By path

| Path pattern in the diff                                                                                                                                  | Records to check                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| New directory directly under `packages/`                                                                                                                  | TD-0007, CLAUDE §1                                                                                                                       |
| `packages/*/package.json` (`dependencies`, `peerDependencies`), `tsconfig*.json`, `nx.json`                                                               | TD-0007, CLAUDE §1, §2                                                                                                                   |
| `packages/nx/src/generators/shared-kernel/**`                                                                                                             | TD-0001, TD-0005, TD-0006, TD-0007, TD-0020, TD-0021, TD-0022, TD-0023                                                                   |
| `packages/nx/src/generators/domain/**` (generator, schema, `files/**`)                                                                                    | TD-0001, TD-0002, TD-0003, TD-0004, TD-0006, TD-0007, TD-0011, TD-0017, TD-0019, TD-0020, TD-0021, TD-0023                               |
| `packages/nx/src/generators/domain/{schema.json,schema.d.ts}` (the `platform` option), `normalizeOptions` in `domain.ts`                                  | ADR-0005, TD-0020                                                                                                                        |
| `packages/nx/src/generators/shared-kernel/shared-kernel.ts` (`testEnvironment`, `unitTestRunner` of a `libraryGenerator` call), `shared-kernel.spec.ts`   | ADR-0006, TD-0020                                                                                                                        |
| `packages/nx/src/generators/domain/files/**/contracts/**`                                                                                                 | TD-0001, TD-0002, TD-0008, TD-0010, TD-0017, TD-0023                                                                                     |
| `packages/nx/src/generators/domain/files/**/core/**`                                                                                                      | TD-0002, TD-0004, TD-0011, TD-0012, TD-0013, TD-0015, TD-0017, TD-0023                                                                   |
| `packages/nx/src/generators/domain/files/**/features/**`                                                                                                  | TD-0002, TD-0008, CLAUDE §7.2 (features), TD-0017, TD-0018, TD-0023                                                                      |
| `packages/nx/src/generators/composition-root/**`                                                                                                          | TD-0003, TD-0005, TD-0006, TD-0007, TD-0017, TD-0018, TD-0021, TD-0022                                                                   |
| `packages/nx/src/generators/init/**`, `packages/nx/src/utils/eslint-module-boundaries.ts`                                                                 | TD-0006, TD-0007, TD-0018, CLAUDE §4, TD-0021                                                                                            |
| `packages/nx/src/utils/{*-runtime,declared-packages,declare-dependencies,decorator-compiler-options,jest-container-transform,workspace-package-range}.ts` | TD-0007, TD-0017                                                                                                                         |
| `packages/nx/src/generators/agents-context-sync/**`, `packages/nx/adr/**`                                                                                 | `packages/nx/adr/README.md` index kept; every record it cites, TD-0019 (context map), TD-0023 (guide)                                    |
| `packages/nx/src/utils/context-map.ts`, `ensureContextMap` in `agents-context-sync.ts`                                                                    | TD-0019, TD-0007                                                                                                                         |
| `packages/nx/src/migrations/**`, `packages/nx/migrations.json`                                                                                            | TD-0007; TD-0018 for a migration that edits tags or `depConstraints`, TD-0021 for a migration that adds `platform:*` tags or constraints |
| `packages/core/src/lib/{facade,loadable,subscribable,unsubscribe}.ts`                                                                                     | TD-0002, TD-0008, TD-0010                                                                                                                |
| `packages/core/src/lib/{event-bus,event-transport}.ts`                                                                                                    | TD-0009, TD-0014, TD-0015, TD-0022                                                                                                       |
| `packages/core/src/lib/{entity,value-object,aggregate-root,domain-error}.ts`                                                                              | TD-0011, TD-0013                                                                                                                         |
| `packages/core/src/lib/repository.ts`                                                                                                                     | TD-0012, TD-0013                                                                                                                         |
| `packages/core/src/lib/resolver.ts`                                                                                                                       | TD-0008, TD-0016                                                                                                                         |
| `packages/core/src/lib/use-case.ts`                                                                                                                       | TD-0004, TD-0015                                                                                                                         |
| `packages/core/src/index.ts`                                                                                                                              | TD-0011 (one primitive per concept)                                                                                                      |
| `packages/react/**`, `packages/vue/**`                                                                                                                    | TD-0002, TD-0007, TD-0008, TD-0017                                                                                                       |
| `packages/lit/**`                                                                                                                                         | TD-0002, TD-0007, TD-0008, TD-0017, ADR-0002                                                                                             |
| `packages/nx/src/generators/domain/files/features/lit/**`, `packages/nx/src/utils/lit-runtime.ts`                                                         | ADR-0002, ADR-0003, TD-0017                                                                                                              |
| `@nx/*` ranges in `packages/nx/package.json` and the root `package.json`, `.github/workflows/e2e.yml`, `packages/nx-e2e/**`                               | ADR-0004                                                                                                                                 |
| `packages/docs/**`, `.github/workflows/docs.yml`                                                                                                          | ADR-0001, TD-0007, CLAUDE §1; the TD records each page cites                                                                             |
| `docs/**`, `packages/*/README.md`, `CLAUDE.md`, `AGENTS.md`, the `AGENTS.md` template                                                                     | the records the document cites                                                                                                           |
| `docs/adr/**`                                                                                                                                             | `docs/adr/README.md` index kept                                                                                                          |

## By concern

| You are reviewing…                                                                                                                           | Records                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| a new package, a dependency between packages, a dev-time import in a runtime package                                                         | TD-0007, CLAUDE §1                                                        |
| a generator option, a template, a file the generator writes into the user's workspace                                                        | TD-0007, CLAUDE §2, §3, §7                                                |
| anything in a `contracts` template, a DI token, a string enum                                                                                | TD-0001, TD-0017                                                          |
| a facade type, a facade export, a barrel of `core`                                                                                           | TD-0002, TD-0017                                                          |
| two generated domains sharing code, a `shared/*` template                                                                                    | TD-0003, TD-0005                                                          |
| a port, an adapter, a use case in the `core` template                                                                                        | TD-0004, TD-0012, TD-0016                                                 |
| `tags`, `depConstraints`, `@nx/enforce-module-boundaries`                                                                                    | TD-0006, TD-0018, CLAUDE §4, TD-0021                                      |
| a read method, `Loadable`, a watch                                                                                                           | TD-0008, TD-0009                                                          |
| a command signature, an `Outcome`, cancellation                                                                                              | TD-0010                                                                   |
| an entity, a value object, an aggregate, a domain error                                                                                      | TD-0011, TD-0013                                                          |
| a repository port or adapter, a key-value store                                                                                              | TD-0012, TD-0013                                                          |
| the event bus, a transport, publishing after a write, a handler                                                                              | TD-0009, TD-0014, TD-0015, TD-0022                                        |
| an HTTP resolver, a cache around a remote call, `headers`/`meta`                                                                             | TD-0016, TD-0008                                                          |
| a React hook or Vue composable over a facade                                                                                                 | TD-0002, TD-0008, TD-0017                                                 |
| a Lit reactive controller over a facade, the `DI_CONTAINER` context                                                                          | ADR-0002, TD-0008, TD-0017                                                |
| the `lit` preset, a framework layer generated with `@nx/js`                                                                                  | ADR-0003, ADR-0002                                                        |
| an import of `core` or `shared/infrastructure` from a library, the `type:app` tag                                                            | TD-0018, TD-0017                                                          |
| a `ContainerModule`, a `start<Name>` hook, a `Container`, a composition root, `@inject`                                                      | TD-0017, TD-0018, TD-0017 amendment 2026-12-17 (no lifecycle on a facade) |
| the documentation site (`packages/docs`), bilingual MDX pages, or GitHub Pages deploy                                                        | ADR-0001, TD-0007                                                         |
| the supported Nx range, an Nx-version-specific branch in a generator, the e2e matrix                                                         | ADR-0004, TD-0007                                                         |
| a new folder under `libs/`, a context name, app config or navigation in a library, `docs/context-map.md`                                     | TD-0019, TD-0003                                                          |
| a library importing a platform SDK, a `<layer>-<platform>` library, a second platform for a context                                          | TD-0020, TD-0019, TD-0004, TD-0005                                        |
| the `domain` generator's `--platform` option, its prompt, an option whose "leave it to the generator" answer must be reachable interactively | ADR-0005, TD-0020, CLAUDE §3                                              |
| a `platform:*` tag, `notDependOnLibsWithTags`, `node:*` in web or native code                                                                | TD-0021, TD-0006                                                          |
| the test environment (`jsdom`/`node`) of a generated library, a `jsdom` or `jest-environment-*` package a generator makes Nx install         | ADR-0006, ADR-0003, TD-0007                                               |
| a new file's name or folder                                                                                                                  | TD-0023, TD-0011, TD-0004                                                 |

## Records that always apply

- TD-0007 — any new package, any import between dev-time and run-time code,
  any file a generator writes.

## Current records

TD-0001 … TD-0023 (`packages/nx/adr/README.md`), all `accepted`. Amended:
TD-0010 (2026-11-01); TD-0001 and TD-0002 (2026-11-05, by TD-0017); TD-0004
(2026-11-13; 2026-12-17 by TD-0020); TD-0017 (2026-11-13, 2026-12-01,
2026-12-10, 2026-12-17 — a facade carries no lifecycle); 2026-12-17: TD-0005
(TD-0020), TD-0006 (TD-0018, TD-0021), TD-0011 and TD-0016 (TD-0023), TD-0014
(the `on` signature, TD-0022).
`docs/adr/` (`docs/adr/README.md`): ADR-0001, ADR-0002 (the Lit bindings),
ADR-0003 (the `lit` preset), ADR-0004 (the supported Nx range and the e2e
matrix), ADR-0005 (the `domain` `platform` prompt's `preset` item) and
ADR-0006 (jsdom for `shared/ui-web`, node for every other shared library), all
`proposed`.
