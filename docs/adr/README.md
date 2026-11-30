# Architecture decisions — repository

Decisions about **this repository**: toolchain, build, CI, release, e2e, package layout, and how its own packages and generators are built. Decisions that code in a scaffolded workspace has to follow live in [`packages/nx/adr/`](../../packages/nx/adr/README.md) (`TD-NNNN`).

Each record carries two sections written for whoever is about to change code — human or agent: **Consequences for code** (what to write) and **Signals you are violating it** (how a violation looks in a diff).

| ID                                                                | Decision                                                                                                       | Read it before…                                                                                        |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| [ADR-0001](./0001-astro-starlight-docs-site.md)                   | The documentation site is an Astro Starlight application in packages/docs deployed to GitHub Pages             | editing `packages/docs/**`, `.github/workflows/docs.yml`, or adding a `TD-NNNN` record                 |
| [ADR-0002](./0002-lit-bindings-are-reactive-controllers.md)       | The Lit bindings are reactive controllers, and the container reaches them through `@lit/context`               | editing `packages/lit/**`                                                                              |
| [ADR-0003](./0003-lit-preset-generates-with-nx-js.md)             | The `lit` preset generates its layers with `@nx/js`, tests them with Vitest, and scaffolds a facade controller | changing what `--preset=lit` generates or installs                                                     |
| [ADR-0004](./0004-nx-range-is-widened-only-on-a-green-e2e-run.md) | `@tactical-ddd/nx` supports Nx 22, 23 and 24, and a major enters the range only on a green e2e run             | changing an `@nx/*` range, the e2e matrix, or how a generator handles a difference between Nx versions |

## Status vocabulary

`proposed` — drafted, awaiting acceptance. `accepted` — in force. `superseded by ADR-NNNN` — kept in place, no longer followed; the replacement states what changed. Records are never deleted or renumbered: a decision that vanishes leaves code no one can explain.
