[![npm version](https://img.shields.io/npm/v/@tactical-ddd/core)](https://www.npmjs.com/package/@tactical-ddd/core)
[![npm downloads](https://img.shields.io/npm/dm/@tactical-ddd/core)](https://www.npmjs.com/package/@tactical-ddd/core)
[![license](https://img.shields.io/npm/l/@tactical-ddd/core)](https://github.com/kayun/tactical-ddd/blob/main/LICENSE)
[![CI](https://github.com/kayun/tactical-ddd/actions/workflows/ci.yml/badge.svg)](https://github.com/kayun/tactical-ddd/actions/workflows/ci.yml)
[![codecov](https://codecov.io/gh/kayun/tactical-ddd/branch/main/graph/badge.svg)](https://codecov.io/gh/kayun/tactical-ddd)

# @tactical-ddd/core

`@tactical-ddd/core` is the runtime kernel of the `@tactical-ddd` ecosystem — the framework-agnostic base classes and contracts that domain logic is written against in workspaces structured around Domain-Driven Design (DDD) and Clean Architecture.

It has no dependency on any UI framework, HTTP client, or build tool: the building blocks here are meant to live in the `libs/[domain]/core` layer, which must stay pure.

## Philosophy

- **Runtime, not dev-time.** This package is a regular `dependency` of the consuming app. The generators that scaffold the architecture live separately in [`@tactical-ddd/nx`](https://www.npmjs.com/package/@tactical-ddd/nx) as a `devDependency`.
- **Framework-agnostic.** Nothing here imports React, Angular, or Node APIs, so the same primitives are shared by web, native, and server code.
- **Contracts first.** The primitives describe the shape of a domain (use cases, entities, errors) without dictating how they are wired — dependency injection and state management stay in the feature layer.

The suite is being built out incrementally. Primitives currently available:

- [`Entity`](#entity) — an object defined by its identity.
- [`AggregateRoot`](#aggregateroot) — an entity that owns a consistency boundary and the events crossing it.
- [`ValueObject`](#valueobject) — an object defined by its attributes.
- [`DomainError`](#domainerror) — an invariant violation, distinguishable from an infrastructure failure.
- [`UseCase`](#usecase) — the single-entry-point contract for application use cases.
- [`Subscribable`](#subscribable) — the minimal shape of a stream, with no stream library attached.
- [`Loadable`](#loadable) — a value together with the state of getting it, whatever the source.
- [`Facade`](#facade) — a domain's public surface, with reads and writes separated by type.
- [`Repository` / `KeyValueStore`](#repository-and-keyvaluestore) — the two ways to keep things, told apart by the compiler.
- [`EventBus`](#eventbus) — facts between domains, with the delivery contract written down, over a swappable [`EventTransport`](#eventbus).

> Aggregate roots and domain events are planned. This document covers what ships today.

## Installation

```bash
npm install @tactical-ddd/core
```

## Primitives

### Entity

An entity is an object that is defined by **who it is**, not by what it currently holds. Two entities of the same type with the same `id` are the same thing even if every other field differs — a PIN credential whose failed-attempt counter changed is still the credential of that account.

```ts
export abstract class Entity<TId extends EntityId = string> {
  protected constructor(identity: TId);
  get id(): TId;
  equals(other?: Entity<TId> | null): boolean;
}
```

```ts
import { Entity } from '@tactical-ddd/core';

export class PinCredential extends Entity {
  private constructor(
    sub: string,
    readonly attempts: number,
  ) {
    super(sub);
  }

  static create(sub: string): PinCredential {
    return new PinCredential(sub, 0);
  }

  registerFailure(): PinCredential {
    // Same identity, new state.
    return new PinCredential(this.id, this.attempts + 1);
  }
}

const credential = PinCredential.create('user-1');
credential.registerFailure().equals(credential); // true
```

Worth knowing:

- **Mutability is your choice.** The base class says nothing about it: identity is carried by `id`, not by the state, so immutable entities that return a new instance on every change are as valid as mutable ones.
- **Different types are never equal**, even with matching ids. The check compares constructor identity rather than class names, so it also survives minification. A subclass instance is therefore not equal to a base-class instance — override `equals` if a hierarchy needs a looser rule.
- **Identity may be a value object.** `EntityId` accepts primitives (`string`, `number`, `bigint`, `symbol`) and anything that implements `equals`, in which case comparison is delegated to it instead of comparing references.

### AggregateRoot

Some rules span several objects: an order's total must equal the sum of its lines, a policy must always have at least one active clause. Such a rule has no home on any single entity, and enforcing it from a use case means enforcing it everywhere the objects are touched — that is, eventually not enforcing it.

An **aggregate** is the cluster those objects form, and the **root** is the one entity the outside world addresses. Everything inside the boundary is consistent after every save; everything outside catches up later, through an event.

```ts
export abstract class AggregateRoot<
  TId extends EntityId = string,
  TEvent extends DomainEvent = DomainEvent,
> extends Entity<TId> {
  protected recordEvent(event: TEvent): void;
  pullEvents(): readonly TEvent[];
  get hasRecordedEvents(): boolean;
}

export type DomainEvent<
  TType extends string = string,
  TPayload extends object = Record<never, never>,
> = Readonly<{ type: TType } & TPayload>;
```

```ts
import { AggregateRoot, type DomainEvent } from '@tactical-ddd/core';

type OrderEvent =
  | DomainEvent<'OrderLineAdded', { orderId: string }>
  | DomainEvent<'OrderPlaced', { orderId: string }>;

class Order extends AggregateRoot<string, OrderEvent> {
  private readonly lines: OrderLine[] = [];

  addLine(line: OrderLine): void {
    if (this.lines.length >= MAX_LINES) {
      throw new TooManyLinesError('An order takes at most 100 lines');
    }

    this.lines.push(line);
    this.recordEvent({ type: 'OrderLineAdded', orderId: this.id });
  }
}
```

```ts
// The use case stores first and announces second.
await this.orders.save(order);
this.bus.publishAll(order.pullEvents());
```

Worth knowing:

- **The root records; the caller publishes.** Emitting from inside a domain method would announce a change that has not been stored and cannot be retracted if the save fails.
- **`pullEvents` drains.** A second call returns nothing, so a retried publish cannot emit the same fact twice, and the returned array is detached — pushing into it does not touch the aggregate.
- **`recordEvent` is `protected`.** Only the aggregate decides that something happened; from the outside there is nothing to record, because there was no decision.
- **Events are typed per aggregate.** Declaring the union in `AggregateRoot<TId, TEvent>` makes a foreign event type a compile error rather than a runtime surprise for subscribers.
- **Reference other aggregates by id**, never by object, and change one aggregate per transaction — otherwise the boundary is decorative.
- **Smaller is better.** A boundary drawn wide makes unrelated edits collide and every write large; in offline-first workspaces it also decides what is merged as one thing on sync.

### ValueObject

A value object is defined by **what it holds**. Any two instances of the same type with equal attributes are interchangeable — `Pin.create('1234')` can replace any other `Pin.create('1234')`, whereas an entity stays itself across attribute changes.

```ts
export abstract class ValueObject {
  equals(other?: ValueObject | null): boolean;
}
```

```ts
import { ValueObject } from '@tactical-ddd/core';

export class Pin extends ValueObject {
  private constructor(readonly value: string) {
    super();
  }

  static create(raw: string): Pin {
    if (!/^\d{4,}$/.test(raw)) {
      throw new Error('PIN must be at least four digits');
    }

    return new Pin(raw);
  }

  /** Derived from the attributes, so not part of equality. */
  get length(): number {
    return this.value.length;
  }
}

Pin.create('1234').equals(Pin.create('1234')); // true
```

Worth knowing:

- **No `props` bag required.** Equality walks the instance's own properties, so the idiomatic style — `readonly` constructor parameters — works as is, and existing classes can adopt the base without being restructured.
- **Getters stay out of equality.** They live on the prototype and are derived from the attributes; including them would compare the same data twice.
- **Nested value objects compare themselves.** Any attribute that implements `equals` is asked directly, so a value object composed of value objects behaves correctly. `Date` values are compared by time, arrays element by element (order matters), and plain objects recursively by key.
- **Different types are never equal**, even with identical attributes — same constructor-identity check as `Entity`.
- **Keep them immutable.** Create a new instance instead of mutating one, otherwise equality silently changes meaning over time.

### DomainError

A domain error marks a **broken invariant** — "this is not allowed" — as opposed to an infrastructure failure such as an unreachable network or an unreadable keychain entry, which means "this did not work right now". Callers can tell the two apart with a single `instanceof` check and decide whether to show a message or retry.

```ts
export abstract class DomainError extends Error {
  protected constructor(name: string, message: string);
}
```

```ts
import { DomainError } from '@tactical-ddd/core';

export class InvalidPinError extends DomainError {
  constructor(message: string) {
    super('InvalidPinError', message);
  }
}

try {
  Pin.create('12');
} catch (error) {
  if (error instanceof DomainError) {
    // A rule was violated — report it to the user as is.
  }
}
```

Worth knowing:

- **The name is passed explicitly** rather than read from `new.target.name`, because class names are mangled by production minifiers and `error.name` would end up as noise in logs.
- **The prototype chain is restored** in the constructor, so `instanceof` keeps working even when the class is transpiled down to ES5.

### UseCase

A use case is one unit of application behaviour with exactly one entry point — `execute`. Typing it through a shared contract keeps every use case in the workspace uniform and makes them trivially interchangeable behind a facade or a DI container.

```ts
export interface UseCase<TArgs extends unknown[], TResult> {
  execute(...args: TArgs): TResult;
}
```

`TArgs` is the tuple of call arguments and `TResult` is the return type, which may be synchronous or a `Promise`.

```ts
import type { UseCase } from '@tactical-ddd/core';

export class SignInUseCase implements UseCase<
  [credentials: Credentials],
  Promise<Session>
> {
  constructor(private readonly authRepository: AuthRepository) {}

  async execute(credentials: Credentials): Promise<Session> {
    return this.authRepository.signIn(credentials);
  }
}
```

Because the contract is a plain interface, it disappears at runtime — no base class to extend and no constructor to call `super()` on.

### Subscribable

Some ports do not answer once — they keep answering. A repository that reads a local database has to report every later write to it, and the port that says so needs a type for "a stream of values". Taking that type from rxjs would put a stream library in the domain layer; declaring an ad-hoc callback shape in every port makes them all subtly different.

`Subscribable` is the structural minimum both problems avoid. An rxjs `Observable`, an XState actor, and a hand-written emitter all satisfy it as they are — no adapter, no import.

```ts
export type Unsubscribe = () => void;

export type Subscription = Readonly<{ unsubscribe: Unsubscribe }>;

export type Observer<T> = Readonly<{
  next: (value: T) => void;
  error?: (error: unknown) => void;
  complete?: () => void;
}>;

export interface Subscribable<T> {
  subscribe(observer: Observer<T>): Subscription;
  subscribe(
    next: (value: T) => void,
    error?: (error: unknown) => void,
    complete?: () => void,
  ): Subscription;
}
```

```ts
import type { Subscribable } from '@tactical-ddd/core';

export interface BeneficiaryRepository {
  observeAll(): Subscribable<Beneficiary[]>;
}
```

Worth knowing:

- **Both `subscribe` overloads are part of the contract**, because rxjs supports both call styles and narrowing to one would reject `Observable` as an implementation.
- **Operators stay outside.** The type carries no `pipe`: whoever needs `map` or `catchError` keeps rxjs as its own dependency, while the port stays library-free.
- **`Unsubscribe` is useful on its own** for ports that hand back a teardown function instead of a subscription object.

### Loadable

Data a screen does not hold itself has no single "current value" — only a value plus how much it can be trusted right now. Modelling the two as separate fields (`value`, `isLoading`, `error`) allows combinations that mean nothing, and every screen re-derives what to show from them.

`Loadable` is that state as one closed union, so the caller has to handle each case it can actually be in. Nothing in it names a source: a local database is loaded, refreshed, and unreadable in the same three ways a server is.

```ts
export enum LoadStatus {
  Loading = 'loading',
  Ready = 'ready',
  Failed = 'failed',
}

export type Loadable<T> =
  | Readonly<{ status: LoadStatus.Loading }>
  | Readonly<{ status: LoadStatus.Ready; value: T; stale: boolean }>
  | Readonly<{ status: LoadStatus.Failed; reason: LoadFailure; value?: T }>;

export enum LoadFailureKind {
  Unavailable = 'unavailable', // no answer at all
  Retryable = 'retryable', // the source broke
  Rejected = 'rejected', // refused; retrying will not help
  Unknown = 'unknown',
}
```

```ts
import { type Loadable, LoadStatus } from '@tactical-ddd/core';

const label = <T>(state: Loadable<T>): string => {
  switch (state.status) {
    case LoadStatus.Loading:
      return 'Loading…';
    case LoadStatus.Ready:
      return state.stale ? 'Refreshing…' : 'Up to date';
    case LoadStatus.Failed:
      // Old data is better than an empty screen.
      return state.value === undefined ? 'Unavailable' : 'Showing last known';
  }
};
```

Worth knowing:

- **`stale` means "a refresh is in flight"**, not "past its TTL". A screen that has data should keep showing it rather than flash a spinner, so the flag exists to soften the display, not to hide the value.
- **`failed` may still carry a value** — the last one known, when there was one. A refresh that fails does not make the data on screen disappear.
- **`LoadFailureKind` names failures by what the caller can do**, not by where they broke. `Unavailable` (no answer: no connectivity, an unreadable store, a timeout) and `Retryable` are worth another attempt, `Rejected` (forbidden, missing, conflicting) is not, and `Unknown` is the honest fallback. Naming them by remedy is what lets one vocabulary cover a socket and a SQLite file.
- **`cause` keeps the original error** for logs, without letting its type leak into the domain.

#### Constructors

`loading()`, `ready(value, stale?)` and `failed(reason, value?)` build the three cases, so nobody writes the `{ status: LoadStatus.… }` literal by hand. They are called in one place: the adapter of a state or query port, in the domain's `core/src/lib/infrastructure/`, which is the code that knows whether a read is running, answered or broke. The facade returns that state unchanged, except when it combines another domain's watch into a projection of its own, and a use case never sees a `Loadable` at all (TD-0008).

```ts
// core/src/lib/infrastructure/beneficiaries-state.adapter.ts
import {
  failed,
  loading,
  LoadFailureKind,
  ready,
  type Watch,
} from '@tactical-ddd/core';
import {
  BehaviorSubject,
  catchError,
  from,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';

export class BeneficiariesStateAdapter implements BeneficiariesStatePort {
  private readonly refresh$ = new BehaviorSubject<void>(undefined);
  private last: Beneficiary[] | undefined;

  // ListBeneficiariesPort = Resolver<void, Beneficiary[]>
  constructor(private readonly list: ListBeneficiariesPort) {}

  observeAll(): Watch<Beneficiary[]> {
    return this.refresh$.pipe(
      switchMap(() =>
        from(this.list.resolve()).pipe(
          map((value) => ready((this.last = value))),
          // Only the first read is `loading`; a refresh keeps the value on screen.
          startWith(
            this.last === undefined
              ? loading<Beneficiary[]>()
              : ready(this.last, true),
          ),
          // Caught per read, so a failure never ends the watch.
          catchError((cause: unknown) =>
            of(
              failed(
                {
                  kind: LoadFailureKind.Unavailable,
                  message: 'Beneficiaries are unavailable',
                  cause,
                },
                this.last,
              ),
            ),
          ),
        ),
      ),
    );
  }

  refresh(): void {
    this.refresh$.next();
  }
}
```

```ts
// core/src/lib/application/beneficiaries.facade.ts — returned as the adapter built it
observeAll(): Watch<Beneficiary[]> {
  return this.state.observeAll();
}
```

Worth knowing:

- **`ready(value)` is fresh.** `stale` defaults to `false`; pass `true` while a refresh runs behind a value that is already on screen.
- **`failed(reason)` has no `value` key**, not `value: undefined`. Pass the last known value as the second argument and it is kept; leave it out, or pass `undefined`, and the state carries the reason alone.
- **`loading()` needs its type where nothing infers it** — `loading<Beneficiary[]>()` inside an operator chain; a declared return type or variable type is enough elsewhere.
- **rxjs is the adapter's dependency, not this package's.** The constructors return plain objects; `@tactical-ddd/core` still depends on nothing.
- **A cache library stays out of the domain.** When reads are cached, the library is named only in `shared/infrastructure`, behind a port declared in `shared/contracts` that the domain's adapter injects; the adapter still builds the `Loadable` (TD-0008).

### Facade

A facade is the one surface a domain shows the outside world, and its methods are not all of one kind. Some read, some write, and among the reads some answer once while others keep answering. Left to a flat interface, which is which is something a reader infers from the return type of each method — and something nothing stops from being inconsistent.

`Facade` takes that decision into the declaration. A spec names three groups, each constrained to a return shape, and the result is flattened back into plain methods:

```ts
export type Query<TResult> = Promise<TResult>; // the value as of now
export type Watch<TValue> = Subscribable<Loadable<TValue>>; // and every later one
export type Command<TOutcome extends AnyOutcome | void = void> =
  Promise<TOutcome>; // a write
```

```ts
import type {
  Command,
  Facade,
  Outcome,
  Query,
  Watch,
} from '@tactical-ddd/core';

export type BeneficiariesSpec = {
  queries: {
    findOne(id: string): Query<Beneficiary | null>;
  };
  watches: {
    observeAll(): Watch<Beneficiary[]>;
    readonly count$: Watch<number>; // nothing to pass, so it reads like state
  };
  commands: {
    rename(id: string, name: string): Command;
    verify(id: string, code: string): Command<Verified | Rejected>;
  };
};

export enum VerifyStatus {
  Verified = 'verified',
  Rejected = 'rejected',
}

export type Verified = Outcome<VerifyStatus.Verified>;
export type Rejected = Outcome<
  VerifyStatus.Rejected,
  { attemptsRemaining: number }
>;

export type BeneficiariesFacade = Facade<BeneficiariesSpec>;
```

```ts
// Callers see plain methods; the grouping left no trace.
await facade.rename('1', 'Alicia');
const state = useObserved(facade.observeAll());
```

Worth knowing:

- **A query and a watch are not interchangeable.** A watch hands a new subscriber the current state immediately, which is why it suits a screen or a state machine; a query answers once and rejects on failure, which is what a use case in another domain wants. Reaching for `firstValueFrom` around a facade means the method should have been a query.
- **A watch with nothing to select is a property.** `count$` reads like the state it is; a watch that selects what to observe (`observeOrder(id)`) stays a method. Build the property's stream once (with rxjs, `shareReplay({ bufferSize: 1, refCount: true })`), so every read is the same source and a caller needs no memo; a getter that builds a new stream on every read looks like state but is not.
- **`Loadable` appears only on watches**, because only a stream has freshness to report. A query's failure is a rejection, so the caller never unwraps a union to get at a value.
- **The result is an alias, not an interface.** There is no body to declare a fourth, ungrouped method in, and an invented group name (`events`) is rejected rather than silently dropped — notifications belong on an event bus, not on a facade.
- **`QueriesOf`, `WatchesOf`, and `CommandsOf`** narrow a facade to one slice, so a component that must not write can be handed the reads alone.
- **A command resolves to nothing, or to an `Outcome`** — never to domain data. `Command<Beneficiary>`, `Command<Beneficiary[]>`, and `Command<string>` are all compile errors, because what the command changed is read back through a query or a watch, from the one source of truth. Returning it as well would create a second, diverging path to the same data.
- **An `Outcome` is built by `outcome()` only.** `return outcome(VerifyStatus.Rejected, { attemptsRemaining: 2 })` gives a frozen value with the status and the detail. An outcome carries a brand that exists only in the type system and only `outcome()` puts on a value, so a DTO, a `Loadable` or a `{ status }` literal does not pass as a command's result just because it has a `status` field.
- **An `Outcome` is a tag plus primitive detail**, so wrapping data to sneak it out (`Outcome<Created, { created: Beneficiary }>`) does not compile either. Outcomes describe the attempt — "rejected, two tries left" — which is the one thing no query can answer, because it is about the call rather than about the domain.
- **A command's refusal is still an exception.** `Outcome` is for expected results a caller must branch on; a broken invariant is a [`DomainError`](#domainerror).

The grouping is not fully machine-checked in one direction: a `Command` may sit in `queries` without complaint, since both are promises. The reverse — a data-returning read filed under `commands` — is rejected, and that is the direction where the damage would be.

### Repository and KeyValueStore

Every workspace grows two kinds of storage port, and they are routinely confused: one keeps domain objects, the other keeps values under a key. Told apart in prose, the distinction survives until the first deadline. These types make it a compile error instead.

The difference is in the data, not in taste. **A repository's objects carry their own identity**, so saving takes one argument. **A store's values do not**, so the key is passed alongside:

```ts
export interface Repository<
  TEntity extends Entity<TId>,
  TId extends EntityId = string,
>
  extends FindsById<TEntity, TId>, Saves<TEntity>, Removes<TId> {}

export interface KeyValueStore<TValue, TKey extends string = string> {
  get(key: TKey): Promise<TValue | null>;
  set(key: TKey, value: TValue): Promise<void>;
  remove(key: TKey): Promise<void>;
}
```

```ts
// An entity: identity lives inside it.
export interface OrderRepositoryPort extends Repository<Order> {
  findOverdue(): Promise<Order[]>; // queries are named by the domain
}

// A DTO: identity lives outside it.
export type TokenStorePort = KeyValueStore<TokenSetDto>;

// @ts-expect-error — a DTO has no identity, so it cannot live in a repository
export type Wrong = Repository<TokenSetDto>;
```

| Question                                    |        Repository        |    KeyValueStore    |
| ------------------------------------------- | :----------------------: | :-----------------: |
| Does the stored thing know which one it is? |           yes            |         no          |
| How does `save`/`set` take the key?         |    inside the entity     |   as an argument    |
| Extends `Entity`?                           |         required         |     irrelevant      |
| Domain-specific queries?                    | yes, named by the domain | no — it is a bucket |

Worth knowing:

- **Pick the parts you need.** A log that is written and read but never deleted extends `FindsById` and `Saves` and simply omits `Removes` — no operation is forced on a domain that must not offer it.
- **The bound is the teaching mechanism.** `Repository<TokenSetDto>` does not compile, and the only thing that does compile is the store — so the choice is made by the compiler rather than by convention.
- **Domain queries belong on the port**, not on the base type: `findOverdue()` is added by the interface that extends `Repository`, because only the domain can name it.
- **A read-only view is `Pick<KeyValueStore<T>, 'get'>`** rather than another named type.
- **Neither is for a single value with no key** (a session, the active account) or for a question about the present (`getCurrentIdentity()`) — those are state and query ports, and calling them repositories is what blurs the word.
- **Where the adapter lives** (TD-0025). A repository port is a `.port.ts` in the domain's `core/src/lib/application/ports/`, its adapter a `.repository.ts` in `core/src/lib/infrastructure/repositories/`. When the storage belongs to a platform (`localStorage`, SQLite, a keychain), the repository injects a `KeyValueStore`-shaped storage port declared in the domain's `ports` library and implemented in its `infrastructure-<platform>` library. A store no business owns goes to `shared/contracts`, with its adapter in `shared/infrastructure` or `shared/infrastructure-<platform>`. The shared kernel scaffolds no generic store port (TD-0012).

### Resolver

Every client talks to a server, and the code that does it drifts towards one class per domain — `AuthApi`, `AccountsApi` — with a method per endpoint. That class is a gateway nobody declared: use cases depend on all of it to call one method, a test has to stub seven methods to exercise one, and the HTTP client's name shows up in every constructor. A resolver is the smaller unit: **one implementation is one endpoint, and `resolve` is its only method.**

```ts
export interface Resolver<TInput, TOutput> {
  resolve(input: TInput): Promise<TOutput>;
}

export interface HttpTransport {
  send<TResponse>(request: HttpRequest): Promise<TResponse>;
}

export abstract class HttpResolver<
  TInput,
  TOutput,
  TResponse = TOutput,
> implements Resolver<TInput, TOutput> {
  protected abstract readonly method: HttpMethod;
  protected abstract url(input: TInput): string;
  protected query(input: TInput): HttpQuery | undefined; // nothing, by default
  protected headers(input: TInput): Record<string, string> | undefined; // nothing, by default
  protected body(input: TInput): unknown; // nothing, by default
  protected meta(input: TInput): Record<string, unknown> | undefined; // nothing, by default
  protected map(response: TResponse, input: TInput): TOutput; // identity, by default
  protected failure(error: unknown, input: TInput): unknown; // the error unchanged, by default
  resolve(input: TInput): Promise<TOutput>;
}
```

The port is the interface, named for the call; the adapter is the class, which declares only what makes its endpoint different:

```ts
// application — a port per call, so a use case asks for exactly what it needs
export type SignInPort = Resolver<Credentials, TokenSet>;
export const SignInPort = { $: Symbol.for('auth/SignInPort') };

// infrastructure — the adapter
export class SignInResolver extends HttpResolver<Credentials, TokenSet> {
  protected readonly method = HttpMethod.Post;
  protected url(): string {
    return '/auth/signin';
  }
  protected override body(credentials: Credentials): unknown {
    return credentials;
  }
}
```

In a workspace the `shared-kernel` generator scaffolded, the transport is already declared and implemented. `shared/contracts` exposes the kernel `HttpTransport` as an alias with an `HttpTransport.$` token beside it, and re-exports `HttpRequest`, `HttpMethod` and `HttpQuery` as types. `shared/infrastructure` holds its one implementation, `FetchHttpTransport` over the global `fetch`, with the `FetchHttpTransportConfigPort` it reads (`baseUrl`, default headers). The application binds them in its `src/composition-root.ts`: `HttpTransport.$` to `FetchHttpTransport` as a singleton, and `FetchHttpTransportConfigPort.$` to its own implementation with the `baseUrl`. The generated root carries these two bindings as a commented step the application uncomments and fills in; until it does, resolving a resolver fails with no binding for `HttpTransport.$` (TD-0016, TD-0026). A resolver then takes the transport by its token:

```ts
// core/src/lib/infrastructure/resolvers/sign-in.resolver.ts — in a scaffolded workspace
import { HttpTransport } from '@acme/shared-contracts';
import { inject, injectable } from 'inversify';

@injectable()
export class SignInResolver extends HttpResolver<Credentials, TokenSet> {
  constructor(@inject(HttpTransport.$) transport: HttpTransport) {
    super(transport);
  }
  // method, url and body as above
}
```

#### Failures and interceptors

Every transport rejects with one error from the kernel, `HttpError`, when the server answered with a failure: a non-2xx status, or a body the adapter could not read (then `cause` is the parse error). It carries the response's `status` and `body` and the request's `method` and `url` — the url without its query string — and nothing else of the request: no query and no headers, because they may carry a token or a personal value that would then reach a log. Anything from the first `?` or `#` of the url is cut off, even if an adapter passes it by mistake. `cause` is set with `Object.defineProperty`, so the class works on an ES2020 target. A failure of the network itself — what `fetch` throws before any response — is not an `HttpError`; it passes through as it was thrown.

```ts
export class HttpError extends Error {
  readonly status: number;
  readonly body: unknown;
  readonly method: HttpMethod;
  readonly url: string; // no query string, no fragment

  constructor(
    init: Readonly<{
      status: number;
      body: unknown;
      method: HttpMethod;
      url: string;
    }>,
    options?: Readonly<{ cause?: unknown }>,
  );
}
```

A policy that applies to every request — a language header, a session token, a retry after a refresh — is an interceptor: one generic method over the rest of the chain. It may change the request it passes on (add a header, read and strip `meta`), call `next` again, or reject with an `HttpError` of its own. It keeps the response type the resolver asked for.

```ts
export type HttpNext = <TResponse>(request: HttpRequest) => Promise<TResponse>;

export interface HttpInterceptor {
  intercept<TResponse>(
    request: HttpRequest,
    next: HttpNext,
  ): Promise<TResponse>;
}

export function interceptTransport(
  transport: HttpTransport,
  interceptors: readonly HttpInterceptor[],
): HttpTransport;
```

`interceptTransport` composes the chain once and returns an `HttpTransport`. The first interceptor in the array is the outermost: it sees the request first and the response last. With an empty array, `send` calls the inner `send` directly. Every adapter — over `fetch`, axios or the workspace's own client — calls it rather than writing its own loop.

```ts
// a retry after a refresh: the interceptor, not the resolver, knows about 401
export class SessionInterceptor implements HttpInterceptor {
  async intercept<TResponse>(
    request: HttpRequest,
    next: HttpNext,
  ): Promise<TResponse> {
    if (request.meta?.['skipAuth'] === true) {
      return next<TResponse>(request);
    }
    try {
      return await next<TResponse>(
        withToken(request, await this.session.token()),
      );
    } catch (error) {
      if (error instanceof HttpError && error.status === 401) {
        return next<TResponse>(
          withToken(request, await this.session.refresh()),
        );
      }
      throw error;
    }
  }
}
```

The resolver translates; the use case decides. `resolve` awaits `send`, and when it rejects, `resolve` throws what `failure(error, input)` returns — `map` is not called, it stays the success mapping. By default `failure` returns the error unchanged. A resolver whose callers must tell failures apart overrides it and turns an `HttpError`, by `status` and `body`, into a failure its port declares:

```ts
// application/ports/sign-in.port.ts — the failure is part of the port
export enum SignInFailure {
  WrongCredentials = 'wrong-credentials',
  Unavailable = 'unavailable',
}
export class SignInRejected extends Error {
  constructor(readonly reason: SignInFailure) {
    super(reason);
  }
}

// infrastructure/resolvers/sign-in.resolver.ts — the status codes stay here
protected override failure(error: unknown): unknown {
  if (error instanceof HttpError && error.status === 401) {
    return new SignInRejected(SignInFailure.WrongCredentials);
  }
  if (error instanceof HttpError && error.status >= 500) {
    return new SignInRejected(SignInFailure.Unavailable);
  }
  return error;
}

// application/use-cases/sign-in.use-case.ts — an outcome, no status code, no HttpError
try {
  await this.signIn.resolve(credentials);
  return outcome(SignInStatus.SignedIn);
} catch (error) {
  if (error instanceof SignInRejected) {
    return outcome(error.reason === SignInFailure.WrongCredentials ? SignInStatus.Rejected : SignInStatus.Unavailable);
  }
  throw error;
}
```

`HttpError`, interceptors and `failure` are parts of the resolver concept, not new primitives (TD-0011), and the kernel imports no container for them (TD-0027).

Worth knowing:

- **No cache inside.** A resolver returns what the server said, every time. Whether that value is stale, or a refresh is in flight, is the business of the port that _reads_ the result and publishes it as a watch — see [Loadable](#loadable). A resolver that must be cached is wrapped in a decorator with the same `resolve`, so its callers never learn the difference.
- **Only what is about this endpoint.** Its verb, path, query, body, and the headers only it needs (`Idempotency-Key`, `If-None-Match`). Credentials, retries, a language header apply to every request the same way, so they live in the workspace's one `HttpTransport` adapter in `shared/infrastructure`, and an endpoint never mentions them.
- **`meta` is for opting out of a policy.** It is not sent; a transport that implements a policy reads it. `{ skipAuth: true }` on a sign-in endpoint tells the session policy to stay out, without the policy knowing which endpoint that is. Interceptors are bound on `HttpInterceptor.$` — shared ones by the composition root, before the domain modules load, a domain's own by its `<name>CoreModule` — and the generated `FetchHttpTransport` receives every binding and runs them through `interceptTransport`, in binding order; it never sends `meta`. `start<Name>` attaches nothing to the transport (TD-0027).
- **The resolver translates, the use case decides.** Only the resolver knows that a 401 on this endpoint means "wrong password"; it says so in `failure`, as a failure its port declares. The use case that called `resolve` turns that failure into an [outcome](#facade) and names no status code and no `HttpError` (TD-0016, TD-0027).
- **`void` in, `void` out are both fine.** `Resolver<void, void>` is a write with nothing to say back; `map` drops whatever the server returned.
- **A resolver is a gateway, not a repository.** It owns nothing and looks nothing up by identity — see [Repository and KeyValueStore](#repository-and-keyvaluestore).

### EventBus

Domains that must not know about each other still have to react to each other. A bus carries the facts one of them states, to whoever is listening — with no reply, no correlation id and no timeout, because a caller that needs an answer is asking a question and should call a facade instead.

```ts
export interface EventBus<TEvent extends DomainEvent = DomainEvent> {
  publish(event: TEvent): void;
  publishAll(events: readonly TEvent[]): void;
  on<TType extends string>(
    type: TType & TEvent['type'],
    handler: EventHandler<Extract<TEvent, { type: TType }>>,
  ): Unsubscribe;
}
```

```ts
import { DomainEventBus, type DomainEvent } from '@tactical-ddd/core';

type BeneficiaryEvent =
  | DomainEvent<'BeneficiaryAdded', { id: string }>
  | DomainEvent<'BeneficiaryRemoved', { id: string }>;

const bus = new DomainEventBus<BeneficiaryEvent>({ onError: reportToLogger });

const stop = bus.on('BeneficiaryRemoved', async (event) => {
  // `event` is narrowed — no cast, and `event.id` is typed.
  await payments.cancelDraftsFor(event.id);
});

// After the write succeeded, never before it.
await repository.save(beneficiary);
bus.publishAll(beneficiary.pullEvents());

stop(); // subscriptions are owned by whoever made them
```

The delivery contract is part of the type, not folklore:

- **A failing subscriber cannot take the bus down.** Thrown errors and rejected promises go to `onError`; the other handlers still run, `publish` does not throw, and a handler that failed **stays subscribed**. Left unconfigured, `onError` rethrows in a microtask so the platform reports it rather than the bus swallowing it.
- **Delivery is synchronous, re-entrant publishing is queued.** Handlers run inside `publish` in subscription order; an event published _by_ a handler is delivered after the current one, so the sequence matches what happened and a chain cannot grow the stack.
- **Subscribing returns `Unsubscribe`**, safe to call twice. Unsubscribing during delivery takes effect immediately; subscribing during delivery does not join the round in progress.
- **The test double is this class.** No timing differs between test and production, which is what prevents a bus that works in one and not the other.
- **Registration is an explicit call** — no decorators and no `reflect-metadata`, which need a polyfill in React Native and hide registration from the reader.

**Reach is the transport's business.** The bus owns typing, ordering and error isolation; how far an event travels belongs to an `EventTransport`, which defaults to this JavaScript context:

```ts
export interface EventTransport {
  send(event: DomainEvent): void;
  receive(handler: (event: DomainEvent) => void): Unsubscribe;
}

// Same bus, wider reach — no subscriber changes.
const bus = new DomainEventBus<AppEvent>({
  transport: new BroadcastChannelTransport('app'),
});
```

Two rules an adapter has to honour. **It must loop back** — whatever is sent has to reach the sending side's receivers too, because the bus has no second path to its own subscribers; over a channel that excludes the sender (`BroadcastChannel` does) the adapter delivers locally _and_ forwards. And **what crosses a process boundary must survive the trip**: in-process the event is passed by reference, anywhere else it is serialised, so such events carry plain data — no value objects, no `Date`, no functions.

Micro-frontends sharing one `window` do not need another transport — they need one _instance_ of the bus, provided by the host.

## Entity or value object?

| Question                                             | Entity                         | Value object                                 |
| ---------------------------------------------------- | ------------------------------ | -------------------------------------------- |
| Does it stay itself when its fields change?          | Yes — identity is separate     | No — a different value is a different object |
| Are two instances with equal fields interchangeable? | No                             | Yes                                          |
| Compared by                                          | `id`                           | all own attributes                           |
| Typical example                                      | account, order, PIN credential | PIN, money, date range, policy               |

## Running unit tests

Run `nx test @tactical-ddd/core` to execute the unit tests via [Jest](https://jestjs.io/).
