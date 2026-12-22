# TD-0008 — Value and freshness are one state

- **Status:** accepted
- **Date:** 2026-08-11
- **Scope:** facade methods declared in `<domain>/contracts`, the adapter in `<domain>/core/src/lib/infrastructure/` that builds the `Loadable` they return, and the `ui`/`features` code that consumes them

## Context

A screen showing data held elsewhere never has just a value. It has a value and
how much that value can be trusted right now: nothing yet, something being
refreshed, something whose refresh just failed. The UI has to render all of it.

Expressed as independent fields — `value`, `isLoading`, `error` — that state
allows combinations that cannot happen (loading and failed at once, an error with
no request in flight) and leaves the interesting ones unnamed: "there is data and
a refresh is running" is a pair of booleans no type mentions. Every screen
re-derives the rules from scratch, and they drift: one flashes a spinner over
data it already has, the next blanks the list when a refresh fails, a third
renders `value!` in a branch where it happens to be defined today.

Leaving the state out of the facade entirely has a worse outcome. A read typed
`Promise<T>` that throws on failure can express neither "still loading" nor
"stale" nor "failed but here is the last value", so the UI rebuilds all of it
around the call — in practice by reaching for the cache library's own hook. The
library's result type then becomes the domain's de facto contract, and swapping
the library means editing every screen.

But not every read wants this. A use case in another domain asking "is a PIN
set?" needs a value, once; handing it a stream forces subscribe-read-unsubscribe
around a single answer, and handing it a union forces it to unwrap freshness it
has no use for. Reads split by nature — continuous versus point-in-time — and the
split does not follow the consumer: a state machine legitimately watches, and a
screen legitimately asks.

## Decision

A facade declares its methods in three groups, using `Facade` from
[`@tactical-ddd/core`](https://www.npmjs.com/package/@tactical-ddd/core) — or
each role interface it is the intersection of does
([TD-0002](./TD-0002-facade-is-the-only-public-surface.md)):

```ts
// @tactical-ddd/core — the three method types (the outcome bound is TD-0010's)
export type Query<TResult> = Promise<TResult>; // the value as of now; rejects on failure
export type Watch<TValue> = Subscribable<Loadable<TValue>>; // and every later one
export type Command<TOutcome = void> = Promise<TOutcome>; // a write: nothing, or how it went
```

Data that is rendered, or reacted to as it changes, is published as a **watch**,
and its state is one closed union from the kernel — value and freshness
inseparable:

```ts
export type Loadable<T> =
  | Readonly<{ status: LoadStatus.Loading }>
  | Readonly<{ status: LoadStatus.Ready; value: T; stale: boolean }>
  | Readonly<{ status: LoadStatus.Failed; reason: LoadFailure; value?: T }>;
```

`LoadFailure` is `{ kind: LoadFailureKind; message: string; cause?: unknown }`,
where the kind names what the caller can do about it (`Unavailable`,
`Retryable`, `Rejected`, `Unknown`) rather than where it broke.

A read taken at a point in time stays a **query**: `Promise<T>`, reporting
failure by rejecting. `Loadable` never appears on one, because a single answer has
no freshness to report.

```ts
// <domain>/contracts
export type BeneficiariesFacade = Facade<{
  queries: { findOne(id: string): Query<Beneficiary | null> };
  watches: { observeAll(): Watch<Beneficiary[]> };
  commands: { rename(id: string, name: string): Command };
}>;
```

```tsx
// <domain>/features — a screen
const facade = useBeneficiariesFacade();
const source = useMemo(() => facade.observeAll(), [facade]);
const state = useWatch(source);

switch (state.status) {
  case LoadStatus.Loading:
    return <Spinner />;
  case LoadStatus.Ready:
    return <List items={state.value} refreshing={state.stale} />;
  case LoadStatus.Failed:
    // Old data beats an empty screen.
    return state.value === undefined ? (
      <Error reason={state.reason} />
    ) : (
      <List items={state.value} error={state.reason} />
    );
}
```

`useWatch` (`@tactical-ddd/react`, `@tactical-ddd/vue`; `WatchController` in
`@tactical-ddd/lit`) returns `LoadStatus.Loading` until the first value
arrives, so a screen switches on one union and nothing else.

One watch carries the first load and every later change, so the UI never needs a
second flag to tell "loading" from "reloading" — that difference is what `stale`
says. Where the later changes come from is the domain's business: a cache
observer, a local database change feed, a socket. The screen cannot tell, and
does not subscribe twice.

**`Loadable` is a boundary type with one owner.** It is created at the
domain's reading edge: the adapter of a state port or a query port, in
`core/src/lib/infrastructure/`
([TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md)).
That adapter builds each state with the kernel constructors `loading()`,
`ready(value, stale?)` and `failed(reason, value?)`. The facade returns the
port's watch unchanged; the one thing it may do to a watch is combine another
domain's into its own projection. The consumer either renders it (the UI,
whose job is displaying state) or destructures it on entry and passes the
value inward. No entity, value object, use case or repository port takes or
returns a `Loadable`.

## Rejected alternatives

- **`value` + `isLoading` + `error` as separate fields.** The impossible
  combinations are representable and the boolean set keeps growing
  (`isLoading`, `isFetching`, `isRefetching`) as new cases are discovered.
- **`Promise<T>` for every read, throwing on failure.** No place for freshness,
  and a failure discards the last known value. The UI ends up owning the state
  the domain refused to model.
- **A stream for every read.** The mirror mistake. A use case that needs one
  value has to subscribe, take the first `ready`, and unsubscribe — at every call
  site — and reads that have no stream behind them at all (`isPinSet`,
  `getAccessToken`) get a single-element stream invented for them.
- **Returning the cache library's result type** (`QueryObserverResult`,
  `UseQueryResult`). Makes a third-party type the published contract, spreads the
  library across every screen, and puts a runtime dependency in `contracts`,
  which [TD-0001](./TD-0001-contracts-contain-types-only.md) forbids.
- **A status field beside an always-optional value** (`{ status, value?: T }`).
  Reads like the union but does not narrow: the compiler stops forcing each case
  to be handled, which was the point.
- **Emitting loading and failure as events on a bus.** Ordering and correlation
  move to the consumer, which reassembles the state by hand — the three loose
  fields again, one layer further away. See
  [TD-0009](./TD-0009-notifications-go-to-the-bus.md) for what the bus is for.
- **One method returning both a snapshot and a stream.** Two ways to read the
  same data, kept in sync by convention.

## Consequences for code

- Watch methods are named for observation (`observe*`/`watch*`) and return
  `Watch<T>`. Arguments are part of the call (`observeOne(id)`), and the caller
  memoises the returned source — a new reference is a new subscription.
- A watch with nothing to select is a **property** named with `$`
  (`session$: Watch<T>`), read like the state it is. Its stream is built once —
  with rxjs, `shareReplay({ bufferSize: 1, refCount: true })` — so every read is
  the same source and the caller needs no memo.
- **A watch never terminates on failure.** A transport error becomes
  `LoadStatus.Failed`, not the observer's `error` channel: the first failure
  would otherwise end the subscription and the screen would stop updating for
  good. `catchError` belongs to the adapter of the state or query port that
  builds the stream, where it returns `failed(reason, lastValue)`.
- `stale` means "a refresh is in flight", not "past its TTL". With a zero stale
  time every value is expired the moment it arrives, so a TTL-based flag would be
  on permanently and tell the user nothing.
- `failed` keeps the last known value when there was one. Do not drop it to
  simplify a branch.
- The mapping from a cache or transport type into `Loadable` is one function
  in that adapter, and it calls `loading()`, `ready()` and `failed()` rather
  than writing the object literal. A cache library is named only in
  `shared/infrastructure`, by an adapter of a port declared in
  `shared/contracts`; the domain's adapter injects that port. `core` cannot
  import the library or `shared/infrastructure`
  ([TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md)),
  and the port's types name nothing of the library
  ([TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md)).
- A domain consuming another domain's watch destructures on entry: `ready` →
  pass `state.value` to its own logic, `failed` → a domain decision (log, defer,
  skip), `loading`/`stale` → usually nothing to do. What goes inward is `T`.
- A facade may **combine** another domain's watch into a watch of its own
  projection. It may not republish a foreign `Loadable<X>` unchanged: that adds
  nothing and couples its contract to the other domain's shape — the consumer
  should subscribe to the owner directly.
- `features` is a boundary too. Holding a `Loadable` in a state machine's context
  is fine; it is an adapter between domain and screen, not business logic.
- Inside a domain, use cases and repository ports return values and throw. They
  do not see `Loadable` at all.
- A consumer that needs only part of a facade types its dependency with a
  slice of the facade's spec, or with a role the facade is the intersection of (TD-0002): `QueriesOf<Spec>` (queries and watches — the
  read-only side), `WatchesOf<Spec>` or `CommandsOf<Spec>`, all from
  `@tactical-ddd/core`. The spec is then declared in `contracts` as its own type,
  `<Name>FacadeSpec`, and the facade is `Facade<<Name>FacadeSpec>`. A slice and a
  role are narrower types over the same binding: both are injected with
  `<Name>Facade.$`, and neither has a token of its own.

## Signals you are violating it

- A `firstValueFrom`-style wrapper around a facade inside `core` — the method
  should have been a query.
- `Loadable` in a use case signature, an entity field, a repository port, or a
  persisted snapshot.
- A `Loadable` built in a use case, or in a facade for anything but the
  projection of another domain's watch — `loading()`, `ready(` or `failed(`
  called there.
- A `{ status: LoadStatus.… }` object literal where `loading()`, `ready()` or
  `failed()` fits.
- `isLoading`, `isFetching`, or `error` alongside a `Loadable` in props, context,
  or machine context.
- `QueryObserverResult`, `UseQueryResult`, or the name of an HTTP client outside
  `infrastructure`; the import of a cache library anywhere but
  `shared/infrastructure`.
- A watch calling the observer's `error` callback, or completing, when a request
  fails.
- A screen reading `state.value` without switching on `status`, or with a `!`.
- `useWatch(facade.observeAll())` with the call written inline in a component
  body — a new source, and a new subscription, on every render.
- A command returning `Loadable`, a watch returning a `Promise`, or a query
  returning a stream.
- A property watch implemented as a getter that builds a new stream on every
  read, or a `useMemo` around one in a consumer — the stream should be built
  once.

## Related

- [TD-0001](./TD-0001-contracts-contain-types-only.md) — why a cache library's result type cannot be the contract
- [TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md) — where the cache adapter lives, behind a `shared/contracts` port
- [TD-0009](./TD-0009-notifications-go-to-the-bus.md) — the other push channel, and how to tell them apart
- [TD-0010](./TD-0010-commands-return-no-data.md) — the outcome bound of `Command`, and why the write side reads its effect back through these methods
- [TD-0012](./TD-0012-what-a-repository-is.md) — the state port and the query port, and why a repository builds no `Loadable`
- [TD-0016](./TD-0016-one-resolver-per-endpoint.md) — the resolver a state or query port fills itself from
- [TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md) — why `core` cannot import a cache library's adapter
- [TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md) — where the adapter that builds `Loadable` is placed and bound
