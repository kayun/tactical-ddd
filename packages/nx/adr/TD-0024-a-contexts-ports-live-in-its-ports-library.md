# TD-0024 — A context's ports for adapters outside core live in its ports library, visible to that context and the application only

- **Status:** accepted
- **Date:** 2026-12-18
- **Scope:** the `ports` library of a context, `libs/<context>/ports` — its directory, package name and tags, what it holds, its file names and its `depConstraints` — and where a context declares the ports its platform adapters implement and the config ports the application implements; extends [TD-0001](./TD-0001-contracts-contain-types-only.md) to `type:ports`, narrows what a `contracts` library publishes ([TD-0002](./TD-0002-facade-is-the-only-public-surface.md)), and amends [TD-0006](./TD-0006-boundaries-enforced-by-tags.md), [TD-0017](./TD-0017-inversify-is-the-container.md), [TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md), [TD-0020](./TD-0020-platform-specific-layers-are-separate-libraries.md) and [TD-0023](./TD-0023-a-files-role-is-in-its-name.md)

## Context

[TD-0020](./TD-0020-platform-specific-layers-are-separate-libraries.md) moved
an adapter that imports a platform SDK out of `core` into
`libs/<context>/infrastructure-<platform>`. That library is
`type:infrastructure`, which does not list `type:core`
([TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md)),
so the port it implements could not stay in `core/src/lib/application/ports/`,
and TD-0020 declared it in the context's `contracts`.
[TD-0017](./TD-0017-inversify-is-the-container.md) had already done the same
with the config port the application implements (`OrdersConfigPort`), so that
the application binds it without importing `core` for a type.

`contracts` is the one library of a context that every other context may
import: the per-domain constraint lets `domain:<a>` reach `domain:<a>`,
`scope:shared` and `type:contracts`
([TD-0003](./TD-0003-cross-domain-through-contracts.md),
[TD-0006](./TD-0006-boundaries-enforced-by-tags.md)). The application loads
every context's modules into one container (TD-0017). The two together make
this legal:

```ts
// libs/billing/core/src/lib/application/use-cases/close-invoice.use-case.ts
import { DraftStoragePort } from '@acme/orders-contracts';

@injectable()
export class CloseInvoiceUseCase {
  constructor(@inject(DraftStoragePort.$) private drafts: DraftStoragePort) {}
}
```

Lint reports nothing, because the import is of a `type:contracts` library. The
container reports nothing, because the token is bound by the `orders` platform
module loaded into the same container. `billing` now reads and writes the
storage of `orders` behind the `orders` facade.

So `contracts` held two different things under one tag: the published language
of the context (its facade, its events, its DTOs and enums), and the seams the
context uses to wire itself (a storage port, a device port, a config port).
[TD-0002](./TD-0002-facade-is-the-only-public-surface.md) says a context's
only public surface is its facade; a storage port every other context can
inject is a second one.
[TD-0023](./TD-0023-a-files-role-is-in-its-name.md) could not name the
difference either: it calls a `.port.ts` private and an `.interface.ts`
published, and had to file a platform port under "published" because of where
it lived.

The ports need a home that `core`, `infrastructure-<platform>` and the
application can import, and that no other context can.

## Decision

**A context's ports for adapters outside `core` live in
`libs/<context>/ports`.** Its package and project are
`<prefix>/<context>-ports`, and its tags are:

```json
{
  "name": "@acme/orders-ports",
  "tags": ["scope:domain", "domain:orders", "type:ports"]
}
```

It carries no `platform:*` tag and takes no platform suffix: like `contracts`
and `core`, it is platform-agnostic by definition and imports no platform SDK
(TD-0020, [TD-0021](./TD-0021-platform-boundaries-are-tag-rules.md)). A
context has at most one `ports` library, and a context with no platform
adapter and no config port has none.

**It holds two kinds of ports.** The ports an `infrastructure-<platform>`
library of the same context implements (a storage, a device, a driver), and
the config ports the application implements (`OrdersConfigPort`). Both are
implemented outside `core` and consumed inside it. A port whose adapter lives
in `core/src/lib/infrastructure/` stays in `core/src/lib/application/ports/`
([TD-0004](./TD-0004-inward-dependencies-inside-core.md)). The port of a
business-agnostic shared adapter stays in `shared/contracts`
([TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md)): every context
is meant to see it, so the shared kernel has no `ports` library.

**Types and `$` tokens only.** The rule of
[TD-0001](./TD-0001-contracts-contain-types-only.md) applies to `type:ports`
unchanged: interfaces and type aliases, one `$` token per port by declaration
merging, a string `enum` where a signature needs a closed set; no class, no
function, no body, no `*.spec.ts`. The only import from the container package
is `import type { ServiceIdentifier } from 'inversify'`, which is why the
library's `package.json` declares `inversify` from its first port on
(TD-0017). A port's signatures
speak platform-neutral values — strings, numbers, `Uint8Array`, DTOs from
`contracts` — never a domain object, which the library cannot import, and
never a platform type (TD-0020).

**Files are `src/lib/<x>.port.ts`.** One port and its token per file, re-exported
from `src/index.ts`:

```ts
// libs/orders/ports/src/lib/draft-storage.port.ts
import type { ServiceIdentifier } from 'inversify';

export interface DraftStoragePort {
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
}

export const DraftStoragePort = {
  $: Symbol.for('DraftStoragePort') as ServiceIdentifier<DraftStoragePort>,
};
```

In a context, `.port.ts` now means "not published": the file is either in
`core/src/lib/application/ports/` (declared by `core` for an adapter inside
`core`) or in the `ports` library (declared for an adapter outside it).
`.interface.ts` still means "published" and belongs to `contracts`. The suffix
keeps answering TD-0002's question without the path: a `.port.ts` named by
another context is a violation wherever the file lives.

**`type:ports` depends on `type:contracts` and `type:ports`, and four source
tags gain it.** The root ESLint config holds:

```ts
{ sourceTag: 'type:ports', onlyDependOnLibsWithTags: ['type:contracts', 'type:ports'] },
{ sourceTag: 'type:core', onlyDependOnLibsWithTags: ['type:contracts', 'type:utils', 'type:ports', 'type:core'] },
{ sourceTag: 'type:infrastructure', onlyDependOnLibsWithTags: ['type:contracts', 'type:utils', 'type:ports', 'type:infrastructure'] },
```

and the `type:testing` and `type:app` lists gain `type:ports` the same way;
the order inside a list carries no meaning. `core` consumes the port, an
infrastructure library implements it, a testing library doubles it, the
application binds the adapter to it and implements the config ports. The
`type:features`, `type:ui`, `type:utils` and `type:contracts` lists do not
gain it: a screen reaches its context through the facade (TD-0002, TD-0018), a
helper has no reason to name a port, and a `contracts` library that imported
`ports` would publish it again.

**Only `type:contracts` leaves a context.** The per-domain constraint is
unchanged: `domain:<a>` may depend on `domain:<a>`, `scope:shared` and
`type:contracts`. The `ports` library of context `b` carries `domain:<b>`,
`scope:domain` and `type:ports`, none of which is in that list, and every
constraint that matches a project has to permit a dependency, so `type:core`
listing `type:ports` opens only the context's own `ports`. A shared library
(`scope:shared` depends on `scope:shared`) cannot reach any context's `ports`.
The application carries no `domain:*` tag and sees every context's `ports`,
as the composition root has to.

**`contracts` is published language again.** A context's `contracts` holds the
facade interface and its token, the domain events, and the DTOs and enums
other contexts and screens read — nothing that an adapter or the application
implements. This is what restores TD-0002: what another context can import
from a context is what that context decided to publish. A workspace that
declared a platform port or a config port in `contracts` moves the file to
`ports` as `<x>.port.ts` and changes the import path; the token's
`Symbol.for` key stays, so no binding changes.

## Rejected alternatives

- **Keep the ports in `contracts`**, as TD-0020 and TD-0017 first had it.
  Rejected because every context can then import another context's storage
  port and inject it through the one container: no lint error, no resolution
  error, and a second public surface beside the facade.
- **A sub-path export of `contracts`** (`<prefix>/<context>-contracts/ports`).
  One project has one set of tags, and `@nx/enforce-module-boundaries` judges
  the project, not the entry point: lint cannot tell an import of the
  sub-path from an import of the published language. TD-0020 rejected
  sub-path exports for platform variants for the same reason.
- **Let `infrastructure-<platform>` import its own `core`** and leave the
  ports in `core/src/lib/application/ports/`. `type:infrastructure` would
  list `type:core`, which reverses TD-0018; the `core` barrel would export its
  ports beside the module and the start hook, which widens the barrel TD-0017
  narrowed; and the application would still import `core` for the type of a
  config port.

## Consequences for code

- A context's `ports` library is `libs/<context>/ports`, named
  `<prefix>/<context>-ports`, tagged `scope:domain`, `domain:<context>`,
  `type:ports` and nothing else: no `platform:*` tag, no platform suffix, at
  most one per context.
- Every file under `libs/*/ports/src/lib/` is a `<x>.port.ts` holding one
  port and its `$` token; `src/index.ts` re-exports them. The library has no
  class, no function, no `*.spec.ts`, and imports only `contracts` libraries
  and `import type { ServiceIdentifier } from 'inversify'`; its
  `package.json` declares `inversify` once it holds a port, and no run-time
  package.
- A port implemented by an `infrastructure-<platform>` library, and a config
  port implemented by the application, is declared in its context's `ports`.
  No `contracts` library of a context declares either, and none holds a
  `*.port.ts`.
- An `infrastructure-<platform>` adapter imports its port from
  `<prefix>/<context>-ports`, never from `core`; its module binds the adapter
  to that port's token. `core` injects the same token and never names the
  adapter.
- The application binds its config services to the config ports it imports
  from `<prefix>/<context>-ports`.
- `core`, `infrastructure-<platform>` and the application declare
  `<prefix>/<context>-ports` in their `package.json` through the workspace
  protocol, as any sibling library (TD-0017) — each from its first file that
  imports it. A manifest lists what the sources import and nothing more:
  `@nx/dependency-checks` reports a declaration no file uses as well as a
  missing one, and `nx lint --fix` adds the missing one. A library the
  generator has just written therefore declares no `ports` package yet, and
  an empty `ports` library declares nothing.
- `features`, `ui`, `utils` and `contracts` libraries, the shared kernel and
  every other context never import a `-ports` package.
- The root ESLint config has a `type:ports` constraint listing `type:contracts`
  and `type:ports`; the `type:core`, `type:infrastructure`, `type:testing`
  and `type:app` constraints list `type:ports`; the `type:features`,
  `type:ui`, `type:utils` and `type:contracts` constraints do not. The
  per-domain constraint lists `domain:<context>`, `scope:shared` and
  `type:contracts`, and never `type:ports`.
- The port of a business-agnostic shared adapter is declared in
  `shared/contracts`; `libs/shared/ports` does not exist.

## Signals you are violating it

- `from '<prefix>/<other>-ports'` in a file under `libs/<context>/**` — a
  context importing another context's ports.
- An import ending in `-ports'` in a file under `libs/*/features*/**`,
  `libs/*/ui*/**`, `libs/*/contracts/**` or `libs/shared/**`.
- A `*.port.ts` under `libs/*/contracts/**`, or a file under
  `libs/*/ports/src/lib/` whose name does not end in `.port.ts`.
- `ConfigPort` or `StoragePort` exported from `libs/<context>/contracts/src/index.ts`.
- `"platform:` in the tags of a project that carries `type:ports`, or a
  directory `libs/*/ports-<platform>`.
- `class`, `function`, `@injectable` or an import without `type` from a
  package in a file under `libs/*/ports/src/**`.
- `type:ports` in the `onlyDependOnLibsWithTags` of a `type:features`,
  `type:ui`, `type:utils` or `type:contracts` constraint, or in a
  `domain:<name>` constraint.
- `@inject(<Other>…Port.$)` in a `core` whose context does not own that port.
- An import of `<prefix>/<context>-core` in a file under
  `libs/<context>/infrastructure-*/**` to reach a port type.

## Related

- [TD-0001](./TD-0001-contracts-contain-types-only.md) — the "types, tokens and string enums only" rule, extended to `type:ports`
- [TD-0002](./TD-0002-facade-is-the-only-public-surface.md) — restored: `contracts` publishes the facade and the published language, not the context's wiring seams
- [TD-0003](./TD-0003-cross-domain-through-contracts.md) — the per-domain silo that lets only `type:contracts` out of a context
- [TD-0004](./TD-0004-inward-dependencies-inside-core.md) — the ports `core` declares for adapters inside `core`, which stay where they are
- [TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md) — shared adapter ports stay in `shared/contracts`
- [TD-0006](./TD-0006-boundaries-enforced-by-tags.md) — amended: `type:ports` joins the type vocabulary
- [TD-0017](./TD-0017-inversify-is-the-container.md) — amended: a domain config port is declared in `ports`; the type-only `inversify` import and the workspace-protocol declaration
- [TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md) — amended: the constraint lists that gain `type:ports`
- [TD-0020](./TD-0020-platform-specific-layers-are-separate-libraries.md) — amended: a platform adapter implements a port from `ports`, not from `contracts`
- [TD-0021](./TD-0021-platform-boundaries-are-tag-rules.md) — why a `ports` library carries no `platform:*` tag
- [TD-0023](./TD-0023-a-files-role-is-in-its-name.md) — amended: `.port.ts` means "not published", in `core` or in `ports`
- TD-0025 — the placement table for every port and its adapter; this record is the source of its platform-port and config-port rows
