# ADR-0029 — The platform-free-layers rule recognises drivers and HTTP clients from a fixed list in the plugin, extended only by a plugin release

- **Status:** accepted
- **Date:** 2026-12-23
- **Scope:** how the rules of `@tactical-ddd/eslint-plugin` decide that an import names "a driver" or "an HTTP client" — `DRIVER_PACKAGES` in `packages/eslint-plugin/src/rules/platform-free-layers.ts`, `HTTP_CLIENT_PACKAGES` in `packages/eslint-plugin/src/rules/no-http-error-in-application.ts`, every rule that reads either of them (`@tactical-ddd/platform-free-layers`, `@tactical-ddd/no-http-error-in-application`), their `schema`, the enumerations of both lists in `packages/eslint-plugin/README.md`, and the spec cases that cover them. Which signals are lint rules and what a rule may report is [TD-0028](../../packages/nx/adr/TD-0028-a-signal-one-file-decides-is-a-lint-rule.md); which imports the platform-free layers may hold is [TD-0004](../../packages/nx/adr/TD-0004-inward-dependencies-inside-core.md), [TD-0016](../../packages/nx/adr/TD-0016-one-resolver-per-endpoint.md), [TD-0020](../../packages/nx/adr/TD-0020-platform-specific-layers-are-separate-libraries.md), [TD-0025](../../packages/nx/adr/TD-0025-a-port-and-its-adapter-have-one-placement-table.md) and [TD-0026](../../packages/nx/adr/TD-0026-the-shared-kernel-scaffolds-a-fetch-http-transport.md); this record does not restate or relax them. A repository record: it describes how a package this repository ships is built and is not shipped to scaffolded workspaces

## Context

Milestone A4.6 (task t4) adds `@tactical-ddd/platform-free-layers`, which
enforces, per the TD-0028 inventory, these Signals bullets:

- TD-0004 #6: "An import of `node:`, `react-native` or a driver package in a
  file under `libs/*/core/**`."
- TD-0020 #10: "`Buffer`, `File` or a driver type in a port under
  `libs/*/ports/src/**` or `libs/shared/contracts/src/**`."
- TD-0025 #4: "An import of `node:`, `react-native`, `react-dom` or a driver
  package in a file under `libs/*/core/**` or `libs/shared/infrastructure/**`."
- TD-0026 #2: "`node:`, `axios` or another client import in
  `fetch-http-transport.adapter.ts`."

The records say "a driver package" and "another client" and list neither.
A rule that decides from one file's AST and path (TD-0028) cannot ask a
package what it is, so the plugin has to name the packages. The diff of t4
named them: an exported `DRIVER_PACKAGES` array of 18 database, cache and
object-store clients (`pg` … `@azure/storage-blob`), and the
`HTTP_CLIENT_PACKAGES` array (`axios`, `ky`, `got`, `node-fetch`, `undici`,
`superagent`, `cross-fetch`, `ofetch`, `@angular/common/http`) that
`no-http-error-in-application` already declared for TD-0016 #4 ("A url, a
status code or an HTTP client's name outside `infrastructure`") and that
`platform-free-layers` imports from it. Both rules have `schema: []`, and the
plugin README states "A new driver is a change of the rule, not an option."
The architecture review of A4.6/t4
(`tmp/td-milestone/A4.6/t4/04-arch-review.md`) reported this as a `DECISION`:
it sets which imports a scaffolded workspace's lint reports in `core`,
`ports`, the shared contracts and the shared infrastructure, and rules out a
workspace-side extension.

Other records also apply. TD-0028 makes the cited bullets a rule's
specification, names `'off'` in a library's config block as the one way a
workspace opts out, and has generators write each key as `'error'` and leave
an existing key alone. [ADR-0013](./0013-lint-rules-ship-as-their-own-eslint-plugin-package.md)
releases the plugin with `packages/*`. [ADR-0025](./0025-the-rule-table-lives-in-the-eslint-plugin-and-nx-imports-it.md)
keeps one copy of the data the two dev-time packages share. No release has
shipped either rule yet (the last tag is `release/v0.5.0`).

## Decision

**What a driver and an HTTP client are is a fixed list in the plugin, one
list per concept.** `DRIVER_PACKAGES` (exported from
`platform-free-layers.ts`) is the plugin's one definition of "a driver
package" or "a driver type" (TD-0004 #6, TD-0020 #10, TD-0025 #4).
`HTTP_CLIENT_PACKAGES` (exported from `no-http-error-in-application.ts`) is
its one definition of "an HTTP client" (TD-0016 #4, TD-0026 #2). Each is a
`readonly` `as const` array of npm package names. A specifier matches an entry
when it is that name or a subpath of it (`isPackage` of
`src/utils/module-syntax.ts`). A rule that needs either concept imports the
export: `platform-free-layers` imports `HTTP_CLIENT_PACKAGES` and does not keep
a copy.

**An entry is a package whose purpose is the concept, named exactly.** A
driver is a package whose main export is a client of a database, a cache or an
object store, ORMs and query builders included (`pg`, `ioredis`, `typeorm`,
`@aws-sdk/client-s3`). An HTTP client is a package whose main export sends
HTTP requests (`axios`, `ofetch`). No pattern, prefix or keyword match
(`/sql|redis|db/`), and no read of a package's `package.json`, decides
membership: lint reads the file and its path only (TD-0028).

**A workspace cannot extend or shrink a list.** The rules that read the lists
keep `schema: []` and read neither `context.options` nor `context.settings`
for package names. A workspace that departs from a rule sets it `'off'` in the
library's block (TD-0028); a package the lists leave out is not reported by
`@tactical-ddd/*`. It stays a review finding under the same Signals bullet,
and a workspace that wants lint on it writes `no-restricted-imports` or a rule
of its own namespace in its own config.

**A list changes only in a plugin change, and reaches workspaces with a
plugin release.** Adding or removing an entry is one diff in
`packages/eslint-plugin`. It changes the constant, the README sections that
enumerate the list, and the owning rule's spec (an `invalid` case for an added
entry; the case removed with a removed entry). It ships with the next release
of `packages/*` (ADR-0013). The Signals bullets already say "a driver package"
and "another client" in general, so a new entry is not "a rule that reports
more than its bullets state" (TD-0028), and no record changes with it. A
record that comes to name a package (as TD-0026 #2 names `axios`) has that
package on the matching list.

## Rejected alternatives

- **A rule option listing extra packages (`schema: [{ drivers: string[] }]`).**
  Generators write each key as `'error'` and never edit an existing one
  (TD-0028), so the option would be hand-written per library block, diverge
  between libraries, and be lost to no generator. An option that can also
  empty the list would be a second, hidden opt-out beside `'off'`.
- **A shared `settings['@tactical-ddd']` key read by every rule.** One
  workspace-wide switch changes what several records mean in every library at
  once, and nothing in a library's block shows it. TD-0028 has no
  configuration surface but the rule keys.
- **Detecting drivers and clients by name pattern or package metadata.** A
  pattern reports packages that are neither (`sql-formatter`, `dbg`) under a
  record they do not break. `package.json` keywords need a read outside the
  linted file, which TD-0028 leaves to the workspace check.
- **Reporting every third-party import in the platform-free layers except an
  allowlist.** That reports pure libraries the records allow, which is more
  than the cited bullets state. Under TD-0028 that is a change to the records
  first.
- **A list per rule.** `no-http-error-in-application` and the TD-0026 clause
  of `platform-free-layers` would drift apart, and one client would be
  reported in `application/` and accepted in the fetch transport, or the other
  way round.
- **The lists in `rule-table.ts`.** The rule table is the data `packages/nx`
  imports (ADR-0025). The generators have no use for package lists, and the
  table imports nothing at run time.

## Consequences for code

- `DRIVER_PACKAGES` in `packages/eslint-plugin/src/rules/platform-free-layers.ts`
  and `HTTP_CLIENT_PACKAGES` in
  `packages/eslint-plugin/src/rules/no-http-error-in-application.ts` are the
  only arrays of driver or HTTP client names under
  `packages/eslint-plugin/src/**`. Each is exported, `as const`, and matched
  with `isPackage`.
- A rule that recognises a driver or an HTTP client imports the export. It
  never declares its own array or compares a specifier with a listed name as
  a string literal.
- `platform-free-layers` and `no-http-error-in-application`, and every later
  rule that reads a list, have `schema: []` and no read of `context.options`
  or `context.settings`.
- A diff that changes a list also changes, in the same commit, every README
  section that enumerates it (`no-http-error-in-application`, and the TD-0016
  and TD-0026 bullets of `platform-free-layers` for the clients; the
  "drivers are a fixed list" paragraph for the drivers). It also adds an
  `invalid` case for an added entry to the owning rule's spec.
- An entry is an exact npm package name of a database, cache or object-store
  client (drivers) or an HTTP request library (clients). There are no
  wildcards, regular expressions or scope-wide entries.
- No `packages/nx/adr/TD-*.md` record lists driver or client packages beyond
  the example it gives. Every package a record names is on the matching list.

## Signals you are violating it

- A second array holding `'axios'`, `'pg'` or another listed name in a
  non-spec file under `packages/eslint-plugin/src/**`:
  `grep -rn "'axios'\|'pg'" packages/eslint-plugin/src --exclude='*.spec.ts'`
  matching outside the two owning files.
- `schema: [{`, `context.options` or `context.settings` in
  `platform-free-layers.ts`, `no-http-error-in-application.ts` or a rule that
  imports `DRIVER_PACKAGES` or `HTTP_CLIENT_PACKAGES`.
- A diff to `DRIVER_PACKAGES` or `HTTP_CLIENT_PACKAGES` with no change to
  `packages/eslint-plugin/README.md`, or an added entry with no new `invalid`
  case naming it in `platform-free-layers.spec.ts` or
  `no-http-error-in-application.spec.ts`.
- A regular expression or `includes('sql')`-style test on a package name, or
  `readFileSync`/`require.resolve` of a `package.json`, in a rule under
  `packages/eslint-plugin/src/rules/**`.
- `DRIVER_PACKAGES` or `HTTP_CLIENT_PACKAGES` in
  `packages/eslint-plugin/src/rule-table.ts` or in `packages/nx/src/**`.
- A TD record diff that names a client or driver package in a Signals bullet
  that is not on the matching list.

## Related

- [TD-0028](../../packages/nx/adr/TD-0028-a-signal-one-file-decides-is-a-lint-rule.md) — lint decides from one file; cited bullets are a rule's specification; `'off'` is the one opt-out
- [TD-0004](../../packages/nx/adr/TD-0004-inward-dependencies-inside-core.md), [TD-0020](../../packages/nx/adr/TD-0020-platform-specific-layers-are-separate-libraries.md), [TD-0025](../../packages/nx/adr/TD-0025-a-port-and-its-adapter-have-one-placement-table.md) — the "driver package" and "driver type" bullets `DRIVER_PACKAGES` decides
- [TD-0016](../../packages/nx/adr/TD-0016-one-resolver-per-endpoint.md), [TD-0026](../../packages/nx/adr/TD-0026-the-shared-kernel-scaffolds-a-fetch-http-transport.md) — the "HTTP client" and "another client" bullets `HTTP_CLIENT_PACKAGES` decides
- [ADR-0013](./0013-lint-rules-ship-as-their-own-eslint-plugin-package.md) — the plugin's package and release, through which a list change reaches a workspace
- [ADR-0025](./0025-the-rule-table-lives-in-the-eslint-plugin-and-nx-imports-it.md) — one copy of shared data; the lists stay out of the rule table
- [ADR-0024](./0024-eslint-plugin-peers-on-the-eslint-majors-the-supported-nx-range-installs.md) — the rule-context API the rules use, which reads no options here
