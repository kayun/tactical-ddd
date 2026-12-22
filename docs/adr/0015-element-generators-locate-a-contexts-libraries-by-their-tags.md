# ADR-0015 — Element generators locate a context's libraries by their tags, not their path

- **Status:** accepted
- **Date:** 2026-12-22
- **Scope:** how this repository's generators find the existing libraries of a bounded context before they write into one: the helper `packages/nx/src/utils/resolve-context.ts` (`resolveContext`, `ResolvedContext`, `ContextLibrary`), every element generator that calls it (`use-case`, `port`, `adapter` and the ones after them) and their specs, and the lookup `composition-root` does in `discoverDomains`, `importPathOf`, `packageName` and `pathAliases`. Where a context's libraries belong is [TD-0019](../../packages/nx/adr/TD-0019-libraries-are-organised-by-bounded-context.md) and [TD-0020](../../packages/nx/adr/TD-0020-platform-specific-layers-are-separate-libraries.md), and is not restated or relaxed here. How a binding is added to the module the lookup returns is [ADR-0014](./0014-generators-append-bindings-to-a-module-through-the-typescript-ast.md). A repository record: it describes how the generators are built and is not shipped to scaffolded workspaces

## Context

An element generator writes one file inside a layer of a context that already
exists — a use case into `core`, a port into `ports`, an adapter into
`infrastructure-<platform>` — then adds an export to that library's barrel and
a binding to its `ContainerModule`. Before it writes anything it has to know
which project is that context's `core`, `ports` or `infrastructure-web`, where
its `sourceRoot` and barrel are, what other libraries import it by, and which
file is its module.

The `domain` generator places a context at `libs/<context>/<layer>` and tags
each library `scope:domain`, `domain:<context>`, `type:<layer>` and, for a
platform-bound layer, `platform:<p>`
([TD-0019](../../packages/nx/adr/TD-0019-libraries-are-organised-by-bounded-context.md),
[TD-0006](../../packages/nx/adr/TD-0006-boundaries-enforced-by-tags.md)). In a
generated workspace the path and the tags agree, so either could serve as the
key. They disagree in the workspaces the generators also meet: a context
created before `--directory=libs/<name>` was the rule, a library moved or
renamed with `@nx/workspace:move`, a project brought in with `nx import`, tags
kept in `package.json` `nx.tags` instead of `project.json`, an import path that
is a manifest name or a tsconfig alias rather than the project name.

The boundary rule already treats tags as a library's identity
([TD-0006](../../packages/nx/adr/TD-0006-boundaries-enforced-by-tags.md),
[TD-0021](../../packages/nx/adr/TD-0021-platform-boundaries-are-tag-rules.md)),
and `composition-root`'s `discoverDomains` finds a context's `core`, `features`
and `contracts` by `domain:*` and `type:*` tags, reading the import path from
the manifest, then the root tsconfig alias, then the project name. The
workspace check reports a library path that is not `libs/<context>/<layer>`
([TD-0029](../../packages/nx/adr/TD-0029-the-workspace-check-reports-what-one-file-cannot-decide.md)).
No record says how the element generators find a library, and the A2 review of
`resolve-context.ts` (`resolve-context.spec.ts`, "finds the core by its tags at
a non-standard path") showed that whatever they do becomes a promise about
which layouts they support.

## Decision

**One helper finds a context, by tags.** `packages/nx/src/utils/resolve-context.ts`
exports

```ts
function resolveContext(tree: Tree, domain: string): ResolvedContext;
// ResolvedContext: { name, directory, core, contracts?, ports?, ui[], features[],
//                    infrastructure: Partial<Record<PlatformOption, ContextLibrary>> }
// ContextLibrary:  { project, layer, root, sourceRoot, barrel, importPath, platform?, modulePath? }
```

A library belongs to context `<name>` when its project carries `domain:<name>`;
its layer is its `type:*` tag (`contracts`, `ports`, `core`, `ui`, `features`,
`infrastructure`) and its platform its `platform:*` tag. Projects are read
with `getProjects(tree)`, so tags from `project.json` and from `package.json`
`nx.tags` count alike. The path of a project is never part of the key: an
element generator never builds `libs/<domain>/<layer>` to find a library.

**Everything else is read off the project found.** `sourceRoot` is the
project's, else `<root>/src`; the barrel is `<sourceRoot>/index.ts`; the
import path is the `name` of `<root>/package.json`, else the root tsconfig
(`tsconfig.base.json`, then `tsconfig.json`) alias whose target is the barrel,
else the project name. `directory` is the parent of `core`'s root and is used
only in messages. The module file is the conventional name the `domain`
generator gives it (`<domain>-core.module.ts`, `<domain>-features.module.ts`,
`<domain>-infrastructure-<platform>.module.ts`) in `<sourceRoot>/lib`, else
the only `*.module.ts` there, else absent — and an absent module makes the
caller log the binding to paste, as ADR-0014 says for an unrecognised one.

**One library per layer and platform; the rest is warned or ignored.**
Projects are taken in project-name order. A second project with the same
`type:*` and `platform:*` (or none) as an earlier one is skipped with a
`warning` naming both projects and TD-0020. A `type:infrastructure` project
without a `platform:*` tag is skipped with a `warning` naming the project and
TD-0020. A project with `domain:<name>` and no layer tag from the list above
is ignored silently.

**A missing context or core stops the run before anything is written.**
`resolveContext` throws an `Error` whose message holds the command that
creates what is missing. No `domain:<name>` project:
`nx g @tactical-ddd/nx:domain <name> --directory=libs/<name>`. Projects but no
`core`: `nx g @tactical-ddd/nx:domain <name> --directory=<d> --layers=core`,
where `<d>` is the parent directory of the context's first library, so `core`
lands beside its siblings; when `<d>` is not `libs/<name>`, the message adds
one sentence saying that TD-0019 places a context under `libs/<name>`. An
element generator calls `resolveContext` before its first `tree.write`.

**Locating is not endorsing.** An element generator writes only inside the
libraries `resolveContext` returns: it never creates, moves or retags a
library, and it does not report a path outside `libs/<context>/<layer>` —
that is the workspace check's finding (TD-0029). New libraries still come from
`domain` and `shared-kernel` at the TD-0019 paths. An element generator that
needs a layer the context lacks may create it only by composing
`domain --layers=<layer>`, and only where the context sits at the TD-0019
path — its `core` at `<directory>/core`, the new library at
`<directory>/<layer>`; elsewhere it writes nothing and names the `domain`
command. Today the `port` generator is the one that does, for a missing
`ports` library
([ADR-0016](./0016-port-generator-takes-the-placement-row-and-creates-a-missing-ports-library.md)).

**The composition root follows the same rule.** `discoverDomains` already
keys on the same tags and reads the import path in the same order. Its
private `packageName`, `pathAliases` and `importPathOf` are replaced by the
ones `resolve-context.ts` exports, so the two generators cannot bind an
element in one library and import the context from another.

## Rejected alternatives

- **Find a library at `libs/<domain>/<layer>`.** It works only where the path
  and the tags agree. Where they disagree, it finds a library whose tags put
  it in another context, or finds nothing although the boundary rule, the
  composition root and the context map all see the context. A generated
  workspace loses nothing by using tags, since its paths and tags agree.
- **Refuse a context outside the TD-0019 layout.** The workspace check
  already reports the path. Refusing would block a team that is moving
  libraries one at a time from every element generator, and it would protect
  nothing: the boundaries are enforced by the tags, not by the path.
- **A `--project` or `--directory` option on each element generator.** It
  adds an option and a prompt to every generator, and it is a second source of
  truth that can name a project whose tags say it is another context or
  another layer.

## Consequences for code

- An element generator gets every existing library it writes into, exports
  from or binds in from `resolveContext`; it does not call `getProjects`,
  `readProjectConfiguration` or `tree.children` to find one, and does not
  join `libs` with the domain name.
- `resolveContext` is called before the generator's first `tree.write`, and
  its error propagates unchanged: no file is written for a missing context or
  `core`.
- Only `resolve-context.ts` defines how a library's import path, barrel and
  module file are found; `composition-root.ts` imports those helpers and keeps
  no copy of `packageName`, `pathAliases` or `importPathOf`.
- `resolve-context.ts` writes nothing to the tree, reads through the `Tree`
  only, and reports with `warning` from `utils/logger.ts`
  ([TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md)).
- `resolve-context.spec.ts` covers, on `createTreeWithEmptyWorkspace()`: a
  `core` found by its tags at a path outside `libs/<name>`; tags read from
  `package.json` `nx.tags`; the import path from the manifest, then the
  tsconfig alias, then the project name; infrastructure keyed by platform; an
  unsuffixed `type:infrastructure` project skipped with a warning; the first
  of two projects claiming one layer and platform kept with a warning; the
  module-file fallback to the only `*.module.ts` and to none; and the text of
  both errors, including `--directory=libs/<name>` and the TD-0019 sentence
  for an off-layout context.
- Each element generator's spec has one case with its target library outside
  `libs/<name>` that asserts the element's file, the barrel export and the
  binding land in that library.

## Signals you are violating it

- `` `libs/${ ``, `joinPathFragments('libs', options.domain` or
  `` `libs/${domain}/ `` used to locate an existing library in
  `packages/nx/src/generators/<element generator>/**` or in
  `resolve-context.ts`.
- `getProjects(`, `readProjectConfiguration(` or `tags.includes('domain:` in an
  element generator rather than in `resolve-context.ts`.
- A third definition of `pathAliases`, `packageName` or `ROOT_TSCONFIG_FILES`
  in `packages/nx/src`, or `composition-root.ts` still defining its own after
  the element generators ship.
- A `tree.write`, `generateFiles` or `addBinding` call in an element generator
  that runs before `resolveContext`, or a `try`/`catch` around
  `resolveContext` that swallows its error.
- `libraryGenerator`, `moveGenerator` or an `updateProjectConfiguration` that
  edits `tags` inside an element generator.
- The "finds the core by its tags at a non-standard path" case removed from
  `resolve-context.spec.ts`, or an `if (!library.platform) continue` on
  infrastructure with no `warning` beside it.

## Related

- [TD-0019](../../packages/nx/adr/TD-0019-libraries-are-organised-by-bounded-context.md) — where a context's libraries belong; the layout this record tolerates but does not change
- [TD-0020](../../packages/nx/adr/TD-0020-platform-specific-layers-are-separate-libraries.md) — one library per layer and platform, the rule behind both warnings
- [TD-0006](../../packages/nx/adr/TD-0006-boundaries-enforced-by-tags.md) — the `domain:*`, `type:*` and `platform:*` tags the lookup reads
- [TD-0024](../../packages/nx/adr/TD-0024-a-contexts-ports-live-in-its-ports-library.md) — the `ports` library that is absent until `domain --layers=ports` has run
- [TD-0029](../../packages/nx/adr/TD-0029-the-workspace-check-reports-what-one-file-cannot-decide.md) — the check that reports a library outside `libs/<context>/<layer>`
- [ADR-0014](./0014-generators-append-bindings-to-a-module-through-the-typescript-ast.md) — how a binding is added to the module this lookup returns, and what happens when there is none
- [ADR-0016](./0016-port-generator-takes-the-placement-row-and-creates-a-missing-ports-library.md) — the one element generator that creates a library, a context's `ports`, through `domain`
- [ADR-0009](./0009-composition-root-writes-the-root-spec-beside-a-new-root-only.md) — the `discoverDomains` entries the composition root builds from the same lookup
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — the helper is dev-time code in `packages/nx`
