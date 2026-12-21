# TD-0007 — Generators own scaffolding; dev-time never leaks into run-time

- **Status:** accepted
- **Date:** 2026-08-09
- **Scope:** `@tactical-ddd/nx` (dev-time) versus `@tactical-ddd/core` and framework bindings (run-time)

## Context

A library in this architecture is more than a folder: it needs tags, tsconfig
references, a boundary rule for its domain, a barrel, and — for a domain — the
facade pair in two different libraries. Created by hand, it will be missing one
of those, and the omission surfaces weeks later as an import that should have
failed lint but did not.

Separately, the tooling that creates all this must never reach application
bundles. `@nx/devkit`, TypeScript's AST APIs and Node's `fs` have no business in
a mobile or browser build.

## Decision

Structure is created by generators only:

```bash
nx g @tactical-ddd/nx:shared-kernel
nx g @tactical-ddd/nx:domain <name> --directory=libs/<name>
nx g @tactical-ddd/nx:composition-root --project=<app>
```

Where they put each library is
[TD-0019](./TD-0019-libraries-are-organised-by-bounded-context.md).

`@tactical-ddd/nx` stays a **devDependency** and is never imported by application
code. Runtime primitives (`Entity`, `ValueObject`, `UseCase`, `DomainError`) ship
separately in `@tactical-ddd/core`, with framework bindings in their own packages.

Files _inside_ generated layers are written by hand, following
[TD-0004](./TD-0004-inward-dependencies-inside-core.md).

## Rejected alternatives

- **Copy an existing library and rename.** Copies whatever was stale in the
  source, including tags that now name the wrong domain — a mistake that fails
  open, because the boundary rule then guards the wrong thing.
- **One package containing generators and runtime classes.** Convenient to
  publish, but it puts `@nx/devkit` on the runtime dependency graph.
- **Documentation describing the folder layout, no generators.** Leaves each
  developer to reproduce a dozen details by hand; see
  [TD-0006](./TD-0006-boundaries-enforced-by-tags.md) for why that fails silently.

## Consequences for code

- A wrong generated artifact is fixed **in the generator**, then re-generated —
  not patched in each project, or the projects diverge and the next generated
  library reintroduces the defect.
- Anything the generator emits for agents (architecture guide, ADR copies) must
  carry the version it came from and have a re-sync path, otherwise a bad
  instruction can never be corrected across existing projects. Each record
  copy in `docs/adr/td/` and the guide's generated section, between its
  `<!-- tactical-ddd:guide:start … -->` and `<!-- tactical-ddd:guide:end -->`
  markers, carries the plugin version and a digest;
  `nx g @tactical-ddd/nx:agents-context-sync` (and `nx migrate` to a release)
  rewrites both, `--check` fails on a stale one in CI, and the guide's text
  outside the markers is the team's and is never rewritten. A guide an earlier
  release wrote without the markers is brought under them once: replaced when
  it is that guide unedited, or, when the team only appended sections after
  it, the generated part is replaced and those sections are kept verbatim; a
  guide edited inside the generated text is left as it is, with a hint.
- Generators use the Nx `Tree` for all file operations and call `formatFiles`
  last, so a generator run is reviewable as a single diff.
- A generator writes what its output imports: a `domain` run that writes
  `core` or a framework `features` library in a context without `contracts`
  creates `contracts` too, since both import `<Name>Facade` from it; a run
  that writes `infrastructure-<platform>` creates the context's `ports`
  ([TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md)).

## Signals you are violating it

- Application or library code imports `@tactical-ddd/nx`.
- A library exists whose `project.json` has no tags, or whose tsconfig is not
  referenced by the workspace.
- A domain has a `core` facade implementation but no interface in its
  `contracts`, or vice versa.
- The same manual fix appears in several projects' generated files.
- A team rule written between the `tactical-ddd:guide` markers of `AGENTS.md`,
  or an edit to a stamped copy under `docs/adr/td/` — the next sync replaces
  both.

## Related

- [TD-0001](./TD-0001-contracts-contain-types-only.md) — the shape it scaffolds
- [TD-0004](./TD-0004-inward-dependencies-inside-core.md) — how files inside a generated layer are arranged
- [TD-0006](./TD-0006-boundaries-enforced-by-tags.md) — what the generator wires up
- [TD-0019](./TD-0019-libraries-are-organised-by-bounded-context.md) — where the generated libraries go
- [TD-0024](./TD-0024-a-contexts-ports-live-in-its-ports-library.md) — the `ports` library an infrastructure run brings along
