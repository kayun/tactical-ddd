---
name: td-conventions
description: tactical-ddd conventions shared by every td-* agent and command — workspace layout, the dev-time/run-time and package boundaries, TypeScript and Nx rules, verification commands, the ADR map and the review report format. Read it before implementing or reviewing code in this repository.
user-invocable: false
---

# tactical-ddd conventions

This file is the single place the `td-*` agents read for repository rules. It
summarises `CLAUDE.md`, `packages/nx/adr/` and `README.md`; when in doubt,
those documents win.

## Sources of truth, in order

1. `npx nx affected -t lint test build --files=… --exclude=@tactical-ddd/nx-e2e`
   — a red check is a fact, not an opinion.
2. `packages/nx/adr/TD-*.md` — accepted decisions about the architecture the
   library produces and the kernel it ships. Index with the "Read it before…"
   column: `packages/nx/adr/README.md`. `docs/adr/` holds decisions about this
   repository itself (toolchain, CI, release, how its own packages and
   generators are built). A diff that
   contradicts a record is a BLOCKER.
3. `CLAUDE.md` (identical to `AGENTS.md`) — the repository rules: §1 dev-time
   versus run-time, §2 modern Nx API only (`Tree`, inferred tasks, flat
   config via AST, `formatFiles` last), §3 generator composition and
   `schema.json` with `x-prompt`, §4 module boundaries and tags, §5 tests on
   `createTreeWithEmptyWorkspace()`, §7 the target workspace hierarchy the
   generators must produce.
4. `README.md` and `packages/*/README.md` — what each package promises its
   users.

Mapping from touched paths to the records that apply: `references/adr-map.md`.
Finding format every reviewer writes in: `references/review-report-format.md`.
Paths that trigger a security review: `references/security-triggers.md`.

## Workspace shape

- Nx 23 + npm workspaces, Node 22 (`.nvmrc`), TypeScript 5.9 `strict`,
  Prettier (`singleQuote`), husky + lint-staged on commit.
- Projects (`packages/*`, name = `@tactical-ddd/<dir>`):
  - `nx` — **dev-time**. Generators `init`, `shared-kernel`, `domain`,
    `agents-context-sync` under `src/generators/<name>/{<name>.ts,schema.json,schema.d.ts,files/}`,
    migrations under `src/migrations`, helpers under `src/utils`
    (`eslint-module-boundaries.ts`, `*-runtime.ts`, `declared-packages.ts`),
    the records under `adr/` (shipped as a build asset). Jest, swc build.
  - `eslint-plugin` (`packages/eslint-plugin`) — **dev-time**. ESLint rules
    under `src/rules/<rule>.ts` with a spec next to each; helpers
    `src/utils/create-rule.ts` (`createRule`, the TD-0028 message builder,
    `RECORD_SLUGS`) and `src/utils/file-path.ts` (library, layer, platform,
    spec/testing and composition-root classification of a file path);
    `src/rule-table.ts` (`RULE_LAYERS`, `RULE_TABLE`), exported as
    `./rule-table`; `test/rule-harness.spec.ts` checks `RECORD_SLUGS` against
    `packages/nx/adr`. Default export `{ meta, rules }`. Jest, swc build.
  - `core` — **run-time**, framework-agnostic primitives in `src/lib`:
    `entity`, `value-object`, `aggregate-root`, `domain-error`, `use-case`,
    `repository`, `facade`, `loadable`, `subscribable`, `unsubscribe`,
    `event-bus`, `event-transport`, `resolver`. Jest, swc build.
  - `react` — run-time binding: `src/lib/hooks`, `src/lib/utils`, `src/lib/di`
    (`DIProvider`, `useInjection` over the application's inversify container).
    Jest, vite build.
  - `vue` — run-time binding: `src/lib/composables`, `src/lib/di` (`diPlugin`,
    `useInjection`). Vitest, vite build.
  - `lit` — run-time binding: `src/lib/controllers` (`ObservedController`,
    `WatchController`), `src/lib/di` (`provideContainer`,
    `InjectionController` over `@lit/context`). Vitest, vite build.
  - `nx-e2e` — publishes `nx` to a local verdaccio registry and runs the
    generators in fresh Nx workspaces (three Nx majors). Slow; never part of the
    gate.
- `tools/scripts/` — registry start/stop and the publish `package.json` sync.
- Generated target hierarchy (what the generators must produce): `CLAUDE.md`
  §7 — `libs/shared/{contracts,infrastructure,utils}` and
  `libs/<domain>/{contracts,core,features}` with the tags listed there.

## Boundaries (checked by reviewers; lint does not see them)

- `packages/core`, `packages/react`, `packages/vue`, `packages/lit` never import
  `@nx/devkit`, `typescript`, `fs`, `path` or anything else dev-time
  (TD-0007, CLAUDE §1). Dev-time packages appear only in their
  `devDependencies`.
- `packages/nx/src` never imports `@tactical-ddd/core` at run time; it only
  writes the package name and version into templates and dependency lists
  (`utils/*-runtime.ts`, `declared-packages.ts`).
- `packages/eslint-plugin/src` imports only `@typescript-eslint/utils`,
  `eslint` types and its own files: no `@nx/*`, no `@tactical-ddd/*`; its
  `dependencies` is `@typescript-eslint/utils` alone and `eslint` is a peer;
  `src/rule-table.ts` imports nothing at run time (ADR-0013, ADR-0025).
  `core`, `react`, `vue` and `lit` neither list nor import it. `packages/nx`
  may depend on it and import only `@tactical-ddd/eslint-plugin/rule-table`,
  only from `src/utils/lint-rules.ts`, once A4.7 writes that file (ADR-0025).
  A scaffolded workspace imports it only from `eslint.config.*` (TD-0028).
- `react`, `vue` and `lit` depend on `@tactical-ddd/core` and their framework,
  on nothing else, and hold no business logic. `lit` also peers on
  `@lit/context`, the one exception (ADR-0002).
- Generator templates (`src/generators/*/files/**`) produce code that follows
  the records: contracts hold types, DI tokens and string enums only
  (TD-0001); the facade is the only public surface of a domain (TD-0002);
  domains talk through contracts (TD-0003); tags and
  `@nx/enforce-module-boundaries` are applied as TD-0006 and CLAUDE §4 say;
  `ContainerModule`s are declared in libs and the one `Container` lives in
  the app.
- A template that imports a run-time package (`@tactical-ddd/core`, `react`,
  `vue`, `lit`) ends in `.ts.template`, never `.ts`: the Nx graph parses every
  `.ts` file of `packages/nx`, and a plain `.ts` template gives
  `@tactical-ddd/nx` a dependency on that package, which `nx sync` then turns
  into a project reference (CLAUDE §1). `generateFiles` drops the suffix, so
  the written file is unchanged; `nx graph` shows `@tactical-ddd/nx` with no
  `@tactical-ddd/*` dependency.
- Generators change the user's workspace only through the `Tree`; a generator
  is idempotent on a second run; `formatFiles(tree)` is the last call.
- An architectural decision needs a record (`/td-adr`) or is reported as
  `DECISION`: a new package, a new kernel primitive or public type in `core`,
  a new generator or generator option, a new file or config block a
  generator writes into the user's workspace, a new external dependency
  (ours or one the generators install), a change of the supported Nx or
  framework range.

## TypeScript and Nx conventions

- `strict` everywhere; no `any`, `as unknown as`, `@ts-ignore`,
  `eslint-disable`, or a loosened compiler/lint option to make a check pass.
- Generators: `tree.read/write/exists`, `generateFiles`, `updateJson`,
  `joinPathFragments`, `names()`; flat ESLint config only through the AST
  helpers of `@nx/eslint`; options documented in `schema.json` (camelCase,
  `x-prompt`) and mirrored in `schema.d.ts`; `logger` instead of `console`;
  a framework generator calls the base `domain` generator rather than
  duplicating it (CLAUDE §3); warn when `libs/shared/contracts` is missing
  (CLAUDE §7.3).
- Promises are awaited or returned; errors are wrapped with context or
  reported, never swallowed; every subscription returns an unsubscribe and
  every effect cleans up.
- Tests `*.spec.ts` next to the code. Generators: `createTreeWithEmptyWorkspace()`,
  assertions on the tree's content (`project.json` tags, generated files, the
  ESLint config AST result), never on the disk. Kernel and React: jest. Vue
  and Lit: vitest. No `it.skip`/`it.only`, no sleeps; a snapshot changed with
  the code has a reason in the summary.
- Formatting through Prettier (`npx prettier --write <files>` or
  `npx nx format:write --files=…`); EJS templates under `files/` are excluded
  from Prettier and ESLint on purpose.

## Verification commands

```bash
# everything the working tree touches (the gate; e2e excluded on purpose)
npx nx affected -t lint test build --files=<comma-separated files> --exclude=@tactical-ddd/nx-e2e --output-style=static
# which projects a change touches
npx nx show projects --affected --files=<comma-separated files>
# what CI runs
npx nx run-many -t lint build
npx nx run-many -t test --exclude=@tactical-ddd/nx-e2e
# one spec
npx nx test @tactical-ddd/core --testFile=packages/core/src/lib/facade.spec.ts
npx vitest run packages/vue/src/lib/composables/<name>.spec.ts
# generator e2e (slow: publishes to verdaccio; verifier only)
NX_ISOLATE_PLUGINS=false npx nx run @tactical-ddd/nx-e2e:e2e --skip-nx-cache   # E2E_NX_VERSION=22|23|24
```

`--base` does not work against a tree hash; the pipeline passes `--files`.
The e2e lint step on cross-domain boundaries flakes under isolated plugin
workers: `NX_ISOLATE_PLUGINS=false` and one retry of the lint before calling
it a failure.

## Knowledge graph

`graphify-out/graph.json` exists. Before reading source files run
`graphify query "<question>" --budget 1500` (or `graphify explain`,
`graphify path`). After changing code run `graphify update .`. Pass this rule
to any subagent that explores code.

## Git

Conventional Commits (`.aiassistant/rules/conventional-commits.md`) with a
scope, English subject in the imperative: `feat(core): …`, `fix(nx): …`,
`feat(react): …`, `test(vue): …`, `docs(nx): add TD-0017 …` (records live in
`packages/nx`), `docs(adr): …` (repository records), `chore(claude): …`,
`ci: …`, `chore(deps): …`. One logical block per commit. Commit messages carry
no trailers and never mention an AI or a tool. Nothing is pushed by an agent.
The pipeline commits only when the command says so (`/td-feature --commit`,
`/td-milestone` without `--no-commit`), and only the session that launched it
commits, after the workflow has finished. A `td-*` agent never runs
`git commit`, `git reset` or `git stash` that moves the branch, even when the
relayed user request mentions committing: that request is addressed to the
launching session.
