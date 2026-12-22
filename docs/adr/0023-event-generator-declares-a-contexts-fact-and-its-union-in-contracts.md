# ADR-0023 — The `event` generator declares a fact with its first subscriber's handler

- **Status:** accepted
- **Date:** 2026-12-22
- **Scope:** the `event` generator of `@tactical-ddd/nx`: its options (`packages/nx/src/generators/event/schema.json`, `schema.d.ts`), the files `event.ts` writes from `files/__fileName__.event.ts.template` and `handler-files/{handler,spec}/**`, the union it creates or extends (`event-union.ts`), the binding and the start it adds to the subscriber's core module, the packages it declares, the lines it logs, the names it derives and rejects, its `generators.json` description and its specs. Where a fact lives, how it is named, what its payload holds, when it may be declared and who owns a subscription is [TD-0022](../../packages/nx/adr/TD-0022-one-event-bus-per-composition-root.md); this record does not restate or relax it. How the contexts and the shared kernel are found is [ADR-0015](./0015-element-generators-locate-a-contexts-libraries-by-their-tags.md) and [ADR-0019](./0019-element-generators-locate-the-shared-kernel-by-its-tags.md); how a module is edited is [ADR-0014](./0014-generators-append-bindings-to-a-module-through-the-typescript-ast.md). A repository record: it describes how a generator is built and is not shipped to scaffolded workspaces.

## Context

[TD-0022](../../packages/nx/adr/TD-0022-one-event-bus-per-composition-root.md)
puts a fact in `libs/<publisher>/contracts/src/lib/events/<name>.event.ts`, as
`DomainEvent<'<publisher>.<PastTenseFact>', { … }>` with a primitive payload,
next to the publisher's `<Publisher>Event` union, re-exported from the barrel;
the composition root's `AppEvent` gains that union. It also says that a fact
is declared "in the same change as its first subscriber", that a fact nobody
subscribes to is not declared, and that a long-lived subscription is an
`*EventHandler` in the subscriber's `core` whose `start()` returns the
`Unsubscribe`, started by `start<Name>` and ended by its disposer.

The first version of the generator wrote only the fact. Its architecture
review blocked it: every run produced TD-0022's signal, a `*.event.ts` whose
`type` appears in no `.on('`. The user decided on 2026-12-22 that the
generator takes the subscriber and writes the consumer with the fact. This
record states that design; nothing of the first version shipped.

## Decision

**A run declares a fact together with its first subscriber.**
`nx g @tactical-ddd/nx:event --domain=<publisher> --name=<fact>
--subscriber=<context> [--handler=<action>]`. The options:

| Option       | Required | Meaning                                                                                                                             |
| ------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `domain`     | yes      | The publishing context (`domain:<name>` tag); the fact goes to its `contracts`.                                                     |
| `name`       | yes      | The fact, kebab-case past tense; `$default` argv 0, the element pattern.                                                            |
| `subscriber` | yes      | The reacting context; its `core` gets the handler. It may equal `domain`.                                                           |
| `handler`    | no       | What the handler does, kebab-case. Absent or empty: `<Fact>EventHandler`; given: `<Action>On<Fact>EventHandler` (TD-0009's naming). |

Every option has an `x-prompt`; `handler`'s pattern accepts the empty answer,
which keeps the default, as the `interceptor` generator's optional `domain`
prompt does ([ADR-0021](./0021-interceptor-generator-places-an-interceptor-by-its-domain-option.md)).
`schema.d.ts` mirrors them (`subscriber: string; handler?: string`).

**Every check runs before the first write.** In order: `eventNames` and
`assertFactName` reject a fact whose class name ends in `Changed`, `Updated`
or `Invalidated`, citing
[TD-0009](../../packages/nx/adr/TD-0009-notifications-go-to-the-bus.md), or in
`Request`, `Command` or `Query`, citing TD-0022; `handlerNames` validates the
handler name; `resolveContext(domain)` must have a `contracts` library (else
the error names `domain --layers=contracts`); `resolveContext(subscriber)`
must have a `core` (its own error names the `domain` command);
`resolveSharedKernel(tree).contracts`, where `EventBus.$` lives, must exist
(else the error names `SHARED_KERNEL_COMMAND`). A rejected run leaves the tree
unchanged; the generator never creates a library.

**The fact, in the publisher's contracts.** `files/__fileName__.event.ts.template`
renders `<contracts sourceRoot>/lib/events/<name>.event.ts` exactly in the
shape of TD-0022's example: `import type { DomainEvent } from
'@tactical-ddd/core'` and `export type <Fact> = DomainEvent<'<publisher>.<Fact>',
{ id: string; occurredAt: string }>`. The payload is a placeholder of
primitive fields, and the doc comment says the team replaces them with the
primitives that make the fact meaningful. The barrel gets the file's
`export *` through `ensureBarrelExport` (`.js` in an ESM library). No spec:
the file holds types only
([TD-0001](../../packages/nx/adr/TD-0001-contracts-contain-types-only.md)).

**The union is created with the first fact and extended through the AST.**
When no other `*.event.ts` of the directory declares `export type
<Publisher>Event`, the new file declares `export type <Publisher>Event =
<Fact>;`. Otherwise `appendToUnion` (`event/event-union.ts`) inserts
` | <Fact>` at the end of that union's type and `import type { <Fact> } from
'./<name>.event'` (`.js` in an ESM library) after the file's last import,
through the TypeScript AST and with insertions only, as ADR-0014 edits a
module. Appending a member is the one change to an existing line that
TD-0007 allows a generator; every member already there stays. It returns
`present` when the union already names the fact and
`unrecognised` — nothing written, the two lines logged — when the file has no
such exported union or imports the name from elsewhere.

**The handler, in the subscriber's core.**
`handler-files/handler/**` renders `<core sourceRoot>/lib/application/event-handlers/<x>.event-handler.ts`:
an `@injectable()` `<X>EventHandler` whose constructor takes
`@inject(EventBus.$) private readonly bus: EventBus<<Publisher>Event>` (the
shared contracts' bus, typed by the publisher's union), whose
`start(): Unsubscribe` returns `this.bus.on('<publisher>.<Fact>', (fact) =>
this.handle(fact))`, and whose `handle` throws "does not handle … yet" until
the team calls a use case there. `handler-files/spec/**` renders its spec
beside it, run against a real `DomainEventBus` (TD-0022 allows it in specs):
the handler receives the fact until the returned function stops it. The spec
imports `describe`/`it`/`expect` from the runner when its API is not global,
and is not written when the core has no jest or vitest configuration. The
handler is not exported from the core barrel
([TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md)). The
templates live in `handler-files/`, beside `files/`, because `generateFiles`
renders a whole directory and the handler goes to another library.

**The binding and the start, through the module helpers.** `addBinding`
appends `bind(<X>EventHandler).toSelf().inSingletonScope();` to
`<subscriber>CoreModule`, and `addStart` (`utils/module-starts.ts`, ADR-0014)
appends `stops.push(container.get(<X>EventHandler).start());` to
`start<Subscriber>`, each with the handler's import from the module's
directory. When the module is not found or a helper answers `unrecognised`,
the files stay written and the line is logged.

**The manifests declare what the written files import**, through
`declarePackage` (`utils/declare-dependencies.ts`), which keeps a range
already in `dependencies` or `peerDependencies` and leaves a library without a
manifest alone: `@tactical-ddd/core` at `coreVersion(tree)` in the publisher's
contracts; the publisher's contracts and the shared contracts at
`workspacePackageRange(tree)`, and `@tactical-ddd/core` at `coreVersion(tree)`,
in the subscriber's core.

**The `AppEvent` line is logged, never written.** For the publisher's first
fact the generator logs the union's import from the contracts import path and
`export type AppEvent = … | <Publisher>Event;`. It never opens a
`composition-root.ts` or a path under `apps/**`: the root belongs to the
application (TD-0017). An existing file is kept; `formatFiles` is the last
call; every template ends in `.ts.template`.

## Rejected alternatives

- **Writing the fact alone and logging a reminder about the subscriber** (the
  first version). Every run leaves a fact nobody subscribes to, the signal
  TD-0022 names; a reminder does not make the change complete.
- **Amending TD-0022 so that a generator may declare a fact ahead of its first
  subscriber.** It reverses a rule of an accepted record to suit a tool.
- **A handler that only logs the fact.** TD-0022 rejects a subscriber that
  only logs. The placeholder throws instead, so a started but unfinished
  handler is loud, as an unimplemented use case is.
- **A union file of its own (`events/index.ts`).** A file whose name states no
  role ([TD-0023](../../packages/nx/adr/TD-0023-a-files-role-is-in-its-name.md))
  and a second barrel entry; TD-0022's example keeps the union beside the fact.
- **Extending the union with `.replace(` on its text, or only logging the
  line.** A text replace rewrites the team's line and breaks on a reformatted
  union; a logged line leaves a fact outside its union, which `bus.on` then
  rejects at compile time.
- **Writing `AppEvent` into the composition root.** The root belongs to the
  application (TD-0017), and the generator would have to find which roots
  load the subscriber.
- **A payload option (`--fields=orderId:string`).** A mini-language for one
  line of TypeScript, and a primitive check a string cannot carry.

## Consequences for code

- `event/schema.json` has `domain`, `name`, `subscriber` (all `required`) and
  `handler`, each with an `x-prompt`; `handler`'s `pattern` accepts `''`.
- `event.ts` runs `eventNames`, `assertFactName`, `handlerNames`, both
  `resolveContext` calls and `resolveSharedKernel` before its first write.
- The files written are the fact, the handler and its spec. The files edited
  are the contracts barrel (`ensureBarrelExport`), the union file
  (`appendToUnion`), the subscriber's core module (`addBinding`, `addStart`)
  and the two manifests (`declarePackage`).
- The event template uses `DomainEvent<` with a primitive placeholder payload;
  no `Record<never, never>`, no hand-written `Readonly<{ type … }>`.
- `event.spec.ts` covers: the fact and its TD-0001 shape, the handler and its
  spec, the binding and the start in the parsed module, `--handler`, a second
  run byte-identical, a second fact appended to the union (CJS and ESM), an
  ESM subscriber core, the `AppEvent` line on the first fact only, an
  unrecognised start hook, each manifest declaration with a kept range and a
  peer range, one rejection per suffix group, a missing subscriber, a
  subscriber without core, no shared contracts, and one case with both
  libraries outside `libs/<name>` (ADR-0015).

## Signals you are violating it

- `event/schema.json` without `subscriber` in `required`.
- `Record<never, never>` or `Readonly<{ type` in
  `event/files/__fileName__.event.ts.template`.
- `.replace(` on the text of a `*.event.ts` in `event.ts` or `event-union.ts`,
  or a `tree.write(` of a union file outside `appendToUnion`.
- `composition-root` or `apps/` in `event.ts`, or a `libraryGenerator`/`domain`
  call there.
- A `*.module.ts` edited in `event.ts` other than through `addBinding` and
  `addStart`.
- `assertFactName` or a `resolve*` call after the first write.
- A handler template without `start(): Unsubscribe`, or a `bus.on(` in a
  constructor.

## Related

- [TD-0022](../../packages/nx/adr/TD-0022-one-event-bus-per-composition-root.md): where a fact lives, its tag and payload, the union in `AppEvent`, a fact arrives with its first subscriber, the handler a start hook starts
- [TD-0009](../../packages/nx/adr/TD-0009-notifications-go-to-the-bus.md): a state change is a watch; the `*EventHandler` naming
- [TD-0014](../../packages/nx/adr/TD-0014-the-bus-carries-facts-only.md): the bus carries facts only
- [TD-0001](../../packages/nx/adr/TD-0001-contracts-contain-types-only.md): the event file holds types only
- [TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md): the binding, the start hook and its disposer; the root alone owns `AppEvent`
- [TD-0023](../../packages/nx/adr/TD-0023-a-files-role-is-in-its-name.md): the `.event.ts` and `.event-handler.ts` names
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md): an element generator adds files and never creates a library; the fact-union member is its one allowed change to an existing line
- [ADR-0014](./0014-generators-append-bindings-to-a-module-through-the-typescript-ast.md): `addBinding` and `addStart`
- [ADR-0015](./0015-element-generators-locate-a-contexts-libraries-by-their-tags.md), [ADR-0019](./0019-element-generators-locate-the-shared-kernel-by-its-tags.md): how the libraries are found
- [ADR-0020](./0020-resolver-generator-writes-a-core-resolver-port-and-its-http-resolver.md), [ADR-0021](./0021-interceptor-generator-places-an-interceptor-by-its-domain-option.md): the sister element generators whose shape this one follows
