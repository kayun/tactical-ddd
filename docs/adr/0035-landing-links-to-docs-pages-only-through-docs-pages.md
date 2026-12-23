# ADR-0035 — The landing page links to documentation pages only through `DOCS_PAGES`, and a spec checks every entry in both languages

- **Status:** accepted
- **Date:** 2026-12-23
- **Scope:** the links from the landing page's HTML pages (`/` and `/ru/`) to the documentation site. This covers `DOCS_PAGES`, `DocsSlug` and `docsHref` in `apps/landing/src/urls.ts`, `docsUrl` and the `nav` and `faq` slugs in `apps/landing/src/i18n.ts`, every `apps/landing/src/components/*.astro` that links a docs page, the `DOCS_PAGES` cases of `apps/landing/src/urls.spec.ts`, and the docs-content input of the landing `test` target in `apps/landing/package.json`. The landing `llms.txt` and its `SECTIONS` list stay under [ADR-0022](./0022-docs-site-publishes-llms-txt-through-starlight-llms-txt.md). This is a repository record. Nothing in it reaches a scaffolded workspace.

## Context

The landing page and the docs live on two hosts, and the landing page reaches
the docs only through `DOCS_SITE`
([ADR-0010](./0010-landing-and-docs-ship-as-one-image-built-outside-github.md)).
Every docs page exists in English and in Russian
([ADR-0001](./0001-astro-starlight-docs-site.md)). Before task A9-t1 the docs
slugs of the landing page were string literals spread over `i18n.ts` (the
`nav` and `faq` links) and four components (`About`, `Compare`, `Hero`,
`LayerStack`). Nothing checked them. A docs page that was renamed or removed
left a landing link that returned the 404 page in one or both languages, and
nobody noticed until a visitor did.

A9-t1 collected those slugs into one `as const` map, `DOCS_PAGES`, in
`urls.ts`. `urls.spec.ts` now checks that each entry has an English and a
Russian `.mdx`, and the landing `test` target lists the docs MDX files among
its inputs so the spec reruns when a docs page changes.

The landing already had a docs slug list: `SECTIONS` in
`apps/landing/src/data/llms.ts`. ADR-0022 makes it the page list of the
landing `/llms.txt`. It is checked at build time (`frontmatter()` throws
`llms.txt: no docs page <slug>.mdx`) and reads only the English pages. The
architecture review of A9-t1 found two registries with no record of which
one a new link uses. This record settles that.

## Decision

**Every link from a landing HTML page to a docs page takes its slug from `DOCS_PAGES` in `apps/landing/src/urls.ts`.**
`DOCS_PAGES` is an `as const` object from a camelCase key to a slug
(`gettingStarted: 'getting-started/'`). `DocsSlug` is the union of its
values. `docsUrl(lang, slug: DocsSlug | '')` in `i18n.ts` is the only way a
component builds a docs href. It calls `docsHref(DOCS_SITE, lang, slug)`.
The `nav` and `faq` link types in `i18n.ts` type their `slug` as `DocsSlug`,
so a literal that is not in the map does not compile. Components import
`DOCS_PAGES` and `docsUrl` through the `i18n.ts` re-export. A page the
landing does not link yet gets a new key in the same diff as its first link.

**A slug in `DOCS_PAGES` is relative, has a trailing slash and no `index`, and appears once.**
It is the path of the page in the URL: `adr/`, not `adr/index`. The empty
slug (the docs home) is the `''` default of `docsUrl` and is not a map
entry. `urls.spec.ts` checks the shape with
`/^[a-z0-9-]+(\/[a-z0-9-]+)*\/$/` and that no two keys hold the same slug.

**`urls.spec.ts` checks every entry in both languages.**
For each entry and each of `en` and `ru`, the spec checks that
`apps/docs/src/content/docs/[ru/]<slug>.mdx` or
`apps/docs/src/content/docs/[ru/]<slug>/index.mdx` exists. A renamed or
removed docs page therefore fails `nx test @tactical-ddd/landing`, in the
language it is missing from.

**The docs MDX files are a required input of the landing `test` target.**
`apps/landing/package.json` lists
`{workspaceRoot}/apps/docs/src/content/docs/**/*.mdx` in the `test` inputs.
Without the input a docs-only diff hits the cached landing `test`, and the
spec never runs on the change it exists to catch. This is the `test`
counterpart of the `build` input that ADR-0022 requires. A spec in
`urls.spec.ts` asserts that the input is there.

**`SECTIONS` stays the page list of `/llms.txt` and does not use `DOCS_PAGES`.**
The two lists answer different questions. `DOCS_PAGES` holds the pages the
landing's HTML links, in both languages, as URL slugs. `SECTIONS` holds the
pages `/llms.txt` lists, in English only, as file slugs (`adr/index`) whose
frontmatter supplies the title and description. A page can be in one list
and not the other. A new link in a component or in `i18n.ts` goes into
`DOCS_PAGES`. A new `/llms.txt` entry goes into `SECTIONS`. A diff that
renames or removes a docs page updates both lists wherever the slug appears.

## Rejected alternatives

- **One registry for both, `SECTIONS` built from `DOCS_PAGES` or the reverse.** Rejected: `llms.txt` lists pages the landing HTML does not link, needs file slugs to find the frontmatter, and groups pages into titled sections. A shared map would need all of that per entry for the HTML links too, or a second form of every slug.
- **Check `DOCS_PAGES` at build time, the way `frontmatter()` checks `SECTIONS`.** Rejected: the HTML pages do not read the docs content, so a build-time check needs an `import.meta.glob` over the docs in both languages for this alone. A spec reads the files with `node:fs` and reports every missing page by key and language in one run.
- **Keep the slug literals in the components and check the rendered HTML for broken links.** Rejected: a link check needs both sites built and served. The spec runs in the landing `test` target with no build, and the `DocsSlug` type stops a stray literal before any test runs.
- **Check only the English page.** Rejected: ADR-0001 requires parity, and the Russian landing links the Russian page. A missing `ru/` page breaks `/ru/` alone, so only a check in both languages catches it.
- **Leave the docs MDX out of the `test` inputs and rely on CI running everything.** Rejected: `nx affected` and the cache skip the landing `test` on a docs-only diff, which is exactly the diff that breaks a link.

## Consequences for code

- A docs href in `apps/landing/src/components/*.astro` or `apps/landing/src/pages/**` is `docsUrl(lang, DOCS_PAGES.<key>)`, `docsUrl(lang, item.slug)` for a `DocsSlug`-typed item, or `docsUrl(lang)` for the docs home.
- A `slug` field in `STRINGS` of `apps/landing/src/i18n.ts` is `DOCS_PAGES.<key>`, never a string literal, and its type is `DocsSlug`.
- `docsUrl` accepts `DocsSlug | ''`, not `string`.
- A docs page linked for the first time from the landing HTML gets a key in `DOCS_PAGES` in the same diff. A key no landing page uses any more is removed in the diff that drops the last link.
- Renaming or removing a docs page whose slug is in `DOCS_PAGES` updates `DOCS_PAGES` in the same diff, in addition to `SECTIONS` (ADR-0022) and the `ru/` page (ADR-0001).
- `urls.spec.ts` keeps the both-languages existence check, the slug-shape check, the uniqueness check and the check of the `test` input.
- `apps/landing/package.json` keeps `{workspaceRoot}/apps/docs/src/content/docs/**/*.mdx` in the `test` inputs as well as in the `build` inputs.
- `apps/landing/src/data/llms.ts` keeps its own `SECTIONS` and does not import `DOCS_PAGES`. A component does not import `SECTIONS`.

## Signals you are violating it

- `docsUrl(lang, '` or `docsHref(DOCS_SITE, lang, '` followed by a slug literal in `apps/landing/src/components/*.astro` or `apps/landing/src/pages/**`.
- `slug: '` followed by a path in `apps/landing/src/i18n.ts`, or `slug: string` in a `STRINGS` type there.
- `slug: DocsSlug | '' = ''` in `docsUrl` widened to `slug = ''` or `slug: string`.
- An `href=` naming `DOCS_SITE` directly, or a docs hostname, in a landing component.
- A `DOCS_PAGES` value with a leading `/`, no trailing slash, `index`, or `https://`. Or an `it.skip`/`it.only`/removed `it.each(cases)` in the `DOCS_PAGES` block of `urls.spec.ts`.
- `{workspaceRoot}/apps/docs/src/content/docs/**/*.mdx` removed from the `test` inputs of `apps/landing/package.json`.
- An `apps/docs/src/content/docs/<path>.mdx` or its `ru/` copy renamed or deleted while `'<path>/'` stays in `DOCS_PAGES`. `urls.spec.ts` then fails with `has a <lang> page for <key>`.
- `import { DOCS_PAGES` in `apps/landing/src/data/llms.ts`, or `SECTIONS` imported by a component.

## Related

- [ADR-0022](./0022-docs-site-publishes-llms-txt-through-starlight-llms-txt.md): `SECTIONS` and the landing `/llms.txt`, the other docs slug list, and the `build` input this record's `test` input mirrors
- [ADR-0001](./0001-astro-starlight-docs-site.md): bilingual parity of the docs pages, which the spec checks for every linked page
- [ADR-0010](./0010-landing-and-docs-ship-as-one-image-built-outside-github.md): the two hosts and `DOCS_SITE`, which `docsHref` turns into a URL
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md): site code stays out of the published packages
