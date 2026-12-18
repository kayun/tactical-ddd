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
   * A context's ports library (TD-0024): the ports its `core` injects and its
   * `infrastructure-<platform>` libraries or the application implement.
   * Platform-neutral — never combined with a `platform:*` tag.
   */
  Ports = 'type:ports',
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
 * The value a generator's `--platform` option takes. It names a
 * {@link LibraryPlatform} without the `platform:` prefix and adds no tag value
 * of its own (TD-0020, TD-0021).
 */
export type PlatformOption = 'node' | 'web' | 'native';

const LIBRARY_PLATFORM_BY_OPTION: Record<PlatformOption, LibraryPlatform> = {
  node: LibraryPlatform.Node,
  web: LibraryPlatform.Web,
  native: LibraryPlatform.Native,
};

/** Maps a `--platform` option value to the `platform:*` tag it stands for. */
export function libraryPlatformFromOption(
  option: PlatformOption,
): LibraryPlatform {
  return LIBRARY_PLATFORM_BY_OPTION[option];
}

const PLATFORM_OPTION_BY_LIBRARY: Record<LibraryPlatform, PlatformOption> = {
  [LibraryPlatform.Node]: 'node',
  [LibraryPlatform.Web]: 'web',
  [LibraryPlatform.Native]: 'native',
};

/**
 * Maps a `platform:*` tag to the `--platform` option value that names it, the
 * inverse of {@link libraryPlatformFromOption}.
 */
export function platformOptionFromLibrary(
  platform: LibraryPlatform,
): PlatformOption {
  return PLATFORM_OPTION_BY_LIBRARY[platform];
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
