# TD-0002 — A domain's only public surface is its facade

- **Status:** accepted
- **Date:** 2026-08-09
- **Scope:** `<domain>/contracts` (interface and the role interfaces it is the intersection of), `<domain>/core` (implementation and barrel); the context's `ports` library is not public surface

## Context

A bounded domain accumulates dozens of use cases, entities, ports and adapters.
If consumers may reach any of them, three things follow: every internal rename
becomes a breaking change for other teams; the domain loses the ability to
change the granularity of its operations (splitting one use case into two breaks
callers); and invariants that span several operations have nowhere to live,
because callers assemble the sequence themselves.

TypeScript cannot hide exported symbols across libraries. The boundary therefore
has to be drawn by what the barrel exports, and that choice has to be explicit.

## Decision

Each domain declares `<Name>Facade` in its `contracts` and implements it as
`Core<Name>Facade` in `core/src/lib/application`. The `core` barrel exports the
domain's DI container module and its start hook — nothing else. The facade
implementation is bound to the facade token inside the module, so no consumer
ever needs the class.

**`contracts` publishes; `ports` wires.** A context's `contracts` publishes its
facade interface and token, its domain events, and the DTOs and enums other
contexts and screens read. The seams the context uses to wire itself — a port
an `infrastructure-<platform>` library implements, a config port the
application implements — are declared in its `ports` library, which another
context cannot import
([TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md)). A
`ports` library is therefore not public surface.

**Roles narrow the facade for a consumer; they are not entry points.** The
facade may be the intersection of role interfaces declared beside it, in the
facade's `.interface.ts`, each written with `Facade`
([TD-0008](./TD-0008-value-and-freshness-are-one-state.md)). The facade stays a
`type` alias, as `Facade` itself is: an alias has no body, so no member can be
declared on the facade outside a role:

```ts
// orders/contracts/src/lib/interfaces/orders-facade.interface.ts
import type { ServiceIdentifier } from 'inversify';
import type { Facade, Query, Watch, Command } from '@tactical-ddd/core';

export type OrdersCatalog = Facade<{
  queries: { products(): Query<ProductDto[]> };
  watches: { cart$: Watch<CartDto> };
}>;
export type OrdersCheckout = Facade<{
  commands: { placeOrder(input: PlaceOrderDto): Command };
}>;
export type OrdersFacade = OrdersCatalog & OrdersCheckout;
export const OrdersFacade = {
  $: Symbol.for('orders/OrdersFacade') as ServiceIdentifier<OrdersFacade>,
};
```

A consumer that only browses asks for the facade and sees one role of it:

```ts
@injectable()
export class CatalogStore {
  constructor(
    @inject(OrdersFacade.$) private readonly catalog: OrdersCatalog,
  ) {}
}
```

A role carries no token and no implementation of its own.
`Core<Name>Facade implements <Name>Facade` stays the only class and the only
binding, and every role a consumer types its field with resolves to it. The
facade's full capability is the union of its roles, stated in one place.

Use cases, entities, value objects, ports and adapters are internal, regardless
of the fact that a determined consumer could deep-import them.

## Rejected alternatives

- **Export use cases directly.** Their number and shape are implementation
  detail; consumers would depend on the domain's internal decomposition.
- **Several entry points per domain (a token or an implementation per
  feature).** Consumers then need to know which one holds what, and the domain
  has no single place to state its full capability. Role interfaces are not
  that: a role has no token to resolve and no class to bind, every role
  resolves to the same `Core<Name>Facade`, so cross-cutting behaviour still has
  one place and `<Name>Facade` still states everything. Splitting queries from
  commands is a refinement _inside_ the facade, not a second entry point.
- **Expose the container and let consumers resolve what they like.** Turns the DI
  container into the public API and makes every internal binding a contract.

## Consequences for code

- `<domain>/core/src/index.ts` exports `<name>CoreModule` and `start<Name>`
  from `core/src/lib/<name>-core.module.ts`
  ([TD-0017](./TD-0017-inversify-is-the-container.md)). `Core<Name>Facade`
  stays inside the library; adding it, or a per-use-case export, to the barrel
  is a design change, not a convenience.
- Inside the domain, use cases compose other **use cases and ports** — never the
  facade. Calling the facade from within would invert the direction of the
  boundary and invite re-entrancy.
- Cross-cutting behaviour that must apply to every operation (logging,
  permission checks) belongs in the facade implementation, because it is the only
  place all operations pass through.
- The facade is an interface first: consumers depend on the type from
  `contracts`, and receive the implementation via DI at the composition root.
- A `contracts` barrel exports no `*.port.ts` and no config port (TD-0024).
- Role interfaces live in the facade's `.interface.ts`, each declared with
  `Facade<{…}>` (TD-0008). They carry no `$`, and no class `implements` one
  alone. `<Name>Facade` is their intersection,
  `type <Name>Facade = <RoleA> & <RoleB>`, never an `interface` that extends
  them. A consumer that needs
  one role injects `<Name>Facade.$` into a field typed by that role.

## Signals you are violating it

- A consumer imports a symbol whose file name ends in `.use-case`, `.entity`
  or `.repository`, or a consumer outside the context imports one ending in
  `.port` — the application excepted, for a config port it implements and
  binds from the context's `ports` library or from a `shared/infrastructure*`
  barrel
  ([TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md),
  rows 4 and 6).
- A `*ConfigPort` or a `*StoragePort` exported from a `contracts` barrel.
- `from '<prefix>/<other>-ports'` in a file of a context — an import of
  another context's `ports` library.
- The `core` barrel lists more than the container module and the start hook —
  a `.facade`, `.use-case` or `.port` file among them.
- A use case injects `<Name>Facade`.
- A second facade token (a second `<X>Facade.$`, or a second
  `Symbol.for('<context>/…Facade')`) in one context's `contracts`, or a second
  `Core*Facade` class (`*.facade.ts`) in one context — a port's `$` token in
  `core` or `ports` is not one (TD-0024, TD-0025); a role interface with its own
  token (`Symbol.for(` beside a role, or `<Role>.$`); `interface <Name>Facade`
  instead of `type <Name>Facade =`.
- `@inject(<B>Facade.$)` in A's `core` and `@inject(<A>Facade.$)` in B's — the
  container fails to resolve the first of the two, and no project cycle forms,
  so lint stays silent
  ([TD-0003](./TD-0003-cross-domain-through-contracts.md)).

## Related

- [TD-0001](./TD-0001-contracts-contain-types-only.md) — where the interface lives
- [TD-0008](./TD-0008-value-and-freshness-are-one-state.md) — how a read is typed; slices and roles narrow a facade
- [TD-0004](./TD-0004-inward-dependencies-inside-core.md) — how `core` is arranged behind it
- [TD-0017](./TD-0017-inversify-is-the-container.md) — the module and the start hook the barrel exports
- [TD-0003](./TD-0003-cross-domain-through-contracts.md) — why two facades must not inject each other
- [TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md) — the `ports` library: the wiring seams that are not public surface
- [TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md) — where the config ports the application binds are declared
