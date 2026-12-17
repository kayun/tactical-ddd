# TD-0019 — Libraries are organised by bounded context; an application owns only its wiring

- **Status:** accepted
- **Date:** 2026-12-17
- **Scope:** the folders directly under `libs/`, the `--directory` given to the `domain` generator, what lives in `apps/<app>/src` instead of a library, how a `features` library exposes its screens to the application's navigation, and the workspace's `docs/context-map.md`, which the `domain` and `agents-context-sync` generators create and extend

## Context

A workspace scaffolded by `@tactical-ddd/nx` rarely has one application. A
web client, a mobile client and a server appear one after the other, and the
first layout that comes to mind is one folder per application: `libs/web/*`,
`libs/mobile/*`, `libs/server/*`. Nothing in the generators prevents it: the
`domain` generator's `--directory` is a free, required option ("Root folder
for domain libraries"), and it derives the layer roots as `<directory>/<layer>`
and the library names as `<prefix>/<name>-<layer>` from `--name`, so
`--directory=libs/mobile/auth` yields `@org/auth-core` at
`libs/mobile/auth/core` without a warning.

That layout fails in three ways the records already describe. A context such
as `auth` is consumed by several applications, so each application folder
grows its own copy of the same model — the duplication
[TD-0003](./TD-0003-cross-domain-through-contracts.md) traces to data that has
no owner. The boundary rules of
[TD-0006](./TD-0006-boundaries-enforced-by-tags.md) reason in domains
(`domain:<name>` may depend on itself, `scope:shared` and other domains'
`type:contracts`); a folder named after an application has no tag in that
graph, so its libraries end up tagged `scope:shared` although they belong to
one application, or untagged. And the question "where does this library go"
gets answered by "who uses it today" instead of "what it models".

The records touch the layout without stating it. TD-0003 says a missing owner
is a missing bounded context, to be created with the generator.
[TD-0007](./TD-0007-generators-own-scaffolding.md) shows
`--directory=libs/<name>` as the way to call it, as an example.
[TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md) fixes
`libs/shared/{contracts,utils,infrastructure}`.
[TD-0017](./TD-0017-inversify-is-the-container.md) and
[TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md)
make the application the composition root and tag it `type:app`, but say
nothing about the rest of what an application owns — its navigation, its
configuration, its resources — and so that code drifts into a
`libs/<app>/common` library.

Finally, a workspace with several contexts needs a list of them: what each is
responsible for, which libraries it has, which applications consume it. A
record cannot hold that list — records are not amended to say something else
— and neither can the generated guide or the copied records:
`agents-context-sync` writes the guide once and owns `docs/adr/td/`
wholesale, so a list kept there is overwritten or goes stale.

## Decision

**`libs/<context>/<layer>` and `libs/shared/<layer>` are the only shapes under
`libs/`.** A folder directly under `libs/` is a bounded context — never an
application, a platform (`web`, `mobile`, `server`) or a product — and
`libs/shared` is the one exception, the shared kernel of TD-0005. The folder
name, the `domain:<context>` tag and the `<context>-` prefix of the library
names are one word: a context is created with
`nx g @tactical-ddd/nx:domain <context> --directory=libs/<context>`, which
gives `libs/<context>/{contracts,core,ui,features}` tagged `scope:domain`,
`domain:<context>` and `type:<layer>` (TD-0006). Nothing sits between the
context and the layer.

**A new application never creates a folder in `libs/`.** It is a composition
root (TD-0017): it imports the contexts it needs and, at most, adds a layer to
an existing context (a `features` layer for its framework) or creates a
context that did not exist before. Who consumes a context is recorded in the
context map, not in the folder layout.

**One word, two models means two contexts.** When one word names two models —
an "order" being placed at checkout, and an "order" being picked and shipped —
they share the word and nothing else. They become two contexts with qualified
names, `order-placement` and `order-fulfilment`, not one `orders` folder whose
types mean different things depending on the caller, and not two `orders`
folders under two application folders. The rename happens in the context
names; an application folder is never the disambiguator.

**Application-local code stays in `apps/<app>/src`.** The root navigation (the
navigator and its root param list), the application configuration (the config
service that implements the config ports, TD-0005), the resources (images,
fonts, the shell's strings) and the composition root
(`apps/<app>/src/composition-root.ts`, TD-0017) belong to the application and
live in it. They are not moved into a library to be "reusable": a second
application has its own navigation, configuration and resources.

**A `features` library describes its own screens and leaves the transitions it
does not own to the application.** It exports the param list of its own
screens, `<Name>NavigationParamList`, from its barrel, and its screens receive
transitions to screens of other contexts as callbacks or props:

```ts
// libs/auth/features/src/lib/auth-navigation.ts
export type AuthNavigationParamList = {
  SignIn: undefined;
  VerifyCode: { email: string };
};

// libs/auth/features/src/lib/sign-in-screen.tsx
export type SignInScreenProps = { onSignedIn: () => void };

// apps/<app>/src/navigation/root-navigation.ts
export type RootNavigationParamList = AuthNavigationParamList &
  OrdersNavigationParamList;
```

The application composes the root list and decides where `onSignedIn` leads.
Under a router that does not type its screens with a param list the rule is
the same: the library exports what describes its own screens, the application
composes them. A library never imports from `apps/` — Nx's
`@nx/enforce-module-boundaries` already reports that as `noImportsOfApps` —
and the root list never moves to `libs/shared`, where screen names of several
contexts would be business language (TD-0005).

**A library imported by exactly one application that is neither a layer of a
context nor part of the shared kernel is application code.** It moves into
`apps/<app>/src`. A layer of a context is a library under `libs/<context>/`
tagged `domain:<context>` and `type:<layer>`; the shared kernel is
`libs/shared/*`, tagged `scope:shared`. Anything else in `libs/` is either a
layer of some context in disguise — then it moves there and takes its tags —
or the application's own code.

**The workspace keeps a living context map, `docs/context-map.md`.** It has
one row per `domain:<name>` tag, with four columns: Context, Responsible for,
Libraries, Consumers. This record states the rule; the map holds the list, and
the record is not edited when a context is added. The generators maintain the
file without owning it:

- `agents-context-sync` creates `docs/context-map.md` with its header — a
  title, one sentence linking this record in the ADR directory it copies the
  records to, and the table header — when the file is missing, and never
  touches an existing one;
- the `domain` generator, when it creates a context, appends a row with the
  context name and the layers it generated, leaving Responsible for and
  Consumers for the team to fill; it writes the header first when the file is
  missing, and adds nothing when a row for that context already exists. It
  never rewrites an existing row: what the team wrote there is the map.

The team fills Responsible for in the change that creates the context, and
Consumers in the change where an application starts importing it.

## Rejected alternatives

- **One folder per application (`libs/web/*`, `libs/mobile/*`).** Duplicates
  every model two applications share, hides that they speak the same
  language, and has no place in the `domain:<name>` graph of TD-0006.
- **A flat list (`libs/auth-core`, `libs/auth-contracts`, …).** Avoids name
  clashes as well as the chosen shape, but loses the grouping of a context's
  layers into one folder, and the `domain` generator derives every layer root
  as `<directory>/<layer>`.
- **A `libs/<app>` folder only for "app-specific" libraries.** Every such
  library is a layer of a context in disguise or code that belongs in the
  application; the folder is the per-application layout under another name and
  invites business code into it.
- **The root navigation param list in a shared library.** Screen names are the
  language of several contexts; a shared library would depend on all of them,
  which TD-0005 forbids.
- **One context with two meanings of the same word.** Its types grow optional
  fields for each meaning, and every consumer must know which meaning it is
  holding.
- **The list of contexts in this record or in `AGENTS.md`.** A record is not
  amended to say something else, so it would go stale with the first new
  context; the guide is written once and the records are re-copied by
  `agents-context-sync`, so a list there drifts or is overwritten.

## Consequences for code

- Every directory directly under `libs/` is `shared` or a context name, and
  that name is the `domain:<name>` tag of every library below it and the
  first cell of a row in `docs/context-map.md`.
- Every library path has exactly three segments, `libs/<context>/<layer>` or
  `libs/shared/<layer>`; the `domain` generator is run with
  `--directory=libs/<name>`, whose last segment is its `--name`.
- Adding an application adds files under `apps/<app>/`, and at most a layer
  under an existing `libs/<context>/` or a new context with its row; it adds
  no other folder under `libs/`.
- The root navigator and its param list, the config service, the resources
  and `composition-root.ts` are under `apps/<app>/src`.
- A `features` library's barrel exports `<Name>NavigationParamList` for its
  own screens; a screen that leaves its context takes the transition as a
  prop (`onSignedIn`, `on<Event>`); no file under `libs/**` imports from
  `apps/**` or names the root param list.
- A library whose only consumer in `nx graph` is one application, and which
  carries no `domain:<name>` tag and does not live under `libs/shared`, is
  moved into that application.
- `docs/context-map.md` exists, has one row per `domain:<name>` tag found in
  `libs/**/project.json` (or `package.json` `nx.tags`), and no row without a
  library. A change that creates a context adds its row; a change that makes
  an application import a context updates the Consumers cell.
- A run of `agents-context-sync` or `domain` on a workspace that already has
  the map changes no existing line of it; a second `domain` run for the same
  context adds no row.

## Signals you are violating it

- A new directory `libs/<name of a project in apps/>/`, `libs/web/`,
  `libs/mobile/`, `libs/server/` or `libs/common/`.
- A library path with four segments (`libs/mobile/auth/core`), or a generator
  call `--directory=libs/<x>/<name>`; a `domain:<name>` tag that differs from
  the folder under `libs/` the library lives in.
- An import from `apps/` or of `RootNavigationParamList` (or any root param
  list) in a file under `libs/**`; a `NavigationParamList` or a screen name in
  a library under `libs/shared/`.
- A library tagged `scope:shared` outside `libs/shared/`, or without a
  `domain:` tag under `libs/<context>/`, whose only consumer is one
  application.
- Two contexts declaring a type with the same meaning (two `UserSession`s), or
  one context whose type has fields that only one of its consumers ever sets.
- A `domain:<name>` tag with no row in `docs/context-map.md`, a row whose
  context has no library, or a `domain` / `agents-context-sync` run whose diff
  edits an existing row of the map.
- A list of contexts added to `AGENTS.md`, to a record, or to the copies under
  `docs/adr/td/`.

## Related

- [TD-0003](./TD-0003-cross-domain-through-contracts.md) — a missing owner is a missing context; contexts talk through contracts, whichever applications consume them
- [TD-0005](./TD-0005-shared-kernel-stays-business-agnostic.md) — `libs/shared/<layer>`, the one folder under `libs/` that is not a context, and why the root param list cannot live there
- [TD-0006](./TD-0006-boundaries-enforced-by-tags.md) — the `domain:<name>` tags the folder layout mirrors and the context map lists
- [TD-0007](./TD-0007-generators-own-scaffolding.md) — the `domain` generator and its `--directory=libs/<name>`, and `agents-context-sync`, which this record extends with the context map
- [TD-0017](./TD-0017-inversify-is-the-container.md) — the composition root in `apps/<app>/src`, the part of the application's own code the records already placed
- [TD-0018](./TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md) — the `type:app` application that consumes contexts without a `domain:` tag of its own
- [TD-0020](./TD-0020-platform-specific-layers-are-separate-libraries.md) — extends this record with platform-specific layers, `<layer>-<platform>`
