# ADR-0036 — The landing page takes generator commands, the lint plugin name and the skill list from `data/tooling.ts`, and a landing spec checks each against the package manifests it names

- **Status:** accepted
- **Date:** 2026-12-23
- **Scope:** the names of the `@tactical-ddd/nx` and `@tactical-ddd/eslint-plugin` tooling that the landing page's HTML pages (`/` and `/ru/`) show. This covers `LINT_PLUGIN`, `GENERATOR_COMMANDS`, `ELEMENT_GENERATORS` and `SKILLS` in `apps/landing/src/data/tooling.ts`, every `apps/landing/src/components/*.astro` and `apps/landing/src/i18n.ts` string that shows one of those names, the `describe('data/tooling.ts')` block of `apps/landing/src/landing.spec.ts`, and the manifest inputs of the landing `test` target in `apps/landing/package.json`. It also covers the diffs in `packages/nx` and `packages/eslint-plugin` that rename or remove a name the landing shows. Docs links stay under [ADR-0035](./0035-landing-links-to-docs-pages-only-through-docs-pages.md) and the layer matrix under [ADR-0010](./0010-landing-and-docs-ship-as-one-image-built-outside-github.md). This is a repository record. Nothing in it reaches a scaffolded workspace.

## Context

For 0.6.0 the landing page shows the lint plugin, one command line for each
element generator and for `check`, and the agent skills that ship with
`@tactical-ddd/nx`. The plan for milestone A9 requires "no claim the code
does not back". A command the landing shows has to run as written, and a
skill it lists has to ship.

These names live in other packages. Generators are the keys of
`packages/nx/generators.json`, and each generator's options are in its
`src/generators/<g>/schema.json`. The plugin name is the `name` of
`packages/eslint-plugin/package.json`. The skills are the
`packages/nx/skills/tactical-ddd-*` folders. None of these is a landing
dependency, and the landing must not import the published packages
([TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md)).
A generator rename, a dropped option or a new skill would leave the landing
out of date with no failing check.

The landing already mirrors one table from `packages/nx`: `src/data/layers.ts`
and `layer-rules.json` mirror the `depConstraints` that `init` writes, and
`landing.spec.ts` checks them (ADR-0010). Task A9-t2 applied the same pattern
to the tooling names. It added `data/tooling.ts`, a spec block that reads the
manifests with `node:fs`, and four `test` inputs outside the project root.
The architecture review of A9-t2 found that the coupling had been decided
without a record. This record states it.

## Decision

**Every generator command line, the lint plugin package name and every skill name the landing HTML shows comes from `apps/landing/src/data/tooling.ts`.**
`LINT_PLUGIN` is the plugin package name. `START_COMMANDS` holds the four
start steps (`init`, `shared-kernel`, `domain`, `composition-root`) and
`LAYERS_COMMAND` the `domain` run the layer stack shows; `AGENT_COMMANDS`
holds the `agents-context-sync` runs. `GENERATOR_COMMANDS` is an
`as const` object that maps a generator name to the line a user types
(`port: 'nx g @tactical-ddd/nx:port payment-gateway --domain=orders --placement=ports'`).
`ELEMENT_GENERATORS` lists the keys that are element generators.
`SKILLS` is the `as const` list of skill folder names. Components and
`i18n.ts` import these exports. They do not repeat a command, the plugin name
or a skill name as a literal. The text around a name is translated in
`i18n.ts`. The name itself is the same in both languages.

**`tooling.ts` is data only.**
It holds `as const` literals and the types derived from them. It does not
import `astro:env`, `import.meta.glob` or `node:fs`, so the vitest spec and
the Astro components can both import it.

**Each command is a line that runs, and the spec proves it from `schema.json`.**
A command matches
`nx g @tactical-ddd/nx:<generator>[ <name>][ --<option>=<value>…]`, and its key
equals `<generator>`. For every entry, the `describe('data/tooling.ts')` block
of `landing.spec.ts` checks five things. The key is a key of
`packages/nx/generators.json`. Every `--<option>` is a property of
`src/generators/<key>/schema.json`. A value of an `enum` option is in the
enum. A positional `<name>` appears only when the schema's `name` has
`$default: { $source: 'argv', index: 0 }`. Every `required` property is
given, except one with an `x-prompt`: Nx asks the user for it when the line
leaves it out, so the line still runs (amended 2026-12-23, so that the start
steps can show `nx g @tactical-ddd/nx:init` without its prompted `prefix`,
`linter` and `unitTestRunner`). A line the spec's pattern cannot parse fails the spec. It is not
skipped.

**`ELEMENT_GENERATORS` is a subset of the `GENERATOR_COMMANDS` keys.** An element generator the landing names always has a command to show.

**`LINT_PLUGIN` equals the `name` of `packages/eslint-plugin/package.json`.**

**`SKILLS` equals the set of `packages/nx/skills/tactical-ddd-*` folders, no more and no fewer, and each has a `SKILL.md`.**
The landing claims to list the skills that ship, so a missing entry is as
wrong as an extra one.

**The manifests are inputs of the landing `test` target, and the project graph has no edge.**
`apps/landing/package.json` lists `{workspaceRoot}/packages/nx/generators.json`,
`{workspaceRoot}/packages/nx/src/generators/*/schema.json`,
`{workspaceRoot}/packages/eslint-plugin/package.json` and
`{workspaceRoot}/packages/nx/skills/*/SKILL.md` in the `test` inputs. A spec
asserts that each one is there. With these inputs,
`nx show projects --affected --files=packages/nx/skills/tactical-ddd-place/SKILL.md`
lists `@tactical-ddd/landing`, and a change to one of these files cannot hit
a cached landing `test`. The landing declares no `implicitDependencies` and
no dependency on either package.

**A diff in `packages/nx` or `packages/eslint-plugin` that changes a name the landing shows also updates `tooling.ts`.**
Renaming or removing a generator, an option the landing uses, or an enum
value it shows, making an option required without an `x-prompt`, adding, renaming or removing a
`tactical-ddd-*` skill, or renaming the plugin makes
`nx test @tactical-ddd/landing` fail. The same diff fixes `tooling.ts`, and
the landing component text if needed. The spec is never changed to fit. This
is the same rule ADR-0010 sets for `layers.ts`.

## Rejected alternatives

- **Literals in the components and `i18n.ts`, with no check.** Rejected: this is the state that drifts silently, and the plan's "no claim the code does not back" would then rest on review alone.
- **Import the names from `@tactical-ddd/nx` or `@tactical-ddd/eslint-plugin`, or read the manifests at build time with `import.meta.glob`.** Rejected: the private site would depend on published packages it does not run (TD-0007, ADR-0010). The build would also need `packages/**` in its inputs, and every page render would parse schemas, all to catch something a spec catches without a build.
- **`implicitDependencies` on `@tactical-ddd/nx` and `@tactical-ddd/eslint-plugin`.** Rejected for the reason ADR-0028 gives for the docs. Every source change in those packages would invalidate the landing `test`. A `packages/nx/**` glob in the inputs is rejected for the same reason, and because the inputs would no longer name the files the spec reads.
- **Generate `tooling.ts` from the manifests in a script.** Rejected: the example arguments (`place-order --domain=orders`) are editorial and cannot come from a schema. A generator would add a build step for seven lines that a spec can check.
- **Check only that the names exist, not options, enum values and required options.** Rejected: a command with a stale `--placement` value, or one missing a required option, does not run, and that is exactly the claim the plan forbids.
- **`SKILLS` as a subset of the shipped skills.** Rejected: the landing says these are the skills that ship. A new skill missing from the list makes that claim false just as an extra name does.

## Consequences for code

- A generator command, the plugin package name or a skill name in `apps/landing/src/components/*.astro`, `apps/landing/src/pages/**` or `apps/landing/src/i18n.ts` is an entry of `START_COMMANDS`, `GENERATOR_COMMANDS` or `AGENT_COMMANDS`, `LAYERS_COMMAND`, `LINT_PLUGIN` or an entry of `SKILLS`, imported from `data/tooling.ts` directly or through `i18n.ts`. It is never a string literal.
- A generator or skill the landing shows for the first time gets its entry in `tooling.ts` in the same diff as the component text that shows it.
- `tooling.ts` imports nothing from `astro:*`, `node:*` or `packages/**`, and stays `as const`.
- `landing.spec.ts` keeps, for `tooling.ts`, the generator-key check, the option, enum, positional-name and required-option checks against `schema.json` (a required option with an `x-prompt` may be left out, nothing else is exempt), the `ELEMENT_GENERATORS` subset check, the `LINT_PLUGIN` name check, the exact `SKILLS` set check with `SKILL.md`, and the check of the four `test` inputs.
- `apps/landing/package.json` keeps the four manifest paths in the `test` inputs and declares no `implicitDependencies` on `@tactical-ddd/nx` or `@tactical-ddd/eslint-plugin`.
- A diff that renames or removes a generator, a shown option or enum value, makes an option required, changes the `tactical-ddd-*` skill folders, or renames `@tactical-ddd/eslint-plugin` updates `apps/landing/src/data/tooling.ts` in the same diff. The gate on that diff includes `@tactical-ddd/landing`.

## Signals you are violating it

- `nx g @tactical-ddd/nx:`, `'@tactical-ddd/eslint-plugin'` or `'tactical-ddd-` as a string literal in `apps/landing/src/components/*.astro`, `apps/landing/src/pages/**` or `apps/landing/src/i18n.ts`.
- `import { env }`, `from 'astro:env'`, `import.meta.glob` or `from 'node:` in `apps/landing/src/data/tooling.ts`, or an `as const` dropped there.
- `it.skip`, `it.only`, a removed `it.each(Object.entries(GENERATOR_COMMANDS))` or `it.each(Object.entries(START_COMMANDS))`, a loosened `COMMAND_PATTERN` (for example `.*`), or a required option exempted for anything other than its `x-prompt` in the `data/tooling.ts` block of `landing.spec.ts`. Also a `.filter(` that drops a skill before the `SKILLS` comparison.
- One of `{workspaceRoot}/packages/nx/generators.json`, `{workspaceRoot}/packages/nx/src/generators/*/schema.json`, `{workspaceRoot}/packages/eslint-plugin/package.json` or `{workspaceRoot}/packages/nx/skills/*/SKILL.md` removed from the `test` inputs of `apps/landing/package.json`. Also `"implicitDependencies"` added there.
- A key removed or renamed in `packages/nx/generators.json`, a property or enum value removed from a `src/generators/*/schema.json`, a `required` entry without an `x-prompt` added, or a `packages/nx/skills/tactical-ddd-*` folder added, renamed or deleted, while `apps/landing/src/data/tooling.ts` is not in the diff. `landing.spec.ts` then fails with `--<option> of <key>`, `<key> requires --<option>` or the `SKILLS` set comparison.
- `"@tactical-ddd/nx"` or `"@tactical-ddd/eslint-plugin"` added to the `dependencies` or `devDependencies` of `apps/landing/package.json`.

## Related

- [ADR-0010](./0010-landing-and-docs-ship-as-one-image-built-outside-github.md): the landing as a private Astro application, and the `layers.ts`/`layer-rules.json` mirror of `depConstraints` whose rule this record repeats for tooling names
- [ADR-0035](./0035-landing-links-to-docs-pages-only-through-docs-pages.md): the other checked landing registry, `DOCS_PAGES`, and the docs-content `test` input beside these manifest inputs
- [ADR-0028](./0028-a-record-page-may-render-a-table-of-its-record-file-listed-as-a-docs-build-input.md): named files rather than `implicitDependencies` or a `packages/nx/**` glob, as inputs of a site target
- [ADR-0027](./0027-eslint-plugin-specs-lint-the-generator-templates-rendered-with-the-ejs-of-nx-devkit.md): a spec reading `packages/nx` files from disk through `test` inputs, with no graph edge
- [ADR-0013](./0013-lint-rules-ship-as-their-own-eslint-plugin-package.md): the `@tactical-ddd/eslint-plugin` package whose name `LINT_PLUGIN` holds
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md): site code stays out of the published packages and does not import them
