import {
  joinPathFragments,
  ProjectConfiguration,
  readJson,
  TargetConfiguration,
  Tree,
} from '@nx/devkit';

import { LibraryPlatform } from '../types';

/**
 * The outcome of {@link classifyAppPlatform}: the platform an application runs
 * on (or `undefined` when nothing decides it), where the answer came from, and
 * a human-readable reason the caller can log.
 */
export interface AppPlatformClassification {
  platform: LibraryPlatform | undefined;
  source: 'config' | 'preset' | 'none';
  reason: string;
}

type AppProject = Pick<ProjectConfiguration, 'root' | 'targets'>;

type Detector = (tree: Tree, project: AppProject) => string | undefined;

const CONFIG_EXTENSIONS = ['js', 'cjs', 'mjs', 'ts', 'cts', 'mts'];

/**
 * Classifies an application by the order TD-0021 fixes: React Native signs
 * (→ native), then Node signs (→ node), then browser signs (→ web), then the
 * workspace preset. The first sign found wins. A pure read of the `Tree`: it
 * writes nothing and logs nothing, so the caller decides how to report the
 * reason (a warning when the result is unclassified).
 */
export function classifyAppPlatform(
  tree: Tree,
  project: AppProject,
  preset?: string,
): AppPlatformClassification {
  const detectors: ReadonlyArray<[LibraryPlatform, Detector]> = [
    [LibraryPlatform.Native, detectNative],
    [LibraryPlatform.Node, detectNode],
    [LibraryPlatform.Web, detectWeb],
  ];

  for (const [platform, detect] of detectors) {
    const reason = detect(tree, project);
    if (reason !== undefined) {
      return { platform, source: 'config', reason };
    }
  }

  const fromPreset = platformFromPreset(preset);
  if (fromPreset !== undefined) {
    return {
      platform: fromPreset,
      source: 'preset',
      reason: `preset '${preset}'`,
    };
  }

  return {
    platform: undefined,
    source: 'none',
    reason:
      preset === undefined
        ? 'no platform sign and no preset'
        : `no platform sign and preset '${preset}'`,
  };
}

function detectNative(tree: Tree, project: AppProject): string | undefined {
  return (
    findExecutor(project, (e) =>
      ['@nx/react-native:', '@nx/expo:'].some((p) => e.startsWith(p)),
    ) ??
    findConfigFile(tree, project.root, 'metro.config') ??
    findManifestDependency(tree, project.root, ['react-native', 'expo'])
  );
}

function detectNode(tree: Tree, project: AppProject): string | undefined {
  return (
    findExecutor(
      project,
      (e) => e.startsWith('@nx/node:') || e === '@nx/js:node',
    ) ??
    findBundlerTarget(project, 'node') ??
    findBundlerConfig(tree, project.root, 'node') ??
    findManifestDependency(tree, project.root, ['@nestjs/core'])
  );
}

function detectWeb(tree: Tree, project: AppProject): string | undefined {
  return (
    findExecutor(project, (e) =>
      ['@nx/vite:', '@nx/web:'].some((p) => e.startsWith(p)),
    ) ??
    findBundlerTarget(project, 'web') ??
    findBundlerConfig(tree, project.root, 'web') ??
    findConfigFile(tree, project.root, 'vite.config') ??
    findFile(tree, [
      joinPathFragments(project.root, 'index.html'),
      joinPathFragments(project.root, 'src', 'index.html'),
    ])
  );
}

/**
 * The platform a workspace `--preset` implies (TD-0021): `react`, `vue` and
 * `lit` → `platform:web`; `react-native` → `platform:native`; `none`, an
 * unknown value or no preset → no platform tag (`undefined`). Shared by the
 * application classifier and the library generators.
 */
export function platformFromPreset(
  preset: string | undefined,
): LibraryPlatform | undefined {
  switch (preset) {
    case 'react-native':
      return LibraryPlatform.Native;
    case 'react':
    case 'vue':
    case 'lit':
      return LibraryPlatform.Web;
    default:
      return undefined;
  }
}

function targetsOf(project: AppProject): Array<[string, TargetConfiguration]> {
  return Object.entries(project.targets ?? {});
}

function findExecutor(
  project: AppProject,
  matches: (executor: string) => boolean,
): string | undefined {
  for (const [name, target] of targetsOf(project)) {
    if (target.executor !== undefined && matches(target.executor)) {
      return `executor ${target.executor} (target ${name})`;
    }
  }
  return undefined;
}

/**
 * Webpack and rspack declare the run-time in `options.target`, esbuild in
 * `options.platform`. Only an explicit value counts as a sign (see the plan's
 * reading of TD-0021: a missing `target` is not taken for `web`).
 */
function findBundlerTarget(
  project: AppProject,
  value: 'node' | 'web',
): string | undefined {
  const bundlers: Array<[string, string]> = [
    ['@nx/webpack:webpack', 'target'],
    ['@nx/rspack:rspack', 'target'],
  ];
  if (value === 'node') {
    bundlers.push(['@nx/esbuild:esbuild', 'platform']);
  }

  for (const [name, target] of targetsOf(project)) {
    for (const [executor, option] of bundlers) {
      if (
        target.executor === executor &&
        readStringOption(target, option) === value
      ) {
        return `executor ${executor} with ${option} '${value}' (target ${name})`;
      }
    }
  }
  return undefined;
}

/** The config files Nx infers a webpack or rspack build task from. */
const BUNDLER_CONFIGS = ['webpack.config', 'rspack.config'];

/**
 * With inferred tasks (the `@nx/webpack/plugin`, `@nx/rspack/plugin`) a
 * build target names no executor options: the run-time is set in the config
 * file, `target: 'node'` or `target: 'web'` (as the `NxAppWebpackPlugin` /
 * `NxAppRspackPlugin` option or webpack's own key). Only an explicit value
 * counts, as for an executor's options.
 */
function findBundlerConfig(
  tree: Tree,
  root: string,
  value: 'node' | 'web',
): string | undefined {
  const pattern = new RegExp(`\\btarget\\s*:\\s*['"\`]${value}['"\`]`);

  for (const base of BUNDLER_CONFIGS) {
    for (const ext of CONFIG_EXTENSIONS) {
      const path = joinPathFragments(root, `${base}.${ext}`);
      if (tree.isFile(path) && pattern.test(tree.read(path, 'utf-8') ?? '')) {
        return `file ${path} with target '${value}'`;
      }
    }
  }
  return undefined;
}

function readStringOption(
  target: TargetConfiguration,
  option: string,
): string | undefined {
  const options: unknown = target.options;
  if (typeof options !== 'object' || options === null) {
    return undefined;
  }
  const value: unknown = Reflect.get(options, option);
  return typeof value === 'string' ? value : undefined;
}

function findConfigFile(
  tree: Tree,
  root: string,
  base: string,
): string | undefined {
  return findFile(
    tree,
    CONFIG_EXTENSIONS.map((ext) => joinPathFragments(root, `${base}.${ext}`)),
  );
}

function findFile(tree: Tree, paths: readonly string[]): string | undefined {
  const found = paths.find((path) => tree.isFile(path));
  return found === undefined ? undefined : `file ${found}`;
}

function findManifestDependency(
  tree: Tree,
  root: string,
  names: readonly string[],
): string | undefined {
  const manifestPath = joinPathFragments(root, 'package.json');
  if (!tree.isFile(manifestPath)) {
    return undefined;
  }
  const manifest = readJson<{
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  }>(tree, manifestPath);
  const deps = { ...manifest.devDependencies, ...manifest.dependencies };
  const name = names.find((n) => n in deps);
  return name === undefined
    ? undefined
    : `dependency ${name} in ${manifestPath}`;
}
