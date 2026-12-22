# ADR-0019 — Element generators locate the shared kernel's contracts and platform-free infrastructure by their `scope:shared` and `type:*` tags through `resolveSharedKernel`

- **Status:** proposed
- **Date:** 2026-12-22
- **Scope:** how this repository's element generators find the shared `contracts` library and the platform-free shared `infrastructure` library before they import from, declare or write into one: `resolveSharedKernel`, `SharedKernel` and `SHARED_KERNEL_COMMAND` in `packages/nx/src/utils/resolve-context.ts`, their cases in `resolve-context.spec.ts`, and every element generator that calls them (`resolver` and `interceptor` first). How a bounded context's own libraries are found is [ADR-0015](./0015-element-generators-locate-a-contexts-libraries-by-their-tags.md) and is not restated here. What the shared kernel holds and where it lives is [TD-0005](../../packages/nx/adr/TD-0005-shared-kernel-stays-business-agnostic.md), [TD-0020](../../packages/nx/adr/TD-0020-platform-specific-layers-are-separate-libraries.md) and [TD-0026](../../packages/nx/adr/TD-0026-the-shared-kernel-scaffolds-a-fetch-http-transport.md), and is not changed. A repository record: it describes how the generators are built and is not shipped to scaffolded workspaces

## Context

ADR-0015 settled how an element generator finds a context's libraries: by the
`domain:<name>`, `type:*` and `platform:*` tags, never by the path, through
`resolveContext`. Its scope stops at the context. The A3 element generators
also need the shared kernel: the `resolver` generator imports `HttpTransport.$`
from the shared contracts package and declares that package in the context's
`core` manifest; the `interceptor` generator imports `HttpInterceptor.$` from
the same package and, without `--domain`, writes its file into the
platform-free `shared/infrastructure` library and exports it from that
library's barrel ([TD-0027](../../packages/nx/adr/TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md)).

`shared-kernel.ts` tags `libs/shared/contracts` `scope:shared,type:contracts`
and `libs/shared/infrastructure` `scope:shared,type:infrastructure`; each
`libs/shared/infrastructure-<platform>` and `ui-<platform>` also carries a
`platform:*` tag. The same layouts that make a context's path unreliable
(a library moved, imported, renamed, tags kept in `package.json` `nx.tags`, an
import path that is a manifest name or a tsconfig alias) apply to the shared
libraries. The A3/t2 review of `resolve-context.ts` found that
`resolveSharedKernel` already fixes how they are found, which of several
candidates wins and who raises the error for a missing one, with no record
behind it and before any generator calls it.

## Decision

**The shared kernel is found by tags, in the same file as a context.**
`packages/nx/src/utils/resolve-context.ts` exports

```ts
interface SharedKernel {
  contracts?: ContextLibrary; // scope:shared + type:contracts
  infrastructure?: ContextLibrary; // scope:shared + type:infrastructure, no platform:*
}
function resolveSharedKernel(tree: Tree): SharedKernel;
const SHARED_KERNEL_COMMAND = 'nx g @tactical-ddd/nx:shared-kernel';
```

A project is the shared contracts when it carries `scope:shared` and
`type:contracts`, and the shared infrastructure when it carries `scope:shared`
and `type:infrastructure`; in both cases it carries no `platform:*` tag.
Projects are read with `getProjects(tree)`, so tags from `project.json` and
from `package.json` `nx.tags` count alike. The path is never part of the key:
no generator builds `libs/shared/<layer>` to find one. A context's
`type:contracts` (no `scope:shared`), a shared `infrastructure-<platform>`,
`utils` or `ui-<platform>` is not part of the result and is skipped silently.

**The library is described as a context's is, without a module.** Each field
is a `ContextLibrary` built by the same code as `resolveContext`'s: `sourceRoot`,
the barrel `<sourceRoot>/index.ts`, and the import path from `importPathOf`
(manifest name, then root tsconfig alias, then project name). `modulePath` is
always absent: the platform-free shared infrastructure has no
`ContainerModule`, and an element generator that would bind a shared element
logs the line for the composition root, as ADR-0014 says for a missing module.

**One library per layer; the rest is warned.** Projects are taken in
project-name order. A second project matching the same field is skipped with a
`warning` naming both projects and TD-0020; the first is kept.

**The helper never throws; the caller owns the error.** A field is absent when
no project carries its tags. Each element generator checks the field it needs
before its first `tree.write` and throws an `Error` whose message contains
`SHARED_KERNEL_COMMAND`, so nothing is written for a missing shared library and
every generator names the same command. An element generator never creates a
shared library and never composes `shared-kernel`.

## Rejected alternatives

- **Find the shared libraries at `libs/shared/contracts` and
  `libs/shared/infrastructure`.** It fails where ADR-0015's path lookup fails,
  and it would make the context and the shared kernel follow two different
  rules inside one generator run.
- **Throw from `resolveSharedKernel` when a library is missing.** Callers need
  different libraries — `resolver` only the contracts, a shared `interceptor`
  both — so only the caller knows which absence stops it.
- **Add the shared libraries to `ResolvedContext`.** A shared `interceptor`
  runs without a context, and `resolveContext` throws when the context or its
  `core` is missing.
- **Take a platform shared infrastructure when no platform-free one exists.**
  TD-0020 keeps platform code in `infrastructure-<platform>`; a platform-free
  element written there would land in a library other platforms cannot use.
- **Compose `shared-kernel` when it is missing.** It creates several
  libraries and installs dependencies; ADR-0015 allows an element generator to
  compose only `domain`, and only for a missing context layer.

## Consequences for code

- An element generator gets the shared contracts and the platform-free shared
  infrastructure only from `resolveSharedKernel`; it does not call
  `getProjects`, `readProjectConfiguration` or `tree.children` to find them and
  does not join `libs` with `shared`.
- `resolveSharedKernel` writes nothing, reads through the `Tree` only, never
  throws, and reports with `warning` from `utils/logger.ts`
  ([TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md)).
- The import path a generator writes or declares for a shared library is that
  library's `importPath`; no generator spells `@<scope>/shared-contracts`.
- A missing shared library is reported by the caller before its first
  `tree.write`, with a message that contains `SHARED_KERNEL_COMMAND`; the
  command string is not repeated as a literal outside `resolve-context.ts`.
- A shared library returned by `resolveSharedKernel` never has a `modulePath`,
  and no generator calls `addBinding` on a file in it.
- `resolve-context.spec.ts` covers, on `createTreeWithEmptyWorkspace()`: both
  shared libraries found by their tags at a path outside `libs/shared`, with
  the import path from the manifest and from the tsconfig alias; a missing
  contracts with the infrastructure still found; a `platform:web` shared
  infrastructure not taken, and the platform-free one taken once it exists;
  the first of two shared contracts kept with one warning naming TD-0020; a
  context's `type:contracts` ignored, and the `SHARED_KERNEL_COMMAND` text.
- Each element generator that needs a shared library has a spec case asserting
  its error names `SHARED_KERNEL_COMMAND` and that the tree is unchanged.

## Signals you are violating it

- `'libs/shared/contracts'`, `'libs/shared/infrastructure'` or
  `joinPathFragments('libs', 'shared'` used to locate a library in
  `packages/nx/src/generators/<element generator>/**`.
- `LibraryScope.Shared`, `'scope:shared'` or `getProjects(` in an element
  generator rather than in `resolve-context.ts`.
- `'nx g @tactical-ddd/nx:shared-kernel'` as a literal in an element generator
  instead of `SHARED_KERNEL_COMMAND`.
- A `throw` inside `resolveSharedKernel`, or a `tree.write`, `generateFiles`
  or `writeElementFile` call that runs before the caller's check of
  `kernel.contracts` / `kernel.infrastructure`.
- The `platformOf(config) !== undefined` skip removed from
  `resolveSharedKernel`, or a `platform:*` shared library returned as
  `infrastructure`.
- `modulePath` set for a shared library, or `addBinding(` called with
  `kernel.infrastructure`.
- `sharedKernelGenerator(` or `libraryGenerator(` called from an element
  generator.

## Related

- [ADR-0015](./0015-element-generators-locate-a-contexts-libraries-by-their-tags.md) — the context lookup this record extends to the shared kernel; same helpers, same tag stance
- [ADR-0014](./0014-generators-append-bindings-to-a-module-through-the-typescript-ast.md) — the logged binding line when there is no module, the case of every shared library
- [TD-0005](../../packages/nx/adr/TD-0005-shared-kernel-stays-business-agnostic.md) — what the shared kernel may hold
- [TD-0020](../../packages/nx/adr/TD-0020-platform-specific-layers-are-separate-libraries.md) — one library per layer and platform, the rule behind the warning and the platform skip
- [TD-0026](../../packages/nx/adr/TD-0026-the-shared-kernel-scaffolds-a-fetch-http-transport.md) — the platform-free `shared/infrastructure` the lookup returns
- [TD-0027](../../packages/nx/adr/TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md) — the `HttpInterceptor.$` contracts and shared interceptors the first callers need
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — the helper is dev-time code in `packages/nx`
