# ADR-0014 — Generators append bindings to a module through the TypeScript AST and never rewrite it

- **Status:** accepted; the `target` rule (the presence check for a multi-bound token) is accepted (2026-12-22, with ADR-0021); the start-hook helper `addStart` is accepted (2026-12-22, with ADR-0023); the module-spec helper `addResolution` is accepted (2026-12-22, with TD-0017's module-spec rule)
- **Date:** 2026-12-22
- **Scope:** how this repository's generators add a binding to a `*.module.ts` that already exists in a workspace: the helpers `packages/nx/src/utils/module-bindings.ts`, `packages/nx/src/utils/module-starts.ts` and `packages/nx/src/utils/module-spec-resolutions.ts` (which resolves the binding in the module's `<module-file>.spec.ts`), every generator that calls them (the element generators — `use-case`, `port`, `adapter` and the ones after them) and their specs. The modules it edits are the ones the generators scaffold (`domain/files/core/src/lib/__name__-core.module.ts`, `domain/files/infrastructure/src/lib/__name__-infrastructure-__platform__.module.ts`, `domain/files/features/{react,vue,lit}/src/lib/__name__-features.module.ts`, `shared-kernel/files/infrastructure-platform/src/lib/shared-infrastructure-__platform__.module.ts`) after the team has edited them. Which module a binding belongs in and what it says is [TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md) and [TD-0025](../../packages/nx/adr/TD-0025-a-port-and-its-adapter-have-one-placement-table.md), and is not restated here. A repository record: it describes how the generators are built and is not shipped to scaffolded workspaces

## Context

The element generators write one file inside a layer of an existing library —
a use case, a port, an adapter — and the class they write is useless until it
is bound in that library's `ContainerModule`, the one place its bindings live
([TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md)). The
module is not the generator's file any more: `domain` and `shared-kernel`
wrote it once, and the team has since added bindings, comments, conditional
blocks and its own imports, reordered lines, or split the callback into
helpers. Every element generator has to answer the same questions — how it
finds where bindings go, what it does when the binding is already there, what
it does to a module it does not recognise — and private answers drift.

[ADR-0012](./0012-generators-edit-the-boundary-rule-through-the-eslint-ast.md)
settled the same question for the root ESLint config: one helper, edits
through an AST, generators only add, a rerun writes nothing. No helper edits
TypeScript source today; `ensureTypescript` from `@nx/js` is used only in
`domain.spec.ts` and `shared-kernel.spec.ts` to parse what the generators
wrote.

## Decision

**One helper edits a module.** `packages/nx/src/utils/module-bindings.ts`
exports

```ts
type BindingResult = 'added' | 'present' | 'unrecognised';

function addBinding(
  tree: Tree,
  modulePath: string,
  binding: {
    imports: ReadonlyArray<{ name: string; from: string }>;
    call: string; // e.g. 'bind(OrderRepository.$).to(HttpOrderRepository).inSingletonScope();'
    token: string; // e.g. 'PlaceOrderUseCase', 'OrderRepository.$'
    target?: string; // e.g. 'AuthInterceptor'
  },
): BindingResult;
```

`imports` lists every identifier `call` names — a use case binds itself and
needs one, a port-to-adapter binding needs the port and the adapter from two
specifiers (where each lives is TD-0025). `call` starts at `bind`;
the helper puts the callback's parameter in front of it.

It parses the module with `ensureTypescript().createSourceFile`, computes its
edits as `ChangeType.Insert` entries only, applies them with
`applyChangesToString` and writes the result with `tree.write`. It never
imports `typescript` directly and never calls `formatFiles`: the generator
does, last.

**A module has one recognised shape.** The file holds exactly one
`new ContainerModule(<callback>)`, and the callback is an arrow function or a
function expression with a block body whose parameter list is empty or starts
with a plain identifier. Zero or several `ContainerModule` expressions, an
expression-bodied callback, a callback passed by reference, a destructured
first parameter, or a missing module file → `unrecognised`.

**The statement is built on the callback's parameter.** With a first
parameter `<p>`, the inserted statement is `<p>.<call>`. With no parameter —
the shape `domain` and `shared-kernel` scaffold for the infrastructure and
features modules, `new ContainerModule(() => {` — the helper inserts
`options: ContainerModuleLoadOptions` between the empty parentheses, adds the
type import `import type { ContainerModuleLoadOptions } from 'inversify';`
unless `ContainerModuleLoadOptions` is already imported from `inversify`, and
builds `options.<call>`. Both are `ChangeType.Insert` entries of the same
all-or-nothing edit.

**A binding that exists is `present`.** When the callback body contains a call
whose callee is `bind` or `<x>.bind` and whose first argument's text equals
`token` (`Foo.$`, `FooUseCase`), the helper returns `present` and writes
nothing; a rerun of an element generator leaves the module byte-identical.
The match is by token alone unless the binding names a `target`. With
`target`, `present` also needs a call `.to(<target>)` in the method chain of
that `bind(<token>)` call (walked through the AST, each step a property access
on the previous call); the same token chained to another class or to
`toSelf()` does not count, and the binding is `added`. A generator that binds
a multi-bound token — `HttpInterceptor.$`, which several interceptors share
([TD-0027](../../packages/nx/adr/TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md))
— passes `target`, so a second interceptor in the same module is added and a
rerun of either is `present`.

**A missing binding is `added`, imports and statement together.** The
statement is inserted after the last statement of the callback body, on its
own line, with that statement's indentation (the body's first-level
indentation when the body is empty). Each entry of `imports` is a new
declaration `import { <name> } from '<from>';` inserted after the last import
declaration, and skipped when `<name>` is already imported from `<from>`. Any
`<name>` already imported from another specifier → `unrecognised`, nothing
written. The imports, the parameter and its type import, and the statement
are all written, or none.

**Nothing is rewritten.** No statement, import or comment is removed,
replaced or reordered; the commented examples the templates carry
(`//   options.bind(SomePort.$).to(SomeAdapter).inSingletonScope();`) stay where
they are and are not matched, since comments are not calls.

**A second helper appends a start to a start hook, under the same rules.**
`packages/nx/src/utils/module-starts.ts` exports

```ts
function addStart(
  tree: Tree,
  modulePath: string,
  start: {
    hook: string; // e.g. 'startBilling'
    imports: ReadonlyArray<{ name: string; from: string }>;
    target: string; // e.g. 'OrderPlacedEventHandler'
  },
): BindingResult;
```

Its one recognised shape is the hook `domain` scaffolds in the core module
(TD-0017): an exported `const <hook> = (<container>…) => { … }` (or a
function expression) with a block body that declares `const stops`. It
inserts `stops.push(<container>.get(<target>).start());` after the body's
last `stops.push(…)` statement, else after the `stops` declaration, with that
statement's indentation, and the `imports` as `addBinding` does (the
import-planning and import-insertion internals are shared, exported from
`module-bindings.ts`). A call `<x>.get(<target>)` anywhere in the body is
`present`; a missing module, no such hook, a parameterless or
expression-bodied hook, no `stops` declaration, or a name already imported
from another specifier or only as a type is `unrecognised`, nothing written.
It inserts only, never throws and never formats; the `event` generator
(ADR-0023) is its caller, and logs the `stops.push` line on `unrecognised`.

**A third helper resolves the binding in the module spec, under the same
rules.** [TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md)
has the change that adds a binding add the line resolving it to
`<module-file>.spec.ts`. `packages/nx/src/utils/module-spec-resolutions.ts`
exports

```ts
function addResolution(
  tree: Tree,
  modulePath: string, // the spec is `<module-file>.spec.ts` beside it
  resolution: {
    imports: ReadonlyArray<{ name: string; from: string }>; // module-relative = spec-relative
    token: string; // e.g. 'OrdersPort.$', 'PlaceOrderUseCase', 'HttpInterceptor.$'
    target: string; // the bound class
    multi?: boolean; // a multi-bound token (TD-0027)
    doubles?: ReadonlyArray<{
      token: string; // e.g. 'HttpTransport.$'
      value: string; // e.g. 'new DomainEventBus({ onError })'
      imports: ReadonlyArray<{ name: string; from: string }>;
    }>;
  },
): BindingResult;
```

Its one recognised shape is the spec `domain` and `shared-kernel` scaffold
beside every module (ADR-0018): the first `it(…)`/`test(…)` whose callback —
an arrow function or function expression with a block body — calls
`<container>.load(…)` on an identifier. In that body it inserts
`expect(<container>.get(<token>)).toBeInstanceOf(<target>);` (with `multi`,
`expect(<container>.getAll(<token>)).toContainEqual(expect.any(<target>));`)
on its own line after the last top-level statement that holds the load or is
an `expect(…)` chain, so it lands after the template's facade line and before
its comment, and after a load wrapped in `expect(() => …).not.toThrow()`.
Each double whose token neither the spec binds (`<container>.bind(<token>)`)
nor the module binds (`moduleBinds`, exported from `module-bindings.ts` so
only that file parses a `*.module.ts`) becomes
`<container>.bind(<token>).toConstantValue(<value>);` on the line before the
statement holding the load: a dependency the module does not bind is a
double in the spec (TD-0017). Imports are planned and inserted as
`addBinding` does. A call `<container>.get(<token>)` in the body is
`present`; with `multi`, one statement holding both
`<container>.getAll(<token>)` and `expect.any(<target>)` is, so a second
class on the token is added. A missing spec (a library without a test
runner), no such `it`, an expression-bodied callback, a load that does not
open its line when a double is due, or a name already imported from another
specifier or only as a type is `unrecognised`, nothing written. It inserts
only, all or nothing, never throws and never formats.

A generator calls it (through `resolveInModuleSpec`, which logs the result)
after `addBinding` returned `added` or `present`; on `unrecognised` the
warning names the spec path and the imports, doubles and assertion to paste.
The doubles the generators pass are the tokens the bound class injects and a
core module never binds: `HttpTransport.$` for a resolver (a transport whose
`send` rejects), `EventBus.$` for an event handler (a real
`new DomainEventBus({ onError })` whose `onError` keeps `event.type`, as
[TD-0022](../../packages/nx/adr/TD-0022-one-event-bus-per-composition-root.md)
has specs use and asks of every bus). Whether every binding of a workspace is resolved in its spec
is a `check` finding, not this helper's.

**An unrecognised module never fails the run.** The helper never throws. On
`unrecognised` the generator still writes the element's files and
`logger.warn`s the module path, the import lines and the `bind` line to paste
by hand; on `added` and `present` it logs one info line with the result.

## Rejected alternatives

- **Regex or string edits on the module source.** They break on the team's
  formatting and comments, and match the template's commented
  `options.bind(...)` examples as if they were bindings, so a binding is
  reported `present` that is not there or appended inside a comment.
- **Regenerating the module from a template.** It drops every binding,
  comment and import the team added — the reason ADR-0012 rejected replacing
  the boundary rule's rows.
- **Failing the run on an unrecognised module.** A team that restructured
  its module could no longer use any element generator, although the files
  the generator writes are the valuable part and the binding is one line to
  paste.

## Consequences for code

- Only `module-bindings.ts` and `module-starts.ts` parse or edit a
  `*.module.ts`, and only `module-spec-resolutions.ts` edits a
  `*.module.spec.ts` that exists; a generator binds an element by calling
  `addBinding`, starts one by calling `addStart`, resolves the binding in
  the module spec by calling `addResolution` (through
  `resolveInModuleSpec`) after `addBinding` returned `added` or `present`,
  and never calls `tree.write` or `generateFiles` on a module or module spec
  that already exists.
- The helper loads TypeScript through `ensureTypescript()`; nothing in
  `packages/nx/src` outside specs imports `typescript`
  ([TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md)).
- The helper only inserts: it uses `ChangeType.Insert`, returns a
  `BindingResult` for every input and contains no `throw`.
- A generator that calls `addBinding` writes the element's files whatever it
  returns, logs the result with `logger`, and calls `formatFiles(tree)` last.
- `module-bindings.spec.ts` and each element generator's spec cover, on
  `createTreeWithEmptyWorkspace()`: the imports and one `bind` added to the
  callback (asserted on the parsed module), a port-to-adapter binding adding
  two imports from two specifiers, a parameterless callback (the
  infrastructure and features templates) receiving
  `options: ContainerModuleLoadOptions` and its type import with the module
  type-checking afterwards, a callback whose parameter has another name
  getting the statement on that name, every earlier statement and the
  template's comments kept in order, a second run returning `present` with
  the file byte-identical, two `target`s on one token both `added` and a
  rerun of each `present` with the file byte-identical, the same token
  chained to another class `added`, an import already present not duplicated, and an
  unrecognised module leaving the files written, the module unchanged and a
  warn line with the `bind` statement.
- `module-starts.spec.ts` covers: the import and the `stops.push` line added
  after the `stops` declaration, a second run `present` and byte-identical, a
  second target after the first, the hook's own parameter name, a target the
  team started by hand `present`, each unrecognised shape leaving the module
  unchanged, and the module type-checking afterwards.
- `module-spec-resolutions.spec.ts` covers: the line after the core
  template's facade line and before its comment, the double before a load
  wrapped in `expect(…)` and the line after it, a renamed container
  variable, one double for two resolutions that need it, a double skipped
  when the module binds the token, an existing import reused, two classes on
  a multi-bound token each asserted once and reruns byte-identical, a second
  run `present` and byte-identical, a missing spec, no loading `it`, an
  expression-bodied callback and a conflicting or type-only import each
  `unrecognised` and unchanged, and the result parsing with no diagnostics.
  Each generator that binds (`use-case`, `adapter` on both placements,
  `resolver`, `interceptor --domain`, `event`) has a spec asserting the
  module spec gains its line once, a second run is a no-op, and a spec it
  does not recognise is logged and left byte-identical.

## Signals you are violating it

- A `.replace(`, `.split(`, `new RegExp(` or a regex literal applied to the
  text of a `*.module.ts` in `packages/nx/src`.
- `tree.write` of a whole `*.module.ts` that already exists, or
  `generateFiles` run over a directory that holds one, outside `domain` and
  `shared-kernel` creating a new library.
- A spec's expected module with a statement removed, replaced or reordered
  against the module the test started from.
- A `throw` in `module-bindings.ts` or `module-starts.ts`, or a generator that returns before
  writing the element's files on `unrecognised`.
- `import * as ts from 'typescript'` (or any `from 'typescript'`) in
  `packages/nx/src` outside a spec.
- `ChangeType.Delete` in `module-bindings.ts`, `module-starts.ts` or
  `module-spec-resolutions.ts`, or a `throw` in the latter.
- An `addBinding` call in a generator with no `addResolution` (or
  `resolveInModuleSpec`) call beside it.
- A `.replace(`, `.split(` or regex applied to the text of a
  `*.module.spec.ts` in `packages/nx/src` outside a spec.
- `addResolution` called with a multi-bound token and no `multi`.
- A `stops.push(` or `.start()` line written into a `*.module.ts` other than
  through `addStart`.
- `addBinding` called with `token: 'HttpInterceptor.$'` (or another
  multi-bound token) and no `target`.
- `hasBinding` in `module-bindings.ts` that ignores `target`, or a `target`
  check done with a regex or `.includes(` on a statement's text instead of the
  `.to(…)` call in the chain.

## Related

- [ADR-0012](./0012-generators-edit-the-boundary-rule-through-the-eslint-ast.md) — the same append-only stance for the ESLint config
- [TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md) — the `ContainerModule` is where a library's bindings live, and each ends in `.inSingletonScope()`
- [TD-0025](../../packages/nx/adr/TD-0025-a-port-and-its-adapter-have-one-placement-table.md) — which module a port's adapter is bound in
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — the helper is dev-time code in `packages/nx`
- [TD-0027](../../packages/nx/adr/TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md) — interceptors share the multi-bound `HttpInterceptor.$`, the reason for `target`
- [TD-0022](../../packages/nx/adr/TD-0022-one-event-bus-per-composition-root.md) — a long-lived subscription is a handler a start hook starts, the reason for `addStart`
- [ADR-0023](./0023-event-generator-declares-a-contexts-fact-and-its-union-in-contracts.md) — the `event` generator, `addStart`'s caller
- [ADR-0018](./0018-libraries-without-a-spec-pass-with-no-tests.md) — every module library has the spec `addResolution` edits; without a runner it has none
- [ADR-0004](./0004-nx-range-is-widened-only-on-a-green-e2e-run.md) — the Nx range the `ensureTypescript` import has to cover
