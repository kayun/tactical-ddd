# TD-0027 — The HTTP boundary: interceptors are bound on `HttpInterceptor.$`, every transport rejects with the kernel `HttpError`, and a resolver translates it in `failure`

- **Status:** accepted
- **Date:** 2026-12-21
- **Scope:** the kernel's HTTP boundary in `@tactical-ddd/core` (`HttpError`, `HttpNext`, `HttpInterceptor`, `interceptTransport`, `HttpResolver.failure`); the `HttpInterceptor` type and token in `libs/shared/contracts/src/lib/interfaces/http-transport.interface.ts`; what every `HttpTransport` adapter does with interceptors, `meta` and a failure; where an interceptor lives, who binds it and in which order; what a use case may read of an HTTP failure

## Context

[TD-0016](./TD-0016-one-resolver-per-endpoint.md) puts cross-cutting policy —
credentials, retries, refresh-on-401 — in the transport, not in each
resolver. Two questions follow, and each obvious answer breaks another record.

Where does an interceptor attach? The kernel's `HttpTransport` has one method,
`send`. An attach point on the adapter would have to be reached through the
concrete adapter class, which only the composition root may name
([TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md)),
and a domain whose interceptor needs its session state lives in `core`.

What does a failure look like? An error class exported by the adapter's
library cannot be imported by `core` (TD-0018), so neither the resolver nor the
use case could name it, and a use case left to read a status code to tell
"wrong password" (401) from "try later" (503) carries transport knowledge
into `application`.

## Decision

**`@tactical-ddd/core` ships one HTTP error, `HttpError`, for every
transport.** It carries the response status and body and the method and url of
the request — the url without its query string or fragment, which the class
cuts itself — and nothing else of the request: no query and no headers, because
they may carry a token or a personal value that would then reach a log. A parse
failure or another underlying error is its optional `cause`.

```ts
// a sketch: the field set is the decision, the constructor's shape is not
export class HttpError extends Error {
  readonly status: number;
  readonly body: unknown;
  readonly method: HttpMethod;
  readonly url: string;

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

A failure of the network itself (what the client throws before any response)
is not an `HttpError`; it passes through as it was thrown.

**An interceptor is one generic method over the next step of the chain.**

```ts
export type HttpNext = <TResponse>(request: HttpRequest) => Promise<TResponse>;

export interface HttpInterceptor {
  intercept<TResponse>(
    request: HttpRequest,
    next: HttpNext,
  ): Promise<TResponse>;
}
```

An interceptor may change the request it passes on (add a header, read and
strip `meta`), call `next` again (retry after a refresh), or reject with an
`HttpError` of its own. It keeps the response type the resolver asked for;
there is no `unknown` step in the chain.

**`interceptTransport(transport, interceptors)` composes the chain once, for
every adapter.** It is a pure function that returns an `HttpTransport`. The
first interceptor in the array is the outermost: it sees the request first and
the response last. An empty array returns a transport whose `send` calls the
inner `send` directly.

```ts
export function interceptTransport(
  transport: HttpTransport,
  interceptors: readonly HttpInterceptor[],
): HttpTransport;
```

**Every `HttpTransport` adapter follows the same contract**, whatever client
it is written over:

- it rejects with `HttpError` for a non-2xx response, and for a 2xx body it
  cannot parse as what it claims to be (the parse error as `cause`), and with
  nothing else of its own;
- its constructor receives every `HttpInterceptor.$` binding by inversify's
  optional multi-injection, so a workspace that binds none still resolves it,
  and `send` runs through `interceptTransport` in binding order rather than a
  loop of its own;
- `meta` reaches every interceptor and is never sent: not in the url, a header
  or the body.

The adapter the `shared-kernel` generator writes is one such adapter
([TD-0026](./TD-0026-the-shared-kernel-scaffolds-a-fetch-http-transport.md)).

**`HttpResolver` translates a failure in `protected failure(error, input)`.**
`resolve` awaits `send` inside `try`; on rejection it throws what
`this.failure(error, input)` returns, and `map` is not called. The default
returns `error` unchanged. A resolver whose callers must tell failures apart
overrides `failure` and turns an `HttpError` — by `status` and `body` — into a
failure its port declares: a type or a class in the port file, next to
`Resolver<In, Out>`
([TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md),
row 8).

```ts
// libs/auth/core/src/lib/application/ports/sign-in.port.ts
export enum SignInFailure {
  WrongCredentials = 'wrong-credentials',
  Unavailable = 'unavailable',
}
export class SignInRejected extends Error {
  constructor(readonly reason: SignInFailure) {
    super(reason);
  }
}

// libs/auth/core/src/lib/infrastructure/resolvers/sign-in.resolver.ts
protected override failure(error: unknown): unknown {
  if (error instanceof HttpError && error.status === 401) {
    return new SignInRejected(SignInFailure.WrongCredentials);
  }
  if (error instanceof HttpError && error.status >= 500) {
    return new SignInRejected(SignInFailure.Unavailable);
  }
  return error;
}
```

The use case catches the port's failure and turns it into an `Outcome`
([TD-0010](./TD-0010-commands-return-no-data.md)); it names no status code and
no `HttpError`. `HttpError`, interceptors and `failure` are parts of the
resolver concept, not new primitives
([TD-0011](./TD-0011-one-primitive-per-concept.md)), and the kernel imports no
inversify for them.

**The workspace's contracts publish the interceptor type and its token, and
re-export the error as a type.** `http-transport.interface.ts` in
`shared/contracts` holds, beside `HttpTransport` and `HttpTransport.$`:

```ts
import type {
  HttpError,
  HttpInterceptor as KernelHttpInterceptor,
  HttpNext,
  ServiceToken,
} from '@tactical-ddd/core';

export type { HttpError, HttpNext };
export type HttpInterceptor = KernelHttpInterceptor;
export const HttpInterceptor = {
  $: Symbol.for('shared/HttpInterceptor') as ServiceToken<HttpInterceptor>,
};
```

Types and tokens only ([TD-0001](./TD-0001-contracts-contain-types-only.md)).
Code that tests `instanceof HttpError` imports the class from
`@tactical-ddd/core`.

**A domain interceptor is a class in its domain's `core`, bound by
`<name>CoreModule`.** An interceptor that needs the domain's state — a session
token, a refresh — lives in
`libs/<domain>/core/src/lib/infrastructure/interceptors/<x>.interceptor.ts`,
carries `@injectable()`, and holds no session state of its own: it reads that
state through a port on each request. It stays out of the `core` barrel. The
domain's module binds it on the shared token:

```ts
export const authCoreModule = new ContainerModule(
  (options: ContainerModuleLoadOptions) => {
    options.bind(SessionPort.$).to(SessionStore).inSingletonScope();
    options.bind(HttpInterceptor.$).to(SessionInterceptor).inSingletonScope();
  },
);
```

The domain's start hook attaches nothing to the transport
([TD-0017](./TD-0017-inversify-is-the-container.md)).

**A business-agnostic interceptor lives in `shared/infrastructure` and is
bound by the composition root.** A language header, a correlation id, a retry
on 503 knows no domain
([TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md)); the file is
`libs/shared/infrastructure/src/lib/<x>.interceptor.ts`, and
`initAppContainer()` binds it on `HttpInterceptor.$` before it loads the
domain modules.

**Order is binding order.** Multi-injection returns the bindings in the order
they were made, and the first is the outermost. Shared interceptors are bound
first, so they are outermost; among the domains', the order is the order in
which the composition root loads their modules — in a generated root, the
`core` modules by context name, which the team reorders when it needs to. An
interceptor that must be outermost among them (one that refreshes a session
and retries) says so in a comment on its class, and the root loads its
domain's module first.

**An interceptor file comes from an element generator or is written by hand;
either way it is bound on `HttpInterceptor.$` by its module**:
`<name>CoreModule` for a domain's, the composition root for a shared one. A
generated interceptor holds no policy until the team writes it.

## Rejected alternatives

- **A registry on the adapter that a start hook attaches to and detaches
  from.** The hook would reach the interceptor point only through the concrete
  adapter class, which `core` may not name (TD-0018), and attach/detach would
  make teardown part of every domain's lifecycle for something the container
  already composes.
- **An error class per adapter.** `core` cannot import `shared/infrastructure`,
  so no resolver could name it, and a workspace that replaced the adapter
  would change the error every resolver reads.
- **The use case reading `status`.** It spreads transport knowledge into
  `application`; the use case would change when an endpoint moves from 401 to 403.
- **`map` receiving the error.** One method would then mix the success shape
  with the failure, and every `map` would need a branch it rarely uses.
- **An interceptor list on the adapter's config port.** Configuration would
  carry behaviour, and a domain could not add to a list only the application
  builds.
- **A priority field on interceptors.** A second ordering beside the one the
  composition root already writes down.
- **A template interceptor that carries a policy.** No template could
  implement a real policy. A generated interceptor is a skeleton whose
  `intercept` the team writes, bound like any other.

## Consequences for code

- A remote failure reaches a resolver as `HttpError` from `@tactical-ddd/core`,
  whatever the transport.
- A thrown `HttpError` carries `status`, `body`, `method`, `url` (no query
  string, no fragment) and optionally `cause`; never the request's headers,
  query or body.
- A resolver that callers need to tell failures apart overrides `failure`
  and returns a failure declared in its port file; `map` stays the success
  mapping. A use case maps the port's failure to an `Outcome` and names no
  status code and no `HttpError`.
- `http-transport.interface.ts` in `shared/contracts` exports the
  `HttpInterceptor` and `HttpNext` types, `HttpInterceptor.$` (`Symbol.for('shared/HttpInterceptor')`,
  cast to `ServiceToken<HttpInterceptor>`) and `HttpError` as a type
  only.
- Every `HttpTransport` adapter takes `HttpInterceptor.$` by optional
  multi-injection, sends through `interceptTransport`, never sends `meta`, and
  declares `@tactical-ddd/core` in its library's `package.json`.
- A domain interceptor is
  `libs/<domain>/core/src/lib/infrastructure/interceptors/<x>.interceptor.ts`,
  `@injectable()`, stateless, not exported from `core/src/index.ts`, and bound
  in `<name>-core.module.ts` with
  `bind(HttpInterceptor.$).to(X).inSingletonScope()`.
- A business-agnostic interceptor is
  `libs/shared/infrastructure/src/lib/<x>.interceptor.ts`, bound in the
  application's composition root before the domain modules are loaded.
- The order of interceptors is changed by changing the order of bindings and
  module loads in the composition root.
- A `*.interceptor.ts` comes from an element generator or is written by hand.
  Either way it is bound on `HttpInterceptor.$` in `<name>-core.module.ts` or
  in the composition root.

## Signals you are violating it

- An error class of its own thrown by an `HttpTransport` adapter for a non-2xx
  response.
- `HttpInterceptor`, `addInterceptor(`, `.use(` or `interceptTransport(` inside
  a start hook or its disposer.
- `bind(HttpInterceptor.$)` outside `libs/*/core/src/lib/*-core.module.ts`,
  an application's composition root, a spec and a testing library.
- `.interceptor` in `libs/*/core/src/index.ts`.
- `HttpError`, `.status ===`, `status >=` or a numeric status literal
  (`401`, `404`, `503`) under `libs/*/core/src/lib/application/**`.
- A mutable field holding a token, a session or a "refreshing" flag on a
  class in a `*.interceptor.ts`.
- `meta` passed into a client call's url, headers or body in an
  `HttpTransport` adapter.
- `headers` or `query` among the fields of a thrown `HttpError`.
- A `priority` or `order` field on an interceptor class.
- A `map` override that takes or branches on an error, or a `catch` inside
  `resolve` of a resolver subclass.

## Related

- [TD-0016](./TD-0016-one-resolver-per-endpoint.md) — the resolver, and why policy lives in the transport
- [TD-0017](./TD-0017-inversify-is-the-container.md) — the core module, the start hook and the composition root
- [TD-0026](./TD-0026-the-shared-kernel-scaffolds-a-fetch-http-transport.md) — the generated adapter that follows this contract
- [TD-0001](./TD-0001-contracts-contain-types-only.md) — the type re-exports and the token in `shared/contracts`
- [TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md) — why an interceptor with domain state cannot live in `shared/infrastructure`
- [TD-0010](./TD-0010-commands-return-no-data.md) — the outcome a use case makes of the port's failure
- [TD-0011](./TD-0011-one-primitive-per-concept.md) — `HttpError`, interceptors and `failure` belong to the resolver concept
- [TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md) — why `core` cannot name an adapter's class or error
- [TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md) — row 8: the port file a failure type is declared in
