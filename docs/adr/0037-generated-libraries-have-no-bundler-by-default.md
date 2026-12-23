# ADR-0037 — The `domain` generator creates its libraries with no bundler by default, like the shared kernel

- **Status:** accepted
- **Date:** 2026-12-23
- **Scope:** the default of the `bundler` option of `nx g @tactical-ddd/nx:domain` (`packages/nx/src/generators/domain/schema.json`, `normalizeOptions` in `domain.ts`) and the text that states it (CLAUDE.md and AGENTS.md §7.3, the root guide template, `packages/nx/README.md`). `init` and `shared-kernel` already default to `none` and are not changed. A repository record: it sets a generator default, not a rule code in a workspace follows.

## Context

`init` writes `bundler: none` as the `@nx/js:library` default in `nx.json`, and
`shared-kernel` creates `libs/shared/*` with no bundler. `domain` alone
defaulted to `tsc`. The boundary rule `init` writes sets
`enforceBuildableLibDependency: true`, so a buildable library may not import a
non-buildable one. As long as a context's `core` imported nothing from
`shared/contracts`, the mismatch was silent. The element generators of 0.6.0
(`resolver`, `interceptor`, `event`) write `HttpTransport`, `HttpInterceptor`
and `EventBus` imports from `shared/contracts` into `core`, and the default
path `init` → `domain` → `resolver` then fails `nx lint` twice:
`Buildable libraries cannot import or export from non-buildable libraries`
and `@nx/dependency-checks` reporting the shared contracts as unused. The
nx-e2e suite found it (`element-generators.spec.ts`).

A context's libraries and the kernel are internal to the workspace. Nothing
publishes them; the application builds them from source (its bundler, and
`composition-root` gives its tsconfigs the decorator settings for the
decorated `core` classes, ADR-0011), jest runs their specs, and `typecheck`
checks `strict: true`. A per-library `build` adds nothing they need.

## Decision

**`domain` creates its libraries with no bundler unless `--bundler` names
one.** The schema default is `none`, and `normalizeOptions` applies `none`
too, because a programmatic call (an element generator composing `domain`)
skips the schema default and `@nx/js:library` would fall back to `tsc`.
`--bundler=<tsc|swc|…>` stays for a library a team publishes. The generators
of the kernel are unchanged (`none`), so every library the generators create
by default is non-buildable, and the buildable-dependency check holds.
Existing libraries are not changed: no migration rewrites a `build` target.

## Rejected alternatives

- **Build the shared kernel with `tsc` by default.** Rejected: it adds a `build` target to libraries nothing publishes, and `init`'s `nx.json` default for `@nx/js:library` would then contradict the kernel it creates.
- **Keep the defaults and pass `--bundler=tsc` in the e2e suite.** Rejected: the default user path would keep failing `nx lint` as soon as an element generator writes a shared-contracts import.
- **Turn off `enforceBuildableLibDependency`.** Rejected: it hides a real mismatch for a team that does build some libraries.

## Consequences for code

- `packages/nx/src/generators/domain/schema.json` has `"default": "none"` for `bundler`, and `normalizeOptions` in `domain.ts` falls back to `none`.
- `domain.spec.ts` asserts that a run with no `bundler` gives the libraries no `build` target.
- CLAUDE.md and AGENTS.md §7.3 item 2, the root guide template and `packages/nx/README.md` state `none` as the default of all three generators.
- e2e specs that need a built library pass `--bundler=tsc` explicitly; `element-generators.spec.ts` follows the default.

## Signals you are violating it

- `"default": "tsc"` (or any bundler other than `none`) for `bundler` in `packages/nx/src/generators/domain/schema.json`.
- `normalizeOptions` passing `options.bundler` through without the `none` fallback.
- `nx lint` reporting `Buildable libraries cannot import or export from non-buildable libraries` in a workspace created with the generators' defaults.

## Related

- [ADR-0011](./0011-generated-libraries-get-decorator-settings-and-the-container-jest-transform.md) — the decorator settings the application's tsconfigs carry
- [ADR-0007](./0007-domain-creates-the-ports-library-on-demand.md) — a library declares a package only when a file imports it
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — generators own the scaffolding
