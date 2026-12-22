# ADR-0026 — The docs site publishes each TD record as its own page in both languages, named after the record file and grouped by theme in the sidebar

- **Status:** proposed
- **Date:** 2026-12-23
- **Scope:** the page of a `TD-NNNN` record on the docs site. This covers the record pages `apps/docs/src/content/docs/adr/td-*.mdx` and their `ru/adr/` counterparts, the `record` frontmatter field in `apps/docs/src/content.config.ts`, the title table `apps/docs/src/components/record-titles.ts`, the `PageTitle` override and `apps/docs/src/route-data.ts`, the record-page components `RecordMeta.astro`, `Signal.astro`, `CheckTag.astro`, `RecordCard.astro`, `CheckLegend.astro` and `record-checks.ts`, the record-tag rule of `apps/docs/src/styles/starlight.css`, the "Architecture Decisions" group of the `sidebar` in `apps/docs/astro.config.mjs`, and `apps/docs/src/adr-pages.spec.ts`, which keeps them in step with `packages/nx/adr`. What the docs site is, its bilingual parity and the catalog page `adr/index.mdx` are [ADR-0001](./0001-astro-starlight-docs-site.md); the `llms.txt` files built from its pages are [ADR-0022](./0022-docs-site-publishes-llms-txt-through-starlight-llms-txt.md); the table a page renders from its record file is [ADR-0028](./0028-a-record-page-may-render-a-table-of-its-record-file-listed-as-a-docs-build-input.md). A repository record: nothing in it reaches a scaffolded workspace

## Context

[ADR-0001](./0001-astro-starlight-docs-site.md) gives the records one place on
the site: the catalog `adr/index.mdx` (and its `ru/` copy), which cites every
`TD-NNNN` of `packages/nx/adr`, and one sidebar entry pointing at it,
"ADR Reference (TD-0001..TD-0027)". A reader who wants one record reads a
section of a single long page; a search hit lands on that page, not on the
record.

The first two record pages, TD-0002 and TD-0010, set four things no record
states: the page's file name (first `td-0002.mdx`, then renamed to
`td-0002-facade-is-the-only-public-surface.mdx`, the record's file name); a
`record` frontmatter field, validated in `content.config.ts`, that a
`PageTitle` override turns into a tag with the record's id linking to the file
on GitHub; a sidebar that is no longer one entry but an "Overview" plus
hand-written theme groups; and a page title that differs from the record's
title. The architecture review of that change
(`tmp/td-milestone/A4.1/t4/04-arch-review-round-1.md`) reported it as a
`DECISION`: the URL scheme of record pages and a theme list kept by hand,
which must change with every new page while no spec checks it. Round 0 of the
same review had already found a sidebar pointing at pages that did not exist.

The pages of all 29 records followed, and writing them settled what the first
draft of this record left open or decided otherwise:

- **The title.** A record's H1 is a full sentence, up to thirty words
  (TD-0026). It does not fit a sidebar entry, a link card or a browser tab, so
  a page has a short title of its own.
- **The id.** A sidebar badge stands after the label, at the right edge. The
  id reads as the name of the record, so it stands before the title
  everywhere: in the sidebar, in the page heading, in a link card and in the
  TD-0028 inventory table.
- **The shape of a page.** Twenty-nine pages written by hand drift apart
  unless the sections, their order and the form of a violation signal are
  fixed.
- **Completeness.** Once every record has a page, a record without one is a
  hole in the catalog and in the links between pages.

The records themselves are shipped to every workspace by `agents-context-sync`
([TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md)), and
`packages/nx/adr/README.md` is their index; a theme of the site's navigation
and a short title for the site are not something a workspace needs, so they
belong in neither.

## Decision

**Every TD record has one page per language, named after its file.** The
page of `packages/nx/adr/TD-NNNN-<slug>.md` is
`apps/docs/src/content/docs/adr/td-nnnn-<slug>.mdx` and
`apps/docs/src/content/docs/ru/adr/td-nnnn-<slug>.mdx`: the record's file name
in lower case without `.md`. Its URL is `/adr/td-nnnn-<slug>/` and
`/ru/adr/td-nnnn-<slug>/`. The diff that adds a record adds its two pages.
Only `TD-NNNN` records are published; the repository records of `docs/adr`
never get a page.

**The record is the reference; the page explains it.** A page repeats the
record with more examples and may say more than the record does, but it never
contradicts it, and no page edit changes a file of `packages/nx/adr`. When a
record changes, its page changes in both languages in the same diff. Where a
record disagrees with itself, with another record or with the code, the page
follows the record and the disagreement is reported to whoever owns the
record.

**The page names its record in the `record` field and has a short title.**
The frontmatter has `record: TD-NNNN-<slug>.md` (the schema in
`content.config.ts` accepts `^TD-\d{4}-[a-z0-9-]+\.md$`). `title` and
`sidebar.label` are the short title of the record, in English on the root page
and in Russian on the `ru/` page. `apps/docs/src/components/record-titles.ts`
holds both titles of every record in `recordTitle`, and the page's `title`
equals its entry; a title that holds `: ` is quoted in the frontmatter. The id
is never part of `title`.

**The id is a tag before the title, from one CSS rule.** The frontmatter has
`sidebar.attrs.data-record: TD-NNNN`, which Starlight puts on the sidebar
link; `a[data-record]::before` in `starlight.css` draws the tag, and the class
`.record-tag` gives the same look to the tag in a `RecordCard` and in the
inventory table. `PageTitle.astro` renders the id after the heading as a tag
linking to the file under
`https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/`, and
`route-data.ts` puts the id into the document `<title>`. No page sets
`sidebar.badge`.

**A page has fixed sections in a fixed order.** `RecordMeta` (status, what the
record applies to, who catches a violation), an "In short" aside, then "The
problem", "The decision", "In code", "Signals of a violation", "Alternative
approaches" and "Related records". A section the record has beyond these
stands between "In code" and the signals; an appendix stands last (the TD-0028
inventory, ADR-0028). Related records are `RecordCard`s that link by the full
page name.

**Every signal of the record is one `Signal` card.** A card carries the tag of
each check that catches the signal: `compiler`, `lint`, `check` or `review`,
shown as TypeScript, ESLint, Workspace and Code Review (`record-checks.ts`,
`CheckTag.astro`). Cards are sorted in that order. A card holds two
paragraphs, the signal and what to do, and no code. Under them it lists what
reports the signal: for a lint rule its id and the message it prints, for a
rule of the workspace check its id. On a page, what the workspace check
reports is a "Workspace rule". The classes and ids are those of the TD-0028
signal inventory; `RecordMeta`'s `enforced` is the set of tags the cards
carry. A message of a `@tactical-ddd/*` rule is built from the `record`,
`reason` and `destination` in the rule's source; while the rule does not exist
yet, the message is worded in the TD-0028 shape and replaced when the rule is
written.

**The catalog cites and links every record.** `adr/index.mdx` and its `ru/`
copy list the records by the same themes as the sidebar, each row linking
`[TD-NNNN](./td-nnnn-<slug>/)` (ADR-0001).

**The sidebar lists the pages by theme, by hand, in `astro.config.mjs`.** The
"Architecture Decisions" group holds the `Overview` entry (`slug: 'adr'`) and
then one group per theme: `{ label, translations: { ru }, collapsed: true,
items: ['adr/td-nnnn-<slug>', …] }`. An item is the bare slug string, so its
label and tag come from the page. A record belongs to exactly one theme, and
items are in record-id order inside a group. The groups are in reading order,
from the layout of a workspace to its tooling: Boundaries and layout, The
facade, Inside core, Events, Ports and platforms, HTTP, Container and
composition, Generators and checks. The theme list exists only there and in
the catalog: neither a record nor `packages/nx/adr/README.md` carries a theme.

**A spec keeps the pages in step with the records.**
`apps/docs/src/adr-pages.spec.ts` reads `packages/nx/adr` and checks, for both
languages:

- there is one page per record, named after the record's file, and no other
  page;
- the page has `record`, `data-record` and the title of `recordTitle`, and no
  `title` starting with `TD-`;
- the catalog links every page, and the sidebar lists every page exactly once
  and no page that does not exist;
- the page has one `Signal` card per bullet of the record's "Signals you are
  violating it", with the same tags in both languages, sorted by check;
- the English page names every rule id the TD-0028 inventory assigns to the
  record, claims `lint` or `check` exactly where the inventory does, and its
  `enforced` equals the tags of its cards;
- a link from one record page to another names an existing page.

Parity of the `ru/` copy stays the ADR-0001 test.

**The pages enter the `llms.txt` files as any English page does.** They are
part of the English docs `starlight-llms-txt` reads (ADR-0022), with no entry
in `demote`. The landing page's `SECTIONS` keep `adr/index` and do not list
record pages. A component a page uses reads the language from
`Astro.currentLocale`, because the `llms.txt` routes render a page outside a
Starlight route.

## Rejected alternatives

- **Page named by the id only (`td-0002.mdx`).** It was the first form. The URL says nothing about the decision, and the page name could not be checked against the record file, so a page could point at the wrong record without a failing test.
- **The record's H1 as the page title.** It was the first draft of this record. The H1 of a record is the decision in one sentence, up to thirty words; in the sidebar it wraps over several lines and in a link card it pushes the description out. A short title next to the id names the record, and the page's "In short" aside states the decision.
- **`sidebar.badge` for the id.** Starlight draws a badge after the label, so the ids of a group do not line up and the id does not read as the name. A badge also cannot be reused in a heading, a card or a table.
- **Short titles only in the frontmatter.** The inventory table of TD-0028 names every record, and a table or a card must not read 58 files to find a title. One table gives the title to the components and to the spec.
- **Groups ordered by their lowest record id.** The order then follows the history of the records: "Generators and checks" (TD-0007) would stand before "Events". A reader goes from the layout of a workspace to its tooling.
- **`autogenerate: { directory: 'adr' }` for the sidebar.** It lists the pages flat in file-name order: 29 entries with no grouping, and the catalog `index.mdx` falls in among them.
- **One sub-directory per theme (`adr/facade/td-0002-….mdx`) and an autogenerated sidebar.** The theme would enter the URL, so moving a record to another theme would break its links, including those in `llms.txt`.
- **A `theme` or a short title in the record, or a column in `packages/nx/adr/README.md`.** Both ship to every workspace through `agents-context-sync`, which needs no site navigation.
- **Pages for some records, the catalog for the rest.** It was the first draft, written while two pages existed. Links between pages and the inventory table then need a fallback for every record, and nothing says when a page is due.
- **Free-form pages.** Each writer orders the sections differently and describes a signal in prose, so a reader cannot find "what catches this" in the same place on two pages, and no spec can compare the signals with the record.
- **The record's own class words on the cards (`lint`, `check`, `review`, "finding").** They are the vocabulary of TD-0028. A reader of the site knows the tools: TypeScript, ESLint, the workspace check, code review.
- **No spec, the docs build as the only check.** The build fails on a sidebar slug with no page, but not on a page missing from the sidebar, a page named after another record, a signal the page left out or a rule id that drifted from the inventory.

## Consequences for code

- A record page is `apps/docs/src/content/docs/adr/<record file name in lower case without .md>.mdx`, with the same name under `ru/adr/`, both in the same diff.
- The diff that adds a `packages/nx/adr/TD-NNNN-*.md` record adds its two pages, its entry in `recordTitle`, its row in both catalogs and its slug in one theme group of the sidebar.
- The frontmatter of a page has `record` (the record's file name), `title` and `sidebar.label` equal to the page's language entry of `recordTitle`, and `sidebar.attrs.data-record` equal to the id. It has no `sidebar.badge`.
- A page has the fixed sections in the fixed order, one `Signal` card per signal bullet of the record, sorted `compiler`, `lint`, `check`, `review`, with the same opening tags in both languages.
- A card names the rule ids of the record's TD-0028 inventory rows; a lint rule carries its message as `{ id, message }`.
- The diff that changes a record's decision or signals changes its page in both languages; a page edit never touches `packages/nx/adr`.
- The diff that adds, renames or removes a record page adds, renames or removes its slug in exactly one theme group of the "Architecture Decisions" sidebar group in `apps/docs/astro.config.mjs`; a new theme group has `translations.ru`.
- `apps/docs/src/adr-pages.spec.ts` holds the checks listed in the decision; `record-titles.ts` is in the `include` of `apps/docs/tsconfig.json`, because the spec imports it.
- `adr/index.mdx` and `ru/adr/index.mdx` cite and link every record (ADR-0001).
- No page under `apps/docs/src/content/docs/{,ru/}adr/` publishes a `docs/adr/NNNN` record.

## Signals you are violating it

- An `adr/td-*.mdx` file whose name is not the lower-cased `record` value without `.md`, or one with no `record:` line.
- A `packages/nx/adr/TD-NNNN-*.md` file with no page of its name under `adr/` or under `ru/adr/`.
- A `title:` on a record page that starts with `TD-`, or that differs from the page's language entry of `recordTitle`.
- `badge:` under `sidebar:` in a record page, or a page with no `data-record:` line.
- An added or renamed `apps/docs/src/content/docs/adr/td-*.mdx` with no `'adr/td-…'` line added to `apps/docs/astro.config.mjs` in the same diff, or the same slug in two theme groups.
- An `'adr/td-…'` item in the sidebar with no page of that name.
- A record page whose number of `<Signal` cards differs from the number of bullets under the record's "Signals you are violating it", or whose cards differ between the two languages.
- A `<Signal by="lint"` or `by="check"` card for a signal the TD-0028 inventory classes `review`, or a rule id of the inventory the page does not name.
- A code block inside a `<Signal>`, or the word "finding" on a record page.
- A diff that edits a `packages/nx/adr/TD-*.md` file to make it agree with its page.
- `autogenerate: { directory: 'adr' }` back in the sidebar, or a record page under a theme sub-directory of `adr/`.
- A `theme` or short-title field in a `packages/nx/adr/TD-*.md` file, or such a column in `packages/nx/adr/README.md`.
- A page under `adr/` whose `record` or content is an `ADR-NNNN` record of `docs/adr`.

## Related

- [ADR-0001](./0001-astro-starlight-docs-site.md) — the docs site, its bilingual parity and the catalog that cites every record; this record adds a page per record beside it
- [ADR-0022](./0022-docs-site-publishes-llms-txt-through-starlight-llms-txt.md) — the record pages enter `llms-full.txt` and `llms-small.txt`; the landing `llms.txt` keeps linking the catalog
- [ADR-0028](./0028-a-record-page-may-render-a-table-of-its-record-file-listed-as-a-docs-build-input.md) — the table a record page renders from its record file; it reads the titles of `record-titles.ts`
- [ADR-0010](./0010-landing-and-docs-ship-as-one-image-built-outside-github.md) — how the site is built and served
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — the records ship to workspaces through `agents-context-sync`, which is why the theme list and the short titles stay in the site
- [TD-0028](../../packages/nx/adr/TD-0028-a-signal-one-file-decides-is-a-lint-rule.md) — the signal inventory the cards are checked against, and the shape of a lint message
- [TD-0002](../../packages/nx/adr/TD-0002-facade-is-the-only-public-surface.md), [TD-0010](../../packages/nx/adr/TD-0010-commands-return-no-data.md) — the first records published this way
