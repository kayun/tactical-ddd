# TD-0016 — One resolver per endpoint, and no cache inside it

- **Status:** accepted; amended 2026-12-17 (an interceptor that needs its domain's state lives in that domain's `core`, see TD-0023), 2026-12-18 (a domain interceptor is attached to the transport by the domain's `start<Name>` hook only; the composition root does not bind it; the transport is injected by `HttpTransport.$` from `shared/contracts`; the resolver example is complete under [TD-0017](./TD-0017-inversify-is-the-container.md); a caching decorator is bound in `<name>CoreModule`; the adapter of the state or query port builds `Loadable`, see [TD-0008](./TD-0008-value-and-freshness-are-one-state.md))
- **Date:** 2026-09-23
- **Scope:** remote calls made from `<domain>/core` — their ports in `application`, their adapters in `infrastructure` — and the `HttpTransport` port in `shared/contracts` they are sent through

## Context

Every client talks to a server, and the code that does it drifts towards one
class per domain: `AuthApi`, `AccountsApi`, a method per endpoint, an HTTP
client in the constructor. The class is a gateway nobody declared. A use case
that needs one call depends on all of them; a test that exercises one method
stubs seven; and because the class is the only thing named, it is the class that
gets injected into a screen when a deadline is near.

The same class is also where caching first appears — a `Map` keyed by url, a
TTL, a "don't refetch for five seconds" flag — because it is the one place that
sees every request. The freshness of a value then lives next to the transport
that fetched it, far from the watch that renders it, and `Loadable.stale`
([TD-0008](./TD-0008-value-and-freshness-are-one-state.md)) has nothing to
report: the watch does not know the class is serving it yesterday's answer.

## Decision

A remote call is made through a **resolver**: one implementation is one
endpoint, and `resolve` is its only public method.

```ts
export interface Resolver<TInput, TOutput> {
  resolve(input: TInput): Promise<TOutput>;
}
```

The port is declared in `application`, named for the call and typed as a
resolver; the adapter lives in `infrastructure` and declares only what makes its
endpoint different — the verb, the url, the body, the mapping from wire shape to
domain shape. `@tactical-ddd/core` ships `HttpResolver` for exactly that
_(example amended 2026-12-18)_:

```ts
// libs/auth/core/src/lib/application/ports/sign-in.port.ts
import type { Resolver } from '@tactical-ddd/core';
import type { ServiceIdentifier } from 'inversify';

export type SignInPort = Resolver<Credentials, TokenSet>;

export const SignInPort = {
  $: Symbol.for('auth/SignInPort') as ServiceIdentifier<SignInPort>,
};
```

```ts
// libs/auth/core/src/lib/infrastructure/resolvers/sign-in.resolver.ts
import { HttpMethod, HttpResolver } from '@tactical-ddd/core';
import { HttpTransport } from '@acme/shared-contracts';
import { inject, injectable } from 'inversify';

@injectable()
export class SignInResolver extends HttpResolver<Credentials, TokenSet> {
  protected readonly method = HttpMethod.Post;

  constructor(@inject(HttpTransport.$) transport: HttpTransport) {
    super(transport);
  }

  protected url(): string {
    return '/auth/signin';
  }

  protected override body(credentials: Credentials): unknown {
    return credentials;
  }
}
```

The class carries `@injectable()` and its constructor names the transport by
`@inject(HttpTransport.$)` before passing it to `super`, as
[TD-0017](./TD-0017-inversify-is-the-container.md) asks of every class in
`core`. `HttpTransport.$` is the token of the port in `shared/contracts`; the
resolver never names the class in `shared/infrastructure` that implements it
([TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md)).
`authCoreModule` binds `SignInPort.$` to `SignInResolver`
([TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md),
row 8).

A resolver holds no state and keeps no cache. It returns what the server said,
every time, and lets a transport failure through untouched. Three things follow:

- **Freshness lives in the port that reads.** A value that is rendered or
  reacted to is owned by a state port or a query port, which is the source of
  truth for its watch. Its adapter in `core/src/lib/infrastructure/` is the
  one place that builds `Loadable` from it, with the kernel's `loading()`,
  `ready()` and `failed()`
  ([TD-0008](./TD-0008-value-and-freshness-are-one-state.md)). That adapter
  may call a resolver to fill itself; the resolver does not know it is being
  cached. _(Amended 2026-12-18.)_
- **A cache, when needed, is a decorator.** `CachedResolver<TInput, TOutput>`
  implements the same `resolve` over another resolver, and is bound in
  `<name>CoreModule`, next to the resolver it wraps: the composition root
  cannot bind it, because no resolver is exported from the `core` barrel
  (TD-0017). Callers never learn the difference, and the endpoint class stays
  one thing. _(Amended 2026-12-18.)_
- **Cross-cutting concerns live in the transport.** Credentials, retries,
  refresh-on-401 apply to every request the same way, so they are an
  interceptor on the `HttpTransport` adapter. A resolver declares only what
  is about its own endpoint — verb, path, query, body, a header only it needs
  such as `Idempotency-Key` — and opts out of a transport policy through
  `meta` flags the interceptors read, never by reimplementing the policy.

The use case that called `resolve` is the one that reads the failure. Which
status means "wrong password" and which means "try later" is a domain decision,
and it is made once, in `application`, where it becomes an outcome
([TD-0010](./TD-0010-commands-return-no-data.md)).

**Amended 2026-12-17.** An interceptor that needs its own domain's state (a
session token, a refresh) cannot live in `shared/infrastructure`, which knows no
domain. It lives in `core/src/lib/infrastructure/interceptors/*.interceptor.ts`
of that domain, stays out of the `core` barrel, and is attached to the
transport by the domain's `start<Name>` hook
([TD-0023](./TD-0023-a-files-role-is-in-its-name.md), TD-0017). A business-agnostic interceptor still goes to
`shared/infrastructure`.

**Amended 2026-12-18.** The `start<Name>` hook is the only place that attaches
a domain interceptor. The 2026-12-17 text also allowed the composition root to
bind it; it cannot, because the interceptor stays out of the `core` barrel and
that barrel exports the module and the hook only (TD-0017).

## Rejected alternatives

- **One `*Api` class per domain.** Familiar, and the shape most HTTP clients
  suggest. Rejected because it is a gateway to everything at once: a use case
  cannot declare which call it needs, a test cannot stub one call, and the
  class is what ends up injected into a component. A resolver per call makes
  the dependency exact.
- **Caching inside the resolver.** The obvious place, since it sees every
  request. Rejected because freshness is then invisible to the watch that
  renders the value, invalidation by domain event
  ([TD-0003](./TD-0003-cross-domain-through-contracts.md)) has to reach into a
  transport class, and every endpoint carries policy it does not need. A
  decorator gives the same effect to the one endpoint that wants it.
- **A cache library's client as the contract.** `queryClient.fetchQuery`,
  `useQuery`, a key factory in `shared/*`. Rejected for the reason TD-0008
  gives: the library's result type becomes the domain's de facto API, and its
  keys become a shared module two domains edit.
- **A generic `Resolver` with a `key()` method for caching.** Tried as a
  compromise. Rejected because the endpoint then declares a cache key it never
  uses itself, and every subclass pays for the one that does.

## Consequences for code

- A remote call gets a port in `core/src/lib/application/ports/<x>.port.ts`:
  `type XPort = Resolver<In, Out>` with a DI token cast to
  `ServiceIdentifier<XPort>`. The adapter extends `HttpResolver` in
  `core/src/lib/infrastructure/resolvers/<x>.resolver.ts`, carries
  `@injectable()`, and its constructor takes the transport by
  `@inject(HttpTransport.$)` and passes it to `super`. `<name>CoreModule`
  binds the port to it (TD-0017, TD-0025). _(Amended 2026-12-18.)_
- A use case depends on the resolvers it calls, by port. Nothing outside
  `infrastructure` names an HTTP client, a url, or a status code.
- The use case turns a rejection into an outcome; the resolver does not
  classify failures.
- A value that must stay fresh is owned by a state or query port that fills
  itself from a resolver and publishes a watch. `Loadable` is built by that
  port's adapter in `core/src/lib/infrastructure/`, in one function, with
  `loading()`, `ready()` and `failed()`
  ([TD-0008](./TD-0008-value-and-freshness-are-one-state.md)).
  _(Amended 2026-12-18.)_
- An adapter that must be cached is a decorator over a resolver, bound in
  `<name>CoreModule` next to the one it wraps. _(Amended 2026-12-18.)_
- `HttpTransport` is declared once per workspace, as the type and the
  `HttpTransport.$` token in
  `libs/shared/contracts/src/lib/interfaces/http-transport.interface.ts`, and
  implemented once, in `shared/infrastructure`, over the client the workspace
  already has; the composition root binds the token to that adapter (TD-0025,
  row 5). Business-agnostic interceptors go there. An interceptor that needs
  a domain's state stays in that domain's `core` and is attached by
  `start<Name>` only. _(Amended 2026-12-18.)_

## Signals you are violating it

- A class whose name ends in `Api`, `Client` or `Service` with more than one
  remote call on it, injected into a use case.
- A resolver with a second public method, or a `resolve` that takes a flag
  ("force", "skipCache").
- A `Map`, a timestamp or a TTL inside a resolver.
- A url, a status code or an HTTP client's name outside `infrastructure`.
- An `Authorization` or `Accept-Language` header set by a resolver — a policy
  that applies to every request, written once per endpoint.
- A resolver injected into a screen, a component or a facade — the facade
  calls a use case, the use case calls the resolver.
- A cache key declared on an endpoint class.
- A resolver's constructor without `@inject(HttpTransport.$)`, or one that
  names the transport class of `shared/infrastructure` instead of the port.
  _(Amended 2026-12-18.)_

## Related

- [TD-0004](./TD-0004-inward-dependencies-inside-core.md) — the port is declared in `application`, the adapter in `infrastructure`
- [TD-0008](./TD-0008-value-and-freshness-are-one-state.md) — where freshness lives, and why not in the transport
- [TD-0010](./TD-0010-commands-return-no-data.md) — the failure becomes an outcome in the use case
- [TD-0012](./TD-0012-what-a-repository-is.md) — a resolver is a gateway, not a repository
- [TD-0001](./TD-0001-contracts-contain-types-only.md) — the shape of the `HttpTransport` type and token in `shared/contracts`
- [TD-0017](./TD-0017-inversify-is-the-container.md) — `@injectable()`, `@inject(Token.$)` and the token cast the example follows; why the barrel exports no resolver
- [TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md) — why a resolver injects the port and never imports `shared/infrastructure`
- [TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md) — where the resolver, its port and the transport are declared, implemented and bound
