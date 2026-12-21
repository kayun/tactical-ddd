# ADR-0001 — The documentation site is an Astro Starlight application in apps/docs

- **Status:** accepted
- **Date:** 2026-11-05
- **Scope:** `apps/docs/**`, `nx.json` (`release.projects`), root `package.json` (`devDependencies`); how the site is deployed is [ADR-0010](./0010-landing-and-docs-ship-as-one-image-built-outside-github.md)

## Context

Without a site, users and AI agents reading about `@tactical-ddd` have only the package `README.md` files and the raw markdown records in `packages/nx/adr/`. Explaining the vertical bounded-domain model against alternatives such as Feature-Sliced Design (FSD), navigating the full catalog of architecture decision records (`TD-NNNN`), and reading the documentation in both English and Russian need a searchable, structured static documentation site.

Because this repository is an Nx monorepo configured to publish npm packages ([TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md), `CLAUDE.md` §1), adding a documentation application introduces site-build tooling (`astro`, `@astrojs/starlight`, `sharp`) and a workspace package (`apps/docs`) that must never be published to npm or leak into the dependency graphs of the published runtime packages (`@tactical-ddd/core`, `@tactical-ddd/react`, `@tactical-ddd/vue`) or the dev-time plugin (`@tactical-ddd/nx`).

## Decision

**`packages/` holds only the published npm packages; an application of this repository lives in `apps/`, and a private library it shares in `libs/`.** The documentation site, the landing page and the generator e2e suite are applications (`apps/docs`, `apps/landing`, `apps/nx-e2e`); the theme both sites share is `libs/site-theme`. A private project under `packages/` reads as one more package to publish.

**The public documentation site lives in `apps/docs` (`@tactical-ddd/docs`) as a private Astro Starlight application.** `apps/docs/package.json` sets `"private": true` and `projectType: "application"`, and `nx.json` excludes `!@tactical-ddd/docs` from `release.projects` alongside `!@tactical-ddd/nx-e2e`.

**Site-build dependencies stay out of published packages.** `astro`, `@astrojs/starlight`, and `sharp` are declared in the root `package.json` `devDependencies` (with `astro` and `@astrojs/starlight` mirrored at the exact root version in `apps/docs/package.json` `devDependencies` so `astro build` resolves `astro:` virtual modules inside the npm workspace). None of `@tactical-ddd/nx`, `@tactical-ddd/core`, `@tactical-ddd/react`, or `@tactical-ddd/vue` may depend on them.

**Every documentation page is maintained in 1:1 bilingual parity between English (`root`, `/`) and Russian (`/ru/`).** `apps/docs/astro.config.mjs` configures Starlight with `defaultLocale: 'root'` (`lang: 'en'`) and `ru` (`lang: 'ru'`). Every MDX file under `apps/docs/src/content/docs/` outside `ru/` has a counterpart at the identical relative path under `apps/docs/src/content/docs/ru/`, and the ADR reference pages in both locales cite every `TD-NNNN` record in `packages/nx/adr/`. A Vitest suite (`apps/docs/src/docs.spec.ts`) enforces package privacy, release exclusion, runtime dependency isolation, locale parity, and ADR coverage on `nx test @tactical-ddd/docs`.

**The site is deployed as [ADR-0010](./0010-landing-and-docs-ship-as-one-image-built-outside-github.md) decides**: in one image with the landing page, on its own host, with no `base` path.

## Rejected alternatives

- **Keep documentation in repository `README.md` files or GitHub Wiki only.** Rejected because a wiki lives outside pull-request review and automated tests, while single-file READMEs have no full-text search, no locale switcher, and no Rich MDX components (`<FileTree>`) for comparing workspace trees.
- **Docusaurus or VitePress.** Rejected because Starlight ships built-in file-based i18n routing, `<FileTree>` and `<Steps>` components without custom plugins, and zero client-side framework runtime by default.
- **A separate repository for the documentation site.** Rejected because code examples and the `TD-NNNN` catalog would drift from `packages/nx/adr/` and the package sources; hosting `apps/docs` in the same monorepo lets `apps/docs/src/docs.spec.ts` fail the gate whenever a new `TD-NNNN` record is missing from the docs.

## Consequences for code

- `apps/docs/package.json` must keep `"private": true`, and `nx.json` `release.projects` must include `"!@tactical-ddd/docs"`.
- `astro` and `@astrojs/starlight` in `apps/docs/package.json` `devDependencies` must match the exact version strings in the root `package.json` `devDependencies`.
- `packages/core`, `packages/react`, `packages/vue`, and `packages/nx` must never list `astro`, `@astrojs/starlight`, or `sharp` in `dependencies` or `peerDependencies`.
- Adding, renaming, or removing a page under `apps/docs/src/content/docs/<path>.mdx` requires the matching change under `apps/docs/src/content/docs/ru/<path>.mdx` in the same diff.
- Adding a new `TD-NNNN` record under `packages/nx/adr/` requires citing it in both `apps/docs/src/content/docs/adr/index.mdx` and `apps/docs/src/content/docs/ru/adr/index.mdx`.
- Deployment follows [ADR-0010](./0010-landing-and-docs-ship-as-one-image-built-outside-github.md).

## Signals you are violating it

- `"private": true` is missing from `apps/docs/package.json`, or `"!@tactical-ddd/docs"` is absent from `nx.json` `release.projects`.
- A private project (`"private": true`) under `packages/`, or a published package under `apps/` or `libs/`.
- `astro`, `@astrojs/starlight`, or `sharp` appears in `packages/{core,react,vue,nx}/package.json` or is imported outside `apps/docs`.
- Version mismatch between `apps/docs/package.json` and root `package.json` for `astro` or `@astrojs/starlight`.
- An `.md` or `.mdx` file under `apps/docs/src/content/docs/` (excluding `ru/`) has no counterpart at `apps/docs/src/content/docs/ru/<same-path>`, or vice versa.
- A `TD-NNNN` file exists in `packages/nx/adr/` whose ID does not appear in both `apps/docs/src/content/docs/adr/index.mdx` and `apps/docs/src/content/docs/ru/adr/index.mdx`.
- `.github/workflows/docs.yml` or a GitHub Pages deployment reappears (ADR-0010).

## Related

- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — dev-time and site-build tooling never leaks into published runtime packages
- [ADR-0010](./0010-landing-and-docs-ship-as-one-image-built-outside-github.md) — how the site is built and deployed
