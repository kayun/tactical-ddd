# ADR-0005 — The `domain` generator's `platform` prompt offers the preset's platform as a `preset` item, which means the same as an omitted `--platform`

- **Status:** proposed
- **Date:** 2026-12-17
- **Scope:** the `platform` option of the `domain` generator — its `schema.json` enum and `x-prompt`, its `schema.d.ts` mirror, and how `domain.ts` reads the value before it resolves the effective platform; how an interactive run (the CLI prompt, Nx Console) reaches the unsuffixed, preset-tagged `ui` and `features` libraries. What `--platform` means for the names and tags of the libraries is [TD-0020](../../packages/nx/adr/TD-0020-platform-specific-layers-are-separate-libraries.md)'s decision and is not restated here. A repository record: it describes how the generator is built and is not shipped to scaffolded workspaces

## Context

[TD-0020](../../packages/nx/adr/TD-0020-platform-specific-layers-are-separate-libraries.md)
gave `domain` a `--platform` option (`node | web | native`) and fixed its
meaning: "the effective platform is `--platform`, or the one the preset
implies when it is omitted; `--platform` suffixes the `ui`, `features` and
`infrastructure` libraries of that run". An unsuffixed `ui` or `features` is
what a run without `--platform` produces, tagged with the preset's platform
(`react`, `vue`, `lit` → `platform:web`; `react-native` → `platform:native`;
`none` → no tag). So a `--platform=web` next to `--preset=react` produces
`ui-web`, even for the context's first platform; a caller who wants the
unsuffixed library leaves the option out. The same record, and CLAUDE §3,
require the option to carry an `x-prompt`.

Those two requirements collide on an interactive run. Nx asks every
`x-prompt` property the caller did not pass, and the first schema of M2/t2
(`packages/nx/src/generators/domain/schema.json`) listed only `node`, `web`
and `native` with no default. Every answer set `options.platform`, so every
interactive run took the suffixed path, and no answer meant "leave it out".
Until M2/t3 that path throws "not generated yet", so every interactive `ui`
or `features` run failed; after M2/t3 it would always write `ui-web`, never
the unsuffixed library TD-0020 describes for a context's first platform. The
architecture review of M2/t2 (`tmp/td-milestone/M2/t2/04-arch-review.md`)
reported it as a MAJOR finding and a DECISION.

## Decision

**The `platform` enum is `preset | node | web | native`, and `preset` is
the first item of the prompt.** Its label says what it does — "The preset's
platform (unsuffixed ui and features)" — and the option's description says
that an omitted value and `preset` are the same. The prompt keeps its
`x-prompt` (CLAUDE §3, TD-0020) and the option has no `default`.

**`preset` is folded into an omitted `--platform` before anything reads the
option.** `normalizeOptions` in `domain.ts` drops `platform: 'preset'` and
keeps every other value; everything after it — `resolvePlatform`, the
preset-derived tag, the suffix decision, the TD-0021 lint rules — sees
`NormalizedDomainOptions`, whose `platform` is `PlatformOption`
(`node | web | native`) or `undefined`:

```ts
// packages/nx/src/generators/domain/schema.d.ts
platform?: 'preset' | 'node' | 'web' | 'native';

// packages/nx/src/generators/domain/domain.ts
type NormalizedDomainOptions = Omit<DomainGeneratorSchema, 'platform'> & {
  platform?: PlatformOption;
};
```

**`preset` is not a platform.** It never becomes a tag, a suffix or a value
of `PlatformOption` or `LibraryPlatform` in `src/types.ts`; the three platform
names of TD-0020 stay three. Every rule TD-0020 attaches to an omitted
`--platform` holds for `preset`: `--preset=react --platform=preset` writes
unsuffixed `ui` and `features` tagged `platform:web`, and
`--preset=none --platform=preset --layers=infrastructure` is rejected because
there is no effective platform.

**The suffix follows the option, not the tree.** Whether a `ui` or `features`
library is suffixed depends on whether a platform value was given, as
TD-0020 states; the generator does not look for an existing platform library
of the context to decide it.

## Rejected alternatives

- **Dropping the `x-prompt` from `platform`.** It removes the option from
  the interactive flow and from Nx Console's form, against CLAUDE §3 and the
  TD-0020 consequence that the option has an `x-prompt`.
- **A `default` of `web` or `native`.** It picks a platform for the caller
  and sends every run that accepts it to the suffixed path, which is the bug
  this record fixes.
- **A `none` or empty-string item.** `none` is already a preset value that
  means "no platform tag", so `--preset=react --platform=none` would read as
  "no platform" while producing `platform:web`; an empty string is not a
  value of the enum and names nothing.
- **A separate boolean option (`--suffix`, `--unsuffixed`).** Two options
  for one choice, with pairs that contradict each other
  (`--platform=node --unsuffixed`) and need their own errors.
- **Suffixing only from a context's second platform on, by reading the
  tree.** The name of a library would then depend on what the workspace
  already holds rather than on the command, a rerun on a different tree
  would name the same request differently, and TD-0020 already ties the
  suffix to `--platform`.

## Consequences for code

- `packages/nx/src/generators/domain/schema.json`: the `platform` enum is
  `["preset", "node", "web", "native"]`, its `x-prompt` is a `list` whose
  first item has the value `preset`, and the property has no `default`.
- `packages/nx/src/generators/domain/schema.d.ts` mirrors the four values;
  `PlatformOption` in `src/types.ts` keeps three.
- `domain.ts` normalizes the schema once, at the top of `domainGenerator`,
  and passes only `NormalizedDomainOptions` to the helpers that read the
  platform; no helper compares `platform` with `'preset'`.
- `domain.spec.ts` has, on `createTreeWithEmptyWorkspace()`, a spec showing
  that `--platform=preset` with a framework preset writes the unsuffixed,
  preset-tagged `ui` and `features` an omitted `--platform` writes, and a
  spec showing that `--platform=preset` with `none` and `infrastructure` is
  rejected.
- A future option of the same shape — a prompted choice whose "leave it to
  the generator" answer has to be reachable interactively — gets an explicit
  first item for that answer, mapped to `undefined` in the generator's
  normalization step.

## Signals you are violating it

- A `platform` enum in `packages/nx/src/generators/domain/schema.json`
  without `"preset"`, with `"preset"` not first among the `x-prompt` items,
  or with its `x-prompt` removed.
- `"default":` added to the `platform` property of that schema.
- `'preset'` in `PlatformOption` or `LibraryPlatform`
  (`packages/nx/src/types.ts`), or a tag `platform:preset` or a library
  directory ending in `-preset` in a spec's expectations.
- `platform === 'preset'` anywhere in `domain.ts` outside `normalizeOptions`,
  or a helper typed on `DomainGeneratorSchema` that reads `.platform`.
- `"none"` or `""` added to the `platform` enum.
- `getProjects(tree)` or `tree.exists('libs/<context>/ui')` consulted to
  decide whether `ui` or `features` gets a suffix.

## Related

- [TD-0020](../../packages/nx/adr/TD-0020-platform-specific-layers-are-separate-libraries.md) — decides what `--platform` means for the libraries' names and tags; this record only makes "omitted" reachable from the prompt
- [TD-0021](../../packages/nx/adr/TD-0021-platform-boundaries-are-tag-rules.md) — the lint rules that run on the effective platform the normalized options resolve to
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — the generator, not the user, decides the layout; the prompt is how a user reaches each of its outcomes
- [ADR-0003](./0003-lit-preset-generates-with-nx-js.md) — the `lit` preset, one of the presets whose platform `preset` stands for
