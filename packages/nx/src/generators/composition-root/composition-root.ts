import {
  addDependenciesToPackageJson,
  formatFiles,
  generateFiles,
  getProjects,
  joinPathFragments,
  names,
  readJson,
  runTasksInSerial,
  updateJson,
  type GeneratorCallback,
  type ProjectConfiguration,
  type Tree,
} from '@nx/devkit';
import { dirname, resolve } from 'path';

import type { CompositionRootGeneratorSchema } from './schema';
import {
  APP_DEP_CONSTRAINT,
  PLATFORM_DEP_CONSTRAINTS,
  extendBoundaryRule,
} from '../init/module-boundaries';
import { compositionRootPath } from '../../utils/composition-root-path';
import { LibraryPlatform, LibraryScope, LibraryType } from '../../types';
import { classifyAppPlatform } from '../../utils/classify-app-platform';
import { applyNodeBuiltinsBlock } from '../../utils/eslint-module-boundaries';
import { info, warning } from '../../utils/logger';
import { addProjectTags } from '../../utils/project-tags';
import {
  CORE_PACKAGE,
  coreRuntimeDependencies,
  coreVersion,
} from '../../utils/core-runtime';
import { declareDependencies } from '../../utils/declare-dependencies';
import { declaredPackages } from '../../utils/declared-packages';
import {
  APPLICATION_TSCONFIGS,
  applyDecoratorCompilerOptions,
} from '../../utils/decorator-compiler-options';
import {
  INVERSIFY_PACKAGE,
  inversifyRuntimeDependencies,
  inversifyVersion,
} from '../../utils/inversify-runtime';
import {
  applyContainerJestTransform,
  JEST_CONFIG_FILES,
} from '../../utils/jest-container-transform';
import { workspacePackageRange } from '../../utils/workspace-package-range';

/** What the composition root loads from one domain (TD-0017). */
export interface DomainModules {
  /** The `domain:<name>` tag value. */
  name: string;
  /** Import path of the `core` library, when its barrel exports a module. */
  corePackage?: string;
  coreModule: string;
  startHook: string;
  /** Import path of the `features` library, when its barrel exports a module. */
  featuresPackage?: string;
  featuresModule: string;
  /**
   * Import path of the `contracts` library, when its barrel exports the facade
   * interface and with it the `<Name>Facade.$` token.
   */
  contractsPackage?: string;
  /** The facade token's name: `<Name>Facade`, as the `domain` generator names it. */
  facade: string;
}

/** A facade token the root's spec resolves, and the package it is imported from. */
export interface FacadeToken {
  facade: string;
  contractsPackage: string;
}

export async function compositionRootGenerator(
  tree: Tree,
  options: CompositionRootGeneratorSchema,
): Promise<GeneratorCallback> {
  const projects = getProjects(tree);
  const app = projects.get(options.project);

  if (!app) {
    throw new Error(
      `Project "${options.project}" does not exist. The composition root belongs to an application project — create it first (e.g. \`nx g @nx/react:application\`).`,
    );
  }

  if (app.projectType !== 'application') {
    throw new Error(
      `Project "${options.project}" is a ${app.projectType ?? 'library'}, not an application. Exactly one Container exists per application (TD-0017), so the composition root is generated into an application project.`,
    );
  }

  // The platform comes first: it decides which `features` library of a context
  // this application may load (TD-0020, TD-0021).
  const platform = tagApplication(tree, options.project, app, options.preset);
  const domains = discoverDomains(tree, projects, platform);
  const sharedContractsPackage = discoverSharedContracts(tree, projects);
  // The transport is bound live only when its port's token is importable too:
  // `HttpTransport.$` lives in the shared contracts (TD-0026).
  const sharedInfrastructurePackage =
    sharedContractsPackage === undefined
      ? undefined
      : discoverFetchHttpTransport(tree, projects);
  const target = compositionRootPath(app);

  const tasks: GeneratorCallback[] = [];

  // Every core module first, in context order (alphabetical), then every
  // features module. A core module may bind interceptors on
  // `HttpInterceptor.$`, and their load order is their chain order (TD-0027);
  // a features module binds only screen-flow factories, so it follows.
  const modules = [
    ...domains.flatMap((domain) =>
      domain.corePackage ? [domain.coreModule] : [],
    ),
    ...domains.flatMap((domain) =>
      domain.featuresPackage ? [domain.featuresModule] : [],
    ),
  ];
  const startHooks = domains
    .filter((domain) => domain.corePackage)
    .map((domain) => domain.startHook);

  const created = !tree.exists(target);

  if (!created) {
    // The file is the application's own wiring once it exists — bindings, config
    // objects, overrides — so it is never regenerated. Say what a fresh one
    // would load that this one does not, so a new domain is not forgotten.
    const content = tree.read(target, 'utf-8') ?? '';
    const missing = modules.filter((module) => !content.includes(module));
    // A root written before TD-0022 has no bus; it is not rewritten, so the
    // record's three lines are named for the user to add.
    const busHint = content.includes('EventBus.$')
      ? ''
      : ` Bind the event bus by hand: one DomainEventBus<AppEvent> with onError, container.bind(EventBus.$).toConstantValue(bus) before container.load (TD-0022).`;

    warning(
      missing.length > 0
        ? `${target} already exists and was left untouched. It does not load: ${missing.join(', ')}. Add the missing modules (and their start hooks) by hand.${busHint}`
        : `${target} already exists and was left untouched.${busHint}`,
    );
  } else {
    if (sharedContractsPackage === undefined) {
      // CLAUDE §7.3: the bus token lives in the shared contracts library. The
      // bus lines are written commented out so the root still compiles.
      warning(
        `libs/shared/contracts (a project tagged ${LibraryScope.Shared}, ${LibraryType.Contracts}) was not found: the event bus in ${target} is commented out. Run the shared-kernel generator, then uncomment it (TD-0022).`,
      );
    }

    // Written next to the sources, whatever the project's `sourceRoot` is —
    // the same path the existence check above looks at.
    generateFiles(tree, resolve(__dirname, 'files/src'), dirname(target), {
      domains,
      modules,
      startHooks,
      sharedContractsPackage: sharedContractsPackage ?? '',
      sharedInfrastructurePackage: sharedInfrastructurePackage ?? '',
    });

    if (sharedInfrastructurePackage !== undefined) {
      info(
        `${target} binds HttpTransport.$ to FetchHttpTransport from ${sharedInfrastructurePackage}: set the baseUrl of its FetchHttpTransportConfigPort binding (TD-0026).`,
      );
    }

    // The root imports inversify (ESM, `exports` only) and compiles the
    // domains' decorated `core` classes, so the application's tsconfigs need
    // what `domain` gives `core`: decorators, their metadata and an
    // `exports`-aware `moduleResolution` (TD-0017). Without it an application
    // that inherits `moduleResolution: node` (an Nx 22 Node app) cannot
    // resolve `inversify`.
    applyDecoratorCompilerOptions(tree, app.root, APPLICATION_TSCONFIGS);

    // The spec comes with a new root only; when it is written, and when it is
    // skipped, is ADR-0009's rule.
    const installTransform = writeRootSpec(tree, options.project, app, {
      target,
      domains,
      kernel: sharedContractsPackage !== undefined,
    });
    if (installTransform) {
      tasks.push(installTransform);
    }
  }

  // The workspace manifest is read once for every decision below.
  const declared = declaredPackages(tree);

  // The root creates the one `Container`, so the workspace needs the package —
  // on the same terms as everywhere else: only when it manages no version yet.
  // The kernel is added the same way, only when it is absent so a pinned range
  // is never bumped (TD-0017), and only when the bus is live: without a shared
  // contracts library the root's kernel import is commented out (TD-0022).
  const workspaceDependencies = {
    ...inversifyRuntimeDependencies(tree, declared),
    ...(sharedContractsPackage !== undefined
      ? coreRuntimeDependencies(tree, declared)
      : {}),
  };
  if (Object.keys(workspaceDependencies).length > 0) {
    tasks.push(addDependenciesToPackageJson(tree, workspaceDependencies, {}));
  }

  // An application manifest (package-manager workspaces) lists what the root
  // imports, so `@nx/dependency-checks` has nothing to report. The sibling
  // libraries are declared through the workspace protocol (`workspace:*`, or
  // `*` under npm), never at their manifest version: they are linked, not
  // published. Only for a root this run wrote: an existing root is the
  // application's own, and what it imports is not this generator's to guess
  // (TD-0017).
  if (created && tree.exists(`${app.root}/package.json`)) {
    const range = workspacePackageRange(tree);
    const dependencies: Record<string, string> = {
      [INVERSIFY_PACKAGE]: inversifyVersion(tree, declared),
    };
    // The bus is live only with a shared contracts library; the root then
    // imports `DomainEventBus` from the kernel and `EventBus` from the
    // contracts (TD-0022), so both are declared as TD-0017 declares the others.
    if (sharedContractsPackage !== undefined) {
      dependencies[CORE_PACKAGE] = coreVersion(tree, declared);
      dependencies[sharedContractsPackage] = range;
    }
    // The live transport binding imports the shared infrastructure (TD-0026).
    if (sharedInfrastructurePackage !== undefined) {
      dependencies[sharedInfrastructurePackage] = range;
    }
    for (const domain of domains) {
      for (const pkg of [domain.corePackage, domain.featuresPackage]) {
        if (pkg) {
          dependencies[pkg] = range;
        }
      }
    }
    updateJson(tree, `${app.root}/package.json`, (pkg) => {
      pkg.dependencies = { ...pkg.dependencies, ...dependencies };
      return pkg;
    });
  }

  // A browser or React Native bundle cannot load a Node built-in, so the app's
  // own ESLint config rejects `node:*` imports (TD-0021). An app without its
  // own config is allowed: the record asks for the block "with an ESLint config".
  if (
    (platform === LibraryPlatform.Web || platform === LibraryPlatform.Native) &&
    !applyNodeBuiltinsBlock(tree, app.root)
  ) {
    info(
      `${options.project} has no ESLint config: the TD-0021 node:* block was not added.`,
    );
  }

  // The `type:app` entry and the platform entries (TD-0018, TD-0021). Only
  // adds, as `init` does, so a workspace set up before them gets them and a
  // workspace's own tags and keys on them survive (ADR-0012).
  extendBoundaryRule(tree, [APP_DEP_CONSTRAINT, ...PLATFORM_DEP_CONSTRAINTS]);

  logMountingSnippet(options.preset);

  await formatFiles(tree);

  return runTasksInSerial(...tasks);
}

const PLATFORMS: readonly LibraryPlatform[] = Object.values(LibraryPlatform);
const PLATFORM_TAGS: readonly string[] = PLATFORMS;

/**
 * Tags the application `type:app` (TD-0018) and, when it carries no platform
 * tag yet, `platform:<p>` from its configuration or the preset (TD-0021). A
 * tag is never removed: an existing platform tag is kept, and a configuration
 * that reads otherwise is only reported.
 *
 * Returns the platform the application carries afterwards — the tag it already
 * had, else the one just added — or `undefined` when it has none.
 */
function tagApplication(
  tree: Tree,
  projectName: string,
  app: ProjectConfiguration,
  preset: CompositionRootGeneratorSchema['preset'],
): LibraryPlatform | undefined {
  const current = app.tags ?? [];
  const existing = PLATFORMS.find((platform) => current.includes(platform));
  const classification = classifyAppPlatform(tree, app, preset);
  const tags: string[] = [LibraryType.App];

  if (existing !== undefined) {
    if (
      classification.platform !== undefined &&
      classification.platform !== existing
    ) {
      warning(
        `${projectName} keeps ${existing}; its configuration reads as ${classification.platform} (${classification.reason}). The tag was not changed (TD-0021).`,
      );
    }
  } else if (classification.platform !== undefined) {
    tags.push(classification.platform);
  } else {
    warning(
      `${projectName} was not tagged with a platform: ${classification.reason}. Add platform:node, platform:web or platform:native to it by hand (TD-0021).`,
    );
  }

  const added = addProjectTags(tree, app, tags);

  if (added.length > 0) {
    const platform = added.find((tag) => PLATFORM_TAGS.includes(tag));
    info(
      platform === undefined
        ? `${projectName} tagged ${added.join(', ')}.`
        : `${projectName} tagged ${added.join(', ')} (${platform} from ${classification.reason}).`,
    );
  }

  return existing ?? classification.platform;
}

/**
 * Every domain whose `core` or `features` library exports a container module:
 * projects tagged `type:core`/`type:features` plus `domain:<name>`, whose
 * barrel re-exports a `-core.module`/`-features.module` file. A library tagged
 * but not yet exporting a module (a hand-written one, or one generated before
 * TD-0017) is skipped rather than imported for a symbol it does not have.
 *
 * `core` has no platform, so every application loads it. A `features` library
 * is loaded only by an application of its platform (TD-0020, TD-0021): one
 * tagged with another `platform:*` is left out and named in the log, because
 * the platform constraint would reject its import. A context has at most one
 * `features` library per platform; `appPlatform` picks it. Without
 * `appPlatform` (an application nothing classified) a context's only
 * `features` library is loaded, and several are left out with a warning —
 * nothing says which one this application runs.
 *
 * A domain's `contracts` library is recorded beside them when its barrel
 * re-exports a `-facade.interface` file: the root does not import it, its spec
 * does ({@link facadesToResolve}). It never makes a domain discovered: one
 * with neither module is still left out.
 */
export function discoverDomains(
  tree: Tree,
  projects: Map<string, ProjectConfiguration>,
  appPlatform?: LibraryPlatform,
): DomainModules[] {
  const byDomain = new Map<string, DomainModules>();
  const featuresByDomain = new Map<string, FeaturesCandidate[]>();
  const aliases = pathAliases(tree);

  for (const [projectName, project] of projects) {
    const tags = project.tags ?? [];
    const domainTag = tags.find((tag) => tag.startsWith('domain:'));

    if (!domainTag) {
      continue;
    }

    const layer = tags.includes(LibraryType.Core)
      ? 'core'
      : tags.includes(LibraryType.Features)
        ? 'features'
        : tags.includes(LibraryType.Contracts)
          ? 'contracts'
          : undefined;

    if (!layer) {
      continue;
    }

    const name = domainTag.slice('domain:'.length);
    const barrel = barrelOf(project);
    // What the barrel of a generated library re-exports: the container module
    // of `core`/`features`, the facade interface (and its token) of `contracts`.
    const exportsSubject = (tree.read(barrel, 'utf-8') ?? '').includes(
      layer === 'contracts' ? FACADE_INTERFACE_FILE : `-${layer}.module`,
    );

    if (!exportsSubject) {
      continue;
    }

    const variants = names(name);
    const entry = byDomain.get(name) ?? {
      name,
      coreModule: `${variants.propertyName}CoreModule`,
      startHook: `start${variants.className}`,
      featuresModule: `${variants.propertyName}FeaturesModule`,
      facade: names(`${name}Facade`).className,
    };
    const importPath = importPathOf(tree, projectName, project, aliases);

    if (layer === 'core') {
      entry.corePackage = importPath;
    } else if (layer === 'contracts') {
      entry.contractsPackage = importPath;
    } else {
      featuresByDomain.set(name, [
        ...(featuresByDomain.get(name) ?? []),
        {
          importPath,
          root: project.root,
          platform: PLATFORMS.find((platform) => tags.includes(platform)),
        },
      ]);
    }

    byDomain.set(name, entry);
  }

  for (const [name, candidates] of featuresByDomain) {
    const entry = byDomain.get(name);

    if (entry) {
      entry.featuresPackage = chooseFeatures(name, candidates, appPlatform);
    }
  }

  return [...byDomain.values()]
    .filter((domain) => domain.corePackage ?? domain.featuresPackage)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** What the barrel of a generated `contracts` library names its facade file by. */
const FACADE_INTERFACE_FILE = '-facade.interface';

/**
 * The facade tokens the spec of the root resolves (TD-0003, ADR-0009): one per domain
 * whose `core` module the root loads — that module is what binds
 * `<Name>Facade.$` — and whose `contracts` library exports the token. A domain
 * loaded for its `features` module only binds no facade, so it is left out.
 */
export function facadesToResolve(domains: DomainModules[]): FacadeToken[] {
  return domains.flatMap(({ corePackage, contractsPackage, facade }) =>
    corePackage !== undefined && contractsPackage !== undefined
      ? [{ facade, contractsPackage }]
      : [],
  );
}

/** A `features` library of a context that exports a container module. */
interface FeaturesCandidate {
  importPath: string;
  root: string;
  /** Its `platform:*` tag; none under a hand-made, platform-free library. */
  platform: LibraryPlatform | undefined;
}

/**
 * The one `features` library of a context an application of `appPlatform`
 * loads, or `undefined` when none fits. The choice never depends on the order
 * projects are read in: the library tagged with the application's platform
 * wins over a platform-free one, then the first by root.
 */
function chooseFeatures(
  domain: string,
  candidates: FeaturesCandidate[],
  appPlatform: LibraryPlatform | undefined,
): string | undefined {
  const sorted = [...candidates].sort((a, b) => a.root.localeCompare(b.root));
  const describe = (list: FeaturesCandidate[]): string =>
    list
      .map(({ importPath, platform }) =>
        platform === undefined ? importPath : `${importPath} (${platform})`,
      )
      .join(', ');

  if (appPlatform === undefined) {
    if (sorted.length > 1) {
      warning(
        `${domain} has several features libraries — ${describe(sorted)} — and the application carries no platform tag: none was loaded. Tag the application platform:node, platform:web or platform:native and run the generator again, or load one by hand (TD-0021).`,
      );
      return undefined;
    }

    return sorted[0]?.importPath;
  }

  const foreign = sorted.filter(
    ({ platform }) => platform !== undefined && platform !== appPlatform,
  );
  if (foreign.length > 0) {
    info(
      `Not loaded into a ${appPlatform} application: ${describe(foreign)} (TD-0021).`,
    );
  }

  const chosen =
    sorted.find(({ platform }) => platform === appPlatform) ??
    sorted.find(({ platform }) => platform === undefined);

  return chosen?.importPath;
}

/**
 * The import path of the shared contracts library — the project tagged
 * `scope:shared` and `type:contracts` (CLAUDE §7), which holds the
 * `EventBus.$` token (TD-0022) — or `undefined` when the workspace has none.
 * When several carry both tags, `libs/shared/contracts` wins, else the first
 * by root, so the choice does not depend on the order projects are read in.
 */
export function discoverSharedContracts(
  tree: Tree,
  projects: Map<string, ProjectConfiguration>,
): string | undefined {
  const chosen = sharedProject(
    projects,
    LibraryType.Contracts,
    SHARED_CONTRACTS_ROOT,
  );

  if (!chosen) {
    return undefined;
  }

  const [projectName, project] = chosen;
  return importPathOf(tree, projectName, project, pathAliases(tree));
}

/**
 * The import path of the platform-free shared infrastructure library when it
 * holds the `FetchHttpTransport` the shared-kernel generator writes there
 * (TD-0026) — the adapter file sits in `src/lib/` and the barrel exports it —
 * or `undefined` otherwise. The library is the project tagged `scope:shared`
 * and `type:infrastructure` with no `platform:*` tag; `libs/shared/infrastructure`
 * wins over others, then the first by root.
 */
export function discoverFetchHttpTransport(
  tree: Tree,
  projects: Map<string, ProjectConfiguration>,
): string | undefined {
  const chosen = sharedProject(
    projects,
    LibraryType.Infrastructure,
    SHARED_INFRASTRUCTURE_ROOT,
  );

  if (!chosen) {
    return undefined;
  }

  const [projectName, project] = chosen;
  const sourceRoot =
    project.sourceRoot ?? joinPathFragments(project.root, 'src');
  const adapter = joinPathFragments(
    sourceRoot,
    'lib',
    FETCH_HTTP_TRANSPORT_FILE,
  );

  if (
    !tree.isFile(`${adapter}.ts`) ||
    !(tree.read(barrelOf(project), 'utf-8') ?? '').includes(
      FETCH_HTTP_TRANSPORT_FILE,
    )
  ) {
    return undefined;
  }

  return importPathOf(tree, projectName, project, pathAliases(tree));
}

/**
 * The platform-free shared project of a `type:*` tag: tagged `scope:shared`
 * and `type`, with no `platform:*` tag. `preferredRoot` wins, else the first
 * by root, so the choice does not depend on the order projects are read in.
 */
function sharedProject(
  projects: Map<string, ProjectConfiguration>,
  type: LibraryType,
  preferredRoot: string,
): [string, ProjectConfiguration] | undefined {
  const candidates = [...projects]
    .filter(([, project]) => {
      const tags = project.tags ?? [];
      return (
        tags.includes(LibraryScope.Shared) &&
        tags.includes(type) &&
        !PLATFORM_TAGS.some((tag) => tags.includes(tag))
      );
    })
    .sort(([, a], [, b]) => a.root.localeCompare(b.root));

  return (
    candidates.find(([, project]) => project.root === preferredRoot) ??
    candidates[0]
  );
}

/** Where the shared-kernel generator puts the shared contracts (CLAUDE §7). */
const SHARED_CONTRACTS_ROOT = 'libs/shared/contracts';

/** Where the shared-kernel generator puts the platform-free adapters (CLAUDE §7). */
const SHARED_INFRASTRUCTURE_ROOT = 'libs/shared/infrastructure';

/** The adapter file the shared-kernel generator writes, without `.ts` (TD-0026). */
const FETCH_HTTP_TRANSPORT_FILE = 'fetch-http-transport.adapter';

/** The barrel file of a library: `<sourceRoot>/index.ts`. */
function barrelOf(project: ProjectConfiguration): string {
  return joinPathFragments(
    project.sourceRoot ?? joinPathFragments(project.root, 'src'),
    'index.ts',
  );
}

/**
 * What the application imports a library by: its manifest name, else the root
 * tsconfig alias of its barrel, else the project name.
 */
function importPathOf(
  tree: Tree,
  projectName: string,
  project: ProjectConfiguration,
  aliases: Map<string, string>,
): string {
  return (
    packageName(tree, project) ?? aliases.get(barrelOf(project)) ?? projectName
  );
}

/**
 * The import path of a library when the workspace links through
 * package-manager workspaces: its `package.json` name. Without a manifest the
 * path alias of the root tsconfig is the import path ({@link pathAliases});
 * the project name is the last resort.
 */
function packageName(
  tree: Tree,
  project: ProjectConfiguration,
): string | undefined {
  const manifest = `${project.root}/package.json`;

  if (!tree.exists(manifest)) {
    return undefined;
  }

  return readJson<{ name?: string }>(tree, manifest).name;
}

/** The root tsconfig files `@nx/js` registers path aliases in, in its order. */
const ROOT_TSCONFIG_FILES = ['tsconfig.base.json', 'tsconfig.json'];

/**
 * Barrel file → import alias, from the `paths` of the root tsconfig: what an
 * integrated workspace imports a library by. `@nx/js` registers
 * `@<npmScope>/<name>` → `<root>/src/index.ts` there, and the alias need not
 * equal the project name (a workspace with an `npmScope`, or a renamed
 * project), so the alias is read rather than assumed.
 */
function pathAliases(tree: Tree): Map<string, string> {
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

/** The test runner of an application, and whether its API is global. */
interface AppTestRunner {
  name: 'jest' | 'vitest';
  /** `describe`/`it`/`expect` need no import: jest always, vitest with `globals`. */
  globals: boolean;
}

/** Extensions Vite and Vitest read their config under. */
const VITE_CONFIG_EXTENSIONS = ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs'];

/** The `test` block that turns a Vite config into a Vitest one. */
const VITEST_BLOCK = /\btest\s*:/;

/** `globals: true` of a Vitest config. */
const VITEST_GLOBALS = /\bglobals\s*:\s*true\b/;

/**
 * The runner the application's specs run under, read from its configuration
 * through the `Tree`: a `jest.config.*`, else a `vitest.config.*`, else a
 * `vite.config.*` with a `test` block. Jest wins when both are present, as it
 * is the one a `test` target was set up for explicitly. `undefined` when the
 * application has no test configuration of either kind.
 */
export function appTestRunner(
  tree: Tree,
  appRoot: string,
): AppTestRunner | undefined {
  const config = (base: string, extensions: string[]): string | undefined =>
    extensions
      .map((extension) => joinPathFragments(appRoot, `${base}.${extension}`))
      .find((path) => tree.isFile(path));

  // The names `applyContainerJestTransform` edits: a config found here is one
  // the spec's transform can be written into.
  if (
    JEST_CONFIG_FILES.some((name) =>
      tree.isFile(joinPathFragments(appRoot, name)),
    )
  ) {
    return { name: 'jest', globals: true };
  }

  const vitestConfig = config('vitest.config', VITE_CONFIG_EXTENSIONS);

  if (vitestConfig !== undefined) {
    return {
      name: 'vitest',
      globals: VITEST_GLOBALS.test(tree.read(vitestConfig, 'utf-8') ?? ''),
    };
  }

  const viteConfig = config('vite.config', VITE_CONFIG_EXTENSIONS);
  const content =
    viteConfig === undefined ? '' : (tree.read(viteConfig, 'utf-8') ?? '');

  return VITEST_BLOCK.test(content)
    ? { name: 'vitest', globals: VITEST_GLOBALS.test(content) }
    : undefined;
}

/** The file name of the spec written beside the root (TD-0023). */
const ROOT_SPEC_FILE = 'composition-root.spec.ts';

/**
 * Writes `composition-root.spec.ts` beside a root this run created: it calls
 * `initAppContainer()`, resolves every `<Name>Facade.$` the root loads and
 * calls `dispose`, so a missing binding or two facades injecting each other
 * fails in CI (TD-0003).
 *
 * Written only when the application has a jest or vitest configuration, and
 * never over an existing file; either way one `info` line says why it was
 * skipped. With the spec the application's manifest declares the `contracts`
 * packages the spec imports — the root itself imports none of them
 * (ADR-0009). A jest application's config lets the root's ESM-only imports
 * through, the kernel included (ADR-0008, TD-0017). Returns the install
 * callback of that config change, if any.
 */
function writeRootSpec(
  tree: Tree,
  projectName: string,
  app: ProjectConfiguration,
  root: {
    /** Path of the root the spec sits beside. */
    target: string;
    domains: DomainModules[];
    /** The root imports the kernel as a value: its bus is live (TD-0022). */
    kernel: boolean;
  },
): GeneratorCallback | undefined {
  const directory = dirname(root.target);
  const specPath = joinPathFragments(directory, ROOT_SPEC_FILE);

  if (tree.exists(specPath)) {
    info(`${specPath} already exists and was left untouched.`);
    return undefined;
  }

  const runner = appTestRunner(tree, app.root);

  if (runner === undefined) {
    info(
      `${projectName} has no jest or vitest configuration: ${specPath} was not written.`,
    );
    return undefined;
  }

  const facades = facadesToResolve(root.domains);

  generateFiles(tree, resolve(__dirname, 'files/spec'), directory, {
    facades,
    runnerImport: runner.globals ? '' : runner.name,
    esm: isEsmPackage(tree, app.root),
  });

  // The root declares `core` and `features` of what it loads; the spec is the
  // one file of the application that imports a domain's `contracts`.
  const range = workspacePackageRange(tree);
  declareDependencies(
    tree,
    app.root,
    Object.fromEntries(
      facades.map(({ contractsPackage }) => [contractsPackage, range]),
    ),
  );

  return runner.name === 'jest'
    ? applyContainerJestTransform(tree, app.root, { kernel: root.kernel })
    : undefined;
}

/**
 * Whether the files of a project are ES modules to Node — its manifest says
 * `"type": "module"` — in which case a relative import names the emitted file,
 * extension included.
 */
function isEsmPackage(tree: Tree, projectRoot: string): boolean {
  const manifest = `${projectRoot}/package.json`;

  return (
    tree.exists(manifest) &&
    readJson<{ type?: string }>(tree, manifest).type === 'module'
  );
}

/**
 * Prints how the application hands the container to its component tree. The
 * entry file is the application's own and is never edited: where the provider
 * sits relative to routers, theme and error boundaries is a choice the
 * generator cannot make.
 */
function logMountingSnippet(
  preset: CompositionRootGeneratorSchema['preset'],
): void {
  switch (preset) {
    case 'react':
    case 'react-native':
      info(
        [
          'Mount the container once, at the top of the component tree:',
          "  import { DIProvider } from '@tactical-ddd/react';",
          "  import { initAppContainer } from './composition-root';",
          '  const app = initAppContainer();',
          '  <DIProvider container={app.container}><App /></DIProvider>',
          'Screens resolve a domain with its features hook (`use<Name>Facade()`).',
        ].join('\n'),
      );
      return;
    case 'vue':
      info(
        [
          'Install the container as a plugin when the app is created:',
          "  import { diPlugin } from '@tactical-ddd/vue';",
          "  import { initAppContainer } from './composition-root';",
          '  const app = initAppContainer();',
          '  createApp(App).use(diPlugin, { container: app.container }).mount("#root");',
          'Components resolve a domain with its features composable (`use<Name>Facade()`).',
        ].join('\n'),
      );
      return;
    case 'lit':
      info(
        [
          'Provide the container before the module that defines the root element is loaded:',
          "  import { provideContainer } from '@tactical-ddd/lit';",
          "  import { initAppContainer } from './composition-root';",
          '  const app = initAppContainer();',
          '  provideContainer(document.body, app.container);',
          "  await import('./app-root');",
          'Elements resolve a domain with its features controller (`new <Name>FacadeController(this)`).',
        ].join('\n'),
      );
      return;
    default:
      info(
        'Call `initAppContainer()` once at start-up and keep `dispose` for teardown.',
      );
  }
}

export default compositionRootGenerator;
