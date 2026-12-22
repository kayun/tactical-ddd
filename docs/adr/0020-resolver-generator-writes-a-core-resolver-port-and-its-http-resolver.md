# ADR-0020 — The `resolver` generator writes a core resolver port and its `HttpResolver`, bound in the core module

- **Status:** proposed
- **Date:** 2026-12-22
- **Scope:** the `resolver` generator of `@tactical-ddd/nx`. This covers its options (`packages/nx/src/generators/resolver/schema.json`, `schema.d.ts`), the files `resolver.ts` writes from `files/port/**`, `files/resolver/**` and `files/spec/**`, the names it derives, the binding it adds, the shared contracts package it declares in the core manifest, its `generators.json` description and `resolver.spec.ts`. It also covers `declareWorkspacePackage` in `packages/nx/src/utils/declare-dependencies.ts`, which `adapter` and `resolver` share. Where a resolver and its port live is [TD-0016](../../packages/nx/adr/TD-0016-one-resolver-per-endpoint.md) and row 8 of [TD-0025](../../packages/nx/adr/TD-0025-a-port-and-its-adapter-have-one-placement-table.md); this record does not restate or relax them. How the context is found is [ADR-0015](./0015-element-generators-locate-a-contexts-libraries-by-their-tags.md), how the shared contracts are found is [ADR-0019](./0019-element-generators-locate-the-shared-kernel-by-its-tags.md), and how the binding is appended is [ADR-0014](./0014-generators-append-bindings-to-a-module-through-the-typescript-ast.md). A repository record: it describes how a generator is built and is not shipped to scaffolded workspaces.

## Context

[TD-0016](../../packages/nx/adr/TD-0016-one-resolver-per-endpoint.md) gives
every remote call a port in `core/src/lib/application/ports/<x>.port.ts`,
`type XPort = Resolver<In, Out>` with a token cast to
`ServiceIdentifier<XPort>`, and an adapter in
`core/src/lib/infrastructure/resolvers/<x>.resolver.ts` that carries
`@injectable()`, extends `HttpResolver` and takes the transport by
`@inject(HttpTransport.$)`. `<name>CoreModule` binds the port to it. TD-0025
row 8 says the same in its placement table.

[ADR-0016](./0016-port-generator-takes-the-placement-row-and-creates-a-missing-ports-library.md)
gives the `port` generator rows 1, 2 and 4, and
[ADR-0017](./0017-adapter-generator-places-an-adapter-by-the-placement-row-of-an-existing-port.md)
gives `adapter` rows 1 and 2; ADR-0017 leaves row 8 out because its file shape
differs. Writing a resolver by hand means writing a port, a token, a class with
a constructor in a fixed form, a binding and a manifest entry: five places to
get one convention wrong. The A3 milestone adds a `resolver` generator for
it. No record says which files it writes, which names it derives, or what it
does when the shared kernel that declares `HttpTransport` is missing.

## Decision

**One run writes the port, the resolver and the resolver's spec, all in the
context's `core`.** The options are `domain` and `name`
(`ResolverGeneratorSchema = ElementGeneratorSchema`), both required, each with
an `x-prompt`. The files are:

- `<core sourceRoot>/lib/application/ports/<x>.port.ts`: placeholder
  `<X>Input = Readonly<Record<never, never>>` and `<X>Output = unknown`
  types, with a comment asking the team to replace them, then
  `export type <X>Port = Resolver<<X>Input, <X>Output>` and
  `export const <X>Port = { $: Symbol.for('<domain>/<X>Port') as ServiceIdentifier<<X>Port> }`;
- `<core sourceRoot>/lib/infrastructure/resolvers/<x>.resolver.ts`:
  `@injectable() export class <X>Resolver extends HttpResolver<<X>Input, <X>Output>`
  with `method = HttpMethod.Get`, a constructor
  `(@inject(HttpTransport.$) transport: HttpTransport)` that calls
  `super(transport)`, and `url()` returning `'/<x>'`;
- `<x>.resolver.spec.ts` beside it, when the core has a jest or vitest
  configuration: a hand-written fake `HttpTransport` records the request and
  the spec asserts the method and the url. Without a runner the generator
  logs that it skipped the spec.

The input and output types live in the port file, not in a `.dto.ts`: the
endpoint's shapes are unknown to the generator, and a placeholder next to the
port is the one place the team has to edit. The token string is
`Symbol.for('<domain>/<X>Port')`, the owner-prefixed form TD-0017 states
for 0.6.0 and the `port` generator writes, so two generators of one
repository write one token shape. A trailing `-resolver` in
`name` is dropped before the names are derived (`sign-in-resolver`, `sign-in`
and `SignIn` write the same files); a trailing `-port` is dropped by
`portNames`.

**`HttpTransport` comes from the shared contracts, found by its tags.**
`resolveSharedKernel(tree).contracts` gives the library; the resolver imports
`HttpTransport` from its `importPath`, never from `shared/infrastructure`
([TD-0018](../../packages/nx/adr/TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md)).
When no shared contracts exist, the generator throws before its first write
with an error naming `SHARED_KERNEL_COMMAND` and TD-0016. A shared contracts
library that predates `HttpTransport` is not detected.

**The binding goes to `<name>CoreModule` through `addBinding`; nothing goes to
a barrel.** The call is `bind(<X>Port.$).to(<X>Resolver).inSingletonScope();`
with the port and the resolver imported by relative paths. No `target` is
passed: the port is single-bound, so the token alone makes the binding
`present`. A missing or unrecognised module leaves the files written and logs
the lines to paste. The `core` barrel is not touched
([TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md)).

**The core manifest declares the shared contracts package.** The resolver
imports it, so `declareWorkspacePackage(tree, core.root, contracts.importPath)`
adds it to `dependencies` at `workspacePackageRange(tree)` unless
`dependencies` or `peerDependencies` already names it, and leaves a library
without a manifest alone. The helper is the body `adapter.ts` used for the
ports package, moved to `utils/declare-dependencies.ts` with no change in the
adapter's output.

**An element generator: no library created, nothing overwritten.** Every
check (name, context, shared contracts) runs before the first write. An
existing port, resolver or spec file is kept and logged, and the binding is
still ensured. A second run changes nothing. `formatFiles` is the last call.
The templates end in `.ts.template`.

## Rejected alternatives

- **Require an existing port, as `adapter` does.** A resolver port has one
  fixed shape (`Resolver<In, Out>`) and one adapter; asking for two runs to
  write two halves of one convention adds a step and no choice.
- **Add `--method` and `--url` options.** The endpoint's verb and path are a
  one-line edit in the class, and an option per `HttpResolver` hook would
  grow with the kernel. The generator writes `GET` and `'/<x>'` as
  placeholders.
- **Put the placeholder shapes in `<x>.dto.ts`.** A DTO file is the wire
  shape; the generator does not know whether the endpoint has one. The
  placeholders sit where the port reads them.
- **A bare `'<X>Port'` token string.** `Symbol.for` is one registry for the
  whole application: two contexts with a resolver port of the same name would
  share a token (TD-0017).
- **Write the resolver without a shared kernel and let the build fail.** The
  written import would point at a package that does not exist. The error
  names the command that creates it, as ADR-0019 prescribes.
- **Keep a private copy of the manifest helper in `resolver.ts`.** Two copies
  of one presence check drift; the shared helper keeps `adapter`'s output
  unchanged.

## Consequences for code

- `resolver/schema.json` has `domain` and `name`, both `required`, each with
  an `x-prompt`, and `additionalProperties: false`; `schema.d.ts` adds no
  field to `ElementGeneratorSchema`.
- `resolver.ts` calls `elementNames`, `resolveContext` and
  `resolveSharedKernel` before its first write, and throws with
  `SHARED_KERNEL_COMMAND` when `contracts` is absent.
- The port goes to `<core sourceRoot>/lib/application/ports/<x>.port.ts` and
  the resolver to `<core sourceRoot>/lib/infrastructure/resolvers/<x>.resolver.ts`,
  nowhere else. No barrel changes.
- The resolver template imports `HttpTransport` from the shared contracts'
  `importPath`; no `@<scope>/shared-contracts` or `shared-infrastructure`
  literal is spelled out in `resolver.ts` or its templates.
- Only `addBinding` edits a `*.module.ts`, and the call it appends is
  `bind(<X>Port.$).to(<X>Resolver).inSingletonScope();`.
- The shared contracts package is declared through `declareWorkspacePackage`
  only; `adapter.ts` calls the same helper.
- `packages/nx/src/generators/resolver/**` holds no `domainGenerator(`,
  `libraryGenerator(` or `getProjects`, and no template under
  `resolver/files/**` ends in plain `.ts`.
- `resolver.spec.ts` covers, on `createTreeWithEmptyWorkspace()`: the three
  paths and their TD-0023 roles, the module AST with one bind, the manifest
  entry, the unchanged barrel, a second run as a no-op, kept files, an
  unrecognised and a missing module, the missing shared kernel and the
  missing context with the tree unchanged, a core outside `libs/<name>`,
  shared contracts at a non-standard path, an ESM core and a core without a
  runner.

## Signals you are violating it

- `ensureBarrelExport(` or an `export * from` line in a `resolver` run.
- `tree.write(` of a `*.module.ts` from `resolver.ts`, or a bind call other
  than `.inSingletonScope()` on `<X>Port.$`.
- `shared-contracts'`, `shared/infrastructure` or `FetchHttpTransport` in
  `packages/nx/src/generators/resolver/**` (spec excluded).
- A `__fileName__*.ts` template without the `.template` suffix under
  `resolver/files/**`.
- `declareDependencies(` called directly from `resolver.ts` or `adapter.ts`
  instead of `declareWorkspacePackage(`.
- The missing-shared-kernel case removed from `resolver.spec.ts`.

## Related

- [TD-0016](../../packages/nx/adr/TD-0016-one-resolver-per-endpoint.md) — the port and resolver shapes this generator writes
- [TD-0025](../../packages/nx/adr/TD-0025-a-port-and-its-adapter-have-one-placement-table.md) — row 8: where a resolver and its port live, and which module binds it
- [TD-0027](../../packages/nx/adr/TD-0027-the-http-boundary-interceptors-by-multi-binding-and-one-http-error.md) — `failure` and the headers a resolver does not set, cited in the template
- [TD-0018](../../packages/nx/adr/TD-0018-only-the-composition-root-depends-on-core-and-infrastructure.md) — the resolver depends on the contracts port, not on `shared/infrastructure`
- [TD-0017](../../packages/nx/adr/TD-0017-inversify-is-the-container.md) — the decorators, the `$` token and why nothing is exported
- [TD-0023](../../packages/nx/adr/TD-0023-a-files-role-is-in-its-name.md) — the `.port.ts`, `.resolver.ts` and `.resolver.spec.ts` names
- [ADR-0019](./0019-element-generators-locate-the-shared-kernel-by-its-tags.md) — how the shared contracts are found and the error when they are missing
- [ADR-0017](./0017-adapter-generator-places-an-adapter-by-the-placement-row-of-an-existing-port.md) — the sibling generator whose layout and manifest helper this one shares
- [ADR-0016](./0016-port-generator-takes-the-placement-row-and-creates-a-missing-ports-library.md) — the token string form and `portNames`
- [ADR-0015](./0015-element-generators-locate-a-contexts-libraries-by-their-tags.md) — how the core is found, and why no library is created
- [ADR-0014](./0014-generators-append-bindings-to-a-module-through-the-typescript-ast.md) — how the binding is appended
- [TD-0007](../../packages/nx/adr/TD-0007-generators-own-scaffolding.md) — an element generator adds files inside a layer and never rewrites one
