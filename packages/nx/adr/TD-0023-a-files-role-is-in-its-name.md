# TD-0023 — A file's role is in its name

- **Status:** accepted; amended 2026-12-18 (the table is the default convention; binding only for the files generators write; `.port.ts` means not published, in `core`, in the context's `ports` library or beside the shared adapter it configures; `.repository.ts` and `.resolver.ts` only in `core`, see TD-0024, TD-0025; a domain interceptor is attached by `start<Name>` only, see TD-0016; the `shared-kernel` template writes `{http-transport,event-bus}.interface.ts`, see TD-0016, TD-0022), 2026-12-21 (by [TD-0027](./TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md): a `.interceptor.ts` implements `HttpInterceptor` and is bound on `HttpInterceptor.$` by `<name>CoreModule` or the composition root, not attached by `start<Name>`; the folders stay)
- **Date:** 2026-12-17
- **Scope:** the names of the files under `libs/*/{contracts,ports,core,features}/src/lib/**` and `libs/shared/{contracts,infrastructure*}/src/lib/**` — which suffix states which role, in which layer and folder a suffix may appear, and what a generator template is allowed to write; extends the file-name line of [TD-0011](./TD-0011-one-primitive-per-concept.md)

## Context

The records tell a reviewer how a violation looks in a diff, and most of those
signals are file names. [TD-0002](./TD-0002-facade-is-the-only-public-surface.md)
flags a consumer importing "a symbol whose file name ends in `.use-case`,
`.entity`, `.repository` or `.port`"; [TD-0017](./TD-0017-inversify-is-the-container.md)
flags "a `core` barrel exporting a `.facade`, `.use-case`, `.port`,
`.repository` or `.resolver` file"; [TD-0004](./TD-0004-inward-dependencies-inside-core.md)
flags "a port interface declared in the `infrastructure/` folder";
[TD-0015](./TD-0015-announcing-is-not-part-of-the-write.md) flags `publish`
inside a repository's `save`. Every one of them assumes that a file's role can
be read from its path.

Only TD-0011 says so, and only for three roles: "`*.entity.ts`,
`*.value-object.ts`, use cases as `*.use-case.ts`". Nothing makes `.port.ts`,
`.resolver.ts`, `.repository.ts`, `.facade.ts` or `.interceptor.ts` a rule, so
a signal that greps for them misses the file that was named otherwise, and a
reviewer cannot tell a missed role from a role that was never there.

What exists today agrees on most names and drifts on the rest:

- The `domain` and `shared-kernel` templates write
  `contracts/src/lib/interfaces/<name>-facade.interface.ts`,
  `core/src/lib/<name>-core.module.ts`,
  `core/src/lib/application/<name>.facade.ts`,
  `features/src/lib/<name>-features.module.ts`,
  `features/src/lib/controllers/<name>-facade.controller.ts` (Lit),
  `hooks/use-<name>-facade.ts` / `composables/use-<name>-facade.ts`, and
  `shared/contracts/src/lib/interfaces/{http-transport,event-bus}.interface.ts`.
  _(Amended 2026-12-18.)_
- A workspace built on these records names the rest itself:
  `application/use-cases/*.use-case.ts`, `application/ports/*.port.ts`,
  `application/machines/*.machine.ts`, `infrastructure/resolvers/*.resolver.ts`,
  `infrastructure/*.interceptor.ts`, `domain/errors/*.error.ts` — and, for the
  same roles, both `contracts/src/lib/ports/*.port.ts` and
  `contracts/src/lib/interfaces/*.port.ts`, `types/*.type.ts` next to
  `*.types.ts`, `events/*.events.ts`, `domain/value-object/` (singular),
  tokens under `tokens/` with no suffix at all, and adapters such as
  `store-session-store.ts` whose name says nothing about their layer.
- The generated guide (`AGENTS.md` §5, §7) says ports are declared "in
  `domain`/`application`"; TD-0004 puts them in `application`.
- TD-0016 says transport interceptors "go" in `shared/infrastructure`; an
  interceptor that needs a domain's session state cannot live there
  ([TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md)) and ends up
  in that domain's `core/src/lib/infrastructure`.

## Decision

**A file's role is the last dotted segment before `.ts`.** The table below is
the default set of roles: binding for every file a generator writes, and the
convention a workspace follows unless it records its own naming in its
`docs/adr/` _(amended 2026-12-18; the table was a closed list for all code)_. The base name is the concept in kebab-case; the suffix is the role:
`sign-in.use-case.ts`, `sign-in.port.ts`, `sign-in.resolver.ts`. A suffix is
written once, singular, and never doubled into the base name
(`sign-in-use-case.ts`, `sign-in.usecase.ts`, `auth.types.ts` are not roles).

| Suffix                         | The file holds                                                                                                                                                          | Lives in                                                                                                                                                                       | Record                                      |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| `.interface.ts`                | an interface a `contracts` library **publishes**, with its `$` token: a facade type, or a port in `shared/contracts` that every context may consume (TD-0025 rows 5, 7) | `contracts/src/lib/interfaces/`                                                                                                                                                | TD-0001, TD-0002                            |
| `.dto.ts`                      | a data shape that crosses a boundary, no behaviour                                                                                                                      | `contracts/src/lib/dto/`                                                                                                                                                       | TD-0001, TD-0011                            |
| `.event.ts`                    | the event types one publisher declares (one fact, or that publisher's union of facts)                                                                                   | `contracts/src/lib/events/`                                                                                                                                                    | TD-0003, TD-0009                            |
| `.enum.ts`                     | one string enum                                                                                                                                                         | `contracts/src/lib/enums/`                                                                                                                                                     | TD-0001                                     |
| `.type.ts`                     | type aliases about one concept: an outcome, a state, a config shape, a machine's context and events                                                                     | `contracts/src/lib/types/`; in `core`/`features`, beside the file whose types it declares                                                                                      | TD-0001                                     |
| `.token.ts`                    | a token whose type is declared elsewhere — a multi-bound collection, a value                                                                                            | `contracts/src/lib/tokens/`                                                                                                                                                    | TD-0001, TD-0017                            |
| `.entity.ts` · `.aggregate.ts` | one `Entity` · one `AggregateRoot`                                                                                                                                      | `core/src/lib/domain/entities/` · `domain/aggregates/`                                                                                                                         | TD-0011, TD-0013                            |
| `.value-object.ts`             | one `ValueObject`                                                                                                                                                       | `core/src/lib/domain/value-objects/`                                                                                                                                           | TD-0011                                     |
| `.error.ts`                    | one error class: a `DomainError` in `domain`, an ordinary `Error` an adapter throws in `infrastructure`                                                                 | `core/src/lib/domain/errors/`; beside the adapter that throws it                                                                                                               | TD-0011                                     |
| `.service.ts`                  | a domain service (a rule over several domain objects) · an application service (owns a long-lived actor whose state the facade publishes)                               | `core/src/lib/domain/services/` · `core/src/lib/application/services/`                                                                                                         | TD-0004, TD-0011                            |
| `.facade.ts`                   | `Core<Name>Facade`, one per domain                                                                                                                                      | `core/src/lib/application/` (no subfolder)                                                                                                                                     | TD-0002                                     |
| `.use-case.ts`                 | one `UseCase`                                                                                                                                                           | `core/src/lib/application/use-cases/`                                                                                                                                          | TD-0011                                     |
| `.port.ts`                     | a port that is **not published**, with its `$` token                                                                                                                    | `core/src/lib/application/ports/`; `ports/src/lib/` when a platform adapter or the application implements it; as `<x>-config.port.ts`, beside the shared adapter it configures | TD-0004, TD-0012, TD-0016, TD-0024, TD-0025 |
| `.event-handler.ts`            | one `*EventHandler`                                                                                                                                                     | `core/src/lib/application/event-handlers/`                                                                                                                                     | TD-0009                                     |
| `.machine.ts`                  | one state machine: business state · a screen flow                                                                                                                       | `core/src/lib/application/machines/` · `features/src/lib/machines/`                                                                                                            | TD-0017                                     |
| `.factory.ts`                  | a factory a module binds, building what sits beside it (a machine's actor)                                                                                              | the folder of what it builds (`machines/`)                                                                                                                                     | TD-0017                                     |
| `.resolver.ts`                 | one endpoint, `extends HttpResolver` or implements `Resolver`                                                                                                           | `core/src/lib/infrastructure/resolvers/` only                                                                                                                                  | TD-0016, TD-0025                            |
| `.repository.ts`               | a repository adapter (the port is a `.port.ts`)                                                                                                                         | `core/src/lib/infrastructure/repositories/` only                                                                                                                               | TD-0012, TD-0015, TD-0025                   |
| `.interceptor.ts`              | one transport interceptor: implements `HttpInterceptor`, bound on `HttpInterceptor.$` by `<name>CoreModule` or the root                                                 | `shared/infrastructure/src/lib/`; `core/src/lib/infrastructure/interceptors/` when it needs the domain's state                                                                 | TD-0016, TD-0027                            |
| `.adapter.ts`                  | any other adapter: storage, keychain, socket channel, device API                                                                                                        | `core/src/lib/infrastructure/adapters/`; `src/lib/` of an `infrastructure-<platform>` or `shared/infrastructure*` library                                                      | TD-0004, TD-0020, TD-0025                   |
| `.module.ts`                   | a library's `ContainerModule` (`<name>CoreModule` + `start<Name>`, `<name>FeaturesModule`, an infrastructure library's module) — one per library, `<project>.module.ts` | `src/lib/` of the library it binds (no subfolder)                                                                                                                              | TD-0017                                     |
| `.controller.ts`               | a Lit reactive controller over a facade                                                                                                                                 | `features/src/lib/controllers/`                                                                                                                                                | TD-0017                                     |
| `.testing.ts`                  | test doubles — a fake port, an in-memory adapter, a builder — for specs only                                                                                            | beside what it doubles, or in a `type:testing` library                                                                                                                         | TD-0017, TD-0018                            |

_(Amended 2026-12-18: the `.interface.ts`, `.port.ts`, `.resolver.ts`,
`.repository.ts` and `.adapter.ts` rows.)_ _(Amended 2026-12-21 by TD-0027:
the `.interceptor.ts` row.)_

Three names sit outside the table on purpose: `index.ts` (the barrel), a
React hook or Vue composable named by the framework's own prefix
(`hooks/use-<x>.ts`, `composables/use-<x>.ts`), and `*.spec.ts`, which takes
the full name of its subject (`sign-in.use-case.spec.ts`) and sits beside it.
A file without a role suffix is a private helper of the folder it sits in —
a pure function, a constant — never a class a module binds and never a
subclass of a kernel primitive.

**`.interface.ts` is published, `.port.ts` is not.** _(Amended 2026-12-18.)_
A `contracts` library holds no `.port.ts`; a `core` and a `ports` library hold
no `.interface.ts`. The suffix then answers TD-0002's question without the
path: an `.interface.ts` is the published language, and a `.port.ts` is a seam
of the context that declares it — imported from outside its `core` it is a
deep import, and in a `ports` library it is visible to that context and the
application only
([TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md)).
A port every context may consume (`HttpTransport`, `EventBus`, a
transport's driving port) is published, so it is a `shared/contracts`
`.interface.ts` — as the `shared-kernel` template already names it. A port a
platform adapter or the application implements is a `.port.ts` in the
context's `ports` library, and a shared adapter's config port is a
`<x>-config.port.ts` beside that adapter
([TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md),
rows 2, 4 and 6).

**One role per file.** A file holds the role its suffix names and only the
companions that role cannot be declared without: a type and its `$` token
([TD-0001](./TD-0001-contracts-contain-types-only.md) declaration merging),
the types only its own signature uses. A port and its adapter, a use case and
the port it calls, a resolver and the port it implements are two files each.
A token is declared in the file of the type it keys, never in the file of an
implementation.

**The layer folder is the rule; the subfolder is the convention.**
`domain/`, `application/` and `infrastructure/` are fixed by TD-0004 and its
lint overrides. The subfolders in the table are where a file goes when it is
created and what a generator writes; a small domain that keeps three use cases
directly in `application/` is a review nit. A suffix in the wrong layer —
a `.resolver.ts` in `application/`, a `.port.ts` in `infrastructure/` — is a
violation, whatever folder it sits in.

**Generators write these names.** Every file a template under
`packages/nx/src/generators/*/files/**` writes ends in a suffix from the table,
or is `index.ts`, a `use-*.ts` hook or composable, or a `.gitkeep`. A future
generator that scaffolds a use case, a port or a resolver writes
`<x>.use-case.ts`, `<x>.port.ts`, `<x>.resolver.ts` into the folders above.
Generators never rename a file that already exists in a workspace.

**A workspace may add roles or replace the table, and records which.** A role
the table does not have (`.guard.ts`, `.mapper.ts`, `.constants.ts`), or a
naming scheme of its own, is recorded in the workspace's `docs/adr/` with its
suffixes and folders. What stays fixed is the principle: one naming scheme per
workspace, a role read from the name, no synonyms within it. The files the
generators write keep the table's names, and a workspace's scheme never
renames them.

## Rejected alternatives

- **Folder-only conventions** (`use-cases/`, `ports/`, `resolvers/`, any file
  name inside). A signal then needs the path, which a reviewer of one hunk
  does not see; an import statement shows the file name, not the folder it was
  moved from; and subfolders are flattened the moment a domain is small.
  Folders stay a convention; names carry the rule.
- **Class-name suffixes only** (`SignInUseCase`, `SignInResolver`). Visible
  only after opening the file, not in `git diff --name-only`, a barrel's
  `export *` line or an import path; entities and value objects carry no role
  word in their class names at all (`PinCredential`, `Pin`), so the rule could
  not cover the primitives TD-0011 cares about most.
- **An ESLint filename rule in every workspace** (`unicorn/filename-case`,
  `check-file/filename-naming-convention` with a glob per folder).
  `filename-case` checks only the case, not the role. A pattern rule is a new
  dependency every generated workspace installs, a glob table the generators
  rewrite whenever a workspace adds a role, and a rule that fires on every
  helper, barrel and spec until it is configured around them. Names are not
  boundaries: TD-0006 makes lint the authority where an import crosses a
  layer, and the layer rules already catch the dangerous case — an import of
  `infrastructure` from `application`. Rejected as too rigid; the table is
  checked by the signals below in review, and by the generator specs for the
  templates. Revisit if review keeps finding role files without a suffix.
- **No default: each workspace names its own roles from scratch.** The
  records ship to every workspace, and their signals would mean something
  different in each; a default table keeps them readable, and a workspace
  that departs from it records where.
- **A closed table for all code** _(the original decision, relaxed
  2026-12-18)_. Naming is a team convention more than an architecture rule; a
  library that dictates every file name of the user's code overreaches. The
  table stays binding where this package is the author — the generated files.
- **Accepting synonyms** (`.type.ts` and `.types.ts`, `.event.ts` and
  `.events.ts`). Every signal then needs two patterns, and the second is the
  one nobody remembers.
- **`.port.ts` for every port, in `contracts` as in `core`.** Matches the word
  the records use for both, but the suffix would no longer say which side of
  the boundary the type is on, and TD-0002's "a consumer imports a `.port`"
  would fire on legitimate imports from `contracts`.

## Consequences for code

- A file a generator writes takes its suffix from the table, in the layer the
  table gives. A new file the team writes in `contracts`, `ports`, `core` or
  `features` follows the table, or the workspace's recorded scheme; a class
  bound in a module lives in a file with a role suffix.
- A `core` port with its token is `application/ports/<x>.port.ts`; its adapter
  is `infrastructure/resolvers/<x>.resolver.ts`,
  `infrastructure/repositories/<x>.repository.ts` or
  `infrastructure/adapters/<x>.adapter.ts`. A port a platform adapter or the
  application implements is `libs/<context>/ports/src/lib/<x>.port.ts`; a
  shared adapter's config port is `<x>-config.port.ts` beside the adapter; a
  port every context may consume is
  `libs/shared/contracts/src/lib/interfaces/<x>.interface.ts` (TD-0025).
  _(Amended 2026-12-18.)_
- A spec names its subject in full; a test double is a `.testing.ts`, imported
  only by specs, other `.testing.ts` files and `type:testing` libraries.
- Records that state a signal by role name the suffix: "a `*.machine.ts`",
  not "a machine file".
- What the implementation of this record changes in this repository:
  - The generated guide (`agents-context-sync/files/AGENTS.md`) says ports
    are declared in `domain`/`application` (§5, §7); it follows TD-0004 —
    `application/ports/` — and §9 carries the table or points to this record.
  - [TD-0016](./TD-0016-one-resolver-per-endpoint.md) says interceptors go in
    `shared/infrastructure`; it gets a dated amendment allowing
    `core/src/lib/infrastructure/interceptors/` for an interceptor that needs
    its domain's state, attached to the transport by the domain's
    `start<Name>` hook; it is not exported, so the composition root cannot
    bind it (TD-0016, amended 2026-12-18). _(Amended 2026-12-18.)_

    _(Amended 2026-12-21 by TD-0027.)_ The folder stays; the binding
    changes. A domain interceptor in
    `core/src/lib/infrastructure/interceptors/<x>.interceptor.ts` is not
    attached by `start<Name>`: `<name>CoreModule` binds it with
    `bind(HttpInterceptor.$).to(X).inSingletonScope()`, and it stays out of
    the barrel. One in `shared/infrastructure/src/lib/` is bound the same way
    by the composition root.

  - [TD-0011](./TD-0011-one-primitive-per-concept.md)'s file-name line gets a
    pointer to this record.
  - The `domain` and `shared-kernel` generator specs assert that every file
    they write ends in a listed suffix, or is `index.ts`, `use-*.ts` or
    `.gitkeep`. The current templates already conform; nothing is renamed.

## Signals you are violating it

In a workspace that keeps the default table (a workspace with its own recorded
scheme checks the same signals against it):

- A `*.port.ts` under `libs/*/contracts/**`, or a `*.interface.ts` under
  `libs/*/core/**` or under `libs/*/ports/**`. _(Amended 2026-12-18.)_
- A synonym in `git diff --name-only`:
  `grep -E '\.(types|events|dtos|enums|tokens|ports|usecase)\.ts$|-(use-case|port|resolver|repository|facade)\.ts$'`.
- A suffix outside its layer: `*.resolver.ts` or `*.repository.ts` outside
  `libs/*/core/src/lib/infrastructure/`; `*.adapter.ts` or `*.interceptor.ts`
  outside an `infrastructure` folder or library; `*.use-case.ts`,
  `*.facade.ts` or `*.event-handler.ts` outside `application/`; `*.port.ts`
  outside `application/`, `libs/*/ports/src/lib/` or (as `*-config.port.ts`)
  a `shared/infrastructure*` library; `*.entity.ts`, `*.aggregate.ts` or
  `*.value-object.ts` outside `domain/`. _(Amended 2026-12-18.)_
- `extends DomainError`, `extends Entity`, `extends AggregateRoot` or
  `extends ValueObject` in a file not named `.error.ts`, `.entity.ts`,
  `.aggregate.ts` or `.value-object.ts`; `implements UseCase<` outside a
  `.use-case.ts`; `extends HttpResolver<` outside a `.resolver.ts`.
- `Symbol.for(` in a `*.resolver.ts`, `*.repository.ts`, `*.adapter.ts`,
  `*.use-case.ts` or `*.facade.ts` — a token declared next to an
  implementation, two roles in one file.
- A class bound in a `*.module.ts` whose file name carries no role suffix.
- An import of a `*.testing.ts` from a file that is not a spec, a `.testing.ts`
  or part of a `type:testing` library.
- A workspace record that gives a listed suffix a new meaning.

## Related

- [TD-0011](./TD-0011-one-primitive-per-concept.md) — first stated that file names carry the role; this record closes the set
- [TD-0001](./TD-0001-contracts-contain-types-only.md) — what a `contracts` file may hold, and why a token sits with its type
- [TD-0002](./TD-0002-facade-is-the-only-public-surface.md), [TD-0017](./TD-0017-inversify-is-the-container.md) — barrel and deep-import signals stated by suffix
- [TD-0004](./TD-0004-inward-dependencies-inside-core.md) — the layer folders each suffix is tied to
- [TD-0009](./TD-0009-notifications-go-to-the-bus.md) — `*EventHandler` and where events are declared
- [TD-0012](./TD-0012-what-a-repository-is.md), [TD-0015](./TD-0015-announcing-is-not-part-of-the-write.md) — repository port and adapter, the `publish` signal on the adapter
- [TD-0016](./TD-0016-one-resolver-per-endpoint.md) — resolvers and interceptors; amended by this record's implementation
- [TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md) — `type:testing` libraries, where `.testing.ts` files may also live
- [TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md) — the `ports` library, the second home of a `.port.ts`
- [TD-0025](./TD-0025-a-port-and-its-adapter-have-one-placement-table.md) — the placement table the `.port.ts`, `.resolver.ts`, `.repository.ts` and `.adapter.ts` rows follow
- [TD-0027](./TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md) — what a `.interceptor.ts` implements and who binds it; amends the `.interceptor.ts` row
