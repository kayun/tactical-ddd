# TD-0024 — A context's ports for adapters outside core live in its ports library, visible to that context and the application only

- **Status:** accepted
- **Date:** 2026-12-18
- **Scope:** the `ports` library of a context, `libs/<context>/ports` — its directory, package name and tags, what it holds, its file names, its manifest and who may import it — and why a context declares there the ports its platform adapters implement and the config ports the application implements

## Context

Some of a context's ports are implemented outside its `core`: a storage or
device port by an `infrastructure-<platform>` library, which cannot import
`core` ([TD-0020](./TD-0020-platform-specific-layers-are-separate-libraries.md)),
and a config port by the application, which should not import `core` for a
type. Such a port cannot live in `core/src/lib/application/ports/`, so it
needs a library both sides can import.

`contracts` looks like that library, and it is the wrong one. It is the one
library of a context that every other context may import: the per-domain
constraint lets `domain:<a>` reach `domain:<a>`, `scope:shared` and
`type:contracts` ([TD-0003](./TD-0003-cross-domain-through-contracts.md),
[TD-0006](./TD-0006-boundaries-enforced-by-tags.md)), and the application
loads every context's modules into one container
([TD-0017](./TD-0017-inversify-is-the-container.md)). A storage port in
`orders/contracts` therefore makes this legal:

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
storage of `orders` behind the `orders` facade — a second public surface beside
the facade, which
[TD-0002](./TD-0002-facade-is-the-only-public-surface.md) forbids.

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
context has at most one `ports` library. The `domain` generator creates it
when `--layers` includes `ports`, or when the run writes an `infrastructure`
library and the context has none; a context with no platform adapter and no
config port needs none.

**It holds two kinds of ports.** The ports an `infrastructure-<platform>`
library of the same context implements (a storage, a device, a driver), and
the config ports the application implements (`OrdersConfigPort`). Both are
implemented outside `core` and consumed inside it. Every other port stays
where the placement table of
[TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md) puts
it: a port whose adapter lives in `core` stays in `core`, and the port of a
business-agnostic shared adapter stays in `shared/contracts`, so the shared
kernel has no `ports` library.

**Types and `$` tokens only.** The rule of
[TD-0001](./TD-0001-contracts-contain-types-only.md) applies to `type:ports`
unchanged: interfaces and type aliases, one `$` token per port by declaration
merging, a string `enum` where a signature needs a closed set; no class, no
function, no body, no `*.spec.ts`. Nothing is imported from the container
package: a token is typed with
`import type { ServiceToken } from '@tactical-ddd/core'` (TD-0017). A port's signatures
speak platform-neutral values — strings, numbers, `Uint8Array`, DTOs from
`contracts` — never a domain object, which the library cannot import, and
never a platform type (TD-0020).

**Files are `src/lib/<x>.port.ts`.** One port and its token per file,
re-exported from `src/index.ts`:

```ts
// libs/orders/ports/src/lib/draft-storage.port.ts
import type { ServiceToken } from '@tactical-ddd/core';

export interface DraftStoragePort {
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
}

export const DraftStoragePort = {
  $: Symbol.for('orders/DraftStoragePort') as ServiceToken<DraftStoragePort>,
};
```

A `.port.ts` in a context means "not published": it is either in
`core/src/lib/application/ports/` or in the `ports` library, and a `.port.ts`
named by another context is a violation wherever the file lives
([TD-0023](./TD-0023-a-files-role-is-in-its-name.md)).

**Only the context's own `core`, its `infrastructure-<platform>` libraries,
`type:testing` libraries and the application can import it.** In the
constraint table of TD-0006, `type:ports` may depend on `type:contracts` and
`type:ports`; the `type:core`, `type:infrastructure`, `type:testing` and
`type:app` rows list `type:ports`, because `core` consumes the port, an
infrastructure library implements it, a testing library doubles it, and the
application binds the adapter to it and implements the config ports. The
`type:features`, `type:ui`, `type:utils` and `type:contracts` rows do not: a
screen reaches its context through the facade, a helper has no reason to name a
port, and a `contracts` library that imported `ports` would publish it again.
The per-domain row lists `domain:<context>`, `scope:shared` and
`type:contracts`, never `type:ports`; since every constraint that matches a
project has to permit a dependency, `type:core` listing `type:ports` opens only
the context's own `ports`. A shared library cannot reach any context's
`ports`. The application carries no `domain:*` tag and sees every context's
`ports`, as the composition root has to.

**`contracts` is published language only.** A context's `contracts` holds the
facade interface and its token, the domain events, and the DTOs and enums
other contexts and screens read — nothing that an adapter or the application
implements.

**The manifest lists what the sources import.** The generator writes an empty
barrel and declares no package of its own; the library generator it builds on
adds `tslib`, as for every `tsc`-built library. `@tactical-ddd/core` is
declared with the first port, for its token's type; an `inversify` an earlier
release declared there is kept. `core`, `infrastructure-<platform>` and the application
declare `<prefix>/<context>-ports` from their first file that imports it, as
any sibling library: `workspace:*`, or `*` under npm, which has no workspace
protocol (TD-0017). `@nx/dependency-checks` reports a declaration no file uses
as well as a missing one, and `nx lint --fix` adds the missing one, so a
library the generator has just written declares no `ports` package yet.

## Rejected alternatives

- **The ports in `contracts`.** Every context can then import another
  context's storage port and inject it through the one container: no lint
  error, no resolution error, and a second public surface beside the facade.
- **A sub-path export of `contracts`** (`<prefix>/<context>-contracts/ports`).
  One project has one set of tags, and `@nx/enforce-module-boundaries` judges
  the project, not the entry point: lint cannot tell an import of the
  sub-path from an import of the published language. TD-0020 rejects sub-path
  exports for platform variants for the same reason.
- **Let `infrastructure-<platform>` import its own `core`** and keep the
  ports in `core/src/lib/application/ports/`. `type:infrastructure` would have
  to list `type:core`, which reopens what
  [TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md)
  closes; the `core` barrel would export its ports beside the module and the
  start hook, which widens the barrel TD-0017 narrows; and the application
  would still import `core` for the type of a config port.

## Consequences for code

- A context's `ports` library is `libs/<context>/ports`, named
  `<prefix>/<context>-ports`, tagged `scope:domain`, `domain:<context>`,
  `type:ports` and nothing else: no `platform:*` tag, no platform suffix, at
  most one per context.
- Every file under `libs/*/ports/src/lib/` is a `<x>.port.ts` holding one
  port and its `$` token; `src/index.ts` re-exports them. The library has no
  class, no function, no `*.spec.ts`, and imports only `contracts` libraries
  and `import type { ServiceToken } from '@tactical-ddd/core'`; its
  `package.json` declares `@tactical-ddd/core` once it holds a port — a
  type-only dependency — and nothing from `inversify`.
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
- `features`, `ui`, `utils` and `contracts` libraries, the shared kernel and
  every other context never import a `-ports` package.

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

- [TD-0001](./TD-0001-contracts-contain-types-only.md) — the "types, tokens and string enums only" rule `type:ports` follows
- [TD-0002](./TD-0002-facade-is-the-only-public-surface.md) — `contracts` publishes the facade and the published language, not the context's wiring seams
- [TD-0003](./TD-0003-cross-domain-through-contracts.md) — the per-domain silo that lets only `type:contracts` out of a context
- [TD-0006](./TD-0006-boundaries-enforced-by-tags.md) — the constraint table with the `type:ports` rows
- [TD-0017](./TD-0017-inversify-is-the-container.md) — the container, the `ServiceToken` type of a token and sibling declarations
- [TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md) — why an infrastructure library cannot import `core`
- [TD-0020](./TD-0020-platform-specific-layers-are-separate-libraries.md) — the platform libraries whose ports live here
- [TD-0021](./TD-0021-platform-boundaries-are-tag-rules.md) — why a `ports` library carries no `platform:*` tag
- [TD-0023](./TD-0023-a-files-role-is-in-its-name.md) — `.port.ts` means "not published"
- [TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md) — the placement table, rows 2 and 4
