# Architecture decisions — @tactical-ddd

Decisions that hold for **every** workspace scaffolded by `@tactical-ddd/nx`.
They explain the rules stated in the generated architecture guide (`AGENTS.md`):
the guide says what to do, these records say why, what was rejected, and how to
tell when a rule has been broken.

Each record carries two sections written for whoever is about to change code —
human or agent: **Consequences for code** (what to write) and **Signals you are
violating it** (how a violation looks in a diff).

| ID                                                                                   | Decision                                                                                                                   | Read it before…                                                                                                  |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| [TD-0001](./TD-0001-contracts-contain-types-only.md)                                 | Contracts contain types only, plus DI tokens and string enums                                                              | adding anything to a `contracts` library                                                                         |
| [TD-0002](./TD-0002-facade-is-the-only-public-surface.md)                            | A domain's only public surface is its facade                                                                               | exporting something new from `core`, or consuming another domain                                                 |
| [TD-0003](./TD-0003-cross-domain-through-contracts.md)                               | Cross-domain communication goes through contracts, never via shared code                                                   | two domains needing the same data, or reaching for a `shared/*` module                                           |
| [TD-0004](./TD-0004-inward-dependencies-inside-core.md)                              | Inside `core`, dependencies point inward                                                                                   | adding a port, an adapter, or a use case                                                                         |
| [TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md)                        | The shared kernel stays business-agnostic and split in three                                                               | putting anything in `libs/shared/*`, or configuring an adapter                                                   |
| [TD-0006](./TD-0006-boundaries-enforced-by-tags.md)                                  | Boundaries are enforced at lint time, by two complementary rules                                                           | editing `tags`, or disabling a boundary rule                                                                     |
| [TD-0007](./TD-0007-generators-own-scaffolding.md)                                   | Generators own scaffolding; dev-time never leaks into run-time                                                             | creating a library or domain, or patching a generated file                                                       |
| [TD-0008](./TD-0008-value-and-freshness-are-one-state.md)                            | Value and freshness are one state; reads split by nature                                                                   | adding a read method to a facade, or rendering loaded data                                                       |
| [TD-0009](./TD-0009-notifications-go-to-the-bus.md)                                  | Notifications go to the bus, state goes to a watch                                                                         | adding a domain event, or a second way to learn the same thing                                                   |
| [TD-0010](./TD-0010-commands-return-no-data.md)                                      | Commands return no data — nothing, or how they went                                                                        | giving a write a return type, or reading a command's result                                                      |
| [TD-0011](./TD-0011-one-primitive-per-concept.md)                                    | Each domain concept maps to one kernel primitive                                                                           | adding a class to `domain`, or deciding entity vs value object                                                   |
| [TD-0012](./TD-0012-what-a-repository-is.md)                                         | A repository is identity, not storage                                                                                      | naming a new port, or adding a method to a repository                                                            |
| [TD-0013](./TD-0013-aggregate-is-the-unit-of-change.md)                              | An aggregate is the unit of change                                                                                         | modelling a change that spans objects, or adding a repository                                                    |
| [TD-0014](./TD-0014-the-bus-carries-facts-only.md)                                   | The bus carries facts, and never fails loudly                                                                              | publishing an event, subscribing to one, or replacing the bus                                                    |
| [TD-0015](./TD-0015-announcing-is-not-part-of-the-write.md)                          | Announcing is not part of the write                                                                                        | publishing after a save, handling an event, or making a fact durable                                             |
| [TD-0016](./TD-0016-one-resolver-per-endpoint.md)                                    | One resolver per endpoint, and no cache inside it                                                                          | calling a server from `core`, or caching what it returned                                                        |
| [TD-0017](./TD-0017-inversify-is-the-container.md)                                   | inversify is the container, and the application is its composition root                                                    | binding a class, exporting from `core`/`features`, or creating a `Container`                                     |
| [TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md) | Only the application's composition root depends on a domain's core module and on infrastructure adapters, enforced by tags | importing `core` or `shared/infrastructure` outside an application, or tagging an application                    |
| [TD-0019](./TD-0019-libraries-are-organised-by-bounded-context.md)                   | Libraries are organised by bounded context; an application owns only its wiring                                            | creating a library or a folder under `libs/`, naming a context, or putting app config or navigation in a library |
| [TD-0020](./TD-0020-platform-specific-layers-are-separate-libraries.md)              | A layer that depends on a platform is its own library, named and tagged by its platform                                    | adding a `ui`/`features`/`infrastructure` library that imports a platform SDK, or a second platform to a context |
| [TD-0021](./TD-0021-platform-boundaries-are-tag-rules.md)                            | Platform boundaries are tag rules: a project of one platform never depends on another platform's library                   | editing a `platform:*` tag, importing a `-node` library or `node:*` from web or native code                      |
| [TD-0022](./TD-0022-one-event-bus-per-composition-root.md)                           | One event bus per composition root, bound on the shared `EventBus.$` token                                                 | binding the event bus, declaring a domain event, or subscribing to one                                           |
| [TD-0023](./TD-0023-a-files-role-is-in-its-name.md)                                  | A file's role is in its name                                                                                               | naming a new file in `contracts`, `core` or `features`                                                           |

## Status vocabulary

`proposed` — written, not yet in force until accepted. `accepted` — in force.
`accepted; amendment proposed YYYY-MM-DD` — an accepted record that gains a
rule without reversing its decision; only the dated amendment is not yet in
force, and accepting it turns the note into `amended YYYY-MM-DD`. `superseded by TD-NNNN` — kept in place, no longer
followed; the replacement states what changed. Records are never deleted or
renumbered: a decision that vanishes leaves code no one can explain.

## Scope

These records cover the **library's** design. Decisions specific to a product —
which database is the source of truth, how sessions are secured, what a sync
engine does — belong in that project's own `docs/adr/`, numbered without the `TD-`
prefix so the two sets never collide.
