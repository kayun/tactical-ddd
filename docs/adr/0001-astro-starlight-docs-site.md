# ADR-0001 — The documentation site is an Astro Starlight application in packages/docs deployed to GitHub Pages

- **Status:** proposed; amended 2026-12-21 by [ADR-0010](./0010-landing-and-docs-ship-as-one-image-built-outside-github.md) (deployment: one nginx image built outside GitHub; the GitHub Pages workflow is removed)
- **Date:** 2026-11-05
- **Scope:** `packages/docs/**`, `.github/workflows/docs.yml`, `nx.json` (`release.projects`), root `package.json` (`devDependencies`)

## Context

Users and AI agents reading about `@tactical-ddd` previously had only the package `README.md` files and the raw markdown records in `packages/nx/adr/`. Explaining the vertical bounded-domain model against alternatives such as Feature-Sliced Design (FSD), navigating the full catalog of architecture decision records (`TD-0001` through `TD-0017`), and reading the documentation in both English and Russian required a searchable, structured static documentation site hosted on GitHub Pages.

Because this repository is an Nx monorepo configured to publish npm packages ([TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md), `CLAUDE.md` §1), adding a documentation application introduces site-build tooling (`astro`, `@astrojs/starlight`, `sharp`) and a workspace package (`packages/docs`) that must never be published to npm or leak into the dependency graphs of the published runtime packages (`@tactical-ddd/core`, `@tactical-ddd/react`, `@tactical-ddd/vue`) or the dev-time plugin (`@tactical-ddd/nx`).

## Decision

**The public documentation site lives in `packages/docs` (`@tactical-ddd/docs`) as a private Astro Starlight application.** `packages/docs/package.json` sets `"private": true` and `projectType: "application"`, and `nx.json` excludes `!@tactical-ddd/docs` from `release.projects` alongside `!@tactical-ddd/nx-e2e`.

**Site-build dependencies stay out of published packages.** `astro`, `@astrojs/starlight`, and `sharp` are declared in the root `package.json` `devDependencies` (with `astro` and `@astrojs/starlight` mirrored at the exact root version in `packages/docs/package.json` `devDependencies` so `astro build` resolves `astro:` virtual modules inside the npm workspace). None of `@tactical-ddd/nx`, `@tactical-ddd/core`, `@tactical-ddd/react`, or `@tactical-ddd/vue` may depend on them.

**Every documentation page is maintained in 1:1 bilingual parity between English (`root`, `/`) and Russian (`/ru/`).** `packages/docs/astro.config.mjs` configures Starlight with `defaultLocale: 'root'` (`lang: 'en'`) and `ru` (`lang: 'ru'`). Every MDX file under `packages/docs/src/content/docs/` outside `ru/` has a counterpart at the identical relative path under `packages/docs/src/content/docs/ru/`, and the ADR reference pages in both locales cite every `TD-NNNN` record in `packages/nx/adr/`. A Vitest suite (`packages/docs/src/docs.spec.ts`) enforces package privacy, release exclusion, runtime dependency isolation, locale parity, and ADR coverage on `nx test @tactical-ddd/docs`.

**Superseded by ADR-0010 (2026-12-21):** the docs ship in the site image on their own host. The paragraph below records the original decision.

~~**GitHub Pages deployment runs in `.github/workflows/docs.yml` with least-privilege job permissions.** On pushes to `main` (and `workflow_dispatch`), the `build` job runs with `contents: read` only, builds `@tactical-ddd/docs` into `dist/packages/docs` with `GITHUB_PAGES_SITE` and `GITHUB_PAGES_BASE` derived from the repository metadata, and uploads the static artifact; the separate `deploy` job grants `pages: write` and `id-token: write` only to `actions/deploy-pages`.~~

## Rejected alternatives

- **Keep documentation in repository `README.md` files or GitHub Wiki only.** Rejected because a wiki lives outside pull-request review and automated tests, while single-file READMEs have no full-text search, no locale switcher, and no Rich MDX components (`<FileTree>`) for comparing workspace trees.
- **Docusaurus or VitePress.** Rejected because Starlight ships built-in file-based i18n routing, `<FileTree>` and `<Steps>` components without custom plugins, and zero client-side framework runtime by default.
- **A separate repository for the documentation site.** Rejected because code examples and the `TD-NNNN` catalog would drift from `packages/nx/adr/` and the package sources; hosting `packages/docs` in the same monorepo lets `packages/docs/src/docs.spec.ts` fail the gate whenever a new `TD-NNNN` record is missing from the docs.

## Consequences for code

- `packages/docs/package.json` must keep `"private": true`, and `nx.json` `release.projects` must include `"!@tactical-ddd/docs"`.
- `astro` and `@astrojs/starlight` in `packages/docs/package.json` `devDependencies` must match the exact version strings in the root `package.json` `devDependencies`.
- `packages/core`, `packages/react`, `packages/vue`, and `packages/nx` must never list `astro`, `@astrojs/starlight`, or `sharp` in `dependencies` or `peerDependencies`.
- Adding, renaming, or removing a page under `packages/docs/src/content/docs/<path>.mdx` requires the matching change under `packages/docs/src/content/docs/ru/<path>.mdx` in the same diff.
- Adding a new `TD-NNNN` record under `packages/nx/adr/` requires citing it in both `packages/docs/src/content/docs/adr/index.mdx` and `packages/docs/src/content/docs/ru/adr/index.mdx`.
- Deployment follows [ADR-0010](./0010-landing-and-docs-ship-as-one-image-built-outside-github.md).

## Signals you are violating it

- `"private": true` is missing from `packages/docs/package.json`, or `"!@tactical-ddd/docs"` is absent from `nx.json` `release.projects`.
- `astro`, `@astrojs/starlight`, or `sharp` appears in `packages/{core,react,vue,nx}/package.json` or is imported outside `packages/docs`.
- Version mismatch between `packages/docs/package.json` and root `package.json` for `astro` or `@astrojs/starlight`.
- An `.md` or `.mdx` file under `packages/docs/src/content/docs/` (excluding `ru/`) has no counterpart at `packages/docs/src/content/docs/ru/<same-path>`, or vice versa.
- A `TD-NNNN` file exists in `packages/nx/adr/` whose ID does not appear in both `packages/docs/src/content/docs/adr/index.mdx` and `packages/docs/src/content/docs/ru/adr/index.mdx`.
- `.github/workflows/docs.yml` reappears (ADR-0010).

## Related

- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — dev-time and site-build tooling never leaks into published runtime packages
