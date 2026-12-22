# TD-0028 — A signal one file decides is a lint rule of `@tactical-ddd/eslint-plugin`, and a workspace opts out of a rule by setting it `off`

- **Status:** accepted
- **Date:** 2026-12-22
- **Scope:** which signals of the records become `@tactical-ddd/*` lint rules, which become findings of a workspace check and which stay with review; how a rule is named and what its message says; which rule keys a generator or migration writes into the `eslint.config.*` blocks of a workspace; how a workspace turns a rule off

## Context

Until this record, lint decided one kind of signal: an import that crosses a
boundary, through `@nx/enforce-module-boundaries` and `no-restricted-imports`
([TD-0006](./TD-0006-boundaries-enforced-by-tags.md)). Every other signal the
records state was prose a reviewer or an agent had to remember: a `class` in a
`contracts` library
([TD-0001](./TD-0001-contracts-contain-types-only.md)), a `new Container()`
outside the composition root
([TD-0017](./TD-0017-inversify-is-the-container.md)), a second event bus
([TD-0022](./TD-0022-one-event-bus-per-composition-root.md)), `HttpError` in
`application/`
([TD-0027](./TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md)).
Many of these are visible in one file's syntax and its path, and a machine
finds them faster and more reliably than a reader of a diff.

Three constraints shape how they reach a workspace. Generators own the
scaffolding and add to a workspace's configuration without rewriting what the
team wrote ([TD-0007](./TD-0007-generators-own-scaffolding.md)). File names are
a convention, not a boundary, and a file-name lint rule was already rejected
([TD-0023](./TD-0023-a-files-role-is-in-its-name.md), "Names are not
boundaries"). And a team must be able to depart from one rule without
departing from the others, in a place a reviewer sees.

## Decision

**A signal that one file's syntax and its path decide is a lint rule of
`@tactical-ddd/eslint-plugin`; a signal that needs more is not.** The test is
whether the rule can decide from the file it is linting — its AST and its path
— and nothing else:

- one file's syntax and path → a lint rule under the `@tactical-ddd` plugin
  namespace, run by `nx lint`;
- the project graph, `tags`, a `package.json`, or two files read together (a
  token bound in one file and declared in another, a module that binds a class
  a barrel exports) → a finding of the workspace check,
  `nx g @tactical-ddd/nx:check`;
- a question of judgement (whether a concept is an entity or a value object,
  whether a name says what the code does) → review.

Lint never needs type information or the project graph; a fact that does is
the check's.

**A rule is named after what it enforces and cites Signals bullets, not
whole records.** Its id is `@tactical-ddd/<what-it-enforces>`, in kebab-case:
for example `@tactical-ddd/contracts-types-only`, which cites bullets 1–4 of
[TD-0001](./TD-0001-contracts-contain-types-only.md). Several rules may cite
the same record, each through different bullets of it; one rule may cite
bullets of more than one record when they guard the same thing. Each cited
bullet is a message of its own, so a report is never ambiguous: it names the
one record that is violated and states why, in that record's terms — which
construct, in which layer, breaks which rule. A message that names two
records, or a record without the reason, is a defect of the rule. The cited
bullets are the rule's specification; a rule that reports more than its
bullets state is a change to the record first. The appendix lists every
signal of TD-0001 … TD-0028 with the column it falls in, and is the
authoritative list of rules.

**A rule key goes into the config block of the library it applies to, and a
generator adds a key only when that block lacks it.** The root
`eslint.config.*` registers the plugin (`plugins: { '@tactical-ddd': … }`);
each library's own `eslint.config.*` holds, in its block, the
`@tactical-ddd/*` keys for its layer, written as `'error'`. A generator or a
migration adds a missing key and nothing else. A key already present — at any
severity, `'off'` included — is left as the workspace wrote it, on a first run,
a second run and every `nx migrate`.

**`off` in the block is how a workspace opts out.** A team that does not
follow a rule sets `'@tactical-ddd/<rule>': 'off'` in the block of each library
it departs in, and records why in its own `docs/adr/`. Deleting the key is not
an opt-out: the next generator run adds it back. An inline `eslint-disable`
is not an opt-out either: it hides the departure in one file, where the
config block shows it for the library.

**Every message states the record, what is wrong, and where the code goes.**
The shape is `<record id>: <what is wrong> — <where the code goes instead, or
which generator writes it>`, for example:
`TD-0001: a class in a contracts library — move it to core/src/lib/domain/`.
A message never states only the rule's name.

**There is no file-name rule.** A file's role is in its name, and that stays a
convention a workspace may replace
([TD-0023](./TD-0023-a-files-role-is-in-its-name.md), "Names are not
boundaries"). A rule may read a file's path to know its layer — `contracts`,
`core/src/lib/application/` — but never reports a name.

## Rejected alternatives

- **A shared preset the plugin exports (`recommended`, `strict`).** A preset
  sets every severity in one object the workspace spreads into its config; a
  new version of the preset changes severities the team chose, and an opt-out
  becomes an override fighting the preset. Keys written once into each
  library's block keep the team's choice where it wrote it.
- **Rules that read type information or the project graph.** They need the
  TypeScript program or the Nx graph in every lint run, which makes lint slow
  and couples it to the build; a fact that spans two files is the workspace
  check's, which reads the graph once.
- **A file-name rule** (`unicorn/filename-case`, `check-file/*`). Rejected by
  [TD-0023](./TD-0023-a-files-role-is-in-its-name.md): names are not
  boundaries, and a workspace may record its own naming scheme.
- **Inline `eslint-disable` as the opt-out.** Invisible at config level, so no
  one can tell which libraries departed from which rule, and
  [TD-0006](./TD-0006-boundaries-enforced-by-tags.md) already forbids it for
  boundary rules; one opt-out mechanism for every lint rule.
- **One generic `@tactical-ddd/architecture` rule.** It could not be turned
  off one signal at a time, and its message could not name one record.

## Consequences for code

- `@tactical-ddd/eslint-plugin` is a `devDependencies` entry of the root
  `package.json`, and the root `eslint.config.*` registers it under the
  `@tactical-ddd` namespace.
- Each library's `eslint.config.*` holds, in its block, the `@tactical-ddd/*`
  keys for its layer: a `contracts` library the `contracts` keys, a `core`
  library the `core` keys, the application the composition-root keys.
- A team that departs from a rule sets `'@tactical-ddd/<rule>': 'off'` in the
  block of the library concerned and adds a line to the workspace's
  `docs/adr/` naming the rule and the reason.
- A `@tactical-ddd/*` report is fixed by moving or rewriting the code where its
  message says, never by an inline `eslint-disable`.
- Re-running a generator, or `nx migrate`, never changes the severity of a
  `@tactical-ddd/*` key that is already in a block.
- No source file under `libs/**` or `apps/**` imports `@tactical-ddd/eslint-plugin`;
  only `eslint.config.*` files do.
- A rule the workspace writes itself uses its own namespace, never
  `@tactical-ddd/`.

## Signals you are violating it

- `eslint-disable`, `eslint-disable-line` or `eslint-disable-next-line` naming
  `@tactical-ddd/` in a file under `libs/**` or `apps/**`:
  `grep -rn 'eslint-disable.*@tactical-ddd/' libs apps`.
- A `@tactical-ddd/*` key removed from a library's `eslint.config.*` instead of
  set to `'off'`.
- A generator or migration diff that changes the severity of an existing
  `@tactical-ddd/*` key, `'off'` → `'error'` included.
- A `'@tactical-ddd/<rule>': 'off'` added to a block with no matching line in
  the workspace's `docs/adr/`.
- A `@tactical-ddd/*` key for another layer in a library's block — for example
  `@tactical-ddd/contracts-types-only` in the config of a `core` library.
- A rule of the workspace's own under the `@tactical-ddd/` namespace, or a
  `plugins: { '@tactical-ddd': … }` entry that points at anything but
  `@tactical-ddd/eslint-plugin`.
- A file-name rule (`unicorn/filename-case`, `check-file/*`) a generator
  writes into an `eslint.config.*`.
- `@tactical-ddd/eslint-plugin` imported from a file under `libs/**/src/**` or
  `apps/**/src/**`, or listed in `dependencies` instead of `devDependencies`.
- A `@tactical-ddd/*` report in `nx lint` output whose text carries no `TD-`
  record id.

## Related

- [TD-0006](./TD-0006-boundaries-enforced-by-tags.md) — the import rules lint already owns, and why a boundary is never disabled inline
- [TD-0007](./TD-0007-generators-own-scaffolding.md) — generators add to a workspace's configuration and never rewrite it; the plugin is dev-time
- [TD-0023](./TD-0023-a-files-role-is-in-its-name.md) — why there is no file-name rule
- [TD-0001](./TD-0001-contracts-contain-types-only.md) — the record the example rule `contracts-types-only` cites
- [TD-0017](./TD-0017-inversify-is-the-container.md) — container and module signals a rule reads from one file
- [TD-0022](./TD-0022-one-event-bus-per-composition-root.md) — the one-bus signal a rule reads from one file
- [TD-0027](./TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md) — HTTP boundary signals a rule reads from one file

## Appendix — signal inventory

One row per bullet under "Signals you are violating it" in TD-0001 … TD-0028,
in the order the record lists them (`#` is the bullet's position). The Class
column says who decides the signal:

- **lint** — one file's syntax and its path decide it; a rule of
  `@tactical-ddd/eslint-plugin`, or a rule the generated config already runs.
- **check** — it needs the project graph, `tags`, a manifest, a config the
  generators write, or two files read together; a finding of
  `nx g @tactical-ddd/nx:check`.
- **review** — it needs judgement, or it is about a diff, a commit or a
  generator's output rather than the code a workspace holds.

How the rows are read:

- **A compound bullet** stays one row. The Class cell has one class per clause,
  in the bullet's order, joined by `+`; the last cell has one name per
  clause that is not review, in the same order. A clause is never both lint
  and check (TD-0029); two clauses of one bullet may be.
- **A tag that only says where a rule applies** does not make a signal a check:
  the generator reads the tags when it writes a library's keys, and the rule
  still decides from one file (TD-0017 #1, TD-0022 #1, TD-0023 #7).
- **A name signal** — one raised by a file's own name, its suffix or the folder
  named after it — is review, never lint
  ([TD-0023](./TD-0023-a-files-role-is-in-its-name.md)). A path that only
  tells the layer, an import specifier and an identifier are not file names.
- **Rule or finding:** `@tactical-ddd/<rule>` for a rule of the plugin; the
  rule's own id (`@nx/enforce-module-boundaries`, `no-restricted-imports`) for
  a rule the generated config already runs; a bare kebab-case id for a
  finding; `—` for review. A finding id never equals a rule id.

| Record  | #   | Signal                                                                                         | Class                       | Rule or finding                                                                                                                                   |
| ------- | --- | ---------------------------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| TD-0001 | 1   | contracts imports a non-contracts library, or a value from core                                | lint + lint                 | `@nx/enforce-module-boundaries`, `@tactical-ddd/contracts-types-only`                                                                             |
| TD-0001 | 2   | value import of `inversify` in contracts                                                       | lint                        | `@tactical-ddd/contracts-types-only`                                                                                                              |
| TD-0001 | 3   | `class` or `function` in contracts                                                             | lint                        | `@tactical-ddd/contracts-types-only`                                                                                                              |
| TD-0001 | 4   | numeric enum member, or enum merged with helpers                                               | lint                        | `@tactical-ddd/contracts-types-only`                                                                                                              |
| TD-0001 | 5   | DI token declared in `core` next to its implementation                                         | review                      | —                                                                                                                                                 |
| TD-0001 | 6   | contracts spec asserting behaviour                                                             | review                      | —                                                                                                                                                 |
| TD-0002 | 1   | consumer imports a symbol by its file's role suffix                                            | review                      | —                                                                                                                                                 |
| TD-0002 | 2   | `*ConfigPort` or `*StoragePort` exported from a contracts barrel                               | check                       | `port-exported-from-contracts`                                                                                                                    |
| TD-0002 | 3   | import of another context's `-ports`                                                           | lint                        | `@nx/enforce-module-boundaries`                                                                                                                   |
| TD-0002 | 4   | `core` barrel exports more than module and start hook                                          | lint                        | `@tactical-ddd/core-barrel-exports-the-module`                                                                                                    |
| TD-0002 | 5   | use case injects `<Name>Facade`                                                                | lint                        | `@tactical-ddd/no-facade-in-use-case`                                                                                                             |
| TD-0002 | 6   | second facade token or `Core*Facade` in a context; role with a token; `interface <Name>Facade` | check + check + lint + lint | `one-facade-token-per-context`, `one-facade-class-per-context`, `@tactical-ddd/facade-role-without-token`, `@tactical-ddd/facade-is-a-type-alias` |
| TD-0002 | 7   | two contexts' `core` inject each other's facade                                                | check                       | `no-facade-cycle`                                                                                                                                 |
| TD-0003 | 1   | shared library names an endpoint, business DTO or domain term                                  | review                      | —                                                                                                                                                 |
| TD-0003 | 2   | same request in two domains' repositories                                                      | review                      | —                                                                                                                                                 |
| TD-0003 | 3   | two domains share a cache-key string                                                           | review                      | —                                                                                                                                                 |
| TD-0003 | 4   | two contexts' `core` inject each other's facade                                                | check                       | `no-facade-cycle`                                                                                                                                 |
| TD-0003 | 5   | app with root and test runner but no `composition-root.spec.ts`                                | check                       | `composition-root-spec-exists`                                                                                                                    |
| TD-0004 | 1   | "Clean Architecture violation" from `no-restricted-imports`                                    | lint                        | `no-restricted-imports`                                                                                                                           |
| TD-0004 | 2   | entity or value object imports beyond kernel, contract types, utils                            | lint                        | `@tactical-ddd/domain-imports-kernel-only`                                                                                                        |
| TD-0004 | 3   | port interface declared in `infrastructure/`                                                   | review                      | —                                                                                                                                                 |
| TD-0004 | 4   | `infrastructure/` class that only forwards to use cases                                        | review                      | —                                                                                                                                                 |
| TD-0004 | 5   | `core` infrastructure file imports `../application/use-cases/`                                 | lint                        | `@tactical-ddd/no-use-case-in-adapter`                                                                                                            |
| TD-0004 | 6   | `node:`, `react-native` or driver import in `core`                                             | lint                        | `@tactical-ddd/platform-free-layers`                                                                                                              |
| TD-0004 | 7   | use-case test needs a real adapter                                                             | review                      | —                                                                                                                                                 |
| TD-0005 | 1   | `shared/*` imports a `scope:domain` library                                                    | lint                        | `@nx/enforce-module-boundaries`                                                                                                                   |
| TD-0005 | 2   | `shared/utils` performs I/O or reads a clock                                                   | review                      | —                                                                                                                                                 |
| TD-0005 | 3   | business term in a shared type name                                                            | review                      | —                                                                                                                                                 |
| TD-0005 | 4   | adapter's config type in `shared/contracts`                                                    | review                      | —                                                                                                                                                 |
| TD-0005 | 5   | `*-config.port.ts` not exported by its library's `src/index.ts`                                | check                       | `config-port-exported`                                                                                                                            |
| TD-0005 | 6   | config port bound by a library's module                                                        | lint                        | `@tactical-ddd/config-port-bound-by-root`                                                                                                         |
| TD-0006 | 1   | one commit changes `tags` and adds an import                                                   | review                      | —                                                                                                                                                 |
| TD-0006 | 2   | inline disable of a boundary rule                                                              | lint                        | `@tactical-ddd/no-boundary-rule-disable`                                                                                                          |
| TD-0006 | 3   | library with empty tags, or no `scope:*` or `type:*`                                           | check                       | `scope-and-type-tags`                                                                                                                             |
| TD-0006 | 4   | constraint row allows ports, core or another context                                           | check                       | `boundary-table-rows`                                                                                                                             |
| TD-0006 | 5   | cross-project boundary written as a path pattern                                               | review                      | —                                                                                                                                                 |
| TD-0007 | 1   | app or library code imports `@tactical-ddd/nx`                                                 | lint                        | `@tactical-ddd/no-dev-time-import`                                                                                                                |
| TD-0007 | 2   | library without tags, or tsconfig not referenced                                               | check + check               | `scope-and-type-tags`, `tsconfig-referenced`                                                                                                      |
| TD-0007 | 3   | facade implementation without a contracts interface, or vice versa                             | check                       | `facade-interface-in-contracts`                                                                                                                   |
| TD-0007 | 4   | same manual fix in several projects' generated files                                           | review                      | —                                                                                                                                                 |
| TD-0007 | 5   | generator diff changes or removes an existing line                                             | review                      | —                                                                                                                                                 |
| TD-0007 | 6   | edit inside `AGENTS.md` markers or a stamped `docs/adr/td/` copy                               | check                       | `agents-context-drift`                                                                                                                            |
| TD-0007 | 7   | edit inside a library guide's markers or a stamped skill                                       | check                       | `agents-context-drift`                                                                                                                            |
| TD-0008 | 1   | `firstValueFrom`-style wrapper around a facade in `core`                                       | review                      | —                                                                                                                                                 |
| TD-0008 | 2   | `Loadable` in a use case, entity, port or snapshot                                             | review                      | —                                                                                                                                                 |
| TD-0008 | 3   | `Loadable` built in a use case or a facade                                                     | review                      | —                                                                                                                                                 |
| TD-0008 | 4   | `{ status: LoadStatus.… }` literal instead of a constructor                                    | lint                        | `@tactical-ddd/loadable-by-constructors`                                                                                                          |
| TD-0008 | 5   | `isLoading`, `isFetching` or `error` beside a `Loadable`                                       | review                      | —                                                                                                                                                 |
| TD-0008 | 6   | query-library types or HTTP client outside infrastructure                                      | review                      | —                                                                                                                                                 |
| TD-0008 | 7   | watch errors or completes when a request fails                                                 | review                      | —                                                                                                                                                 |
| TD-0008 | 8   | `state.value` read without switching on `status`                                               | review                      | —                                                                                                                                                 |
| TD-0008 | 9   | `useWatch(facade.observeAll())` written inline in a component                                  | review                      | —                                                                                                                                                 |
| TD-0008 | 10  | command returns `Loadable`, watch a `Promise`, query a stream                                  | review                      | —                                                                                                                                                 |
| TD-0008 | 11  | property watch builds a new stream on every read                                               | review                      | —                                                                                                                                                 |
| TD-0009 | 1   | empty-payload `Changed`, `Updated` or `Invalidated` event                                      | review                      | —                                                                                                                                                 |
| TD-0009 | 2   | state built by accumulating bus events                                                         | review                      | —                                                                                                                                                 |
| TD-0009 | 3   | component, hook or screen subscribes to the bus                                                | review                      | —                                                                                                                                                 |
| TD-0009 | 4   | facade method returns `Subscribable<void>` or an event                                         | review                      | —                                                                                                                                                 |
| TD-0009 | 5   | same data reached through a watch and an event                                                 | review                      | —                                                                                                                                                 |
| TD-0009 | 6   | event payload so large subscribers stop querying                                               | review                      | —                                                                                                                                                 |
| TD-0010 | 1   | command signature mentions a DTO, entity or collection                                         | review                      | —                                                                                                                                                 |
| TD-0010 | 2   | caller uses what a command resolved to                                                         | review                      | —                                                                                                                                                 |
| TD-0010 | 3   | `Outcome` detail holds an object                                                               | review                      | —                                                                                                                                                 |
| TD-0010 | 4   | outcome as a `{ status }` literal or a cast                                                    | review                      | —                                                                                                                                                 |
| TD-0010 | 5   | command hands back state another method reads                                                  | review                      | —                                                                                                                                                 |
| TD-0010 | 6   | status member meaning "here is the data"                                                       | review                      | —                                                                                                                                                 |
| TD-0010 | 7   | command cannot move behind a queue unchanged                                                   | review                      | —                                                                                                                                                 |
| TD-0010 | 8   | `AbortSignal`, token or timeout in a command's parameters                                      | review                      | —                                                                                                                                                 |
| TD-0010 | 9   | `Cancelled` or `Aborted` member in a command's outcome                                         | review                      | —                                                                                                                                                 |
| TD-0010 | 10  | long command without a cancel, or a cancel that overreaches                                    | review                      | —                                                                                                                                                 |
| TD-0011 | 1   | entity with only getters and setters                                                           | review                      | —                                                                                                                                                 |
| TD-0011 | 2   | use-case validation a `create` could prevent                                                   | review                      | —                                                                                                                                                 |
| TD-0011 | 3   | hand-written `equals`, or field-by-field comparison                                            | review                      | —                                                                                                                                                 |
| TD-0011 | 4   | `throw new Error` in `domain`; `DomainError` for infrastructure                                | lint + review               | `@tactical-ddd/domain-throws-domain-error`                                                                                                        |
| TD-0011 | 5   | value object with an `id`, or a caller-compared identity                                       | review                      | —                                                                                                                                                 |
| TD-0011 | 6   | `*Service` or `*Manager` with unrelated public methods                                         | review                      | —                                                                                                                                                 |
| TD-0011 | 7   | DTO with methods; value object exported from contracts                                         | review + lint               | `@tactical-ddd/contracts-types-only`                                                                                                              |
| TD-0012 | 1   | `*Repository` port without ids or kernel repository types                                      | review                      | —                                                                                                                                                 |
| TD-0012 | 2   | `find(where)`, `query(sql)` or a filter crossing the port                                      | review                      | —                                                                                                                                                 |
| TD-0012 | 3   | synchronous port method over possibly async storage                                            | review                      | —                                                                                                                                                 |
| TD-0012 | 4   | DTO or persistence snapshot returned to a use case                                             | review                      | —                                                                                                                                                 |
| TD-0012 | 5   | two repositories writing the same records                                                      | review                      | —                                                                                                                                                 |
| TD-0012 | 6   | `update`, `patch` or partial save next to `save`                                               | review                      | —                                                                                                                                                 |
| TD-0012 | 7   | repository injected into a screen, component or other domain                                   | review                      | —                                                                                                                                                 |
| TD-0013 | 1   | repository for an entity inside another aggregate                                              | review                      | —                                                                                                                                                 |
| TD-0013 | 2   | field typed as another aggregate root                                                          | review                      | —                                                                                                                                                 |
| TD-0013 | 3   | use case saving two roots                                                                      | review                      | —                                                                                                                                                 |
| TD-0013 | 4   | setter or mutable collection reachable from outside the root                                   | review                      | —                                                                                                                                                 |
| TD-0013 | 5   | events published before the save, or twice after a retry                                       | review                      | —                                                                                                                                                 |
| TD-0013 | 6   | save writes hundreds of rows, or edits routinely conflict                                      | review                      | —                                                                                                                                                 |
| TD-0013 | 7   | use case enforces an invariant of one aggregate                                                | review                      | —                                                                                                                                                 |
| TD-0014 | 1   | `send`, `request` or a reply on the bus                                                        | review                      | —                                                                                                                                                 |
| TD-0014 | 2   | `Unsubscribe` from `bus.on(...)` discarded                                                     | review                      | —                                                                                                                                                 |
| TD-0014 | 3   | `try`/`catch` around `publish`                                                                 | review                      | —                                                                                                                                                 |
| TD-0014 | 4   | event type as a literal on one side, a drifted constant on the other                           | review                      | —                                                                                                                                                 |
| TD-0014 | 5   | handler that must run before `publish` returns                                                 | review                      | —                                                                                                                                                 |
| TD-0014 | 6   | test needs a tick, flush or fake scheduler for delivery                                        | review                      | —                                                                                                                                                 |
| TD-0014 | 7   | handler registration by decorator, annotation or scan                                          | review                      | —                                                                                                                                                 |
| TD-0015 | 1   | `EventBus` in a repository constructor, or `publish` in `save`                                 | lint                        | `@tactical-ddd/no-bus-in-repository`                                                                                                              |
| TD-0015 | 2   | use-case code after `publishAll`                                                               | review                      | —                                                                                                                                                 |
| TD-0015 | 3   | `try`/`catch` around `publishAll`                                                              | review                      | —                                                                                                                                                 |
| TD-0015 | 4   | test expects a command to reject on a handler failure                                          | review                      | —                                                                                                                                                 |
| TD-0015 | 5   | payload carried so subscribers need not re-read                                                | review                      | —                                                                                                                                                 |
| TD-0015 | 6   | in-memory bus used for server or device sync                                                   | review                      | —                                                                                                                                                 |
| TD-0015 | 7   | handler not idempotent                                                                         | review                      | —                                                                                                                                                 |
| TD-0015 | 8   | `pullEvents()` before the write, or `save` retried on the instance                             | review                      | —                                                                                                                                                 |
| TD-0016 | 1   | multi-call `*Api`, `*Client` or `*Service` in a use case                                       | review                      | —                                                                                                                                                 |
| TD-0016 | 2   | resolver with a second public method or a flag                                                 | review                      | —                                                                                                                                                 |
| TD-0016 | 3   | `Map`, timestamp or TTL inside a resolver                                                      | review                      | —                                                                                                                                                 |
| TD-0016 | 4   | url; status code or HTTP client name outside infrastructure                                    | review + lint               | `@tactical-ddd/no-http-error-in-application`                                                                                                      |
| TD-0016 | 5   | `Authorization` or `Accept-Language` header set by a resolver                                  | review                      | —                                                                                                                                                 |
| TD-0016 | 6   | resolver injected into a screen, component or facade                                           | review                      | —                                                                                                                                                 |
| TD-0016 | 7   | cache key declared on an endpoint class                                                        | review                      | —                                                                                                                                                 |
| TD-0016 | 8   | resolver not injecting the `HttpTransport` port                                                | review                      | —                                                                                                                                                 |
| TD-0017 | 1   | `new Container(` outside the composition root, a spec or testing                               | lint                        | `@tactical-ddd/container-in-composition-root-only`                                                                                                |
| TD-0017 | 2   | container calls in `features`; `new` of a core class elsewhere                                 | lint + lint                 | `@tactical-ddd/no-container-in-features`, `@nx/enforce-module-boundaries`                                                                         |
| TD-0017 | 3   | `core` barrel exports a facade, use case, port or adapter                                      | lint                        | `@tactical-ddd/core-barrel-exports-the-module`                                                                                                    |
| TD-0017 | 4   | `bind(<Other>Facade.$)` in another domain's module                                             | lint                        | `@tactical-ddd/bind-own-facade-only`                                                                                                              |
| TD-0017 | 5   | `core` constructor parameter without `@inject`                                                 | lint                        | `@tactical-ddd/inject-every-constructor-parameter`                                                                                                |
| TD-0017 | 6   | an `inversify` import in contracts or ports                                                    | lint + lint                 | `@tactical-ddd/contracts-types-only`, `@tactical-ddd/ports-types-only`                                                                            |
| TD-0017 | 7   | `*ConfigPort` declared in a contracts library                                                  | lint                        | `@tactical-ddd/no-config-port-in-contracts`                                                                                                       |
| TD-0017 | 8   | `import 'reflect-metadata'`; `inversify-react` in a `package.json`                             | lint + check                | `@tactical-ddd/no-reflect-metadata`, `no-inversify-react`                                                                                         |
| TD-0017 | 9   | `Symbol.for(` token without `as ServiceToken<`                                                 | lint                        | `@tactical-ddd/token-typed-as-service-token`                                                                                                      |
| TD-0017 | 10  | `useInjection` or `InjectionController` with a type argument                                   | lint                        | `@tactical-ddd/no-explicit-injection-type`                                                                                                        |
| TD-0017 | 11  | `inversify` range below `^8` in a generated `package.json`                                     | check                       | `inversify-range`                                                                                                                                 |
| TD-0017 | 12  | lifecycle method on a facade or role interface; token typed as a class                         | lint + review               | `@tactical-ddd/no-lifecycle-on-facade`                                                                                                            |
| TD-0017 | 13  | start hook or disposer names `HttpInterceptor` or the transport                                | lint                        | `@tactical-ddd/no-http-in-start-hook`                                                                                                             |
| TD-0017 | 14  | token key without its owner prefix                                                             | lint                        | `@tactical-ddd/token-key-names-its-owner`                                                                                                         |
| TD-0017 | 15  | module without its sibling spec; spec without `load`/`expect`                                  | check                       | `module-spec-present`                                                                                                                             |
| TD-0017 | 16  | a bound token its module spec never resolves                                                   | check                       | `module-spec-resolves-bindings`                                                                                                                   |
| TD-0017 | 17  | module spec loads another module; `container.load(` elsewhere in a lib                         | lint                        | `@tactical-ddd/module-spec-loads-its-sibling`                                                                                                     |
| TD-0017 | 18  | `passWithNoTests` in the test config of a module library                                       | check                       | `module-library-without-pass-with-no-tests`                                                                                                       |
| TD-0018 | 1   | features or core row allows infrastructure, or features allows core                            | check                       | `boundary-table-rows`                                                                                                                             |
| TD-0018 | 2   | `type:app` on a library, or an app without a root                                              | check                       | `app-has-composition-root`                                                                                                                        |
| TD-0018 | 3   | a source tag other than app, testing or core allows `type:core`                                | check                       | `boundary-table-rows`                                                                                                                             |
| TD-0018 | 4   | `features` or `core` imports a core module, start hook or adapter                              | lint                        | `@nx/enforce-module-boundaries`                                                                                                                   |
| TD-0018 | 5   | text claiming lint lets `features` import `core`                                               | review                      | —                                                                                                                                                 |
| TD-0019 | 1   | `libs/<app>/`, `libs/web/` or another non-context directory                                    | check                       | `library-path`                                                                                                                                    |
| TD-0019 | 2   | four-segment library path; `domain:` tag differs from its folder                               | check + check               | `library-path`, `domain-tag-matches-folder`                                                                                                       |
| TD-0019 | 3   | `libs/**` imports from `apps/`; route lists in a shared library                                | lint + review               | `@nx/enforce-module-boundaries`                                                                                                                   |
| TD-0019 | 4   | `scope:shared` library misplaced or with a single consumer                                     | check                       | `shared-scope-placement`                                                                                                                          |
| TD-0019 | 5   | two contexts' types with one meaning, or consumer-only fields                                  | review                      | —                                                                                                                                                 |
| TD-0019 | 6   | `domain:` tag and `docs/context-map.md` disagree; diff edits the map                           | check + review              | `context-map-rows`                                                                                                                                |
| TD-0019 | 7   | list of contexts added to `AGENTS.md`, a record or copies                                      | review                      | —                                                                                                                                                 |
| TD-0020 | 1   | platform-suffixed library without a matching `platform:` tag                                   | check                       | `platform-tag-matches-suffix`                                                                                                                     |
| TD-0020 | 2   | `platform:` tag on contracts, ports or core; suffixed such directory                           | check + check               | `no-platform-tag-on-core-layers`, `library-path`                                                                                                  |
| TD-0020 | 3   | type tag with a platform suffix                                                                | check                       | `type-tag-without-suffix`                                                                                                                         |
| TD-0020 | 4   | `infrastructure-*` imports its context's `core`                                                | lint                        | `@nx/enforce-module-boundaries`                                                                                                                   |
| TD-0020 | 5   | platform or `infrastructure-*` import in core, contracts or ports                              | lint                        | `@tactical-ddd/platform-free-layers`                                                                                                              |
| TD-0020 | 6   | shared infrastructure barrel re-exports a platform library; `./node` entry                     | lint + check                | `@tactical-ddd/no-platform-reexport`, `no-platform-entry-point`                                                                                   |
| TD-0020 | 7   | domain term in a shared platform library's file name or export                                 | review                      | —                                                                                                                                                 |
| TD-0020 | 8   | unsuffixed `infrastructure`; two libraries with one type and platform                          | check + check               | `library-path`, `one-library-per-layer-and-platform`                                                                                              |
| TD-0020 | 9   | `Platform.OS` or `typeof window` choosing an import in ui or features                          | lint                        | `@tactical-ddd/no-runtime-platform-switch`                                                                                                        |
| TD-0020 | 10  | `Buffer`, `File` or driver type in a port                                                      | lint                        | `@tactical-ddd/platform-free-layers`                                                                                                              |
| TD-0020 | 11  | platform adapter takes its port from contracts                                                 | review                      | —                                                                                                                                                 |
| TD-0021 | 1   | `platform:` tag on a platform-free library; two platform tags                                  | check + check               | `no-platform-tag-on-core-layers`, `one-platform-tag`                                                                                              |
| TD-0021 | 2   | suffixed library without the matching `platform:*` tag                                         | check                       | `platform-tag-matches-suffix`                                                                                                                     |
| TD-0021 | 3   | `node:` import where barred; config lacks the group; inline disable                            | lint + check + lint         | `no-restricted-imports`, `node-imports-blocked`, `@tactical-ddd/no-boundary-rule-disable`                                                         |
| TD-0021 | 4   | built-ins in `bannedExternalImports` of a constraint row                                       | check                       | `boundary-table-rows`                                                                                                                             |
| TD-0021 | 5   | restricted-imports group names a library; shared root fragment                                 | check + review              | `no-library-pattern-in-restricted-imports`                                                                                                        |
| TD-0021 | 6   | platform row uses `onlyDependOnLibsWithTags`; generator dropped bans                           | check + review              | `boundary-table-rows`                                                                                                                             |
| TD-0021 | 7   | app with a root and `type:app` but no platform tag or warning                                  | check + review              | `app-has-platform-tag`                                                                                                                            |
| TD-0022 | 1   | `new DomainEventBus(` outside a root, spec or testing library                                  | lint                        | `@tactical-ddd/one-event-bus`                                                                                                                     |
| TD-0022 | 2   | `Symbol.for('shared/EventBus')` outside its file; a second bus token                           | lint + review               | `@tactical-ddd/one-event-bus`                                                                                                                     |
| TD-0022 | 3   | `bind(EventBus.$)` outside `composition-root.ts`                                               | lint                        | `@tactical-ddd/one-event-bus`                                                                                                                     |
| TD-0022 | 4   | bus without `onError`; `onError` dropping `event.type`                                         | lint + review               | `@tactical-ddd/event-bus-reports-errors`                                                                                                          |
| TD-0022 | 5   | subclass of `DomainEventBus`, or a widened `EventBus`                                          | lint                        | `@tactical-ddd/no-bus-subclass`                                                                                                                   |
| TD-0022 | 6   | unhandled event type; type without context prefix; rich payload                                | check + lint + review       | `event-has-handler`, `@tactical-ddd/event-type-prefixed`                                                                                          |
| TD-0022 | 7   | `.on(` in a constructor, module callback or undisposed hook                                    | review                      | —                                                                                                                                                 |
| TD-0022 | 8   | fact named as a request, or a lifecycle fact driving subsystems                                | review                      | —                                                                                                                                                 |
| TD-0022 | 9   | `EventEmitter2`, `events` or `mitt` imported in core or contracts                              | lint                        | `@tactical-ddd/no-foreign-event-emitter`                                                                                                          |
| TD-0023 | 1   | `*.port.ts` in contracts, `*.interface.ts` in core or ports                                    | review                      | —                                                                                                                                                 |
| TD-0023 | 2   | a synonym of a listed suffix in the changed file names                                         | review                      | —                                                                                                                                                 |
| TD-0023 | 3   | role suffix outside its layer folder                                                           | review                      | —                                                                                                                                                 |
| TD-0023 | 4   | kernel base class in a file not named for that role                                            | review                      | —                                                                                                                                                 |
| TD-0023 | 5   | `Symbol.for(` in a file named as an implementation                                             | review                      | —                                                                                                                                                 |
| TD-0023 | 6   | module binds a class from a file without a role suffix                                         | review                      | —                                                                                                                                                 |
| TD-0023 | 7   | `*.testing.ts` imported outside specs and testing libraries                                    | lint                        | `@tactical-ddd/no-testing-import-in-source`                                                                                                       |
| TD-0023 | 8   | workspace record redefining a listed suffix                                                    | review                      | —                                                                                                                                                 |
| TD-0024 | 1   | a context imports another context's `-ports`                                                   | lint                        | `@nx/enforce-module-boundaries`                                                                                                                   |
| TD-0024 | 2   | `-ports` import in features, ui, contracts or shared                                           | lint                        | `@nx/enforce-module-boundaries`                                                                                                                   |
| TD-0024 | 3   | `*.port.ts` in contracts, or a ports file not named `.port.ts`                                 | review                      | —                                                                                                                                                 |
| TD-0024 | 4   | `ConfigPort` or `StoragePort` exported from a contracts barrel                                 | check                       | `port-exported-from-contracts`                                                                                                                    |
| TD-0024 | 5   | `platform:` tag on a ports library; `ports-<platform>` directory                               | check + check               | `no-platform-tag-on-core-layers`, `library-path`                                                                                                  |
| TD-0024 | 6   | `class`, `function`, `@injectable` or value import in ports                                    | lint                        | `@tactical-ddd/ports-types-only`                                                                                                                  |
| TD-0024 | 7   | `type:ports` allowed to features, ui, utils, contracts or a domain                             | check                       | `boundary-table-rows`                                                                                                                             |
| TD-0024 | 8   | `core` injects a port of another context                                                       | lint                        | `@nx/enforce-module-boundaries`                                                                                                                   |
| TD-0024 | 9   | `infrastructure-*` imports `core` for a port type                                              | lint                        | `@nx/enforce-module-boundaries`                                                                                                                   |
| TD-0025 | 1   | `*.resolver.ts` or `*.repository.ts` outside core infrastructure                               | review                      | —                                                                                                                                                 |
| TD-0025 | 2   | `*.port.ts` or `*-config.port.ts` in contracts                                                 | review                      | —                                                                                                                                                 |
| TD-0025 | 3   | `Resolver<` in ports or contracts                                                              | lint                        | `@tactical-ddd/no-resolver-port-outside-core`                                                                                                     |
| TD-0025 | 4   | platform or driver import in core or shared infrastructure                                     | lint                        | `@tactical-ddd/platform-free-layers`                                                                                                              |
| TD-0025 | 5   | ports-library port implemented only in its own `core`                                          | check                       | `port-implemented-outside-core`                                                                                                                   |
| TD-0025 | 6   | `ConfigPort.$` bound in a library's module                                                     | lint                        | `@tactical-ddd/config-port-bound-by-root`                                                                                                         |
| TD-0025 | 7   | shared `*-config.port.ts` not exported by its `src/index.ts`                                   | check                       | `config-port-exported`                                                                                                                            |
| TD-0026 | 1   | second `HttpTransport` in shared infrastructure; one outside it                                | check + lint                | `one-http-transport`, `@tactical-ddd/http-transport-in-shared-infrastructure`                                                                     |
| TD-0026 | 2   | `node:`, `axios` or client import in the fetch transport                                       | lint                        | `@tactical-ddd/platform-free-layers`                                                                                                              |
| TD-0026 | 3   | `FetchHttpTransport` used in core or features                                                  | lint                        | `@nx/enforce-module-boundaries`                                                                                                                   |
| TD-0026 | 4   | transport or its config port bound outside the root                                            | lint                        | `@tactical-ddd/transport-bound-by-root`                                                                                                           |
| TD-0026 | 5   | `baseUrl` from `process.env` or a literal in shared infrastructure                             | review                      | —                                                                                                                                                 |
| TD-0026 | 6   | `baseUrl` concatenated, or `fetch(` given an unbuilt address                                   | review                      | —                                                                                                                                                 |
| TD-0026 | 7   | root loads a resolver module but binds no `HttpTransport.$`                                    | check                       | `http-transport-bound`                                                                                                                            |
| TD-0027 | 1   | adapter throws its own error class for non-2xx                                                 | review                      | —                                                                                                                                                 |
| TD-0027 | 2   | interceptor wiring inside a start hook or disposer                                             | lint                        | `@tactical-ddd/no-http-in-start-hook`                                                                                                             |
| TD-0027 | 3   | `bind(HttpInterceptor.$)` outside the core module, the root, a spec or testing                 | lint                        | `@tactical-ddd/interceptors-bound-by-the-module`                                                                                                  |
| TD-0027 | 4   | `.interceptor` in the `core` barrel                                                            | lint                        | `@tactical-ddd/core-barrel-exports-the-module`                                                                                                    |
| TD-0027 | 5   | `HttpError` or a status check in `application/`                                                | lint                        | `@tactical-ddd/no-http-error-in-application`                                                                                                      |
| TD-0027 | 6   | mutable token, session or refresh flag on an interceptor                                       | review                      | —                                                                                                                                                 |
| TD-0027 | 7   | `meta` sent in a client call's url, headers or body                                            | review                      | —                                                                                                                                                 |
| TD-0027 | 8   | `headers` or `query` on a thrown `HttpError`                                                   | review                      | —                                                                                                                                                 |
| TD-0027 | 9   | `priority` or `order` field on an interceptor                                                  | review                      | —                                                                                                                                                 |
| TD-0027 | 10  | `map` branching on an error, or `catch` in a resolver's `resolve`                              | review                      | —                                                                                                                                                 |
| TD-0028 | 1   | inline disable naming `@tactical-ddd/` under `libs/` or `apps/`                                | lint                        | `@tactical-ddd/no-inline-disable`                                                                                                                 |
| TD-0028 | 2   | `@tactical-ddd/*` key removed instead of set to `'off'`                                        | check                       | `layer-rule-keys`                                                                                                                                 |
| TD-0028 | 3   | generator or migration diff changes an existing key's severity                                 | review                      | —                                                                                                                                                 |
| TD-0028 | 4   | `'off'` without a line in the workspace's `docs/adr/`                                          | check                       | `opt-out-recorded`                                                                                                                                |
| TD-0028 | 5   | `@tactical-ddd/*` key of another layer in a library's block                                    | check                       | `layer-rule-keys`                                                                                                                                 |
| TD-0028 | 6   | own rule under `@tactical-ddd/`, or the namespace bound elsewhere                              | check                       | `plugin-namespace`                                                                                                                                |
| TD-0028 | 7   | file-name rule a generator writes into a config                                                | review                      | —                                                                                                                                                 |
| TD-0028 | 8   | plugin imported from source; listed in `dependencies`                                          | lint + check                | `@tactical-ddd/no-dev-time-import`, `eslint-plugin-dev-dependency`                                                                                |
| TD-0028 | 9   | `@tactical-ddd/*` report without a `TD-` id                                                    | review                      | —                                                                                                                                                 |
