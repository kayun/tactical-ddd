[![npm version](https://img.shields.io/npm/v/@tactical-ddd/lit)](https://www.npmjs.com/package/@tactical-ddd/lit)
[![npm downloads](https://img.shields.io/npm/dm/@tactical-ddd/lit)](https://www.npmjs.com/package/@tactical-ddd/lit)
[![license](https://img.shields.io/npm/l/@tactical-ddd/lit)](https://github.com/kayun/tactical-ddd/blob/main/LICENSE)
[![CI](https://github.com/kayun/tactical-ddd/actions/workflows/ci.yml/badge.svg)](https://github.com/kayun/tactical-ddd/actions/workflows/ci.yml)
[![codecov](https://codecov.io/gh/kayun/tactical-ddd/branch/main/graph/badge.svg)](https://codecov.io/gh/kayun/tactical-ddd)

# @tactical-ddd/lit

`@tactical-ddd/lit` is the Lit layer of the `@tactical-ddd` ecosystem — shared, domain-agnostic reactive controllers for web components in applications structured around Domain-Driven Design (DDD) and Clean Architecture.

It is the counterpart of [`@tactical-ddd/react`](https://www.npmjs.com/package/@tactical-ddd/react) and [`@tactical-ddd/vue`](https://www.npmjs.com/package/@tactical-ddd/vue): the same subscriptions and the same bridge to the container, in the form Lit composes behaviour with — a [reactive controller](https://lit.dev/docs/composition/controllers/) instead of a hook or a composable.

## Philosophy

In a DDD / Clean Architecture workspace, business logic lives inside isolated domains and the framework details stay at the edges. This package is the **shared Lit kernel** that sits beneath those domains:

- It holds only generic, reusable primitives — never business logic tied to a specific domain.
- Domains and feature layers (`libs/[domain]/features`) may import from it; it must never import back from any domain.
- Everything here is framework-presentation glue, keeping the domain `core` layers pure and free of Lit.

What ships today:

- [`ObservedController`](#observedcontroller) — subscribes an element to a domain stream and re-renders it on every value.
- [`WatchController`](#watchcontroller) — the same for a facade's watch, collapsing "nothing has arrived yet" into `loading`.
- [`provideContainer` / `InjectionController`](#dependency-injection) — the bridge to the application's inversify container: provide it once, resolve a facade by its token.

No decorators are involved, so the package works the same with TypeScript's experimental decorators, standard decorators, or none.

## Installation

```bash
npm install @tactical-ddd/lit
# peer dependencies
npm install lit @lit/context inversify @tactical-ddd/core
```

`lit` is imported for its types only. `@tactical-ddd/core` supplies the stream
contract and the `Loadable` states, `@lit/context` carries the container
through the tree; none of them is bundled.

Requires Lit `>= 3` and `@lit/context` `>= 1.1`.

## Controllers

### ObservedController

A domain publishes changing data as a stream — a facade's watch, an XState actor, an observable. An element needs the current value of that stream and an update whenever it changes, without owning the subscription lifecycle or reaching for a stream library of its own.

`ObservedController` is that bridge: it subscribes when the host is connected, requests an update on every value, and unsubscribes when the host is disconnected.

```ts
new ObservedController<T>(
  host: ReactiveControllerHost,
  source: () => Subscribable<T>,
  deps?: () => readonly unknown[],
);

controller.value; // T | undefined
```

```ts
import { html, LitElement } from 'lit';
import { InjectionController, ObservedController } from '@tactical-ddd/lit';

class BeneficiaryList extends LitElement {
  private readonly facade = new InjectionController(
    this,
    BeneficiariesFacade.$,
  );

  private readonly beneficiaries = new ObservedController(this, () =>
    this.facade.value.observeAll(),
  );

  override render() {
    const beneficiaries = this.beneficiaries.value;

    return beneficiaries === undefined
      ? html`<x-spinner></x-spinner>`
      : html`<x-list .items=${beneficiaries}></x-list>`;
  }
}
```

A stream that depends on a property names it in `deps`:

```ts
class BeneficiaryCard extends LitElement {
  static override properties = { beneficiaryId: {} };

  declare beneficiaryId: string;

  private readonly facade = new InjectionController(
    this,
    BeneficiariesFacade.$,
  );

  private readonly beneficiary = new ObservedController(
    this,
    () => this.facade.value.observeById(this.beneficiaryId),
    () => [this.beneficiaryId],
  );
}
```

Worth knowing:

- **`undefined` means "nothing has arrived yet"** — which is not the same as an empty array. A stream that replays its current state to new subscribers (as a watch does) resolves this before the first render.
- **The source is a function, not a stream.** A controller is created with the element, before it is connected — and the container is only reachable from a connected element. The function runs when the host connects.
- **`deps` says when the source is a different one.** It is read on every update and compared item by item, like a dependency list: a change resubscribes. Without `deps` the source is built once per connection, however often the element updates.
- **Changing a dep forgets the previous value** within the same update. Otherwise an element would go on showing data belonging to the argument it has moved on from, which reads as a wrong answer rather than as a pending one.
- **A connection is a mount.** Disconnecting ends the subscription; connecting the same element again subscribes from nothing and renders again.
- **Failures belong to the source, not to the controller.** It subscribes with a value callback only: an error delivered to the observer would end the subscription for good and the element would silently stop updating. Model failure as part of the value (see [`Loadable`](https://www.npmjs.com/package/@tactical-ddd/core)) or catch it where the stream is built.
- **Any `Subscribable` works** — an rxjs `Observable`, an XState actor, a hand-rolled emitter — because the contract is structural and this package depends on none of them.

### WatchController

A facade publishes changing data as a watch — a stream of [`Loadable`](https://www.npmjs.com/package/@tactical-ddd/core) states. Consuming it with `ObservedController` leaves a template checking `undefined` as well as `status`, and that `undefined` is not a state of the data: it means no state has arrived yet.

Since that says nothing beyond what `LoadStatus.Loading` already says, `WatchController` collapses the two and its `value` is never `undefined`:

```ts
new WatchController<T>(
  host: ReactiveControllerHost,
  source: () => Watch<T>,
  deps?: () => readonly unknown[],
);

controller.value; // Loadable<T>
```

```ts
import { html, LitElement } from 'lit';
import { LoadStatus } from '@tactical-ddd/core';
import { InjectionController, WatchController } from '@tactical-ddd/lit';

class BeneficiaryList extends LitElement {
  private readonly facade = new InjectionController(
    this,
    BeneficiariesFacade.$,
  );

  private readonly beneficiaries = new WatchController(this, () =>
    this.facade.value.observeAll(),
  );

  override render() {
    const state = this.beneficiaries.value;

    switch (state.status) {
      case LoadStatus.Loading:
        return html`<x-spinner></x-spinner>`;
      case LoadStatus.Ready:
        return html`<x-list
          .items=${state.value}
          ?refreshing=${state.stale}
        ></x-list>`;
      case LoadStatus.Failed:
        // Old data beats an empty screen.
        return state.value !== undefined
          ? html`<x-list .items=${state.value} .error=${state.reason}></x-list>`
          : html`<x-failure .reason=${state.reason}></x-failure>`;
    }
  }
}
```

Worth knowing:

- **One thing to check, not two.** A template branches on `status` alone, so the loading case cannot be forgotten and `value` cannot be read in a state that has none.
- **The loading state is a shared constant.** A fresh object per read would break reference equality for anything memoising on it (`guard`, a child element's property), so the same `{ status: LoadStatus.Loading }` is returned every time — including after a dep changes.
- **Changing a dep returns to loading**, because the previous state described data the caller has moved on from.
- **Use `ObservedController` for streams that are not watches** — an XState actor, a notification, anything not carrying a `Loadable`. There `undefined` is meaningful and should stay visible.

## Dependency injection

The architecture keeps exactly one inversify `Container` per application,
created by `initAppContainer()` in the composition root (TD-0017).
`provideContainer` hands it to an element and everything below it, across
shadow roots, and `InjectionController` resolves tokens from it:

```ts
// apps/shop/src/main.ts
import { provideContainer } from '@tactical-ddd/lit';
import { initAppContainer } from './composition-root';

const app = initAppContainer();

provideContainer(document.body, app.container);

// After the container, not before it: an element already in the document is
// connected — and injects — the moment its class is defined.
await import('./app-root');
```

```ts
import { InjectionController } from '@tactical-ddd/lit';
import { OrdersFacade } from '@my-org/orders-contracts';

class OrderList extends LitElement {
  private readonly orders = new InjectionController(this, OrdersFacade.$);

  private submit() {
    void (this.orders.value.place(/* … */));
  }
}
```

- `provideContainer(element, container)` provides the container under the
  exported `DI_CONTAINER` context, through
  [`@lit/context`](https://lit.dev/docs/data/context/). It is an ordinary
  context: an application can provide it with `ContextProvider` or `@provide`,
  and consume it with `@consume({ context: DI_CONTAINER })`, itself.
- `InjectionController.value` resolves the token on first read and keeps the
  result until the host is disconnected. The token is a `ServiceIdentifier<T>`
  from `contracts`, so the result is typed without a type argument.
- Read `value` from a connected element — in `render`, in an event handler, or
  in the `source` of a controller — never in a field initialiser. Because it
  resolves on read, the order in which controllers are declared does not
  matter.
- `InjectionHost` is the host an `InjectionController` takes
  (`ReactiveControllerHost & HTMLElement`). A workspace generated with
  `--preset=lit` extends the controller once per domain — `<Name>FacadeController`
  in the `features` library — so an element writes
  `new OrdersFacadeController(this)` and never names the token.
- Without a provider above the element, `value` throws a message naming the
  fix. Providing the container after an element has already tried to resolve
  it is that same failure, hence the import order above.

`inversify` (v8) is a peer dependency: the bridge imports its types, and the
container it resolves from is the application's own. Nothing in `features`
creates a `Container` or binds a class from `core`.

## Running unit tests

Run `nx test @tactical-ddd/lit` to execute the unit tests via [Vitest](https://vitest.dev/).
