export enum LibraryScope {
  Shared = 'scope:shared',
  Domain = 'scope:domain',
  CrossDomain = 'domain:*',
}

export enum LibraryType {
  Contracts = 'type:contracts',
  Core = 'type:core',
  Features = 'type:features',
  Ui = 'type:ui',
  Utils = 'type:utils',
  Testing = 'type:testing',
  Infrastructure = 'type:infrastructure',
  /**
   * An application that owns a composition root (TD-0018), which binds the
   * `type:core` and `type:infrastructure` libraries. Never put on a library.
   */
  App = 'type:app',
}

/**
 * The run-time platform a project is bound to (TD-0020, TD-0021). A project
 * carries at most one of these tags; platform-agnostic projects (`contracts`,
 * `core`, `shared/*`) carry none.
 */
export enum LibraryPlatform {
  Node = 'platform:node',
  Web = 'platform:web',
  Native = 'platform:native',
}

/**
 * Module system a generated library ships in.
 *
 * Resolved in priority order (most direct signal first):
 *   1. `package.json` `"type"`        — `commonjs` → CJS, `module` → ESM
 *   2. `tsconfig.lib.json` `"module"` — `commonjs` → CJS; `esnext`/`nodenext`/`node16` → ESM
 *   3. build target executor + its `format` option (bundler-dependent)
 */
export enum ModuleFormat {
  CommonJs = 'cjs',
  EsModule = 'esm',
  Unknown = 'unknown',
}
