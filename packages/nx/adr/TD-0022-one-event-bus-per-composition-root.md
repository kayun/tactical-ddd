# TD-0022 — One event bus per composition root, bound on the shared `EventBus.$` token

- **Status:** accepted
- **Date:** 2026-12-17
- **Scope:** the bus token in `libs/shared/contracts`, the one `DomainEventBus` each composition root creates and binds, the union that types it, where a fact is declared, who owns a long-lived subscription, and what the `shared-kernel` and `composition-root` generators write for it

## Context

The other records say what the bus is for and how it behaves.
[TD-0009](./TD-0009-notifications-go-to-the-bus.md) puts facts on the bus and
state in a watch; [TD-0014](./TD-0014-the-bus-carries-facts-only.md) states
the port and the guarantees of `DomainEventBus`;
[TD-0015](./TD-0015-announcing-is-not-part-of-the-write.md) makes the use case
the only publisher, after the save. This record restates none of it.

What is left is where the bus comes from: its DI token, which library holds
it, who calls `new DomainEventBus`, how many instances an application has, and
how the instance is typed. A use case that injects the bus needs all of that
answered before it has anything to inject.

The field evidence is one workspace scaffolded by this library. For months it
bound no bus at all; the only facts it declared, in an `auth` contracts
library, had neither a publisher nor a subscriber; and the first fact it tried
to put on the bus was a subsystem's lifecycle ("runtime started", "runtime
stopped") so that a second subsystem could start itself from it — coordination
with an order and a failure path, which the bus has neither of. Its own record
settled on one token in the shared kernel, one kernel bus per composition root,
facts declared with their first subscriber, and coordination kept off the bus.

## Decision

**The token is `EventBus.$` in `shared/contracts`, and the `shared-kernel`
generator writes it.** The file is
`libs/shared/contracts/src/lib/interfaces/event-bus.interface.ts`, beside the
`HttpTransport` port
([TD-0016](./TD-0016-one-resolver-per-endpoint.md)), exported from the
library's barrel:

```ts
import type {
  DomainEvent,
  EventBus as KernelEventBus,
  ServiceToken,
} from '@tactical-ddd/core';

export type { EventHandler } from '@tactical-ddd/core';

/** The kernel's bus port, under the name its token merges with (TD-0001). */
export type EventBus<TEvent extends DomainEvent = DomainEvent> =
  KernelEventBus<TEvent>;

export const EventBus = {
  $: Symbol.for('shared/EventBus') as ServiceToken<EventBus>,
};
```

The token follows [TD-0001](./TD-0001-contracts-contain-types-only.md) and
[TD-0017](./TD-0017-inversify-is-the-container.md). The type is an alias
rather than `export type { EventBus } from '@tactical-ddd/core'`, because a
re-exported name cannot merge with a local `const` (TypeScript reports TS2323).
Both imports are type-only. The file names no event and no domain, so it stays
in the shared kernel by
[TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md).

**Each composition root creates exactly one `DomainEventBus` and binds it once,
with `toConstantValue`, in `composition-root.ts`.** The `composition-root`
generator writes it, before the domain modules are loaded, so that every
module can inject `EventBus.$`:

```ts
import { DomainEventBus, type DomainEvent } from '@tactical-ddd/core';
import { EventBus } from '@acme/shared-contracts';

/** Every fact this application's bus carries: the publishers' event unions. */
export type AppEvent = never;

export const initAppContainer = (): AppContainer => {
  const container = new Container();

  const bus = new DomainEventBus<AppEvent>({
    onError: (error: unknown, event: DomainEvent) => {
      // Switch to the application's logger once it has one.
      console.error({ eventType: event.type, error });
    },
  });
  container.bind(EventBus.$).toConstantValue(bus);
  // … shared infrastructure, modules, start hooks (TD-0017)
};
```

The bus is the kernel's class, over its default `InMemoryEventTransport`, with
no workspace class around it. Its `onError` reports the event type and the
error; an application that binds a logger routes the same two fields through
it. The handler's `event` is typed `DomainEvent`, not `AppEvent`, so the
callback compiles while the union is `never`. The binding needs no cast: the
kernel port bounds `on`'s type parameter by `string` and its argument by
`TEvent['type']`, so a `DomainEventBus<AppEvent>` is assignable to the plain
`EventBus` the token carries, whatever the union holds.

The root binds the bus even before any fact exists. A use case that publishes
injects `EventBus.$` the day it is written, and an unbound token fails at the
first resolution, at run time; an idle bus costs one object. When the
workspace has no shared contracts library, the token does not exist yet: the
generator writes the bus lines commented out, so the root still compiles, and
warns that they are to be uncommented once `shared-kernel` has run. A
micro-frontend whose own root receives the host's bus binds that instance
rather than creating a second one (TD-0014). A root built on another container
binds the same token to the same single instance with that container's own
mechanism.

**The root types its bus by the union of the facts it carries.** `AppEvent` is
declared in `composition-root.ts` as the union of the `<Name>Event` unions the
application's publishers export from their `contracts`, and it is `never` until
the first fact. A root-level `bus.on(...)` is then checked against it: a type
string that is not in the union does not compile, which is how the union is
kept up to date. Domains do not see `AppEvent`: a publisher injects
`EventBus<ItsOwnEvents>` (TD-0014), a subscriber `EventBus<ThePublisherEvents>`.

**A fact is declared in the publisher's `contracts`, in the same change as its
first subscriber.** It goes to `libs/<publisher>/contracts/src/lib/events/<name>.event.ts`,
which exports each fact and the domain's union, and is re-exported from the
barrel:

```ts
import type { DomainEvent } from '@tactical-ddd/core';

export type OrderPlaced = DomainEvent<
  'orders.OrderPlaced',
  { orderId: string; lineCount: number }
>;

export type OrdersEvent = OrderPlaced;
```

The `type` literal is `<context>.<PastTenseFact>`: the publishing domain's
name, a dot, and the fact named as TD-0009 names it. One bus carries every
domain's facts, and two domains that both say `Created` would otherwise make
`on` narrow to a union of both. The payload holds primitives only — `string`,
`number`, `boolean`, `null` and readonly arrays of them — for every fact, not
only for those that may cross a boundary, so that replacing the transport never
changes a payload. A fact nobody subscribes to is not declared, and the
`domain` generator writes no `events` directory: the declaration arrives with
its consumer, and `AppEvent` gains the publisher's union in the same change.

**A long-lived subscription is made by a handler that a start hook starts, and
the hook's disposer ends it.** The subscribing domain's `core` holds an
`*EventHandler` (TD-0009) that injects the bus typed by the publisher's union
and returns the `Unsubscribe` from `start()`; `start<Name>(container)` calls it
and calls the result in the function it returns (TD-0017):

```ts
@injectable()
export class IssueInvoiceOnOrderPlacedEventHandler {
  constructor(
    @inject(EventBus.$) private readonly bus: EventBus<OrdersEvent>,
    @inject(IssueInvoiceUseCase) private readonly issue: IssueInvoiceUseCase,
  ) {}

  start(): Unsubscribe {
    return this.bus.on('orders.OrderPlaced', ({ orderId }) =>
      this.issue.execute(orderId),
    );
  }
}

export const startBilling = (container: Container): (() => void) => {
  const stop = container.get(IssueInvoiceOnOrderPlacedEventHandler).start();
  return () => stop();
};
```

A subscription that needs nothing injected is made in `initAppContainer` on the
local `bus`, and its `Unsubscribe` joins the root's disposers, so `dispose`
ends it in reverse order with the start hooks. No subscription is made in a
constructor, a module definition or at import time.

**Commands, queries and coordination never go on the bus.** A request is a
facade call ([TD-0010](./TD-0010-commands-return-no-data.md)), state is a watch
(TD-0009). Coordination — which subsystem starts first, which stops when
another fails — is an order, and an order lives where it can be read in one
place: in `initAppContainer`, which loads, starts and disposes in sequence, or
in an orchestrating actor a start hook starts. A `*Started` or `*Stopped` fact
whose subscriber starts or stops another subsystem is that order scattered over
subscribers that cannot see each other.

## Rejected alternatives

- **An app-local token per composition root.** Every library that publishes or
  subscribes would need the token of each application it runs in, and the
  tokens would drift between roots. The token is business-agnostic, so it
  belongs in the shared kernel; typing it by one application's union is
  impossible there, because `shared/contracts` names no fact.
- **A workspace class around `DomainEventBus`** (`AppEventBus`,
  `extends DomainEventBus`). It adds nothing the kernel does not guarantee and
  becomes a second test double that can drift from the production class
  (TD-0014, rule 5). A decorator that implements exactly the kernel port and
  wraps the one instance in the root — TD-0014's answer to wildcard logging —
  is not a second bus.
- **A framework emitter as the domain bus** (`EventEmitter2`, Node's
  `EventEmitter`, `mitt`, DOM `CustomEvent`). Untyped per event, without the
  kernel's error isolation or ordering, and tied to a runtime a framework-free
  `core` must not depend on. An emitter may carry an application-local signal
  inside one app; it never carries a fact declared in `contracts`.
- **Declaring facts ahead of a subscriber**, or with a subscriber that only
  logs them. A fact with no consumer is dead published language that every
  later change must keep compatible; the field workspace deleted exactly such
  a file.
- **Binding the bus only once a root has a publisher.** The generator cannot
  know when that happens, and the failure moves from compile time to the first
  resolution of `EventBus.$` at run time.
- **Lifecycle facts that start and stop subsystems.** The first design in the
  field workspace; rejected for the reasons under coordination above.

## Consequences for code

- `libs/shared/contracts/src/lib/interfaces/event-bus.interface.ts` holds the
  `EventBus` alias, the `EventHandler` re-export and the `EventBus.$` token,
  and nothing else; the barrel exports it. `shared/contracts` declares
  `@tactical-ddd/core` in its `package.json`, as it declares `inversify`,
  because `@nx/dependency-checks` counts type-only imports.
- A class that publishes or subscribes injects `@inject(EventBus.$)`, typed
  `EventBus<…>` from `shared/contracts` with the facts it handles; it never
  constructs a bus.
- `composition-root.ts` holds `export type AppEvent`, one
  `new DomainEventBus<AppEvent>({ onError })` and one
  `container.bind(EventBus.$).toConstantValue(bus)`, with no cast, before
  `container.load(…)`. The `composition-root` generator writes the three in a
  root it creates, live when the workspace has a shared contracts library and
  commented out when it has none, and then declares `@tactical-ddd/core` and
  the shared contracts library in the application's `package.json` as TD-0017
  declares the others. It does not rewrite a root that exists; for one without
  `EventBus.$` its warning names the lines to add by hand.
- `onError` reports `event.type` and the error, through the application's
  logger once it has one. It receives the error of a failed handler while the
  remaining handlers still run; when `onError` itself throws, the bus rethrows
  that error in a microtask and keeps delivering, as it does by default without
  `onError`.
- The constructor takes `EventBusOptions` from `@tactical-ddd/core`: `onError`
  and `transport`. Without `transport` the bus runs over
  `InMemoryEventTransport`; an application that must reach past one JavaScript
  context passes its own `EventTransport` adapter here, at the one
  `new DomainEventBus`, and changes nothing else
  ([TD-0014](./TD-0014-the-bus-carries-facts-only.md)).
- `new DomainEventBus` appears in a composition root and in specs — and in a
  `type:testing` library, a test-time composition root
  ([TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md))
  — and nowhere else.
- A new fact is a type in `libs/<publisher>/contracts/src/lib/events/<name>.event.ts`
  named `'<context>.<PastTenseFact>'`, with a primitive payload, added in the
  change that adds its first `bus.on(` and the publisher's union to `AppEvent`.
- A subscription lives in an `*EventHandler` whose `start()` returns
  `Unsubscribe`, started by `start<Name>` and stopped by its disposer, or in
  `initAppContainer` with its `Unsubscribe` among the disposers.
- Start and stop order is written in `initAppContainer` or in an orchestrating
  actor, never inferred from facts.

## Signals you are violating it

- `new DomainEventBus(` in a `libs/**` file that is neither a `*.spec.ts` nor
  in a `type:testing` library, or twice in one `composition-root.ts`.
- `Symbol.for('shared/EventBus')` outside
  `libs/shared/contracts/src/lib/interfaces/event-bus.interface.ts`, or a
  second bus token (`AppEventBus`, `<Name>EventBus.$`) in an app or a domain.
- `bind(EventBus.$)` in a `ContainerModule` or anywhere but
  `composition-root.ts` — a `toConstantValue` double in a `*.module.spec.ts`,
  which [TD-0017](./TD-0017-inversify-is-the-container.md) prescribes for a
  token the module does not bind, excepted.
- `new DomainEventBus(` without `onError`, or an `onError` that drops
  `event.type`.
- `extends DomainEventBus`, or a class implementing `EventBus` with a method
  the kernel port does not have.
- A `*.event.ts` whose `type` literal appears in no `.on('` call in the
  workspace; a `type` literal without the `<context>.` prefix; a payload field
  typed `Date`, a class, a value object or an entity.
- `.on(` in a constructor, in a `ContainerModule` callback, or in a start hook
  whose returned disposer does not call what `.on(` returned.
- A fact named `*Request`, `*Command`, `*Query`, or a `*Started`/`*Stopped`
  fact whose handler calls `start`, `stop` or `init` on another subsystem.
- `EventEmitter2`, `from 'events'` or `mitt` imported in a `core` or
  `contracts` library.

## Related

- [TD-0014](./TD-0014-the-bus-carries-facts-only.md) — the port and the guarantees of the instance this record places
- [TD-0009](./TD-0009-notifications-go-to-the-bus.md) — what a fact is, the `*EventHandler` naming, who owns a subscription's lifetime
- [TD-0015](./TD-0015-announcing-is-not-part-of-the-write.md) — the use case publishes, after the save
- [TD-0017](./TD-0017-inversify-is-the-container.md) — the composition root, the start hook and its disposer, the token shape
- [TD-0001](./TD-0001-contracts-contain-types-only.md) — the token and the type-only imports the shared file makes
- [TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md) — why the token may live in `shared/contracts` and no fact may
- [TD-0010](./TD-0010-commands-return-no-data.md) — why a request is a facade call, not a message
- [TD-0016](./TD-0016-one-resolver-per-endpoint.md) — the `HttpTransport` port the token file sits beside
- [TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md) — the `type:testing` library as a test-time composition root
