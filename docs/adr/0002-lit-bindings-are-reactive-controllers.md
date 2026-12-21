# ADR-0002 — The Lit bindings are reactive controllers, and the container reaches them through `@lit/context`

- **Status:** accepted
- **Date:** 2026-11-13
- **Scope:** the run-time package `@tactical-ddd/lit` — its public surface, its dependencies, how an element subscribes to a domain stream and how it reaches the application's container; builds the third framework bridge on [TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md). It does not cover the generators: the `lit` preset is [ADR-0003](./0003-lit-preset-generates-with-nx-js.md). A repository record: it describes how this package is built and is not shipped to scaffolded workspaces

## Context

[TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) keeps framework bindings in
packages of their own, and two exist: `@tactical-ddd/react` and
`@tactical-ddd/vue`. Each ships the same three things — a subscription to any
`Subscribable` (`useObserved`), the same for a facade's watch with "nothing
yet" collapsed into `LoadStatus.Loading` (`useWatch`,
[TD-0008](../../packages/nx/adr/TD-0008-value-and-freshness-are-one-state.md)), and the bridge to
the application's one container (`DIProvider` / `diPlugin` and `useInjection`,
TD-0017).

A Lit element has none of them. Lit ships nothing that consumes a
`Subscribable`: `@lit/task` runs promises and carries a status vocabulary of
its own, the `until` and `asyncReplace` directives take promises and async
iterables. An element that wants a facade's watch therefore subscribes in
`connectedCallback`, unsubscribes in `disconnectedCallback`, resets the value
when the property the stream depends on changes, and calls `requestUpdate()` —
the four things the React and Vue bindings exist to stop people from writing
by hand.

Lit differs from React and Vue in three ways that decide the shape:

- behaviour is composed with a **reactive controller** — an object the element
  owns and Lit calls on connect, update and disconnect — not with a function
  called during render;
- a controller is created together with the element, **before it is
  connected**, and an element can be disconnected and connected again;
- there is no application object to install a plugin into and no component
  tree to wrap: what an ancestor provides reaches a descendant through the
  context protocol, a DOM event that crosses shadow roots.

The conventions so far let a binding package depend on `@tactical-ddd/core`,
its framework and `inversify`, and on nothing else. A Lit bridge to the
container needs the context protocol, which Lit publishes as a separate
package, `@lit/context`.

## Decision

**The Lit bindings are reactive controllers, named for what they do.**
`@tactical-ddd/lit` exports `ObservedController`, `WatchController` and
`InjectionController` — the counterparts of `useObserved`, `useWatch` and
`useInjection`. Each registers itself with `host.addController(this)` in its
constructor and exposes one read-only `value`. The package exports no `use*`
function, no decorator, no base class and no mixin, and defines no custom
element.

**A controller takes a function that builds its stream, and a dependency
list.**

```ts
new ObservedController<T>(host, source: () => Subscribable<T>, deps?: () => readonly unknown[]);
new WatchController<T>(host, source: () => Watch<T>, deps?: () => readonly unknown[]);
```

`source` runs when the host is connected, never in the constructor, because
that is the first moment the container is reachable. `deps` is read in
`hostUpdate` and compared item by item with `Object.is`; a change ends the
subscription, forgets the value and subscribes to a new source inside the
update in progress, so the element never renders a value that belongs to the
argument it has moved on from. Without `deps` the source is built once per
connection.

**A connection is a mount.** `hostDisconnected` ends the subscription.
`hostConnected` subscribes from nothing — `value` is `undefined` again — and
requests an update, because a host that is connected again does not update on
its own. An update that was pending when the host was disconnected does not
subscribe.

**`WatchController` is `ObservedController` with `undefined` collapsed into
loading.** It extends `ObservedController<Loadable<T>>` and overrides `value`
to return one shared `{ status: LoadStatus.Loading }` constant in its place
(TD-0008). Stream failures are not handled by either controller: they belong
to the source or to the `Failed` state of the value.

**The container travels through `@lit/context`, under one exported context.**
`DI_CONTAINER` is `createContext<Container>(Symbol.for('@tactical-ddd/lit:container'))`
— a registered symbol, so two copies of the package on one page agree on the
key. `provideContainer(element, container)` creates a `ContextProvider` on
`element`; the application calls it once, with what `initAppContainer()`
returned (TD-0017), before the elements that inject are connected. Because
`DI_CONTAINER` is an ordinary context, an application may provide or consume
it with `@lit/context` itself.

**`InjectionController` resolves on read, synchronously, once per
connection.** `value` dispatches one non-subscribing `ContextEvent` from the
host, takes the container the provider hands back before `dispatchEvent`
returns, calls `container.get(token)` and keeps the result until
`hostDisconnected`. With no provider above the host — or a host that is not
connected — it throws a message naming `provideContainer`. Resolving on read
is what lets a `WatchController` declared before the `InjectionController` it
reads work: the order of field initialisers does not matter.

**`@lit/context` is a peer dependency of `@tactical-ddd/lit`, and the only
package beyond the usual three.** The manifest lists `@tactical-ddd/core`,
`lit`, `@lit/context` and `inversify` under `peerDependencies` and has no
`dependencies`. `lit` and `inversify` are imported as types only;
`@lit/context` is imported only under `src/lib/di`.

**The preset is a decision of its own.** This record fixes the package. Nx
ships no Lit plugin to delegate a `ui` or `features` library to, so what
`--preset=lit` generates is decided in
[ADR-0003](./0003-lit-preset-generates-with-nx-js.md).

## Rejected alternatives

- **`useObserved` / `useWatch` functions mirroring the hooks.** Lit has no
  render-time call site that owns a subscription; a function would have to
  take the host and return an object with a lifecycle, which is a controller
  under a misleading name.
- **Decorators (`@observed()`, `@inject(Token.$)`).** Lit supports two
  decorator dialects selected by compiler options, and the generated libraries
  already fix `experimentalDecorators` for inversify
  ([ADR-0011](./0011-generated-libraries-get-decorator-settings-and-the-container-jest-transform.md)); a decorator
  here would tie an element's build to that choice. `@inject` would also
  collide by name with inversify's.
- **Passing the stream itself, as the React hook does.** The facade it comes
  from is resolved from the container, which a field initialiser cannot reach;
  every caller would wrap the controller in a `connectedCallback`.
- **Handing `deps` to the source as arguments (the `@lit/task` shape).** The
  tuple type needs `as const` or a `const` type parameter at every call site
  and a cast inside the controller for the form without arguments, and the
  source closes over the element either way.
- **`@lit/task` for watches.** It models a promise, not a stream, and its
  `TaskStatus` would sit beside `LoadStatus` as a second vocabulary for the
  same state, which TD-0008 forbids.
- **A hand-written `context-request` listener instead of `@lit/context`.**
  About thirty lines and no extra peer, but it leaves two implementations of
  a community protocol on one page and makes this package the owner of its
  edge cases — a provider added below an existing one, a consumer that is
  also a provider.
- **`ContextConsumer` with a subscription.** The container would arrive
  asynchronously, so `value` would be `undefined` first and every read would
  need a second check; the container is created once and never swapped
  (TD-0017), so there is nothing to subscribe to.
- **A module-level container the controllers read directly.** No provider to
  forget, but it is a second way to hold the container, breaks a spec that
  builds a fresh one, and makes two applications on one page share it.
- **A `<di-provider>` element.** The package would claim a custom-element name
  in a global registry, and a container set as a property arrives after the
  children it is meant for have connected.

## Consequences for code

- `packages/lit` is a run-time package (TD-0007): it never imports
  `@nx/devkit`, `typescript`, `fs` or `path`, and its `package.json` has
  `peerDependencies` on `@tactical-ddd/core`, `lit`, `@lit/context` and
  `inversify` and no `dependencies`.
- Outside specs, `packages/lit/src` imports only types from `lit` and
  `inversify`; `@lit/context` is imported only by files under
  `src/lib/di`.
- A controller's constructor takes the host first and calls
  `host.addController(this)`; it reads neither the stream nor the container
  there.
- `ObservedController` subscribes with a value callback only, resets its
  value on every new subscription, and unsubscribes in `hostDisconnected`.
- `WatchController` adds nothing to `ObservedController` but the `value`
  override, and returns the same loading object every time.
- `InjectionController` holds no reference to the container between reads and
  drops the resolved instance in `hostDisconnected`.
- An application provides the container before the module that defines its
  root element is evaluated: an element already in the document is connected
  the moment its class is defined.
- A Lit element reaches a domain as a React screen does — the facade by its
  token, the watch through `WatchController` — and nothing in a `features`
  library creates a `Container` (TD-0017).
- Specs run on Vitest in jsdom against real `LitElement` hosts; a claim about
  what is rendered is asserted on the shadow root after `updateComplete`.
- The conventions' rule that a binding depends on its framework and nothing
  else names `@lit/context` as the exception.
- What a Lit workspace has to follow reaches it through TD-0017, which names
  the Lit bridge next to the React and Vue ones, and
  through the generated `AGENTS.md`. Neither cites this record.

## Signals you are violating it

- `customElements.define(` or a Lit decorator (`@customElement`, `@property`,
  `@state`, `@consume`, `@provide`) in `packages/lit/src` outside a
  `*.spec.ts`.
- `export const use` or `export function use` in `packages/lit/src`.
- A value import from `'lit'` in `packages/lit/src` outside a spec
  (`import { … } from 'lit'` without `type`).
- A `"dependencies"` block in `packages/lit/package.json`, or a fifth entry in
  its `peerDependencies`.
- `addEventListener('context-request'` or `ContextConsumer` in
  `packages/lit/src` outside a spec.
- `createContext(` with `Symbol(` rather than `Symbol.for(`.
- `new Container(` or `container.load(` in `packages/lit/src` outside a spec.
- A controller constructor in `packages/lit/src` whose `source` parameter is a
  `Subscribable` or a `Watch` rather than a function returning one.
- `TaskStatus` or `@lit/task` beside a facade's watch in a Lit element.
- `ADR-0002` or `ADR-0003` cited in a file under `packages/nx/adr` or in a
  generator template.

## Related

- [ADR-0003](./0003-lit-preset-generates-with-nx-js.md) — the `lit` preset that installs this package and scaffolds a controller over it
- [TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md) — the one container and the React and Vue bridges this record adds a third to
- [TD-0008](../../packages/nx/adr/TD-0008-value-and-freshness-are-one-state.md) — why a watch's "nothing yet" is `LoadStatus.Loading` and no second status vocabulary is allowed
- [TD-0002](../../packages/nx/adr/TD-0002-facade-is-the-only-public-surface.md) — the facade an element resolves and subscribes to
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — bindings in packages of their own, dev-time kept out of them
