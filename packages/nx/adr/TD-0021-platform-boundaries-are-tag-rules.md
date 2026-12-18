# TD-0021 — Platform boundaries are tag rules: a project of one platform never depends on another platform's library

- **Status:** accepted; amended 2026-12-18 (the `node:*` block is also written into every `type:core`, `type:contracts` and `type:ports` library; `ports` libraries carry no platform tag, see TD-0024)
- **Date:** 2026-12-17
- **Scope:** the `platform:<node|web|native>` tag on applications and libraries, the three `notDependOnLibsWithTags` constraints the `init` generator and every generator that writes a `platform:*` project add to the root ESLint config, the `node:*` block in the own ESLint config of every `platform:web` and `platform:native` project and of every `type:core`, `type:contracts` and `type:ports` library, and the migration that brings workspaces initialised before this record to the same state; narrows [TD-0006](./TD-0006-boundaries-enforced-by-tags.md) for Node built-ins only

## Context

[TD-0020](./TD-0020-platform-specific-layers-are-separate-libraries.md) splits a layer that needs a platform SDK into platform libraries,
`<layer>-<platform>`, tagged `type:<layer>` and `platform:<node|web|native>`.
The libraries that run everywhere — every `contracts`, every `ports`, every
`core`, `shared/contracts`, `shared/utils`, `shared/infrastructure` — carry no
platform tag _(amended 2026-12-18)_. Naming the platform is not enough: a browser or React Native bundle that
imports a `-node` library, or a `node:fs` reached through one, compiles in the
editor and breaks in Metro or Vite, or ships code that cannot run.

A workspace built on these records met this before and closed it with a name
pattern: one `no-restricted-imports` fragment in the root ESLint config,
rejecting `<prefix>/*-node`, `<prefix>/*-node/*` and `node:*`, spread by hand
into the config of every non-Node consumer. It rejected a platform tag because
its applications carried no tags, so a tag constraint could not reach them.
That objection does not hold here: the `composition-root` generator already
tags the application with `type:app`
([TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md)),
so it can tag its platform in the same call.

[TD-0006](./TD-0006-boundaries-enforced-by-tags.md) decided that a boundary
between projects is a tag rule and rejected path rules for it. One import is not
between projects. In `@nx/eslint-plugin` (23.0.0,
`dist/src/rules/enforce-module-boundaries.js`), when the target of an import
resolves to no project the rule returns before any constraint is read — the
comment reads "If target is not found (including node internals) we bail
early" — and `TargetProjectLocator` in `nx` returns `null` for every specifier
`isBuiltinModuleImport` accepts (`node:module`'s `isBuiltin`). Neither
`onlyDependOnLibsWithTags`, `notDependOnLibsWithTags` nor
`bannedExternalImports` (checked only for a target of type `npm`) can reject
`node:fs`.

## Decision

**A project of one platform never depends on a library of another platform.**
The `init` generator writes, next to the type and scope rules, three
constraints built on Nx's `notDependOnLibsWithTags`:

```ts
{ sourceTag: 'platform:web',    notDependOnLibsWithTags: ['platform:node', 'platform:native'] },
{ sourceTag: 'platform:native', notDependOnLibsWithTags: ['platform:node', 'platform:web'] },
{ sourceTag: 'platform:node',   notDependOnLibsWithTags: ['platform:web', 'platform:native'] },
```

Nx requires every constraint a source project matches to permit the import, so
a `type:features` + `platform:web` library is held by the layer rules and the
platform rule at once. `notDependOnLibsWithTags` is checked against every
project reachable from the imported one, so a web project that imports a
platform-agnostic library which itself depends on a `-node` library is
rejected too, and the error prints the path.

**Platform-agnostic projects carry no platform tag, and every platform may use
them.** A source project without a `platform:*` tag matches none of the three
constraints; a target without one is never in a `notDependOnLibsWithTags`
list. A project carries at most one platform tag: a library meant for two
platforms carries none, because a second tag would put it in the forbidden
list of the first.

**Every generator that writes a `platform:*` project also writes the
constraints**, through `applyDepConstraints`, so a workspace initialised with
an older `init` gets them on its first platform project. An entry is added only
when no constraint with that source tag exists; an existing one is left as the
workspace wrote it. These generators are the platform-library generators of
TD-0020, the `domain` generator for the `ui` and `features` it writes under a
framework preset (`react`, `vue`, `lit` → `platform:web`; `react-native` →
`platform:native`; `none` writes no tag), and `composition-root`.

**An application carries `platform:<p>` next to `type:app`.** The
`composition-root` generator classifies the application from its own
configuration, in this order: a React Native app (`@nx/react-native:*` or
`@nx/expo:*` executors, `metro.config.*`, `react-native` or `expo` in its
manifest) → `native`; a Node app (`@nx/node:*`, `@nx/js:node` executors, a
webpack, rspack or esbuild build with a `node` target or platform,
`@nestjs/core` in its manifest) → `node`; a browser app (`@nx/vite:*`,
`@nx/web:*`, a webpack or rspack build with a web target, `vite.config.*`, an
`index.html`) → `web`. When none of those signs is present, its `--preset`
decides (`react-native` → `native`; `react`, `vue`, `lit` → `web`). When
nothing classifies it, the generator adds no platform tag and logs a warning
naming the three tags the user may add by hand. It never removes a tag, and an
application that already has a `platform:*` tag keeps it; a classification that
disagrees with it is logged, not applied.

**Node built-ins are rejected by one path rule in each browser and React
Native project.** The generator that creates a `platform:web` or
`platform:native` project — library or application — adds to that project's
own flat ESLint config, through the `@nx/eslint` AST helpers:

```js
{
  files: ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx'],
  ignores: ['**/*.spec.*', '**/*.test.*'],
  rules: {
    'no-restricted-imports': ['error', { patterns: [{
      group: ['node:*'],
      message: 'Node built-in: not available in a browser or React Native bundle (TD-0021).',
    }] }],
  },
}
```

Specs run in Node and never reach a bundle. Bare built-in names (`fs`,
`crypto`, `buffer`) are left out: browser and React Native toolchains alias
them to polyfills, and rejecting them would reject the polyfill. This block
narrows TD-0006 for built-ins only — the one boundary the project graph cannot
see. Every boundary between projects stays a tag rule, and no library-name
pattern is written.

**The same block is in every `type:core`, `type:contracts` and `type:ports`
library.** _(Amended 2026-12-18.)_
These libraries have no platform by definition (TD-0020, [TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md)), and every
application that uses their context loads them, whatever its platform: a
built-in imported there reaches the browser or React Native bundle of the
first such application. The block forbids nothing these libraries may
hold. `contracts` and `ports` hold types and tokens only ([TD-0001](./TD-0001-contracts-contain-types-only.md)), and an
adapter in `core` that needs a built-in is a platform adapter, which TD-0020
puts in `infrastructure-node` — so the objection that keeps the block out of
`shared/infrastructure` (a workspace's Node adapters live there, see Rejected
alternatives) does not apply to them. The generator that creates the library
writes the block into its own ESLint config: `domain` for a context's
`contracts`, `ports` and `core`, `shared-kernel` for `shared/contracts`. It is
the block above, unchanged — the same `files`, `ignores`, pattern and message.

**`bannedExternalImports` per platform is the workspace's to add, not the
generators'.** A workspace may extend a platform entry with, for example,
`bannedExternalImports: ['react-native', 'react-native-*']` on `platform:web`.
The generators write none: the platform packages form an open list, and the
obvious entries are wrong in common workspaces (`react-native-web` is a web
dependency). Because generators add a platform entry only when it is missing,
such an extension survives every later generator run.

**Workspaces initialised before this record get a migration.** A
`packages/nx/migrations.json` entry, with its factory under
`packages/nx/src/migrations/update-<version>/`, through the `Tree`:

- adds each of the three constraints when no constraint with its source tag
  exists, and leaves an existing one untouched;
- adds `platform:<p>` to every library whose directory name ends `-node`,
  `-web` or `-native` and which has a `type:*` tag;
- adds a platform tag to the `ui` and `features` libraries the `domain`
  generator wrote under a framework preset, taking the preset from `nx.json`
  (`generators["@tactical-ddd/nx"].domain.preset`) and, when it is absent,
  from the workspace's framework dependencies (`react-native`/`expo` → native;
  `react-dom`, `vue`, `lit` → web); both kinds present, or neither, means no
  tag;
- adds `platform:<p>` to every application with a `src/composition-root.ts`
  that the `composition-root` classification above can classify;
- writes the `node:*` block into every `platform:web` and `platform:native`
  project, and into every `type:core`, `type:contracts` and `type:ports`
  library, that has its own ESLint config and no such block yet
  _(amended 2026-12-18)_;
- never removes or replaces a tag, and leaves a project that already has a
  `platform:*` tag as it is;
- logs the record id, every project it tagged, every project it could not
  classify, and every hand-written `no-restricted-imports` pattern that
  rejects a library name ending `-node`, `-web` or `-native`, so the
  workspace can retire it; then tells the user to run `nx run-many -t lint`.

A second run changes nothing. A workspace with no root ESLint config, or no
`@nx/enforce-module-boundaries` rule, is skipped with a warning, as
`applyDepConstraints` already does.

## Rejected alternatives

- **A name pattern (`<prefix>/*-node`) in a root fragment each consumer
  spreads.** It cannot see a single-platform layer whose name carries no
  suffix — the `ui` and `features` a framework preset writes — it holds only
  while every new consumer remembers to spread it, and the list of consumers
  drifts from the projects that exist. It is the cross-project path rule
  TD-0006 rejects.
- **`bannedExternalImports: ['node:*']` on `platform:web` and
  `platform:native`.** It never fires: the rule returns before reading any
  constraint when the target is a built-in (the "bail early" branch above), and
  `bannedExternalImports` is only checked for `npm` targets.
- **A platform tag on platform-agnostic libraries** (`platform:any`, or all
  three). An agnostic library would then sit in every platform's forbidden
  list, or each constraint would need an exception for it; the absence of a
  tag already says "every platform".
- **`onlyDependOnLibsWithTags` lists per platform.** A list must name every
  tag a target may carry, so each platform entry would enumerate every
  `type:*` tag and break each time a type is added; `notDependOnLibsWithTags`
  names only what is forbidden.
- **The `node:*` block in every project without `platform:node`.** A workspace
  whose applications are all Node keeps Node adapters in
  `shared/infrastructure` today; the block would turn each of those imports red
  on upgrade, for libraries no browser or React Native bundle loads. The
  rejection now covers only the platform-agnostic libraries that can hold such
  code — `shared/infrastructure`, `shared/utils`, a context's `utils`: one of
  them that a web or native project reaches is review's to keep free of
  built-ins. `type:core`, `type:contracts` and `type:ports` libraries carry
  the block, for the reason the Decision gives. _(Amended 2026-12-18.)_

## Consequences for code

- The root ESLint config of a generated workspace holds the three platform
  constraints exactly as above; no constraint has a `platform:*` source tag
  with an `onlyDependOnLibsWithTags` list written by a generator.
- `DepConstraint` in `packages/nx/src/utils/eslint-module-boundaries.ts`
  allows `notDependOnLibsWithTags` (and `onlyDependOnLibsWithTags` becomes
  optional); the platform entries are added only when their source tag is
  missing, never through the replace-by-source-tag merge.
- The platform tag values are the ones TD-0020 adds to
  `packages/nx/src/types.ts`; this record adds no tag value.
- `contracts`, `ports`, `core`, `shared/contracts`, `shared/utils` and
  `shared/infrastructure` are generated without a `platform:*` tag.
  _(Amended 2026-12-18.)_
- The `composition-root` generator adds `platform:<p>` idempotently next to
  `type:app`, in `project.json` or `package.json` `nx.tags`, and logs a
  warning when it cannot classify the application. Its spec covers a React
  Native, a browser, a Node and an unclassifiable application, an application
  that already has a platform tag, and a second run.
- Every `platform:web` and `platform:native` project, and every `type:core`,
  `type:contracts` and `type:ports` library, with an ESLint config has the
  `node:*` block in its own config. A project that sets its own
  `no-restricted-imports` over the same files repeats the `node:*` pattern
  there: in flat config the later block replaces the rule's options. A `core`
  library is such a project — its layering blocks for `src/lib/domain/**` and
  `src/lib/application/**` (TD-0004) carry the `node:*` pattern beside their
  own, and neither set of patterns replaces the other.
  _(Amended 2026-12-18.)_
- A Node built-in needed by browser or React Native code, or by a `core`,
  `contracts` or `ports` library, is a sign the code belongs in a `-node`
  library behind a port in its context's `ports` or in `shared/contracts`; it
  is moved, not allowed. _(Amended 2026-12-18.)_
- The migration lives in `packages/nx/src/migrations/`, is registered in
  `packages/nx/migrations.json`, and has a spec on
  `createTreeWithEmptyWorkspace()` covering an old config, a workspace entry
  for `platform:web` with `bannedExternalImports`, suffixed and preset
  libraries, an unclassifiable application, and a second run that changes
  nothing.
- TD-0006 is narrowed, not superseded: its Status line gains
  `amended <date> (Node built-ins in web and native projects are a path rule;
platform boundaries are tags, see TD-0021)` when this record is accepted.

## Signals you are violating it

- `platform:` in the tags of a `contracts`, `ports` or `core` library or of
  `libs/shared/{contracts,utils,infrastructure}`, or two `platform:*` tags on
  one project. _(Amended 2026-12-18.)_
- A library under `libs/**/*-node`, `*-web` or `*-native` whose tags have no
  `platform:*`, or a different one.
- `from 'node:` in a file of a `platform:web` or `platform:native` project or
  of a `type:core`, `type:contracts` or `type:ports` library, or that
  project's `eslint.config.*` without the `node:*` group, or an
  `eslint-disable` of `no-restricted-imports` there. _(Amended 2026-12-18.)_
- `bannedExternalImports` containing `node:*`, `fs` or another built-in in a
  `depConstraints` entry — a rule that never fires.
- A `no-restricted-imports` group naming a library pattern (`*-node`,
  `*-node/*`, `*-native`), or a root config fragment exported for consumers to
  spread.
- A `platform:*` source tag whose constraint uses `onlyDependOnLibsWithTags`,
  or a generator passing a whole platform entry to the replacing merge and
  dropping a workspace's `bannedExternalImports`.
- An application with `src/composition-root.ts` and `type:app` but no
  `platform:*` tag, with no warning in the generator's output explaining why.

## Related

- [TD-0006](./TD-0006-boundaries-enforced-by-tags.md) — the tag mechanism this record extends to platforms, and narrows for Node built-ins
- [TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md) — the `type:app` tag the platform tag sits beside, and the shape of the migration
- [TD-0020](./TD-0020-platform-specific-layers-are-separate-libraries.md) — the `<layer>-<platform>` libraries and the `platform:*` tag values this record constrains
- [TD-0007](./TD-0007-generators-own-scaffolding.md) — the generators and the migration that write the tags, constraints and the `node:*` block
- [TD-0003](./TD-0003-cross-domain-through-contracts.md) — the facade in `contracts` a web or native project uses instead of a Node adapter
- [TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md) — the `ports` library: no `platform:*` tag, and one of the three library types that carry the `node:*` block
- [TD-0001](./TD-0001-contracts-contain-types-only.md) — why the block costs a `contracts` or `ports` library nothing: they hold types and tokens only
