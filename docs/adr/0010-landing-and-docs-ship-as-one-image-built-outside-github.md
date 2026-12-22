# ADR-0010 — The landing page and the docs ship as one nginx image, built and deployed outside GitHub

- **Status:** accepted
- **Date:** 2026-12-21
- **Scope:** `apps/landing/**`, `libs/site-theme/**`, `apps/docs/**` (`astro.config.mjs`, theme), `deploy/site/**`, `.github/workflows/site.yml`, `nx.json` (`release.projects`)

## Context

The project has a landing page on its own host and the documentation on a `doc.` subdomain of it ([ADR-0001](./0001-astro-starlight-docs-site.md) decides what the docs site is). Both run on the maintainer's own cluster, not on GitHub Pages. That cluster, its registry, its GitLab, its analytics host and its own domain names are private: none of them may appear in this public repository. The public address of the two sites is not private.

## Decision

**The landing page is a second private Astro application, `apps/landing` (`@tactical-ddd/landing`).** It renders `/` (English) and `/ru/` (Russian), has no Starlight, and links to the docs through `DOCS_SITE`. Its import matrix is not written by hand: `src/data/layers.ts` mirrors the `depConstraints` that `init` writes, `src/data/layer-rules.json` holds the same table as data, `src/landing.spec.ts` checks the page against the JSON, and the spec of `init/module-boundaries.ts` in `packages/nx` checks the JSON against the constraints.

**Both sites share one theme package, `libs/site-theme` (`@tactical-ddd/site-theme`).** It holds the colour tokens (light on `:root`, dark on `[data-theme='dark']`, one colour per layer) and the self-hosted fonts. The docs map Starlight's `--sl-*` variables onto these tokens in `src/styles/starlight.css`. The landing page stores the theme under `starlight-theme`, the key Starlight reads, so a choice made on one host also applies on the other.

**Each site knows only its own URL and the other site's URL, passed at build time.** The docs read `DOCS_SITE` (`site`) and `LANDING_SITE` (`astro:env`); the landing page reads them the other way round. Both default to `*.tactical-ddd.example` placeholders, and the docs have no `base`. The published packages do name the sites, in their manifests: `homepage` of `@tactical-ddd/nx` is the landing page, and `homepage` of each runtime package is its page of the documentation.

**One image serves both sites:** `deploy/site/Dockerfile` builds them in `node:22` and copies them into `nginxinc/nginx-unprivileged`. The landing page answers on port 8080 and the docs on 8081, so the image holds no hostname. nginx runs on a read-only root filesystem with its temporary paths in `/tmp`. It caches `/_astro/` as immutable, revalidates HTML, and sends a self-only CSP. TLS, client addresses and rate limits belong to the proxies in front of it.

**Analytics come from the build.** Both sites can load a cookie-free Umami tracker. The image build takes `ANALYTICS_SCRIPT` (the tracker's URL) and `LANDING_ANALYTICS_ID` / `DOCS_ANALYTICS_ID` (each site's id in it) as build arguments, like the site URLs. The Dockerfile writes the tracker's origin into `script-src` and `connect-src` of the content security policy. A build without the arguments, such as a local one, loads no tracker and the policy stays self-only. The landing page reports one event, the copy of the install command.

**GitHub only starts the build, on a library release.** `.github/workflows/site.yml` runs with `permissions: {}` and checks nothing out. It runs on the `release/v*` tag that `nx release` creates and `release.yml` pushes with its own token (a tag pushed with the workflow's `GITHUB_TOKEN` would start nothing), and by hand from `main`; a push to `main` starts nothing, so the published docs describe the version on npm, and a dry-run release pushes no tag and deploys nothing. It POSTs the SHA to a pipeline trigger whose URL and token are the `SITE_TRIGGER_URL` and `SITE_TRIGGER_TOKEN` secrets. Building, pushing and releasing the image happen in a private deploy repository outside this one. There is no GitHub Pages workflow.

## Rejected alternatives

- **Keep the docs on GitHub Pages and host only the landing page.** Rejected: two hosting paths, and the docs would not be on the `doc.` subdomain.
- **A landing page inside Starlight (`template: splash`).** Rejected: the landing page lives on another host and needs its own layout, and Starlight's header, search and sidebar do not belong on it.
- **Deploy on every push to `main` that touches the sites.** Rejected: the published docs would describe unreleased work, not the version on npm.
- **Build the image in GitHub Actions and push it to the lab registry.** Rejected: it puts registry credentials for a private network in a public repository's CI.
- **One image per site.** Rejected: twice the build and release work for two directories of static files that always change together (shared theme).

## Consequences for code

- `apps/landing` and `libs/site-theme` keep `"private": true`, and `nx.json` `release.projects` excludes `!@tactical-ddd/landing` and `!@tactical-ddd/site-theme`.
- A change to a `depConstraints` entry in `packages/nx/src/generators/init/module-boundaries.ts` updates `apps/landing/src/data/layers.ts` and `layer-rules.json` in the same diff.
- Colours and fonts for the sites go into `libs/site-theme`; neither site hard-codes a palette value outside `starlight.css`.
- No lab hostname, IP address, registry, GitLab URL, tracker URL, website id or token appears in this repository. It appears only in the private deploy repository and in GitHub secrets.
- The sites' public address appears only as `homepage` in `packages/*/package.json`; the Astro configs keep their placeholders.
- `site.yml` keeps `permissions: {}`, no checkout, and its triggers: the `release/v*` tag and `workflow_dispatch`.

## Signals you are violating it

- `GITHUB_PAGES_*`, a `base` in `apps/docs/astro.config.mjs`, or `.github/workflows/docs.yml` reappears.
- A hex colour from the palette in a landing component, or a `--sl-color-*` override outside `apps/docs/src/styles/starlight.css`.
- `landing.spec.ts` is changed to fit the matrix instead of the matrix being fixed.
- `site.yml` gains a `permissions` entry, `actions/checkout`, `docker login`, a hostname, or a `push` trigger on a branch.
- A tracker URL or a website id in a source file, or an analytics origin written into `deploy/site/nginx.conf` by hand instead of the `__ANALYTICS_ORIGIN__` placeholder.

## Related

- [ADR-0001](./0001-astro-starlight-docs-site.md) — the docs site itself; this record decides how it is deployed
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — site tooling stays out of the published packages
- [TD-0018](../../packages/nx/adr/TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md) — the key prohibitions the matrix marks
