# Architecture decisions — repository

Decisions about **this repository**: toolchain, build, CI, release, e2e, and package layout. Decisions about the architecture that `@tactical-ddd/nx` scaffolds or the runtime kernel live in [`packages/nx/adr/`](../../packages/nx/adr/README.md) (`TD-NNNN`).

Each record carries two sections written for whoever is about to change code — human or agent: **Consequences for code** (what to write) and **Signals you are violating it** (how a violation looks in a diff).

| ID                                              | Decision                                                                                           | Read it before…                                                                        |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| [ADR-0001](./0001-astro-starlight-docs-site.md) | The documentation site is an Astro Starlight application in packages/docs deployed to GitHub Pages | editing `packages/docs/**`, `.github/workflows/docs.yml`, or adding a `TD-NNNN` record |

## Status vocabulary

`proposed` — drafted, awaiting acceptance. `accepted` — in force. `superseded by ADR-NNNN` — kept in place, no longer followed; the replacement states what changed. Records are never deleted or renumbered: a decision that vanishes leaves code no one can explain.
