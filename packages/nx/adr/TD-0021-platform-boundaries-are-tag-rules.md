# TD-0021 — Platform boundaries are tag rules: a project of one platform never depends on another platform's library

- **Status:** accepted
- **Date:** 2026-12-17
- **Scope:** the `platform:<node|web|native>` tag on applications and libraries and how an application is classified; the reasoning behind the three platform rows of [TD-0006](./TD-0006-boundaries-enforced-by-tags.md); the `node:*` block in the own ESLint config of every `platform:web` and `platform:native` project and of every `type:core`, `type:contracts` and `type:ports` library; and what the 0.6.0 migration does to bring an existing workspace to the same state

## Context

[TD-0020](./TD-0020-platform-specific-layers-are-separate-libraries.md) splits
a layer that needs a platform SDK into platform libraries,
`<layer>-<platform>`, tagged `type:<layer>` and `platform:<node|web|native>`.
The libraries that run everywhere — every `contracts`, `ports` and `core`,
`shared/contracts`, `shared/utils`, `shared/infrastructure` — carry no platform
tag. Naming the platform is not enough: a browser or React Native bundle that
imports a `-node` library, or a `node:fs` reached through one, compiles in the
editor and breaks in Metro or Vite, or ships code that cannot run.

A workspace built on these records met this before and closed it with a name
pattern: one `no-restricted-imports` fragment in the root ESLint config,
rejecting `<prefix>/*-node`, `<prefix>/*-node/*` and `node:*`, spread by hand
into the config of every non-Node consumer. It rejected a platform tag because
its applications carried no tags, so a tag constraint could not reach them.
That objection does not hold here: the `composition-root` generator tags the
application `type:app`
([TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md)),
so it can tag its platform in the same call.

[TD-0006](./TD-0006-boundaries-enforced-by-tags.md) makes a boundary between
projects a tag rule and rejects path rules for it. One import is not between
projects. In `@nx/eslint-plugin` (23.0.0,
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
The three platform rows of TD-0006 use `notDependOnLibsWithTags`: `web` may not
reach `node` or `native`, `native` may not reach `node` or `web`, `node` may not
reach `web` or `native`. Nx requires every constraint a source project matches
to permit the import, so a `type:features` + `platform:web` library is held by
the layer rows and the platform row at once. `notDependOnLibsWithTags` is
checked against every project reachable from the imported one, so a web project
that imports a platform-agnostic library which itself depends on a `-node`
library is rejected too, and the error prints the path.

**Platform-agnostic projects carry no platform tag, and every platform may use
them.** A source project without a `platform:*` tag matches none of the three
rows; a target without one is never in a `notDependOnLibsWithTags` list. A
project carries at most one platform tag: a library meant for two platforms
carries none, because a second tag would put it in the forbidden list of the
first.

**Every generator that writes a `platform:*` project makes sure the three rows
exist.** `init` writes them; `domain` and `shared-kernel` in a run that wrote a
platform library; `composition-root` with the `type:app` row. Each row is added
only when the config has no entry with its source tag; an existing one is left
as the workspace wrote it.

**An application carries `platform:<p>` next to `type:app`.** The
`composition-root` generator classifies the application from its own
configuration, in this order: a React Native app (`@nx/react-native:*` or
`@nx/expo:*` executors, `metro.config.*`, `react-native` or `expo` in its
manifest) → `native`; a Node app (`@nx/node:*`, `@nx/js:node` executors, a
webpack, rspack or esbuild build target whose options name a `node` target or
platform, a `webpack.config.*` or `rspack.config.*` that sets `target: 'node'`,
`@nestjs/core` in its manifest) → `node`; a browser app (`@nx/vite:*`,
`@nx/web:*`, a webpack or rspack build target or config with a web target,
`vite.config.*`, an `index.html` at the root or under `src/`) → `web`. When none
of those signs is present, its `--preset` decides (`react-native` → `native`;
`react`, `vue`, `lit` → `web`). When nothing classifies it, the generator adds
no platform tag and logs a warning naming the three tags the user may add by
hand. It never removes a tag, and an application that already has a
`platform:*` tag keeps it; a classification that disagrees with it is logged,
not applied.

**Node built-ins are rejected by one path rule.** The generator that creates a
`platform:web` or `platform:native` project — library or application — adds to
that project's own ESLint config, through the `@nx/eslint` AST helpers (a flat
`eslint.config.*`, or a legacy `.eslintrc*` the helpers support):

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
them to polyfills, and rejecting them would reject the polyfill. Every boundary
between projects stays a tag rule, and no library-name pattern is written.

**The same block is in every `type:core`, `type:contracts` and `type:ports`
library.** These libraries have no platform by definition (TD-0020,
[TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md)), and every
application that uses their context loads them, whatever its platform: a
built-in imported there reaches the browser or React Native bundle of the first
such application. The block forbids nothing these libraries may hold:
`contracts` and `ports` hold types and tokens only
([TD-0001](./TD-0001-contracts-contain-types-only.md)), and an adapter in
`core` that needs a built-in is a platform adapter, which belongs in
`infrastructure-node` (TD-0020). The generator that creates the library writes
the block: `domain` for a context's `contracts`, `ports` and `core`,
`shared-kernel` for `shared/contracts`.

**A project's own `no-restricted-imports` carries the pattern too.** In flat
config a later block that sets the rule for the same files replaces the rule's
options, so every block of the project that turns `no-restricted-imports` on
for its sources gets `{ group: ['node:*'] }` joined to its patterns, keeping its
own. In a `core` library these are the source blocks of the layering of
[TD-0004](./TD-0004-inward-dependencies-inside-core.md); neither set of
patterns replaces the other. The specs and tests of a layer have a layering
block of their own, and a block that targets only specs and tests never gets
`node:*`. When the root config turns the rule on without
`node:*`, the generator warns that it overrides the project's block.

**`bannedExternalImports` per platform is the workspace's to add, not the
generators'.** A workspace may extend a platform row with, for example,
`bannedExternalImports: ['react-native', 'react-native-*']` on `platform:web`.
The generators write none: the platform packages form an open list, and the
obvious entries are wrong in common workspaces (`react-native-web` is a web
dependency). A generator only adds the rows and tags a rule lacks and never
removes or replaces a key, so such an extension survives every later run.

**The 0.6.0 migration brings an existing workspace to the same state:**

- it adds each platform row whose source tag is missing, and leaves an existing
  one untouched;
- it adds `platform:<p>` to every library whose directory name ends `-node`,
  `-web` or `-native` and which has a `type:*` tag;
- it adds a platform tag to the `ui` and `features` libraries the `domain`
  generator wrote under a framework preset, taking the preset from `nx.json`
  (`generators["@tactical-ddd/nx"].domain.preset`) and, when it is absent, from
  the workspace's framework dependencies (`react-native`/`expo` → native;
  `react-dom`, `vue`, `lit` → web); both kinds present, or neither, means no
  tag;
- it adds `platform:<p>` to every application that owns a composition root
  (`composition-root.ts` in its source root) and that the classification above
  can classify;
- it writes the `node:*` block into every `platform:web` and `platform:native`
  project, and into every `type:core`, `type:contracts` and `type:ports`
  library, that has its own ESLint config and no such block yet, joining the
  pattern into the project's own `no-restricted-imports` — after bringing the
  layering blocks of every `core` library to the TD-0004 shape, so a spec
  under `domain/` or `application/` keeps its layering without `node:*`;
- it never removes or replaces a tag, and leaves a project that already has a
  `platform:*` tag as it is;
- it logs every project it tagged, every project it could not classify, every
  project that got the block and every one without an ESLint config, and every
  hand-written `no-restricted-imports` pattern that rejects a library name
  ending `-node`, `-web` or `-native`, so the workspace can retire it; then
  tells the user to run `nx run-many -t lint`.

A second run changes nothing. A workspace with no root ESLint config, or no
`@nx/enforce-module-boundaries` rule, is skipped with a warning.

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
  list, or each row would need an exception for it; the absence of a tag
  already says "every platform".
- **`onlyDependOnLibsWithTags` lists per platform.** A list must name every
  tag a target may carry, so each platform row would enumerate every `type:*`
  tag and break each time a type is added; `notDependOnLibsWithTags` names only
  what is forbidden.
- **The `node:*` block in every project without `platform:node`.** A workspace
  whose applications are all Node keeps Node adapters in
  `shared/infrastructure`; the block would turn each of those imports red on
  upgrade, for libraries no browser or React Native bundle loads. The
  platform-agnostic libraries that can hold such code — `shared/infrastructure`,
  `shared/utils`, a context's `utils` — are review's to keep free of built-ins
  where a web or native project reaches them; `core`, `contracts` and `ports`
  carry the block, for the reason above.

## Consequences for code

- The root ESLint config of a generated workspace holds the three platform rows
  of TD-0006 exactly; no generator writes a `platform:*` row with an
  `onlyDependOnLibsWithTags` list.
- `contracts`, `ports`, `core`, `shared/contracts`, `shared/utils` and
  `shared/infrastructure` are generated without a `platform:*` tag.
- The `composition-root` generator adds `platform:<p>` idempotently next to
  `type:app`, in `project.json` or `package.json` `nx.tags`, and logs a warning
  when it cannot classify the application.
- Every `platform:web` and `platform:native` project, and every `type:core`,
  `type:contracts` and `type:ports` library, with an ESLint config has the
  `node:*` block in its own config, and every block of that config that sets
  `no-restricted-imports` for its sources also lists `node:*`.
- A Node built-in needed by browser or React Native code, or by a `core`,
  `contracts` or `ports` library, is a sign the code belongs in a `-node`
  library behind a port in its context's `ports` or in `shared/contracts`; it
  is moved, not allowed.

## Signals you are violating it

- `platform:` in the tags of a `contracts`, `ports` or `core` library or of
  `libs/shared/{contracts,utils,infrastructure}`, or two `platform:*` tags on
  one project.
- A library under `libs/**/*-node`, `*-web` or `*-native` whose tags have no
  `platform:*`, or a different one.
- `from 'node:` in a file of a `platform:web` or `platform:native` project or
  of a `type:core`, `type:contracts` or `type:ports` library, or that
  project's ESLint config without the `node:*` group, or an `eslint-disable`
  of `no-restricted-imports` there.
- `bannedExternalImports` containing `node:*`, `fs` or another built-in in a
  `depConstraints` entry — a rule that never fires.
- A `no-restricted-imports` group naming a library pattern (`*-node`,
  `*-node/*`, `*-native`), or a root config fragment exported for consumers to
  spread.
- A `platform:*` source tag whose row uses `onlyDependOnLibsWithTags`, or a
  generator run that dropped a workspace's `bannedExternalImports` from a
  platform row.
- An application with `src/composition-root.ts` and `type:app` but no
  `platform:*` tag, with no warning in the generator's output explaining why.

## Related

- [TD-0006](./TD-0006-boundaries-enforced-by-tags.md) — the tag mechanism and the constraint table holding the platform rows
- [TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md) — the `type:app` tag the platform tag sits beside
- [TD-0020](./TD-0020-platform-specific-layers-are-separate-libraries.md) — the `<layer>-<platform>` libraries and the tag values this record constrains
- [TD-0004](./TD-0004-inward-dependencies-inside-core.md) — the layering blocks of `core` the `node:*` pattern is joined into
- [TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md) — the `ports` library: no `platform:*` tag, and one of the three library types that carry the block
- [TD-0001](./TD-0001-contracts-contain-types-only.md) — why the block costs a `contracts` or `ports` library nothing
