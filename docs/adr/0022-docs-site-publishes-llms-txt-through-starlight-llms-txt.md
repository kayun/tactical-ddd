# ADR-0022 — The docs site publishes llms.txt, llms-full.txt and llms-small.txt through starlight-llms-txt, and the landing page's llms.txt links to them

- **Status:** accepted
- **Date:** 2026-12-22
- **Scope:** the `llms.txt` files of both sites. This covers the `starlight-llms-txt` plugin entry in `apps/docs/astro.config.mjs`, its version in the root `package.json` and `apps/docs/package.json`, `apps/landing/src/data/llms.ts`, `apps/landing/src/pages/llms.txt.ts`, and the docs-content input of the landing build in `apps/landing/package.json`. What the docs site is is [ADR-0001](./0001-astro-starlight-docs-site.md), and how both sites are built and served is [ADR-0010](./0010-landing-and-docs-ship-as-one-image-built-outside-github.md). This is a repository record. Nothing in it reaches a scaffolded workspace.

## Context

Language models and coding agents that read about `@tactical-ddd` either fetch
the HTML pages of the docs or guess from their training data. The
[llms.txt convention](https://llmstxt.org) gives them a plain-Markdown entry
point at a site's root: a title, a summary and a list of links. Some sites
also publish `llms-full.txt` (every page in one file) and a shorter
`llms-small.txt`.

Commit 99586f7 added these files to both hosts. That made
`starlight-llms-txt` a new external dev dependency and gave the image four new
public URLs. Neither [ADR-0001](./0001-astro-starlight-docs-site.md) nor
[ADR-0010](./0010-landing-and-docs-ship-as-one-image-built-outside-github.md)
names them. ADR-0001 lists the site-build dependencies (`astro`,
`@astrojs/starlight`, `sharp`) and keeps them out of the published packages
([TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md)).
ADR-0010 says that each site knows the other's URL only through `DOCS_SITE` and
`LANDING_SITE`, and that the landing page is not a Starlight application.

## Decision

**The docs site generates `/llms.txt`, `/llms-full.txt` and `/llms-small.txt` with the `starlight-llms-txt` Starlight plugin.**
The plugin is listed in `plugins` of the `starlight()` integration in
`apps/docs/astro.config.mjs`. Its options are `projectName`, `description`,
`demote` and `optionalLinks`. It builds the files from the English (`root`)
pages at build time, so they follow the MDX content with no second copy. The
Russian pages are not included. They hold the same content (ADR-0001 parity),
and two languages would double the full text.

**`starlight-llms-txt` is a site-build dev dependency, pinned exactly.**
`0.12.0` goes in the root `package.json` `devDependencies` and in
`apps/docs/package.json` `devDependencies`, with the same version string in
both. This is the same arrangement ADR-0001 sets for `astro` and
`@astrojs/starlight`. No package under `packages/` lists it.

**The landing page serves its own `/llms.txt`. The file is written in `apps/landing`, and it links to the docs files.**
`src/pages/llms.txt.ts` is an Astro endpoint that returns `llmsTxt()` from
`src/data/llms.ts` as `text/plain; charset=utf-8`. The file holds the project
summary, the current release (`NX_VERSION`), the install line and the key rules,
which are not in the docs' file. After them come link sections built from a
fixed slug list (`SECTIONS`), a "Full text" section that links
`llms-full.txt` and `llms-small.txt` on the docs host, and the repository and
npm links. Every docs URL is built with `docsHref(DOCS_SITE, 'en', …)`, so the
file names no host (ADR-0010).

**Page titles and descriptions on the landing page come from the English docs' frontmatter at build time, and a missing page fails the build.**
`llms.ts` reads `apps/docs/src/content/docs/**/*.mdx` through
`import.meta.glob(…, { query: '?raw' })`. `frontmatter()` throws
`llms.txt: no docs page <slug>.mdx` when a listed page is missing and
`llms.txt: <slug>.mdx has no <field>` when its frontmatter has no title or
description. The landing build therefore lists
`{workspaceRoot}/apps/docs/src/content/docs/**/*.mdx` among its inputs, so a
docs edit invalidates the cached landing build.

**Both files rank pages the same way.** The pages the plugin demotes
(`demote`) are the pages that the landing file puts under `## Optional`, the
section that the llms.txt convention marks as safe to skip.

## Rejected alternatives

- **Write all three docs files as hand-written Astro endpoints in `apps/docs`.** Rejected: rendering every MDX page to Markdown duplicates what the plugin does, and the copy would drift from Starlight's content collection.
- **Only a docs `llms.txt`, nothing on the landing host.** Rejected: the landing host is the project's address, and the place where a model or a person starts. Without a file there, a fetch of `/llms.txt` on it gets the 404 page.
- **Redirect the landing `/llms.txt` to the docs file.** Rejected: the redirect goes to another host, which some fetchers do not follow, and the docs file has no version, install line or key rules.
- **Generate the landing file with the same plugin.** Rejected: the landing page is not a Starlight application (ADR-0010), and the plugin reads only Starlight's docs collection.
- **Include the Russian pages.** Rejected: they double the full text and add nothing a model needs, because the English and Russian pages hold the same content.
- **A version range (`^0.12.0`).** Rejected: the site's other build dependencies are pinned (ADR-0001), and a minor version of the plugin can change the output format.

## Consequences for code

- `starlight-llms-txt` appears only in the root `package.json` and `apps/docs/package.json` `devDependencies`, at the same exact version. It never appears in `packages/*/package.json` and is imported only by `apps/docs/astro.config.mjs`.
- The docs files come from the plugin. `apps/docs` has no `src/pages/llms*.txt.ts` and no `public/llms*.txt`.
- The landing `/llms.txt` is produced by `llmsTxt()` in `apps/landing/src/data/llms.ts`, served by `src/pages/llms.txt.ts`, and has no static copy in `apps/landing/public/`.
- Every docs link in `llms.ts` goes through `docsHref(DOCS_SITE, 'en', …)`. No hostname is written in that file. The repository and npm URLs come from `src/data/project.ts`.
- Renaming or removing an English docs page listed in `SECTIONS` updates `SECTIONS` in the same diff. A new page in the docs sidebar is added to a `SECTIONS` entry in the same diff.
- `apps/landing/package.json` keeps `{workspaceRoot}/apps/docs/src/content/docs/**/*.mdx` in the `build` inputs.
- A page in the plugin's `demote` list is in the landing file's `Optional` section, and a page in `Optional` is in `demote`.
- The key facts in `llmsTxt()` state only what a TD record or a package `README.md` states, and they change in the same diff as the record or README they restate.
- The two `description` texts, in `astro.config.mjs` and in `llmsTxt()`, describe the project the same way, and a change to one changes the other in the same diff.

## Signals you are violating it

- `"starlight-llms-txt"` in `packages/*/package.json`, a `^` or `~` range on it, or a different version in `apps/docs/package.json` than in the root `package.json`.
- `apps/docs/src/pages/llms`, `apps/docs/public/llms` or `apps/landing/public/llms.txt` appears in a diff.
- `https://` followed by `doc.`, a domain name or `tactical-ddd.example` in `apps/landing/src/data/llms.ts`, or a docs link that does not use `docsHref(`.
- An `apps/docs/src/content/docs/<path>.mdx` file is renamed or deleted while its slug stays in `SECTIONS`. The landing build then fails with `llms.txt: no docs page`.
- `apps/docs/src/content/docs/**/*.mdx` is removed from the `build` inputs of `apps/landing/package.json`.
- `demote` in `astro.config.mjs` and the `Optional` slugs in `llms.ts` name different pages.
- A `location` in `deploy/site/**` that denies, rewrites or redirects `/llms*.txt`.

## Related

- [ADR-0001](./0001-astro-starlight-docs-site.md): the docs site and its pinned build dependencies, which this record extends with one plugin
- [ADR-0010](./0010-landing-and-docs-ship-as-one-image-built-outside-github.md): the two hosts, `DOCS_SITE`, and a landing page without Starlight
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md): site-build tooling stays out of the published packages
