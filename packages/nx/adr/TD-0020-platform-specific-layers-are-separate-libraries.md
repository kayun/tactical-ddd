# TD-0020 — A layer that depends on a platform is its own library, named and tagged by its platform

- **Status:** accepted
- **Date:** 2026-12-17
- **Scope:** the `ui`, `features` and `infrastructure` libraries of a context and of the shared kernel that import a platform SDK — the platform names, their directory, package name and tags, and the `domain` and `shared-kernel` generator options that write them

## Context

The `domain` generator writes the `ui` and `features` libraries of a context,
and its `--preset` picks one framework for them (`react`, `vue` and `lit` for
the browser, `react-native` for a device, `none` for neither). A context that
has to run on two platforms — a mobile screen and a web screen over the same
facade, or a device adapter next to a server-side one — needs a home for the
second platform. If platform adapters lived in `core`, every bundle that loads
`core` would load every platform's adapters: the browser bundle would pull a
native keychain module, the mobile bundle `node:fs`, and each bundler would
fail or polyfill in its own way. The shared kernel has the same problem one
level down: its one `shared/infrastructure` is loaded by every application, so
a Node-only adapter there reaches a React Native bundle.

The field evidence is a workspace that targets a React Native application, a
web application on Lit and two Node services. It solved the question by hand
for a year: platform layers became libraries named `<layer>-<platform>`
(`features-native`, `ui-web`, `infrastructure-node`, `infrastructure-native`)
under the context's folder, with the unsuffixed `type:<layer>` tag; adapters
that import only ports and pure JavaScript stayed in
`core/src/lib/infrastructure/`; the platform adapters never imported `core`;
and the shared kernel gained `shared/infrastructure-node` and two design
systems, `shared/ui-native` and `shared/ui-web`. Two things did not hold up.
The platform lived only in the library name, so the rule "no Node code in a
mobile or browser bundle" had to be a name-pattern lint block copied into
every non-Node consumer, which covered one platform and drifted; and the
libraries were made with `@nx/js:library` and tagged by hand, which
[TD-0007](./TD-0007-generators-own-scaffolding.md) exists to prevent.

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

The type tag carries no suffix, so every type constraint of
[TD-0006](./TD-0006-boundaries-enforced-by-tags.md) applies unchanged;
`platform:<platform>` is a third axis beside `scope:*` and `type:*`. A library
without a `platform:*` tag is platform-agnostic and imports no platform SDK.
`contracts`, `ports` and `core` are platform-agnostic by definition: they never
take a suffix and never carry a platform tag. At most one library exists per
context, layer and platform.

**An unsuffixed `ui` or `features` stays valid while the context has one
platform for that layer.** It is what a preset generates, and it carries
`platform:<platform>` derived from the preset — `react`, `vue`, `lit` → `web`;
`react-native` → `native`; `none` → no platform tag, because that preset
writes no framework code into it. A library of the `none` preset compiles
against the DOM lib only with `--platform=web`, so a browser global in a
`node`, `native` or platform-free library is a compile error. A second platform for the same layer of the
same context is always suffixed (`features-web` next to an existing native
`features`); the existing library keeps its name.

**A context has no unsuffixed `infrastructure` library.** Its platform-free
adapters stay in `core/src/lib/infrastructure/`, and an adapter that imports a
platform SDK goes to `infrastructure-<platform>`; which adapter goes where, the
port each implements and who binds it are the placement table of
[TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md). A
platform adapter implements a port from its context's `ports` library
([TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md)) and never
imports `core`. The port speaks the platform-neutral terms the storage or
device offers — strings, numbers, `Uint8Array`, DTOs from `contracts`, never
`Buffer`, `File` or a driver type
([TD-0012](./TD-0012-what-a-repository-is.md)).

`infrastructure-<platform>` exports one `ContainerModule`,
`<name><Platform>InfrastructureModule` from
`src/lib/<name>-infrastructure-<platform>.module.ts`, binding its adapters to
the tokens of its context's `ports`; its barrel exports that module and
nothing else. Only the composition root of an application on that platform
loads it ([TD-0017](./TD-0017-inversify-is-the-container.md)).

**The shared kernel has platform variants of `infrastructure` and `ui`.**
`libs/shared/infrastructure-<platform>` (`scope:shared`,
`type:infrastructure`, `platform:<platform>`) holds business-agnostic adapters
that import a platform SDK — an atomic file writer on `node`, a secure store
on `native`; their ports and tokens live in `shared/contracts`
([TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md)). Each variant
exports one `ContainerModule`, `shared<Platform>InfrastructureModule`, from
`src/lib/shared-infrastructure-<platform>.module.ts`. The generator writes
the module alone and a barrel that exports it; each config port added later
beside an adapter (`<x>-config.port.ts`, TD-0025, row 6) joins that barrel,
since the application implements it.
`libs/shared/ui-<platform>` (`scope:shared`, `type:ui`, `platform:<platform>`,
`web` or `native`) holds a design system with no business language. Nothing
else is added to `libs/shared`. The platform-agnostic `shared/infrastructure`
carries no platform tag and its barrel never re-exports a platform variant:
anything that loads it must stay loadable on every platform the workspace
targets.

**The generators write these libraries; a hand-made one is tagged the same
way.** `domain` takes `infrastructure` among its `--layers` and a `--platform`
option with the values `preset`, `node`, `web` and `native`; `preset`, like
an omitted `--platform`, means the platform the preset implies. A second
platform is added by running `domain` again on the existing context:

```bash
nx g @tactical-ddd/nx:domain orders --directory=libs/orders --prefix=@acme \
  --layers=features,ui --preset=react-native --platform=native
nx g @tactical-ddd/nx:domain orders --directory=libs/orders --prefix=@acme \
  --layers=infrastructure --platform=node
```

- The effective platform is `--platform` when it names one, else the preset's.
- `ui` and `features` are suffixed when `--platform` names a platform, and
  unsuffixed (with the preset's tag) otherwise.
- `infrastructure` is always written as `infrastructure-<platform>` with the
  effective platform; a run that writes it without an effective platform is
  rejected with an error naming this record.
- A `--platform` that contradicts the preset — `--preset=lit --platform=native`,
  any UI preset with `node` — is rejected only in a run that writes `ui` or
  `features`, the two layers the preset decides; `--layers=infrastructure
--platform=node` in a `react-native` workspace is valid.
- A run only adds what is missing: a library that exists is left untouched, and
  one that would be a second library for the same context, layer and platform
  is skipped with a warning naming this record.

`shared-kernel` takes `--platforms`, a list of `node`, `web` and `native`
(empty by default). It writes `libs/shared/infrastructure-<platform>` for each
listed platform, and `libs/shared/ui-<platform>` for `web` and `native`; a
second run with another platform adds only that platform's libraries.

**How the platform boundary is enforced is
[TD-0021](./TD-0021-platform-boundaries-are-tag-rules.md).** Which platform
may import which and the rule for `node:*` built-ins are decided there; this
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
- **A platform suffix on `contracts`, `ports` or `core`.** They are the part
  every platform shares; a `core-native` is a context whose business rules
  differ by device, which is two contexts or a platform adapter in the wrong
  place.
- **A suffixed type tag (`type:features-native`).** Every type constraint
  would need a copy per platform.
- **An unsuffixed `infrastructure` library per context for the platform-free
  adapters.** A repository adapter maps snapshots to domain objects and needs
  `core`'s entities, which `type:infrastructure` may not import.
- **A dedicated generator for platform layers.** It would repeat what
  `domain` does for a context — the directory, the prefix, the tags, the
  per-domain constraint — and drift from it; `domain` only adds what is
  missing on an existing context.

## Consequences for code

- A library under `libs/*/` named `<layer>-<platform>` has `<layer>` in
  `ui | features | infrastructure`, `<platform>` in `node | web | native`,
  the tag `type:<layer>` and the tag `platform:<platform>`; its package name
  ends in `-<layer>-<platform>`.
- `contracts`, `ports` and `core` libraries — of a context and of the shared
  kernel — have no suffix and no `platform:*` tag, and import no platform SDK
  (`react-dom`, `react-native`, `vue`, `lit`, `node:*`, a Node-only package).
- An unsuffixed `ui` or `features` generated by a framework preset carries
  the platform tag of that preset; under `none` it carries none.
- A context has no unsuffixed `infrastructure` library; a platform adapter
  imports no `core` and is bound only through
  `<name><Platform>InfrastructureModule`, which only an application on that
  platform loads.
- The barrel of a context's `infrastructure-<platform>` exports its module
  and nothing else. The barrel of `libs/shared/infrastructure-<platform>`
  exports `shared<Platform>InfrastructureModule` and, once written, the
  `<x>-config.port.ts` files that sit next to its adapters; nothing else.
- `libs/shared/infrastructure-<platform>` and `libs/shared/ui-<platform>`
  carry `scope:shared`, their `type:*` tag and `platform:<platform>`, and no
  business word in a file name or an export; `shared/infrastructure/src/index.ts`
  re-exports nothing from a platform variant.

## Signals you are violating it

- A `project.json` (or `package.json` `nx.tags`) under
  `libs/*/*-node`, `libs/*/*-web` or `libs/*/*-native` without a
  `platform:` tag, or with one that differs from the suffix.
- A `platform:` tag on a `contracts`, `ports` or `core` library, or a
  directory such as `libs/*/core-*`, `libs/*/contracts-*` or `libs/*/ports-*`.
- A type tag with a suffix: `type:features-native`, `type:ui-web`,
  `type:infrastructure-node`.
- An import of `<prefix>/<context>-core` in a file under
  `libs/*/infrastructure-*/src/**`.
- An import of `react-native`, `react-dom`, `lit`, `vue`, `node:` or
  `<prefix>/*-infrastructure-*` in a file under `libs/*/core/src/**`,
  `libs/*/contracts/src/**` or `libs/*/ports/src/**`.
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
  `libs/shared/contracts/src/**`.
- An `infrastructure-<platform>` adapter importing its port from
  `<prefix>/<context>-contracts`.

## Related

- [TD-0019](./TD-0019-libraries-are-organised-by-bounded-context.md) — the bounded-context layout these libraries sit in
- [TD-0021](./TD-0021-platform-boundaries-are-tag-rules.md) — how the `platform:*` tags and `node:*` imports are enforced
- [TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md) — which adapter goes to a platform library, the port it implements and who binds it
- [TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md) — the `ports` library a platform adapter takes its port from
- [TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md) — the shared kernel the platform variants belong to
- [TD-0006](./TD-0006-boundaries-enforced-by-tags.md) — the tag vocabulary the platform tag joins without changing the type tags
- [TD-0007](./TD-0007-generators-own-scaffolding.md) — why the generators, not hand-made libraries, write the platform layers
- [TD-0012](./TD-0012-what-a-repository-is.md) — why a port carries no platform type
- [TD-0017](./TD-0017-inversify-is-the-container.md) — the module the platform library exports and the composition root that loads it
