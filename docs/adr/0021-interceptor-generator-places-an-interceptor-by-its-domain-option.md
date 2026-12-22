# ADR-0021 — The `interceptor` generator places an interceptor by its `domain` option

- **Status:** proposed
- **Date:** 2026-12-22
- **Scope:** the `interceptor` generator of `@tactical-ddd/nx`. This covers its options (`packages/nx/src/generators/interceptor/schema.json`, `schema.d.ts`), the files `interceptor.ts` writes from `files/domain/**`, `files/shared/**` and `files/spec/**`, the names it derives, the binding it adds or logs, the barrel export it adds, the shared libraries it requires, its `generators.json` description and `interceptor.spec.ts`. Where an interceptor lives and who binds it is [TD-0027](../../packages/nx/adr/TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md); this record does not restate or relax it. How the context and the shared kernel are found is [ADR-0015](./0015-element-generators-locate-a-contexts-libraries-by-their-tags.md) and [ADR-0019](./0019-element-generators-locate-the-shared-kernel-by-its-tags.md), and how a binding is appended is [ADR-0014](./0014-generators-append-bindings-to-a-module-through-the-typescript-ast.md). A repository record: it describes how a generator is built and is not shipped to scaffolded workspaces.

## Context

[TD-0027](../../packages/nx/adr/TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md)
gives an HTTP interceptor two homes. A domain interceptor is
`core/src/lib/infrastructure/interceptors/<x>.interceptor.ts`,
`@injectable()`, stateless, not exported, and bound in `<name>-core.module.ts`
with `bind(HttpInterceptor.$).to(X).inSingletonScope()`. A business-agnostic
one is `shared/infrastructure/src/lib/<x>.interceptor.ts`, bound in the
application's composition root before the domain modules load. TD-0027 says a
`*.interceptor.ts` may come from an element generator, but no record says
which options it takes, how it picks a placement, or what it does with a
composition root it does not own
([TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md): the
root alone owns the `Container`).

`HttpInterceptor.$` is multi-bound, so the token alone cannot say whether a
binding is already there; ADR-0014's `target` exists for this generator.

## Decision

**The `domain` option picks the placement; an empty answer means shared.**
The options are `name` (required, `$default` argv 0, the resolver's pattern)
and `domain` (optional, free text, no `pattern`).
`InterceptorGeneratorSchema` is `{ name: string; domain?: string }` and does
not extend `ElementGeneratorSchema`. The `domain` `x-prompt` says that an
empty answer writes a shared interceptor bound by the composition root, so
the "leave it to the generator" answer of
[ADR-0005](./0005-domain-platform-prompt-offers-the-presets-platform.md) is
reachable interactively: the prompt is free text because the contexts are not
known when `schema.json` is written, so the empty answer takes the place of
ADR-0005's explicit first item. The generator normalises `domain` once, at
the top, with `trim() || undefined`.

**With `domain`: a core file, its spec and a binding.** The generator writes
`<core sourceRoot>/lib/infrastructure/interceptors/<x>.interceptor.ts`: an
`@injectable() export class <X>Interceptor implements HttpInterceptor` whose
`intercept` passes the request on, with `HttpInterceptor`, `HttpNext` and
`HttpRequest` imported as types from the shared contracts. Beside it goes
`<x>.interceptor.spec.ts` when the core has a jest or vitest configuration
(a recording `next`, asserting the request is passed on once); without one
the skip is logged. `addBinding` appends
`bind(HttpInterceptor.$).to(<X>Interceptor).inSingletonScope();` to
`<name>CoreModule` with `target: '<X>Interceptor'`, so a second interceptor in
the same module is added and a second run of the same one is `present`. A
missing or unrecognised module leaves the file written and logs the lines to
paste. Nothing is exported from the core barrel. The core manifest declares
the shared contracts through `declareWorkspacePackage`.

**Without `domain`: a shared file, a barrel export and a logged root line.**
The generator writes `<shared infrastructure sourceRoot>/lib/<x>.interceptor.ts`
in the platform-free library `resolveSharedKernel` finds, adds
`export * from './lib/<x>.interceptor';` through `ensureBarrelExport`, and
logs the two imports and
`container.bind(HttpInterceptor.$).to(<X>Interceptor).inSingletonScope();`
for the composition root, before the domain modules are loaded. It never
opens, reads or edits a composition root or any path under `apps/**`. No spec
is written: `shared/infrastructure` already carries the
`FetchHttpTransport` spec, so its test target has one.

**Required libraries are checked before the first write.** Both placements
need the shared contracts (they declare `HttpInterceptor`); the shared
placement also needs the platform-free shared infrastructure. A missing one
is an error naming `SHARED_KERNEL_COMMAND`. An unknown `domain` is the
`resolveContext` error. A trailing `-interceptor` in `name` is dropped
(`auth-interceptor`, `auth` and `Auth` write `auth.interceptor.ts` /
`AuthInterceptor`). An existing file is kept and logged; the binding or the
barrel export is still ensured. `formatFiles` is the last call; the templates
end in `.ts.template`.

## Rejected alternatives

- **A `--shared` flag beside a required `domain`.** Two options for one
  choice, and a prompt for `domain` that cannot be skipped interactively.
- **A `list` prompt of contexts.** `schema.json` is static; the contexts of a
  workspace are not known when it is written.
- **Edit the composition root for the shared placement.** The root belongs to
  the application (TD-0017) and its order of bindings and module loads is the
  order of interceptors (TD-0027); the generator cannot know where the line
  goes, so it logs it.
- **Bind with the token alone.** `HttpInterceptor.$` is multi-bound: the
  second interceptor of a module would be reported `present` and never bound.
- **A spec for the shared placement too.** The library already has a spec;
  a placeholder spec per shared interceptor adds files and no check.

## Consequences for code

- `interceptor/schema.json` has `name` (required) and `domain` (not required,
  no `pattern`), each with an `x-prompt`, and `additionalProperties: false`.
- `interceptor.ts` normalises `domain` with `trim() || undefined` and runs
  `elementNames`, `resolveSharedKernel` and, with a domain, `resolveContext`
  before its first write.
- A domain interceptor goes to
  `<core sourceRoot>/lib/infrastructure/interceptors/<x>.interceptor.ts`; a
  shared one to `<shared infrastructure sourceRoot>/lib/<x>.interceptor.ts`.
- Only `addBinding`, with `target`, edits a `*.module.ts`; no barrel of a core
  is changed.
- The shared placement changes the shared infrastructure barrel through
  `ensureBarrelExport` only, and logs the root's bind line through `info`.
- `packages/nx/src/generators/interceptor/**` reads and writes no
  `composition-root` file and no `apps/` path.
- `interceptor.spec.ts` covers both placements, two interceptors in one
  module, a second run as a no-op, one barrel export, the logged root line, a
  byte-identical composition root, kept files and the rejections with the
  tree unchanged.

## Signals you are violating it

- `composition-root` or `apps/` in `packages/nx/src/generators/interceptor/interceptor.ts`.
- `addBinding(` in `interceptor.ts` without `target`.
- `ensureBarrelExport(` on a core barrel, or `.interceptor` in a generated
  `core/src/index.ts`.
- A `pattern` or `required` entry for `domain` in `interceptor/schema.json`.
- A `__fileName__*.ts` template without the `.template` suffix under
  `interceptor/files/**`.
- A mutable field (`private token`, `session`, `let `) in an interceptor
  template.

## Related

- [TD-0027](../../packages/nx/adr/TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md) — the two placements and the bindings this generator writes or logs
- [TD-0005](../../packages/nx/adr/TD-0005-shared-kernel-stays-business-agnostic.md) — the shared template holds no domain state
- [TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md) — the root alone owns the `Container`
- [TD-0023](../../packages/nx/adr/TD-0023-a-files-role-is-in-its-name.md) — the `.interceptor.ts` and `.interceptor.spec.ts` names
- [ADR-0005](./0005-domain-platform-prompt-offers-the-presets-platform.md) — the "leave it to the generator" answer stays reachable at the prompt
- [ADR-0014](./0014-generators-append-bindings-to-a-module-through-the-typescript-ast.md) — `addBinding` and its `target`
- [ADR-0015](./0015-element-generators-locate-a-contexts-libraries-by-their-tags.md) — how the core is found
- [ADR-0019](./0019-element-generators-locate-the-shared-kernel-by-its-tags.md) — how the shared libraries are found and the error when one is missing
- [ADR-0020](./0020-resolver-generator-writes-a-core-resolver-port-and-its-http-resolver.md) — the sister generator whose shape this one follows
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — an element generator adds files and never rewrites one
