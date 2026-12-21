# TD-0006 — Boundaries are enforced at lint time, by two complementary rules

- **Status:** accepted
- **Date:** 2026-08-09
- **Scope:** the tags of every generated project and the `@nx/enforce-module-boundaries` constraints in the root ESLint config (between projects); the `no-restricted-imports` blocks in a project's own ESLint config (inside a project)

## Context

Architectural rules written only in documentation decay: they are read once, at
onboarding, and every later decision is made under deadline pressure by someone
who remembers them approximately. The dependency matrix and domain isolation
are precisely the kind of rule that breaks silently, because a forbidden import
compiles perfectly well.

## Decision

Both boundaries are enforced by lint, each by the mechanism that fits its unit.

**Between projects — tags.** Every project a generator writes carries tags on
up to four axes:

| Axis     | Values                                                                                                                                   | Carried by                                                                                                                                                                                            |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| scope    | `scope:shared`, `scope:domain`                                                                                                           | every library                                                                                                                                                                                         |
| domain   | `domain:<name>`                                                                                                                          | every library of a context ([TD-0019](./TD-0019-libraries-are-organised-by-bounded-context.md))                                                                                                       |
| type     | `type:contracts`, `type:ports`, `type:utils`, `type:core`, `type:ui`, `type:features`, `type:infrastructure`, `type:testing`, `type:app` | every library; `type:app` on an application that owns a composition root, never on a library ([TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md))                   |
| platform | `platform:web`, `platform:native`, `platform:node`                                                                                       | a platform-bound library or application, at most one per project ([TD-0020](./TD-0020-platform-specific-layers-are-separate-libraries.md), [TD-0021](./TD-0021-platform-boundaries-are-tag-rules.md)) |

The root ESLint config maps those tags to these constraints. Nx requires every
constraint a source project matches to permit an import, so a library is held
by its scope, domain, type and platform rows at once.

```ts
// scope
{ sourceTag: 'scope:shared', onlyDependOnLibsWithTags: ['scope:shared'] },
{ sourceTag: 'scope:domain', onlyDependOnLibsWithTags: ['scope:domain', 'scope:shared'] },

// domain: a baseline for every context, and one entry per context
{ sourceTag: 'domain:*', onlyDependOnLibsWithTags: ['domain:*', 'scope:shared'] },
{ sourceTag: 'domain:<name>', onlyDependOnLibsWithTags: ['domain:<name>', 'scope:shared', 'type:contracts'] },

// type
{ sourceTag: 'type:contracts', onlyDependOnLibsWithTags: ['type:contracts'] },
{ sourceTag: 'type:ports', onlyDependOnLibsWithTags: ['type:contracts', 'type:ports'] },
{ sourceTag: 'type:utils', onlyDependOnLibsWithTags: ['type:contracts', 'type:utils'] },
{ sourceTag: 'type:infrastructure', onlyDependOnLibsWithTags: ['type:contracts', 'type:utils', 'type:ports', 'type:infrastructure'] },
{ sourceTag: 'type:core', onlyDependOnLibsWithTags: ['type:contracts', 'type:utils', 'type:ports', 'type:core'] },
{ sourceTag: 'type:ui', onlyDependOnLibsWithTags: ['type:contracts', 'type:utils', 'type:ui'] },
{ sourceTag: 'type:testing', onlyDependOnLibsWithTags: ['type:contracts', 'type:utils', 'type:ports', 'type:infrastructure', 'type:core', 'type:ui', 'type:testing'] },
{ sourceTag: 'type:features', onlyDependOnLibsWithTags: ['type:contracts', 'type:utils', 'type:ui', 'type:testing', 'type:features'] },
{ sourceTag: 'type:app', onlyDependOnLibsWithTags: ['type:contracts', 'type:utils', 'type:ports', 'type:infrastructure', 'type:core', 'type:ui', 'type:features', 'type:testing'] },

// platform
{ sourceTag: 'platform:web', notDependOnLibsWithTags: ['platform:node', 'platform:native'] },
{ sourceTag: 'platform:native', notDependOnLibsWithTags: ['platform:node', 'platform:web'] },
{ sourceTag: 'platform:node', notDependOnLibsWithTags: ['platform:web', 'platform:native'] },
```

The order inside a list carries no meaning. Why the rows read as they do:

- **`domain:*` and `domain:<name>`.** Nx glob-matches target tags as well, so a
  `domain:*` → `domain:*` entry alone would let one context import another. The
  baseline only keeps a context's libraries among contexts and the shared
  kernel; the `domain` generator adds the `domain:<name>` entry of each context
  it creates, so a new context is isolated from its siblings from its first
  commit. It lets only another context's `type:contracts` out of a context
  ([TD-0003](./TD-0003-cross-domain-through-contracts.md)); another context's
  `ports` library is unreachable
  ([TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md)).
- **`type:core`, `type:features`, `type:testing`, `type:app`.** Only the
  application and a testing library reach `core` and infrastructure; `core`
  lists `type:core` for its own imports only (TD-0018).
- **`type:ports`.** The two sides of a port (`core`, infrastructure) and the
  two composition roots (testing, app) list it; no other row does (TD-0024).
- **`platform:*`.** `notDependOnLibsWithTags` is checked against every project
  reachable from the imported one, and a project without a platform tag
  matches no platform row (TD-0021).

**Inside a project — paths.** Tags describe projects, so two rules are paths:
the layering inside a `core` library, written as `no-restricted-imports`
overrides for `src/lib/domain/**` and `src/lib/application/**` into that
library's own config, specs and tests in blocks of their own
([TD-0004](./TD-0004-inward-dependencies-inside-core.md)),
and the `node:*` block, which rejects a Node built-in the project graph cannot
see (TD-0021).

`nx lint` is therefore the authority on dependencies in both directions, and the
documentation describes what the lint configs already enforce. What a file
inside a library contains — a class in a `contracts` library, a value import of
`inversify` — is not a dependency between projects and no rule above sees it;
that stays with review ([TD-0001](./TD-0001-contracts-contain-types-only.md)).

## Rejected alternatives

- **Convention plus code review.** Reviewers catch the imports they happen to
  look at; the rule holds only while the original authors are around.
- **Path-based rules for cross-project boundaries.** They break whenever a
  library moves and cannot express "any other domain's non-contracts library" —
  which is why paths are used only _inside_ a project, where folders are the
  unit, and for the one import the project graph cannot see.
- **A custom CI script.** Feedback arrives after the work is finished, and the
  rule lives away from the tool developers already run.
- **A suffixed type tag per platform (`type:features-native`).** Every row
  above would need a copy per platform; the platform is its own axis.

## Consequences for code

- Tags are not a knob to turn. If an import you need is forbidden, the modelling
  is wrong — re-read [TD-0003](./TD-0003-cross-domain-through-contracts.md)
  before touching a tag.
- Never add a library by hand: it would have no tags, and an untagged library
  is unconstrained — the rule fails open, silently. A library made by hand
  carries exactly the tags the generator would give it.
- A workspace may add keys to any row (`bannedExternalImports` on a platform
  row), tags to any list and rows of its own; it does not remove what the
  table above lists. A generator run only adds: it appends the rows and the
  tags the rule lacks and never removes or replaces a key, a tag or a row, so
  a workspace's additions survive every later run. A generator that finds a
  root ESLint config without the rule writes the whole table, not only its
  own rows.
- Boundary violations are fixed by moving code or introducing a contract, never
  by an inline `eslint-disable`.
- A `core` library generated with `linter: none` has no layering rules at all —
  the folders are then convention only, and reviews carry the whole weight.
- Neither mechanism can see through a re-export. A barrel that forwards an
  infrastructure symbol turns a blocked import into an allowed one; keep
  barrels to the library's public surface
  ([TD-0002](./TD-0002-facade-is-the-only-public-surface.md)).

## Signals you are violating it

- A commit changes `tags` in `project.json` and adds an import at the same time.
- An inline disable of `@nx/enforce-module-boundaries` or of
  `no-restricted-imports` anywhere.
- A library whose `project.json` has an empty `tags` array, or no `scope:*` or
  no `type:*` tag.
- A `domain:<name>` entry that lists `type:ports`, `type:core` or another
  context's tag; a `type:features`, `type:ui`, `type:utils` or `type:contracts`
  entry that lists `type:ports`; a source tag other than `type:app`,
  `type:testing` or `type:core` whose list names `type:core`.
- A cross-project boundary expressed as a path pattern instead of tags.

## Related

- [TD-0001](./TD-0001-contracts-contain-types-only.md) — what a contracts library may contain, which review checks
- [TD-0002](./TD-0002-facade-is-the-only-public-surface.md) — why barrels stay narrow
- [TD-0003](./TD-0003-cross-domain-through-contracts.md) — the per-domain silo
- [TD-0004](./TD-0004-inward-dependencies-inside-core.md) — the layering rules inside `core`
- [TD-0007](./TD-0007-generators-own-scaffolding.md) — why hand-made libraries break this
- [TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md) — the `type:app` tag and the rows that keep `core` and infrastructure for the application
- [TD-0019](./TD-0019-libraries-are-organised-by-bounded-context.md) — the folder layout the `domain:<name>` tags mirror
- [TD-0020](./TD-0020-platform-specific-layers-are-separate-libraries.md) — which libraries carry a `platform:*` tag
- [TD-0021](./TD-0021-platform-boundaries-are-tag-rules.md) — the platform rows and the `node:*` block
- [TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md) — the `type:ports` rows
