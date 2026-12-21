# ADR-0010 — The landing page and the docs ship as one nginx image, built and deployed outside GitHub

- **Status:** proposed
- **Date:** 2026-12-21
- **Scope:** `packages/landing/**`, `packages/site-theme/**`, `packages/docs/**` (`astro.config.mjs`, theme), `deploy/site/**`, `.github/workflows/site.yml`, `nx.json` (`release.projects`)
- **Amends:** [ADR-0001](./0001-astro-starlight-docs-site.md) (deployment only)

## Context

The project gets a landing page on its own host and moves the documentation to a `doc.` subdomain of it. Both run on the maintainer's own cluster, not on GitHub Pages. That cluster, its registry, its GitLab and its domain names are private: none of them may appear in this public repository.

## Decision

**The landing page is a second private Astro application, `packages/landing` (`@tactical-ddd/landing`).** It renders `/` (English) and `/ru/` (Russian), has no Starlight, and links to the docs through `DOCS_SITE`. Its import matrix is not written by hand: `src/data/layers.ts` mirrors the `depConstraints` that `init` writes, and `src/landing.spec.ts` compares the two.

**Both sites share one theme package, `packages/site-theme` (`@tactical-ddd/site-theme`).** It holds the colour tokens (light on `:root`, dark on `[data-theme='dark']`, one colour per layer) and the self-hosted fonts. The docs map Starlight's `--sl-*` variables onto these tokens in `src/styles/starlight.css`. The landing page stores the theme under `starlight-theme`, the key Starlight reads, so a choice made on one host also applies on the other.

**Each site knows only its own URL and the other site's URL, passed at build time.** The docs read `DOCS_SITE` (`site`) and `LANDING_SITE` (`astro:env`); the landing page reads them the other way round. Both default to `*.tactical-ddd.example` placeholders, and the docs have no `base`.

**One image serves both sites:** `deploy/site/Dockerfile` builds them in `node:22` and copies them into `nginxinc/nginx-unprivileged`. The landing page answers on port 8080 and the docs on 8081, so the image holds no hostname. nginx runs on a read-only root filesystem with its temporary paths in `/tmp`. It caches `/_astro/` as immutable, revalidates HTML, and sends a self-only CSP. TLS, client addresses and rate limits belong to the proxies in front of it.

**GitHub only starts the build.** `.github/workflows/site.yml` runs with `permissions: {}` and checks nothing out. It POSTs the SHA to a pipeline trigger whose URL and token are the `SITE_TRIGGER_URL` and `SITE_TRIGGER_TOKEN` secrets. Building, pushing and releasing the image happen in a private deploy repository outside this one. `.github/workflows/docs.yml` (GitHub Pages) is removed.

## Rejected alternatives

- **Keep the docs on GitHub Pages and host only the landing page.** Rejected: two hosting paths, and the docs would not be on the `doc.` subdomain.
- **A landing page inside Starlight (`template: splash`).** Rejected: the landing page lives on another host and needs its own layout, and Starlight's header, search and sidebar do not belong on it.
- **Build the image in GitHub Actions and push it to the lab registry.** Rejected: it puts registry credentials for a private network in a public repository's CI.
- **One image per site.** Rejected: twice the build and release work for two directories of static files that always change together (shared theme).

## Consequences for code

- `packages/landing` and `packages/site-theme` keep `"private": true`, and `nx.json` `release.projects` excludes `!@tactical-ddd/landing` and `!@tactical-ddd/site-theme`.
- A change to a `depConstraints` entry in `packages/nx/src/generators/init/module-boundaries.ts` updates `packages/landing/src/data/layers.ts` in the same diff.
- Colours and fonts for the sites go into `packages/site-theme`; neither site hard-codes a palette value outside `starlight.css`.
- No lab hostname, IP address, registry, GitLab URL or token appears in this repository. It appears only in the private deploy repository and in GitHub secrets.
- `site.yml` keeps `permissions: {}` and no checkout.

## Signals you are violating it

- `GITHUB_PAGES_*`, a `base` in `packages/docs/astro.config.mjs`, or `.github/workflows/docs.yml` reappears.
- A hex colour from the palette in a landing component, or a `--sl-color-*` override outside `packages/docs/src/styles/starlight.css`.
- `landing.spec.ts` is changed to fit the matrix instead of the matrix being fixed.
- `site.yml` gains a `permissions` entry, `actions/checkout`, `docker login`, or a hostname.

## Related

- [ADR-0001](./0001-astro-starlight-docs-site.md) — the docs site itself; its deployment section is replaced by this record
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — site tooling stays out of the published packages
- [TD-0018](../../packages/nx/adr/TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md) — the key prohibitions the matrix marks

## Amendment 2026-12-21: deployed by a library release

The site is no longer rebuilt on every push to `main` that touches it. `site.yml` runs on the `release/v*` tag that `nx release` creates and `release.yml` pushes with its own token (a tag pushed with the workflow's `GITHUB_TOKEN` would start nothing), and by hand from `main`. The published docs therefore describe the version on npm, not unreleased work on `main`. A dry-run release pushes no tag and deploys nothing.
