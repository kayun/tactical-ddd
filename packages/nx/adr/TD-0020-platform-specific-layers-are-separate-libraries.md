# TD-0020 — A layer that depends on a platform is its own library, named and tagged by its platform

- **Status:** accepted; amended 2026-12-18 (`--platform` contradicts the preset only in a run that writes `ui` or `features`; platform ports and a context's config ports are declared in its `ports` library, not `contracts`, see TD-0024 and TD-0025; a shared platform library's barrel exports its module and the config ports beside its adapters; `contracts`, `core` and `ports` carry the `node:*` block, see TD-0021)
- **Date:** 2026-12-17
- **Scope:** the `ui`, `features` and `infrastructure` libraries of a context and of the shared kernel that import a platform SDK — their directory, package name and tags, the two places an adapter can live, and the `domain` and `shared-kernel` generator options that write them; narrows [TD-0004](./TD-0004-inward-dependencies-inside-core.md) and [TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md)

## Context

The `domain` generator writes one `ui` and one `features` library per context,
and its `--preset` picks one framework for them (`react`, `vue` and `lit` for
the browser, `react-native` for a device, `none` for neither). A context that
has to run on two platforms — a mobile screen and a web screen over the same
facade, or a device adapter next to a server-side one — has no generated home
for the second platform. [TD-0004](./TD-0004-inward-dependencies-inside-core.md)
puts every adapter in `core/src/lib/infrastructure/` and says a second
platform "replaces it wholesale"; but `core` is one library, so every bundle
that loads it loads every platform's adapters: the browser bundle pulls a
native keychain module, the mobile bundle pulls `node:fs`, and each bundler
fails or polyfills in its own way. [TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md)
has the same problem one level down: its one `shared/infrastructure` is
loaded by every application, so a Node-only adapter there reaches a React
Native bundle.

The field evidence is a workspace scaffolded by this library that targets a
React Native application, a web application on Lit and two Node services. It
solved the question by hand for a year: platform layers became libraries
named `<layer>-<platform>` (`features-native`, `ui-web`,
`infrastructure-node`, `infrastructure-native`) under the context's folder,
with the unsuffixed `type:<layer>` tag; adapters that import only ports and
pure JavaScript stayed in `core/src/lib/infrastructure/`; the platform
adapters implemented ports declared in the context's `contracts` and never
imported `core` — [TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md) has since moved those ports to a `ports` library
_(amended 2026-12-18)_; and the shared kernel gained `shared/infrastructure-node`
and two design systems, `shared/ui-native` and `shared/ui-web`. Two things
did not hold up. The platform lived only in the library name, so the rule
"no Node code in a mobile or browser bundle" had to be a name-pattern lint
block copied into every non-Node consumer, which covered one platform and
drifted; and the libraries were made with `@nx/js:library` and tagged by hand,
which [TD-0007](./TD-0007-generators-own-scaffolding.md) exists to prevent.
[TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md)
now tags the application `type:app` and keeps `core` and `features` away
from `type:infrastructure`, which is the half of that layout tags can already
express.

## Decision

**Three platforms are named: `node`, `web`, `native`.** `node` is a Node.js
process (built-ins, `node:*`, packages that only run there); `web` is a
browser or a web-component host (the DOM, `react-dom`, Vue's DOM runtime,
Lit); `native` is React Native (`react-native` and its native modules). A
library that imports such an SDK belongs to exactly one of them.

**A layer that imports a platform SDK is a library of its own.** It lives at
`libs/<context>/<layer>-<platform>`, its package and project are
`<prefix>/<context>-<layer>-<platform>`, and its tags are those of the layer
plus one platform tag:

```json
{
  "name": "@acme/orders-features-native",
  "tags": ["scope:domain", "domain:orders", "type:features", "platform:native"]
}
```

The type tag carries no suffix, so the type vocabulary and every
`depConstraint` of [TD-0006](./TD-0006-boundaries-enforced-by-tags.md) and
TD-0018 apply unchanged; `platform:<platform>` is a third axis beside
`scope:*` and `type:*`. A library without a `platform:*` tag is
platform-agnostic and imports no platform SDK. `contracts`, `ports` and `core`
are platform-agnostic by definition: they never take a suffix, never carry a
platform tag, and their own ESLint config rejects `node:*` (TD-0021).
_(Amended 2026-12-18.)_ At most one library exists per context, layer and
platform.

**An unsuffixed `ui` or `features` stays valid while the context has one
platform for that layer.** It is what a preset generates today, and it keeps
its name; it carries `platform:<platform>` derived from the preset — `react`,
`vue`, `lit` → `web`; `react-native` → `native`; `none` → no platform tag,
because that preset writes no framework code into it. A second platform for
the same layer of the same context is always suffixed (`features-web` next to
an existing native `features`); the existing library may keep its name.

**There are two kinds of infrastructure, and the dependency decides which.**

| Adapter imports…                                                                                           | Lives in                                                | Tags                                                                             |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------- |
| only ports (`shared/contracts`, its own `ports`, its own `core`), its own `contracts` and pure-JS packages | `libs/<context>/core/src/lib/infrastructure/` (TD-0004) | those of `core`                                                                  |
| a platform SDK                                                                                             | `libs/<context>/infrastructure-<platform>`              | `scope:domain`, `domain:<context>`, `type:infrastructure`, `platform:<platform>` |

A context has no unsuffixed `infrastructure` library. A platform adapter
implements a port declared in the context's `ports` library ([TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md);
[TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md), row 2) — this narrows TD-0004, which declares ports in
`core/application`, for that case only: the adapter cannot import `core`
(`type:infrastructure` does not list `type:core`), so the port it implements
cannot live there; and it does not live in `contracts`, which every other
context may import. _(Amended 2026-12-18, together with the first row of the
table and the first comment of the example.)_ The port speaks
the platform-neutral terms the storage or device offers — strings, numbers,
`Uint8Array`, DTOs from `contracts`, never `Buffer`, `File` or a driver type
([TD-0012](./TD-0012-what-a-repository-is.md)). A port whose signature needs
a domain object stays in `core`, and its adapter in `core/src/lib/infrastructure/`
does the mapping over the platform port:

```ts
// libs/orders/ports/src/lib/draft-storage.port.ts — the platform port
export interface DraftStoragePort {
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
}
export const DraftStoragePort = {
  $: Symbol.for('DraftStoragePort') as ServiceIdentifier<DraftStoragePort>,
};

// libs/orders/core/src/lib/infrastructure — the repository, platform-free
@injectable()
export class StoredDraftRepository implements DraftRepositoryPort {
  constructor(@inject(DraftStoragePort.$) private storage: DraftStoragePort) {}
}

// libs/orders/infrastructure-native — the adapter, no `core` import
@injectable()
export class KeychainDraftStorage implements DraftStoragePort {}
```

`infrastructure-<platform>` exports one `ContainerModule`,
`<name><Platform>InfrastructureModule` from
`src/lib/<name>-infrastructure-<platform>.module.ts`, binding its adapters to
the tokens of its context's `ports`; its barrel exports that module and
nothing else — what its adapters need configured they read from the context's
config port, which is declared in `ports` too and implemented by the
application (TD-0025, row 4). _(Amended 2026-12-18.)_ `core` consumes the
adapter by the port token; only the application's composition
root loads the module ([TD-0017](./TD-0017-inversify-is-the-container.md),
TD-0018) — the application that runs on that platform.

**The shared kernel has platform variants of `infrastructure` and `ui`.**
`libs/shared/infrastructure-<platform>` (`scope:shared`,
`type:infrastructure`, `platform:<platform>`) holds business-agnostic adapters
that import a platform SDK — an atomic file writer on `node`, a secure store
on `native`; their ports and tokens live in `shared/contracts` as TD-0005
requires. Each variant exports one `ContainerModule`,
`shared<Platform>InfrastructureModule`. The config port of one of its adapters
is a `<x>-config.port.ts` in that same library, next to the adapter it
configures — not in `shared/contracts` — and the library's barrel exports the
module and those config ports (TD-0025, rows 5 and 6).
_(Amended 2026-12-18.)_ `libs/shared/ui-<platform>`
(`scope:shared`, `type:ui`, `platform:<platform>`, `web` or `native`) holds a
design system with no business language. This narrows TD-0005's "split in
three" to "three, plus the platform variants of `infrastructure` and `ui`";
nothing else is added to `libs/shared`. The platform-agnostic
`shared/infrastructure` keeps no platform tag and its barrel never re-exports
a platform variant: anything that loads it must stay loadable on every
platform the workspace targets.

**The generators write these libraries; a hand-made one is tagged the same
way.** `domain` gains `infrastructure` in its `--layers` choices and a
`--platform` option (`node | web | native`). A second platform is added by
running `domain` again on the existing context:

```bash
nx g @tactical-ddd/nx:domain orders --directory=libs/orders --prefix=@acme \
  --layers=features,ui --preset=react-native --platform=native
nx g @tactical-ddd/nx:domain orders --directory=libs/orders --prefix=@acme \
  --layers=infrastructure --platform=node
```

`domain` already skips a library that exists, so the second run writes only
the new platform libraries and leaves `contracts`, `core` and the first
platform's libraries untouched; a dedicated generator would duplicate its
context resolution, tagging and per-domain boundary rule. The effective
platform is `--platform`, or the one the preset implies when it is omitted;
`--platform` suffixes the `ui`, `features` and `infrastructure` libraries of
that run; `infrastructure` without an effective platform, or a `--platform`
that contradicts the preset in a run that writes `ui` or `features`
(`--preset=lit --platform=native`, any UI preset with `node`), is rejected with
an error naming this record — the preset decides only those two layers, so
`--layers=infrastructure --platform=node` in a `react-native` workspace is
valid _(amended 2026-12-18)_; a run that would
create a second library for the same context, layer and platform is skipped
with a warning. `shared-kernel` gains `--platforms` (a list of `node`, `web`,
`native`) and writes `libs/shared/infrastructure-<platform>` for each, plus
`libs/shared/ui-<platform>` for `web` and `native`; a second run with another
platform adds only that platform's libraries. A library created by hand
carries exactly the tags the generator would give it.

**How the platform boundary is enforced is [TD-0021](./TD-0021-platform-boundaries-are-tag-rules.md).** Which platform may import which, the constraints on
`platform:*` tags and the rule for `node:*` built-ins are decided there; this
record decides the names and the tags those rules match on.

## Rejected alternatives

- **One `ui`/`features` library with per-platform conditional imports**
  (`Platform.OS`, `typeof window`, `.native.tsx` files). Every bundle carries
  the other platforms' dependencies, Metro, Vite and webpack resolve the
  variants differently, and no tag can tell the platforms apart.
- **Platform adapters inside `core/src/lib/infrastructure/`.** `core` is
  loaded by every application of the context, so the browser bundle pulls the
  native module and the device bundle pulls `node:fs` — the problem this
  record exists to solve.
- **Sub-path exports (`<prefix>/shared-infrastructure/node`).** One project,
  one set of tags: lint cannot tell the sub-paths apart, the package declares
  every platform's dependencies, and Nx's project graph sees one node.
- **The platform encoded only in the library name.** Tried in the field: the
  rule became a name pattern copied into every non-Node consumer, covered
  one platform, and drifted. A tag is what TD-0006 matches on.
- **A platform suffix on `contracts` or `core`.** They are the part every
  platform shares; a `core-native` is a context whose business rules differ
  by device, which is two contexts or a platform adapter in the wrong place.
- **A suffixed type tag (`type:features-native`).** Every constraint in
  TD-0006 and TD-0018 would need a copy per platform.
- **An unsuffixed `infrastructure` library per context for the platform-free
  adapters.** A repository adapter maps snapshots to domain objects and needs
  `core`'s entities, which `type:infrastructure` may not import.
- **A dedicated generator for platform layers.** It would repeat what
  `domain` does for a context — the directory, the prefix, the tags, the
  per-domain constraint — and drift from it; `domain` is already idempotent
  on an existing context.

## Consequences for code

- A library under `libs/*/` named `<layer>-<platform>` has `<layer>` in
  `ui | features | infrastructure`, `<platform>` in `node | web | native`,
  the tag `type:<layer>` and the tag `platform:<platform>`; its package name
  ends in `-<layer>-<platform>`.
- `contracts` and `core` libraries — of a context and of the shared kernel —
  and a context's `ports` library have no suffix and no `platform:*` tag,
  import no platform SDK (`react-dom`, `react-native`, `vue`, `lit`, `node:*`,
  a Node-only package), and carry the `node:*` block of TD-0021 in their own
  ESLint config. _(Amended 2026-12-18.)_
- An unsuffixed `ui` or `features` generated by a framework preset carries
  the platform tag of that preset; under `none` it carries none.
- An adapter goes where its imports put it: only ports and pure-JS packages →
  `core/src/lib/infrastructure/`; a platform SDK →
  `infrastructure-<platform>`. A context has no unsuffixed `infrastructure`
  library.
- A platform adapter implements a port from its context's `ports` (or from
  `shared/contracts` in the shared kernel), imports no `core`, and is bound
  only by the composition root of an application on that platform, through
  `<name><Platform>InfrastructureModule`. `core` names the port token, never
  the adapter. _(Amended 2026-12-18.)_
- The barrel of a context's `infrastructure-<platform>` exports its module
  and nothing else. The barrel of `libs/shared/infrastructure-<platform>`
  exports `shared<Platform>InfrastructureModule` and the `<x>-config.port.ts`
  files that sit next to its adapters. _(Amended 2026-12-18.)_
- A platform port's signatures use no domain object and no platform type; a
  repository over platform storage stays in `core` and maps to and from the
  port's plain values.
- `libs/shared/infrastructure-<platform>` and `libs/shared/ui-<platform>`
  carry `scope:shared`, their `type:*` tag and `platform:<platform>`, and no
  business word in a file name or an export; `shared/infrastructure/src/index.ts`
  re-exports nothing from a platform variant.
- `@tactical-ddd/nx`: `domain`'s `schema.json` lists `infrastructure` in the
  `layers` enum and has a `platform` option (`x-prompt`, mirrored in
  `schema.d.ts`); `shared-kernel` has `platforms`; the platform tag values
  live beside `LibraryScope` and `LibraryType` in `src/types.ts`. Specs on
  `createTreeWithEmptyWorkspace()` assert the suffixed root, the four tags,
  the preset-derived tag of an unsuffixed library, the rejected
  preset/platform pairs, and a second run that adds one platform and changes
  nothing else.
- `CLAUDE.md` §7, the generated `AGENTS.md` and `packages/nx/README.md`
  describe the platform layers and the two kinds of infrastructure; TD-0004
  and TD-0005 gain a dated amendment pointing here when this record is
  accepted.

## Signals you are violating it

- A `project.json` (or `package.json` `nx.tags`) under
  `libs/*/*-node`, `libs/*/*-web` or `libs/*/*-native` without a
  `platform:` tag, or with one that differs from the suffix.
- A `platform:` tag on a `contracts`, `ports` or `core` library, or a
  directory such as `libs/*/core-*`, `libs/*/contracts-*` or `libs/*/ports-*`.
  _(Amended 2026-12-18.)_
- A type tag with a suffix: `type:features-native`, `type:ui-web`,
  `type:infrastructure-node`.
- An import of `<prefix>/<context>-core` in a file under
  `libs/*/infrastructure-*/src/**`.
- An import of `react-native`, `react-dom`, `lit`, `vue`, `node:` or
  `<prefix>/*-infrastructure-*` in a file under `libs/*/core/src/**`,
  `libs/*/contracts/src/**` or `libs/*/ports/src/**`. _(Amended 2026-12-18.)_
- `export … from '<prefix>/shared-infrastructure-` in
  `libs/shared/infrastructure/src/index.ts`, or a `./node`-style entry in a
  shared library's `package.json` `exports`.
- A domain term in a file name or export under `libs/shared/infrastructure-*`
  or `libs/shared/ui-*`.
- A `libs/<context>/infrastructure` directory without a platform suffix, or
  two libraries of one context with the same `type:*` and `platform:*` tags.
- `Platform.OS`, `typeof window` or `typeof process` choosing an import in a
  `ui` or `features` library.
- `Buffer`, `File` or a driver type in a port under `libs/*/ports/src/**` or
  `libs/shared/contracts/src/**`. _(Amended 2026-12-18.)_
- An `infrastructure-<platform>` adapter importing its port from
  `<prefix>/<context>-contracts`. _(Amended 2026-12-18.)_

## Related

- [TD-0019](./TD-0019-libraries-are-organised-by-bounded-context.md) — the bounded-context layout these libraries sit in
- [TD-0021](./TD-0021-platform-boundaries-are-tag-rules.md) — how the `platform:*` tags and `node:*` imports are enforced
- [TD-0004](./TD-0004-inward-dependencies-inside-core.md) — narrowed: a port implemented by a platform adapter is declared in the context's `ports` (TD-0024), and that adapter lives outside `core`
- [TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md) — narrowed: the platform variants of `shared/infrastructure` and `shared/ui`
- [TD-0006](./TD-0006-boundaries-enforced-by-tags.md) — the tag vocabulary the platform tag joins without changing the type tags
- [TD-0007](./TD-0007-generators-own-scaffolding.md) — why the generators, not hand-made libraries, write the platform layers
- [TD-0012](./TD-0012-what-a-repository-is.md) — why a port carries no platform type, and where the snapshot mapping stays
- [TD-0017](./TD-0017-inversify-is-the-container.md) — the module the platform library exports and the composition root that loads it
- [TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md) — the constraints that keep `core` and `features` away from `type:infrastructure`
- [TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md) — the `ports` library where a platform port and a context's config port are declared
- [TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md) — the placement table: rows 2, 4, 5 and 6 are the ports and config ports of the libraries this record names
