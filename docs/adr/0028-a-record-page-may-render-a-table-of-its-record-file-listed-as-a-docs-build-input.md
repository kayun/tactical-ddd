# ADR-0028 — A record page may render a table of its record file at build time, and the docs build lists that file as an input

- **Status:** proposed
- **Date:** 2026-12-22
- **Scope:** content that a page of the docs site takes from a `packages/nx/adr/TD-NNNN-<slug>.md` file when the site is built. This covers a component under `apps/docs/src/components/` that imports a record file with `?raw` and renders a table of it (the first is `SignalInventory.astro`, which renders the appendix of TD-0028), the record pages that render such a component, the `packages/nx/adr` entries in the `inputs` of the `build` target in `apps/docs/package.json`, and the spec in `apps/docs/src/docs.spec.ts` that keeps those imports and inputs in step. What a record page is, its name, title and sidebar entry is [ADR-0026](./0026-docs-site-publishes-each-td-record-as-its-own-page-grouped-by-theme.md); the docs site and its bilingual parity is [ADR-0001](./0001-astro-starlight-docs-site.md). A repository record: nothing in it reaches a scaffolded workspace

## Context

[ADR-0026](./0026-docs-site-publishes-each-td-record-as-its-own-page-grouped-by-theme.md)
gives each `TD-NNNN` record a page that "explains the record with examples"
through hand-written MDX and the components `RecordMeta` and `Signal`. It does
not say whether a page may take content from the record file itself.

Milestone A4.2 (task t7) published the page of
[TD-0028](../../packages/nx/adr/TD-0028-a-signal-one-file-decides-is-a-lint-rule.md).
That record ends with an appendix, "Appendix — signal inventory": one table
row per violation signal of TD-0001 … TD-0029, with the class of each clause
and the rule or finding that catches it, about a hundred rows. A copy in the
MDX of both languages would be a second inventory that drifts from the first
with every new signal or rule. The change added `SignalInventory.astro`, which
imports `packages/nx/adr/TD-0028-a-signal-one-file-decides-is-a-lint-rule.md?raw`,
parses its `| TD-NNNN |` rows, throws when it finds none, and renders them with
translated headers but English cells on both the `en` and the `ru` page. The
same change added that file to the `build` inputs of `apps/docs/package.json`:
the named input `default` covers only `{projectRoot}/**/*`, so without the
entry a cached `nx build @tactical-ddd/docs` would keep serving the old
table after the record changed.

The architecture review of the change
(`tmp/td-milestone/A4.2/t7/04-arch-review.md`) reported it as a `DECISION`:
a second way to put record content on a page, a build edge from `apps/docs` to
a file of `packages/nx`, and a record table whose layout has become a parsing
contract. [ADR-0022](./0022-docs-site-publishes-llms-txt-through-starlight-llms-txt.md)
already reads one project's files from another the same way: the landing page
reads the docs' MDX with `?raw`, throws on a missing page, and lists the MDX
among its `build` inputs. Nothing states the rule for the record files.

The records ship to every workspace through `agents-context-sync`
([TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md)), so a
note about the docs site does not belong in a record.

## Decision

**A record page may render a table of its own record file, read at build time.**
A component under `apps/docs/src/components/` may import one
`packages/nx/adr/TD-NNNN-<slug>.md` file by its exact relative path with
`?raw` and render the rows of one markdown table in it. Only the page whose
`record` field names that file (ADR-0026) renders the component, in both
languages. The component reads tables only. Prose from the record, the
examples, and any rule the page explains are still written in the MDX. No page
reads a `docs/adr` record or the source of a package.

**The docs build lists the file as an input, in the diff that adds the import.**
For every record file imported with `?raw` under `apps/docs/src`, the `build`
target in `apps/docs/package.json` lists
`{workspaceRoot}/packages/nx/adr/TD-NNNN-<slug>.md` in `inputs`, one entry per
file and no glob. The docs project declares no `implicitDependencies` on
`@tactical-ddd/nx`. `apps/docs/src/docs.spec.ts` has one test that collects
the `packages/nx/adr/…md?raw` specifiers of `apps/docs/src/**/*.{astro,ts,mdx}`
and checks that the build inputs contain exactly those files.

**The record's table is a contract the component checks, not the record.**
The component finds its rows by a pattern of the table (for the inventory,
`^\| (TD-\d{4}) `) and throws an `Error` naming the component and the record
when it finds none, so a changed layout fails `astro build` instead of
publishing an empty table. A diff that changes the columns or the row shape of
such a table changes the component in the same diff. The record carries no
note about the site.

**Text taken from a record stays in English on the `ru` page.** The
component translates its own headers and labels by `Astro.currentLocale`. The
cells keep the record's wording, so the `ru` page renders the same rows as the
`en` page. This is the one place where ADR-0001's parity holds for the page
file but not for its words. A translated copy of the rows in the `ru` MDX is
not written.

**Record text is escaped before it becomes markup.** A cell is HTML-escaped,
and only the markdown the table uses (inline code) is turned into elements
before `set:html`. The component reads the locale from
`Astro.currentLocale`, not `Astro.locals.starlightRoute`, because the
`llms.txt` routes of ADR-0022 render the page outside a Starlight route.

## Rejected alternatives

- **Copy the table into the MDX of both languages.** The inventory has about a hundred rows that change with every signal and rule (TD-0028). Two hand-kept copies drift from the record, and only review would catch it.
- **A spec that compares the MDX copy with the record instead of rendering the record.** It keeps three copies in step instead of one and still fails only after someone edits the wrong one.
- **`implicitDependencies` on `@tactical-ddd/nx` or a `packages/nx/**` glob in the inputs.\*\* Every change to the generators would then invalidate the docs build. The input would also no longer name the file a page depends on, so the spec could not match imports to inputs.
- **No build input, relying on `default`.** `default` is `{projectRoot}/**/*`, so the cached build would keep the old table after a record edit.
- **A marker or an HTML comment in the record that the component looks for.** The record ships to every workspace (TD-0007), where a site marker means nothing.
- **Translating the rows on the `ru` page.** That would bring back the hand-kept copy this record removes. The signals are quoted in English from the record in every other place too.

## Consequences for code

- A component that renders a record table imports exactly one `packages/nx/adr/TD-NNNN-<slug>.md?raw` by its relative path and is rendered only by the `en` and `ru` pages whose `record` is that file.
- The same diff adds `{workspaceRoot}/packages/nx/adr/TD-NNNN-<slug>.md` to the `inputs` of the `build` target in `apps/docs/package.json`. Removing the import removes the input.
- `apps/docs/src/docs.spec.ts` checks that the set of record files imported with `?raw` under `apps/docs/src` equals the set of `packages/nx/adr` entries in the docs `build` inputs.
- The component throws when the pattern matches no row. A diff that changes the columns or row shape of the table changes the component too.
- The component translates its headers by `Astro.currentLocale` and renders the cells in the record's English on both pages. It escapes HTML before turning inline code into `<code>`.
- Prose, examples and explanations stay in the page's MDX, and no `packages/nx/adr/TD-*.md` file mentions the docs site.

## Signals you are violating it

- A `packages/nx/adr/…md?raw` import under `apps/docs/src` with no matching `{workspaceRoot}/packages/nx/adr/…md` line in the `build` inputs of `apps/docs/package.json`, or such an input with no import left.
- A `packages/nx/**` glob or `"implicitDependencies": ["@tactical-ddd/nx"]` in `apps/docs/package.json`.
- An `import.meta.glob` or a `?raw` import under `apps/docs/src` of `docs/adr/**`, of `packages/*/src/**`, or of a record other than the `record` of the page that renders the component.
- A component that parses a record table and renders nothing, or returns an empty table, when no row matches, instead of `throw new Error(`.
- `set:html` on text from a record file with no escaping of `<`, `>` and `&` first.
- `Astro.locals.starlightRoute` in a component that a record page renders.
- A record table also copied, in English or translated, into `apps/docs/src/content/docs/{,ru/}adr/td-*.mdx`, or a docs-site note added to a `packages/nx/adr/TD-*.md` file.

## Related

- [ADR-0026](./0026-docs-site-publishes-each-td-record-as-its-own-page-grouped-by-theme.md) — the record page and its `record` field; this record says what such a page may read from the file that field names
- [ADR-0001](./0001-astro-starlight-docs-site.md) — the docs site and its bilingual parity; this record makes rendered record text the one exception to translated wording
- [ADR-0022](./0022-docs-site-publishes-llms-txt-through-starlight-llms-txt.md) — the same `?raw` plus build-input pattern for the landing page, and the `llms.txt` routes that render record pages outside a Starlight route
- [ADR-0010](./0010-landing-and-docs-ship-as-one-image-built-outside-github.md) — how the docs build is run and shipped
- [TD-0028](../../packages/nx/adr/TD-0028-a-signal-one-file-decides-is-a-lint-rule.md) — the first record whose table is rendered this way (its appendix, the signal inventory)
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — the records ship to workspaces through `agents-context-sync`, which is why they carry no note about the site
