# TD-0001 — Contracts contain types only

- **Status:** accepted
- **Date:** 2026-08-09
- **Scope:** every `type:contracts` library — `shared/contracts` and `<domain>/contracts`

## Context

A domain's published language has to be consumable by other domains and by the
UI without dragging in the code that implements it. If a contracts library also
holds runtime code, then importing a single type pulls a module graph behind it:
the consumer inherits transitive dependencies it never asked for, bundlers can
no longer treat the library as side-effect free, and two domains that import
each other's types can form a runtime cycle out of what should have been a
compile-time-only relationship.

Dependency injection, however, needs a runtime value to key bindings by. That is
the one thing a pure type cannot provide. A closed set of published values — the
statuses a command may resolve to, the kinds a failure may have — is the other
place a consumer needs both a type to check against and a value to compare with.

Neither of these is _behaviour_. A token and an enum are inert constants: no
side effects, no transitive imports, nothing to test. The rule this layer needs
is therefore "no behaviour", not "no emitted JavaScript". Contracts libraries are
compiled by `tsc` like every other library in the workspace, and are almost never
published on their own, so whether a construct survives type-stripping is not a
constraint here.

## Decision

A `type:contracts` library exports **types and interfaces**, plus two kinds of
**inert constants**: **DI tokens** and **string `enum`s**. Nothing else has a
runtime shape.

Tokens use declaration merging so that one name serves as both the type and the
token. The example is the transport port of `shared/contracts`
([TD-0016](./TD-0016-one-resolver-per-endpoint.md)):

```ts
// libs/shared/contracts/src/lib/interfaces/http-transport.interface.ts
import type { HttpTransport as KernelHttpTransport } from '@tactical-ddd/core';
import type { ServiceIdentifier } from 'inversify';

export type HttpTransport = KernelHttpTransport;

export const HttpTransport = {
  $: Symbol.for('shared/HttpTransport') as ServiceIdentifier<HttpTransport>,
};
```

The type is an alias of the kernel's port rather than a re-export, because a
re-exported name cannot merge with a local `const`
([TD-0022](./TD-0022-one-event-bus-per-composition-root.md)). Both imports are
type-only, so the file holds a type and an inert token and nothing else.

The `ServiceIdentifier` cast comes from a type-only import of the container
package ([TD-0017](./TD-0017-inversify-is-the-container.md)); it emits nothing
and ties the token to the type it keys, so a resolution site needs no generic.

Enums name a closed set of values that crosses the boundary, so that a consumer
can `switch` exhaustively and a typo is a compile error:

```ts
export enum VerifyStatus {
  Verified = 'verified',
  Rejected = 'rejected',
}
```

## Rejected alternatives

- **Abstract classes as contracts.** Forces inheritance on implementers, emits
  runtime code, and makes test doubles heavier than an object literal.
- **No contracts layer; depend on interfaces declared in `core`.** Importing a
  type would drag the implementation library into the consumer's graph — the
  exact coupling this layer exists to prevent.
- **`.d.ts`-only libraries.** Truly zero runtime, but leaves nowhere to declare
  DI tokens, pushing them into `core` where consumers cannot reach them.
- **`as const` objects instead of `enum`.** Erasable, and structurally typed, so
  a raw `'verified'` from a JSON payload is accepted without a cast. But it
  costs two declarations per set and `typeof X.Member` in every generic
  position, for a guarantee — running unbuilt under a type-stripping runtime —
  that a compiled, unpublished library never needs. Revisit if TypeScript
  itself stops emitting enums (`erasableSyntaxOnly` becoming the default); the
  migration is mechanical.

## Consequences for code

- No `class`, no `function`, no `namespace` with a body in contracts. The only
  values are DI tokens and enums.
- Enums are **string enums**: every member has an explicit string initializer.
  A numeric enum accepts any `number`, emits a reverse mapping, and renumbers
  itself when a member is inserted — none of which a published value set can
  afford. `const enum` is not used: it is incompatible with `isolatedModules`.
- A port and its token live in the same file, under the same name, and the
  token is cast to `ServiceIdentifier<T>` with
  `import type { ServiceIdentifier } from 'inversify'` — the only import from
  the container package a contracts library may make, and the reason its
  `package.json` declares `inversify` (type-only imports count for
  `@nx/dependency-checks`).
- Contracts libraries have no `*.spec.ts`: there is no behaviour to test. Type
  expectations, if needed, are asserted with `@ts-expect-error`.
- Errors thrown across a boundary are declared or re-exported here as types;
  the classes that construct them live in `core` (domain errors) or in the
  kernel. `shared/contracts` re-exports the kernel's `HttpError` type-only, and
  code that tests `instanceof HttpError` imports the class from
  `@tactical-ddd/core`
  ([TD-0027](./TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md)).

## Signals you are violating it

- A contracts library imports anything but another `type:contracts` library
  and type-only imports of `@tactical-ddd/core` (kernel types) and of
  `inversify` (`ServiceIdentifier`).
- `import { … } from 'inversify'` without `type` in a contracts library.
- The `class` or `function` keyword appears in one.
- An enum with a numeric member, or an enum used as a namespace for helpers.
- A DI token is declared in `core` next to its implementation.
- A contracts library grows a spec file that asserts behaviour rather than types.

## Related

- [TD-0002](./TD-0002-facade-is-the-only-public-surface.md) — what contracts publish
- [TD-0003](./TD-0003-cross-domain-through-contracts.md) — why other domains only see this layer
- [TD-0010](./TD-0010-commands-return-no-data.md) — the status enums that outcomes are built from
- [TD-0016](./TD-0016-one-resolver-per-endpoint.md) — the `HttpTransport` port the token example shows
- [TD-0017](./TD-0017-inversify-is-the-container.md) — the container the token is typed for
- [TD-0022](./TD-0022-one-event-bus-per-composition-root.md) — the other shared token of the same shape, and why the type is an alias
- [TD-0027](./TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md) — the kernel `HttpError` re-exported type-only
