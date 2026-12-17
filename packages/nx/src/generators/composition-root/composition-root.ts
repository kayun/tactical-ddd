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
} from '../init/module-boundaries';
import { LibraryPlatform, LibraryType } from '../../types';
import { classifyAppPlatform } from '../../utils/classify-app-platform';
import {
  addMissingDepConstraints,
  applyDepConstraints,
  applyNodeBuiltinsBlock,
} from '../../utils/eslint-module-boundaries';
import { info, warning } from '../../utils/logger';
import { addProjectTags } from '../../utils/project-tags';
import { declaredPackages } from '../../utils/declared-packages';
import {
  INVERSIFY_PACKAGE,
  inversifyRuntimeDependencies,
  inversifyVersion,
} from '../../utils/inversify-runtime';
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

  const domains = discoverDomains(tree, projects);
  const target = joinPathFragments(
    app.sourceRoot ?? joinPathFragments(app.root, 'src'),
    'composition-root.ts',
  );

  const modules = domains.flatMap((domain) => [
    ...(domain.corePackage ? [domain.coreModule] : []),
    ...(domain.featuresPackage ? [domain.featuresModule] : []),
  ]);
  const startHooks = domains
    .filter((domain) => domain.corePackage)
    .map((domain) => domain.startHook);

  if (tree.exists(target)) {
    // The file is the application's own wiring once it exists — bindings, config
    // objects, overrides — so it is never regenerated. Say what a fresh one
    // would load that this one does not, so a new domain is not forgotten.
    const content = tree.read(target, 'utf-8') ?? '';
    const missing = modules.filter((module) => !content.includes(module));

    warning(
      missing.length > 0
        ? `${target} already exists and was left untouched. It does not load: ${missing.join(', ')}. Add the missing modules (and their start hooks) by hand.`
        : `${target} already exists and was left untouched.`,
    );
  } else {
    // Written next to the sources, whatever the project's `sourceRoot` is —
    // the same path the existence check above looks at.
    generateFiles(tree, resolve(__dirname, 'files/src'), dirname(target), {
      domains,
      modules,
      startHooks,
    });
  }

  const tasks: GeneratorCallback[] = [];

  // The workspace manifest is read once for both decisions below.
  const declared = declaredPackages(tree);

  // The root creates the one `Container`, so the workspace needs the package —
  // on the same terms as everywhere else: only when it manages no version yet.
  const container = inversifyRuntimeDependencies(tree, declared);
  if (Object.keys(container).length > 0) {
    tasks.push(addDependenciesToPackageJson(tree, container, {}));
  }

  // An application manifest (package-manager workspaces) lists what the root
  // imports, so `@nx/dependency-checks` has nothing to report. The sibling
  // libraries are declared through the workspace protocol (`workspace:*`, or
  // `*` under npm), never at their manifest version: they are linked, not
  // published.
  if (tree.exists(`${app.root}/package.json`)) {
    const range = workspacePackageRange(tree);
    const dependencies: Record<string, string> = {
      [INVERSIFY_PACKAGE]: inversifyVersion(tree, declared),
    };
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

  const platform = tagApplication(tree, options.project, app, options.preset);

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

  // The `type:app` entry is written through the replacing merge, as `init`
  // writes it (TD-0018), so a workspace set up before it gets it too. The
  // platform entries are added only when missing, so a workspace's own keys
  // on them survive (TD-0021). The guard keeps a workspace without an ESLint
  // config from being warned twice.
  if (applyDepConstraints(tree, [APP_DEP_CONSTRAINT])) {
    addMissingDepConstraints(tree, PLATFORM_DEP_CONSTRAINTS);
  }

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
 */
export function discoverDomains(
  tree: Tree,
  projects: Map<string, ProjectConfiguration>,
): DomainModules[] {
  const byDomain = new Map<string, DomainModules>();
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
        : undefined;

    if (!layer) {
      continue;
    }

    const name = domainTag.slice('domain:'.length);
    const barrel = joinPathFragments(
      project.sourceRoot ?? joinPathFragments(project.root, 'src'),
      'index.ts',
    );
    const exportsModule = (tree.read(barrel, 'utf-8') ?? '').includes(
      `-${layer}.module`,
    );

    if (!exportsModule) {
      continue;
    }

    const variants = names(name);
    const entry = byDomain.get(name) ?? {
      name,
      coreModule: `${variants.propertyName}CoreModule`,
      startHook: `start${variants.className}`,
      featuresModule: `${variants.propertyName}FeaturesModule`,
    };
    const importPath =
      packageName(tree, project) ?? aliases.get(barrel) ?? projectName;

    if (layer === 'core') {
      entry.corePackage = importPath;
    } else {
      entry.featuresPackage = importPath;
    }

    byDomain.set(name, entry);
  }

  return [...byDomain.values()].sort((a, b) => a.name.localeCompare(b.name));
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
