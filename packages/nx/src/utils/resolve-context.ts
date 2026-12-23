import {
  type ProjectConfiguration,
  type Tree,
  getProjects,
  joinPathFragments,
  readJson,
} from '@nx/devkit';
import { posix } from 'path';

import {
  LibraryPlatform,
  LibraryScope,
  LibraryType,
  type PlatformOption,
  platformOptionFromLibrary,
} from '../types';
import { warning } from './logger';

/** The layers of a bounded context an element generator can add files to. */
export type ContextLayer =
  | 'contracts'
  | 'ports'
  | 'core'
  | 'ui'
  | 'features'
  | 'infrastructure';

/** One library of a context, as the element generators need it. */
export interface ContextLibrary {
  project: string;
  layer: ContextLayer;
  root: string;
  sourceRoot: string;
  /** `<sourceRoot>/index.ts`. */
  barrel: string;
  /** What other libraries import it by. */
  importPath: string;
  /** The `platform:*` tag, without the prefix; absent on platform-free layers. */
  platform?: PlatformOption;
  /**
   * The library's `ContainerModule` file (core, features, infrastructure);
   * `undefined` when it cannot be told, and the caller logs the binding line
   * instead (ADR-0014).
   */
  modulePath?: string;
}

/** The libraries of one bounded context, found by their tags (TD-0019, TD-0020). */
export interface ResolvedContext {
  name: string;
  /** The directory the context's libraries live in: the parent of `core`. */
  directory: string;
  core: ContextLibrary;
  contracts?: ContextLibrary;
  /** Absent until `domain --layers=ports` has run (TD-0024). */
  ports?: ContextLibrary;
  ui: ContextLibrary[];
  features: ContextLibrary[];
  infrastructure: Partial<Record<PlatformOption, ContextLibrary>>;
}

/** The shared libraries an element generator imports from (CLAUDE §7). */
export interface SharedKernel {
  /** The `scope:shared` + `type:contracts` library. */
  contracts?: ContextLibrary;
  /** The platform-free `scope:shared` + `type:infrastructure` library. */
  infrastructure?: ContextLibrary;
}

/** The command a caller names when a shared library it needs is missing. */
export const SHARED_KERNEL_COMMAND = 'nx g @tactical-ddd/nx:shared-kernel';

const LAYER_BY_TYPE_TAG: ReadonlyMap<string, ContextLayer> = new Map([
  [LibraryType.Contracts, 'contracts'],
  [LibraryType.Ports, 'ports'],
  [LibraryType.Core, 'core'],
  [LibraryType.Ui, 'ui'],
  [LibraryType.Features, 'features'],
  [LibraryType.Infrastructure, 'infrastructure'],
]);

const PLATFORM_TAGS: readonly LibraryPlatform[] =
  Object.values(LibraryPlatform);

/** The root tsconfig files `@nx/js` registers path aliases in, in its order. */
export const ROOT_TSCONFIG_FILES = ['tsconfig.base.json', 'tsconfig.json'];

/**
 * Finds the libraries of context `domain` by their tags (`domain:<name>`,
 * `type:*`, `platform:*`), wherever they live, so a context outside
 * `libs/<name>` resolves as well as a generated one. Throws an error that
 * names the `domain` command to run when the context or its `core` is missing.
 */
export function resolveContext(tree: Tree, domain: string): ResolvedContext {
  const domainTag = `domain:${domain}`;
  const tagged = [...getProjects(tree)]
    .filter(([, config]) => (config.tags ?? []).includes(domainTag))
    .sort(([a], [b]) => a.localeCompare(b));

  const [first] = tagged;
  if (!first) {
    throw new Error(
      `No library is tagged "${domainTag}". Create the context with: ` +
        `nx g @tactical-ddd/nx:domain ${domain} --directory=libs/${domain}`,
    );
  }

  const aliases = pathAliases(tree);
  const claimed = new Map<string, string>();
  const libraries: ContextLibrary[] = [];

  for (const [project, config] of tagged) {
    const layer = layerOf(config);
    if (!layer) {
      continue;
    }

    const platform = platformOf(config);
    const key = `${layer}|${platform ?? ''}`;
    const owner = claimed.get(key);
    if (owner) {
      warning(
        `Projects "${owner}" and "${project}" are both tagged "${domainTag}", ` +
          `"type:${layer}"${platform ? ` and "platform:${platform}"` : ''}; ` +
          `using "${owner}" (TD-0020 allows one library per layer and platform).`,
      );
      continue;
    }
    claimed.set(key, project);

    libraries.push(
      describeLibrary(tree, domain, project, config, layer, platform, aliases),
    );
  }

  const core = libraries.find((library) => library.layer === 'core');
  if (!core) {
    const directory = posix.dirname(first[1].root);
    throw new Error(
      `Context "${domain}" has no core library (no project tagged ` +
        `"${domainTag}" and "${LibraryType.Core}"). Create it with: ` +
        `nx g @tactical-ddd/nx:domain ${domain} --directory=${directory} --layers=core`,
    );
  }

  const infrastructure: Partial<Record<PlatformOption, ContextLibrary>> = {};
  for (const library of libraries) {
    if (library.layer === 'infrastructure' && library.platform) {
      infrastructure[library.platform] = library;
    }
  }

  return {
    name: domain,
    directory: posix.dirname(core.root),
    core,
    contracts: libraries.find((library) => library.layer === 'contracts'),
    ports: libraries.find((library) => library.layer === 'ports'),
    ui: libraries.filter((library) => library.layer === 'ui'),
    features: libraries.filter((library) => library.layer === 'features'),
    infrastructure,
  };
}

/**
 * Finds the shared `contracts` library and the platform-free shared
 * `infrastructure` library by their tags (`scope:shared`, `type:*`, no
 * `platform:*`), wherever they live (ADR-0015). Writes nothing and never
 * throws: a field is absent when no project carries its tags, and the caller
 * decides the error, naming {@link SHARED_KERNEL_COMMAND}.
 */
export function resolveSharedKernel(tree: Tree): SharedKernel {
  const shared = [...getProjects(tree)]
    .filter(([, config]) => (config.tags ?? []).includes(LibraryScope.Shared))
    .sort(([a], [b]) => a.localeCompare(b));

  const aliases = pathAliases(tree);
  const kernel: SharedKernel = {};

  for (const [project, config] of shared) {
    const layer = layerOf(config);
    if (
      (layer !== 'contracts' && layer !== 'infrastructure') ||
      platformOf(config) !== undefined
    ) {
      continue;
    }

    const owner = kernel[layer];
    if (owner) {
      warning(
        `Projects "${owner.project}" and "${project}" are both tagged ` +
          `"${LibraryScope.Shared}" and "type:${layer}" with no platform; ` +
          `using "${owner.project}" (TD-0020 allows one library per layer).`,
      );
      continue;
    }

    kernel[layer] = describeLibrary(
      tree,
      undefined,
      project,
      config,
      layer,
      undefined,
      aliases,
    );
  }

  return kernel;
}

function layerOf(config: ProjectConfiguration): ContextLayer | undefined {
  for (const tag of config.tags ?? []) {
    const layer = LAYER_BY_TYPE_TAG.get(tag);
    if (layer) {
      return layer;
    }
  }

  return undefined;
}

function platformOf(config: ProjectConfiguration): PlatformOption | undefined {
  const tags = config.tags ?? [];
  const platform = PLATFORM_TAGS.find((tag) => tags.includes(tag));

  return platform ? platformOptionFromLibrary(platform) : undefined;
}

/**
 * One library as the element generators need it; `domain` is `undefined` for
 * a shared library, which has no context module to look up.
 */
function describeLibrary(
  tree: Tree,
  domain: string | undefined,
  project: string,
  config: ProjectConfiguration,
  layer: ContextLayer,
  platform: PlatformOption | undefined,
  aliases: ReadonlyMap<string, string>,
): ContextLibrary {
  const sourceRoot = config.sourceRoot ?? joinPathFragments(config.root, 'src');
  const barrel = joinPathFragments(sourceRoot, 'index.ts');
  const modulePath =
    domain === undefined
      ? undefined
      : modulePathOf(tree, domain, sourceRoot, layer, platform);

  return {
    project,
    layer,
    root: config.root,
    sourceRoot,
    barrel,
    importPath: importPathOf(tree, project, config, aliases),
    ...(platform ? { platform } : {}),
    ...(modulePath ? { modulePath } : {}),
  };
}

/** The file name the `domain` generator gives the module of `layer` (CLAUDE §7). */
function conventionalModuleName(
  domain: string,
  layer: ContextLayer,
  platform: PlatformOption | undefined,
): string | undefined {
  switch (layer) {
    case 'core':
      return `${domain}-core.module.ts`;
    case 'features':
      return `${domain}-features.module.ts`;
    case 'infrastructure':
      return platform
        ? `${domain}-infrastructure-${platform}.module.ts`
        : undefined;
    default:
      return undefined;
  }
}

/**
 * The library's module file: the conventional name when it exists, else the
 * only `*.module.ts` in `<sourceRoot>/lib`, else `undefined`.
 */
function modulePathOf(
  tree: Tree,
  domain: string,
  sourceRoot: string,
  layer: ContextLayer,
  platform: PlatformOption | undefined,
): string | undefined {
  if (layer !== 'core' && layer !== 'features' && layer !== 'infrastructure') {
    return undefined;
  }

  const libDirectory = joinPathFragments(sourceRoot, 'lib');
  const conventional = conventionalModuleName(domain, layer, platform);
  if (conventional) {
    const path = joinPathFragments(libDirectory, conventional);
    if (tree.exists(path)) {
      return path;
    }
  }

  const modules = tree
    .children(libDirectory)
    .filter((child) => child.endsWith('.module.ts'))
    .filter((child) => tree.isFile(joinPathFragments(libDirectory, child)));

  return modules.length === 1
    ? joinPathFragments(libDirectory, modules[0])
    : undefined;
}

/**
 * What other libraries and applications import a library by: its manifest
 * name, else the root tsconfig alias of its barrel, else the project name.
 * The one definition the composition root and the element generators share
 * (ADR-0015).
 */
export function importPathOf(
  tree: Tree,
  projectName: string,
  project: ProjectConfiguration,
  aliases: ReadonlyMap<string, string>,
): string {
  const sourceRoot =
    project.sourceRoot ?? joinPathFragments(project.root, 'src');
  return (
    packageName(tree, project) ??
    aliases.get(joinPathFragments(sourceRoot, 'index.ts')) ??
    projectName
  );
}

/**
 * The import path of a library when the workspace links through
 * package-manager workspaces: its `package.json` name, when it has a manifest
 * with one.
 */
export function packageName(
  tree: Tree,
  config: ProjectConfiguration,
): string | undefined {
  const manifest = joinPathFragments(config.root, 'package.json');
  if (!tree.exists(manifest)) {
    return undefined;
  }

  return readJson<{ name?: string }>(tree, manifest).name;
}

/**
 * Barrel file → import alias, from the `paths` of the root tsconfig: what an
 * integrated workspace imports a library by. `@nx/js` registers
 * `@<npmScope>/<name>` → `<root>/src/index.ts` there, and the alias need not
 * equal the project name, so the alias is read rather than assumed.
 */
export function pathAliases(tree: Tree): Map<string, string> {
  const aliases = new Map<string, string>();
  const file = ROOT_TSCONFIG_FILES.find((name) => tree.exists(name));
  if (!file) {
    return aliases;
  }

  const paths =
    readJson<{ compilerOptions?: { paths?: Record<string, string[]> } }>(
      tree,
      file,
    ).compilerOptions?.paths ?? {};

  for (const [alias, targets] of Object.entries(paths)) {
    for (const target of targets) {
      const barrel = joinPathFragments(target);
      if (!aliases.has(barrel)) {
        aliases.set(barrel, alias);
      }
    }
  }

  return aliases;
}
