# TD-0027 — The HTTP boundary: interceptors are bound on `HttpInterceptor.$`, every transport rejects with the kernel `HttpError`, and a resolver translates it in `failure`

- **Status:** accepted; amended 2026-12-21 (its adapter rules apply to any `HttpTransport` adapter if TD-0026 is rejected)
- **Date:** 2026-12-21
- **Scope:** the kernel's HTTP boundary in `@tactical-ddd/core` (`HttpError`, `HttpNext`, `HttpInterceptor`, `interceptTransport`, `HttpResolver.failure`); the `HttpInterceptor` type and token in `libs/shared/contracts/src/lib/interfaces/http-transport.interface.ts`; the interceptor chain and the rejection of the `HttpTransport` adapter in `libs/shared/infrastructure`; where an interceptor lives, who binds it and in which order; what a use case may read of an HTTP failure

## Context

[TD-0016](./TD-0016-one-resolver-per-endpoint.md) puts cross-cutting policy —
credentials, retries, refresh-on-401 — in "an interceptor on the
`HttpTransport` adapter", and its 2026-12-17 and 2026-12-18 amendments say an
interceptor that needs its domain's state is attached to the transport by the
domain's `start<Name>` hook ([TD-0017](./TD-0017-inversify-is-the-container.md),
[TD-0023](./TD-0023-a-files-role-is-in-its-name.md)). Nothing could do that.
The kernel's `HttpTransport` has one method, `send`; the port in
`shared/contracts` is that type; and the `FetchHttpTransport` the
`shared-kernel` generator writes
([TD-0026](./TD-0026-the-shared-kernel-scaffolds-a-fetch-http-transport.md))
has no attach point and ignores the `meta` flags a resolver sets for the
interceptors. A hook that wanted to attach one would have had to resolve the
concrete adapter class, which only the composition root may name
([TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md)),
and keep a detach function for teardown.

The second problem is the failure. TD-0016 says the use case reads the
failure and turns it into an outcome, that the resolver does not classify
failures, and that nothing outside `infrastructure` names a status code.
TD-0026 makes the adapter reject with `FetchHttpTransportError`, a class
exported from `shared/infrastructure`. `core` cannot import that library
(TD-0018), so neither the resolver nor the use case can name the error, and
the use case would have to read a status code to tell "wrong password" (401)
from "try later" (503). Each of the three rules could be kept only by
breaking another.

The user decided both questions on 2026-12-21: interceptors are DI bindings
on one token, not a registry on the adapter; and the kernel owns one HTTP
error that a resolver translates before the use case sees it.

## Decision

**`@tactical-ddd/core` ships one HTTP error, `HttpError`, for every
transport.** It carries the response status and body and the method and url of
the request — the url without its query string — and nothing else of the
request: no query and no headers, because they may carry a token or a
personal value that would then reach a log. A parse failure or another
underlying error is its optional `cause`, set with `Object.defineProperty` so
the class works on an ES2020 target.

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

A failure of the network itself (what `fetch` throws before any response)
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
inner `send` directly. An adapter over `fetch`, axios or the workspace's own
client calls it rather than writing its own loop.

```ts
export function interceptTransport(
  transport: HttpTransport,
  interceptors: readonly HttpInterceptor[],
): HttpTransport;
```

**`HttpResolver` translates a failure in `protected failure(error, input)`.**
`resolve` awaits `send` inside `try`; on rejection it throws what
`this.failure(error, input)` returns, and `map` is not called. The default
returns `error` unchanged. A resolver whose callers must tell failures apart
overrides `failure` and turns an `HttpError` — by `status` and `body` — into a
failure its port declares: a type or a class in the port file of that row of
[TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md), next
to `Resolver<In, Out>`.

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
no `HttpError`. The status codes stay in `infrastructure`, as TD-0016 asks.
`HttpError`, interceptors and `failure` are parts of the existing resolver
concept, not new primitives
([TD-0011](./TD-0011-one-primitive-per-concept.md)), and the kernel imports
no inversify for them.

**The workspace's contracts publish the interceptor type and its token, and
re-export the error as a type.** `http-transport.interface.ts` in
`shared/contracts` gains, beside `HttpTransport` and `HttpTransport.$`:

```ts
import type {
  HttpError,
  HttpInterceptor as KernelHttpInterceptor,
  HttpNext,
} from '@tactical-ddd/core';

export type { HttpError, HttpNext };
export type HttpInterceptor = KernelHttpInterceptor;
export const HttpInterceptor = {
  $: Symbol.for('HttpInterceptor') as ServiceIdentifier<HttpInterceptor>,
};
```

Types and tokens only ([TD-0001](./TD-0001-contracts-contain-types-only.md)).
Code that tests `instanceof HttpError` imports the class from
`@tactical-ddd/core`.

**`FetchHttpTransport` rejects with `HttpError` and receives every
`HttpInterceptor.$` binding.** A non-2xx response rejects with `HttpError`;
a 2xx body that is not the JSON it claims to be rejects with `HttpError` whose
`cause` is the parse error. `FetchHttpTransportError` no longer exists. The
constructor takes the interceptors by inversify's optional multi-injection, so
a workspace that binds none still resolves the adapter, and `send` runs
through `interceptTransport(…, interceptors)` in binding order. `meta` reaches
every interceptor and is never sent: not in the url, not in a header, not in
the body. `@tactical-ddd/core` is now a value import of the adapter, so
`libs/shared/infrastructure/package.json` declares it. These rules for the
generated adapter hold while `FetchHttpTransport` is the adapter TD-0026
scaffolds; if TD-0026 is rejected, they apply to whatever adapter implements
`HttpTransport`. _(Amended 2026-12-21.)_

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

`start<Name>` attaches nothing to the transport; it starts long-lived actors
only (TD-0017).

**Order is the module load order in the composition root.** Multi-injection
returns the bindings in the order they were made, and the first is the
outermost. Shared interceptors come first (below); among the domains', an
interceptor that must be outermost (one that refreshes a session and retries)
says so in a comment on its class, and the composition root loads its
domain's module before the others.

**A business-agnostic interceptor lives in `shared/infrastructure` and is
bound by the composition root.** A language header, a correlation id, a
retry on 503 knows no domain
([TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md)); the file is
`libs/shared/infrastructure/src/lib/<x>.interceptor.ts`, and
`initAppContainer()` binds it on `HttpInterceptor.$` before it loads the
domain modules, so shared interceptors are outermost.

**No generator writes an interceptor file.** The generated guide and the
documentation show one; a template could implement no real policy.

## Rejected alternatives

- **A registry on `FetchHttpTransport` that `start<Name>` attaches to and
  detaches from.** Rejected because the hook would reach the interceptor
  point only through the concrete adapter class, which `core` may not name
  (TD-0018), and attach/detach would make teardown part of every domain's
  lifecycle for something the container already composes.
- **An error class per adapter (`FetchHttpTransportError`).** Rejected
  because `core` cannot import `shared/infrastructure`, so no resolver could
  name it, and a workspace that replaced the adapter would change the error
  every resolver reads.
- **The use case reading `status`.** Rejected because it spreads transport
  knowledge into `application`; the use case would change when an endpoint
  moves from 401 to 403.
- **`map` receiving the error.** Rejected because one method would then mix
  the success shape with the failure, and every `map` would need a branch it
  rarely uses.
- **An interceptor list on the config port
  (`FetchHttpTransportConfig.interceptors`).** Rejected because configuration
  would carry behaviour, and a domain could not add to a list only the
  application builds.
- **A template interceptor written by a generator.** Rejected because no
  template could implement a real policy; it would be an empty class every
  workspace deletes or ships.

## Consequences for code

- A remote failure reaches a resolver as `HttpError` from `@tactical-ddd/core`,
  whatever the transport. An adapter of `HttpTransport` rejects with it for a
  non-2xx response and for a body it cannot parse (with `cause`), and with
  nothing else of its own.
- A thrown `HttpError` carries `status`, `body`, `method`, `url` (no query
  string) and optionally `cause`; it never carries the request's headers,
  query or body.
- A resolver that callers need to tell failures apart overrides `failure`
  and returns a failure declared in its port file; `map` stays the success
  mapping. A use case maps the port's failure to an `Outcome` and names no
  status code and no `HttpError`.
- `libs/shared/contracts/src/lib/interfaces/http-transport.interface.ts`
  exports the `HttpInterceptor` and `HttpNext` types, `HttpInterceptor.$`
  (`Symbol.for`, cast to `ServiceIdentifier<HttpInterceptor>`) and
  `HttpError` as a type only.
- `FetchHttpTransport` takes every `HttpInterceptor.$` binding by optional
  multi-injection and sends through `interceptTransport`; it never sends
  `meta`. `libs/shared/infrastructure/package.json` declares
  `@tactical-ddd/core`.
- A domain interceptor is
  `libs/<domain>/core/src/lib/infrastructure/interceptors/<x>.interceptor.ts`,
  `@injectable()`, stateless, not exported from `core/src/index.ts`, and bound
  in `<name>-core.module.ts` with
  `bind(HttpInterceptor.$).to(X).inSingletonScope()`.
- A business-agnostic interceptor is
  `libs/shared/infrastructure/src/lib/<x>.interceptor.ts`, bound by
  `apps/<app>/src/composition-root.ts` before the domain modules are loaded.
- `start<Name>` and its disposer attach and detach no interceptor.
- The order of interceptors is changed by changing the order of bindings in
  the composition root, never by a priority field.
- No generator writes a `*.interceptor.ts`.

## Signals you are violating it

- `FetchHttpTransportError` anywhere in a workspace.
- `HttpInterceptor`, `addInterceptor(`, `.use(` or `interceptTransport(` inside
  a `start<Name>` body or its disposer.
- `bind(HttpInterceptor.$)` outside `libs/*/core/src/lib/*-core.module.ts`
  and `apps/*/src/composition-root.ts`.
- `.interceptor` in `libs/*/core/src/index.ts`.
- `HttpError`, `.status ===`, `status >=` or a numeric status literal
  (`401`, `404`, `503`) under `libs/*/core/src/lib/application/**`.
- A mutable field holding a token, a session or a "refreshing" flag on a
  class in a `*.interceptor.ts`.
- `meta` passed into the `fetch` call's url, `headers` or `body` in
  `fetch-http-transport.adapter.ts`.
- `headers` or `query` among the fields of a thrown `HttpError`, or a url
  with `?` passed to its constructor.
- `from '@tactical-ddd/core'` in a file under `libs/shared/infrastructure/**`
  while `libs/shared/infrastructure/package.json` does not declare it.
- A `map` override that takes or branches on an error, or a `catch` inside
  `resolve` of a resolver subclass.

## Related

- [TD-0016](./TD-0016-one-resolver-per-endpoint.md) — amended: interceptors are bound on `HttpInterceptor.$`, not attached by `start<Name>`; the resolver translates the failure, the use case still turns it into an outcome
- [TD-0017](./TD-0017-inversify-is-the-container.md) — amended: the hook starts actors only; the core module and the composition root bind interceptors
- [TD-0023](./TD-0023-a-files-role-is-in-its-name.md) — amended: the `.interceptor.ts` row, its folders and who binds it
- [TD-0026](./TD-0026-the-shared-kernel-scaffolds-a-fetch-http-transport.md) — amended: `FetchHttpTransportError` gives way to `HttpError`; multi-injection; `meta` not sent; `@tactical-ddd/core` declared
- [TD-0001](./TD-0001-contracts-contain-types-only.md) — the type re-exports and the token in `shared/contracts`
- [TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md) — why an interceptor with domain state cannot live in `shared/infrastructure`
- [TD-0010](./TD-0010-commands-return-no-data.md) — the outcome a use case makes of the port's failure
- [TD-0011](./TD-0011-one-primitive-per-concept.md) — `HttpError`, interceptors and `failure` belong to the resolver concept
- [TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md) — why `core` cannot name an adapter's error, and why the root binds shared interceptors
- [TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md) — rows 5 and 8: the shared port, the resolver, and the port file a failure type is declared in
