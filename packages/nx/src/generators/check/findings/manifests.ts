import { joinPathFragments, readJson, type Tree } from '@nx/devkit';

import {
  INVERSIFY_PACKAGE,
  isSupportedRange,
} from '../../../utils/inversify-runtime';
import { PLUGIN_PACKAGE } from '../../../utils/lint-rules';
import type { CheckContext } from '../context';
import type { Finding, FindingFunction } from '../finding';

/**
 * The check-column ids of the TD-0028 signal inventory this module reports,
 * one per `id` it emits; registered with `manifests` in `./index.ts`.
 */
export const ids = [
  'eslint-plugin-dev-dependency',
  'inversify-range',
  'no-inversify-react',
  'no-platform-entry-point',
] as const;

/** A finding this module emits: its `id` is one of {@link ids}. */
type Emitted = Finding<(typeof ids)[number]>;

/** The binding TD-0017 replaces with `useInjection` over the app's container. */
const INVERSIFY_REACT_PACKAGE = 'inversify-react';

/** The dependency fields a manifest declares packages in. */
const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
] as const;

/** The last segment of an `exports` subpath that names a platform entry (TD-0020). */
const PLATFORM_ENTRIES: readonly string[] = ['node', 'web', 'native'];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** One manifest the findings read: who reports it, where, and its JSON. */
interface Manifest {
  project: string;
  file: string;
  json: Record<string, unknown>;
  /** Whether it belongs to a `scope:shared`, `type:infrastructure` project. */
  sharedInfrastructure: boolean;
}

/**
 * Reads a manifest; a file that does not parse is skipped, since the context
 * already lists it in `unreadable`.
 */
function readManifest(
  tree: Tree,
  file: string,
): Record<string, unknown> | undefined {
  if (!tree.exists(file)) {
    return undefined;
  }
  try {
    const json: unknown = readJson(tree, file);
    return isRecord(json) ? json : undefined;
  } catch {
    return undefined;
  }
}

/** The root manifest and every project's, each read once. */
function manifestsOf(tree: Tree, context: CheckContext): Manifest[] {
  const manifests: Manifest[] = [];
  const root = readManifest(tree, 'package.json');
  if (root !== undefined) {
    manifests.push({
      project: typeof root['name'] === 'string' ? root['name'] : '.',
      file: 'package.json',
      json: root,
      sharedInfrastructure: false,
    });
  }

  for (const project of context.projects.values()) {
    if (project.root === '' || project.root === '.') {
      continue;
    }
    const file = joinPathFragments(project.root, 'package.json');
    const json = readManifest(tree, file);
    if (json !== undefined) {
      manifests.push({
        project: project.name,
        file,
        json,
        sharedInfrastructure:
          project.scope === 'shared' && project.type === 'infrastructure',
      });
    }
  }

  return manifests;
}

/** Field → range of `name` in every dependency field that declares it. */
function declarations(
  json: Record<string, unknown>,
  name: string,
): Array<[field: string, range: unknown]> {
  return DEPENDENCY_FIELDS.flatMap(
    (field): Array<[field: string, range: unknown]> => {
      const dependencies = json[field];
      return isRecord(dependencies) && name in dependencies
        ? [[field, dependencies[name]]]
        : [];
    },
  );
}

function eslintPluginDevDependency(manifest: Manifest): Emitted[] {
  const dependencies = manifest.json['dependencies'];
  if (!isRecord(dependencies) || !(PLUGIN_PACKAGE in dependencies)) {
    return [];
  }
  return [
    {
      id: 'eslint-plugin-dev-dependency',
      record: 'TD-0028',
      project: manifest.project,
      file: manifest.file,
      message: `TD-0028: ${PLUGIN_PACKAGE} is listed in dependencies of ${manifest.file} — it is a dev-time package and goes to devDependencies`,
    },
  ];
}

function inversifyRange(manifest: Manifest): Emitted[] {
  const below = declarations(manifest.json, INVERSIFY_PACKAGE).filter(
    ([, range]) => typeof range === 'string' && !isSupportedRange(range),
  );
  if (below.length === 0) {
    return [];
  }
  return [
    {
      id: 'inversify-range',
      record: 'TD-0017',
      project: manifest.project,
      file: manifest.file,
      message: `TD-0017: ${manifest.file} declares ${below.map(([field, range]) => `${INVERSIFY_PACKAGE}@${String(range)} in ${field}`).join(', ')} — the generated modules and composition root need ${INVERSIFY_PACKAGE} ^8`,
    },
  ];
}

function noInversifyReact(manifest: Manifest): Emitted[] {
  const fields = declarations(manifest.json, INVERSIFY_REACT_PACKAGE).map(
    ([field]) => field,
  );
  if (fields.length === 0) {
    return [];
  }
  return [
    {
      id: 'no-inversify-react',
      record: 'TD-0017',
      project: manifest.project,
      file: manifest.file,
      message: `TD-0017: ${manifest.file} lists ${INVERSIFY_REACT_PACKAGE} in ${fields.join(', ')} — components resolve through useInjection of @tactical-ddd/react over the app's container`,
    },
  ];
}

function noPlatformEntryPoint(manifest: Manifest): Emitted[] {
  const exportsField = manifest.json['exports'];
  if (!manifest.sharedInfrastructure || !isRecord(exportsField)) {
    return [];
  }
  // Only subpath keys (`./…`) are entry points; condition keys are not read.
  const entries = Object.keys(exportsField).filter(
    (key) =>
      key.startsWith('.') &&
      PLATFORM_ENTRIES.includes(key.split('/').pop() ?? ''),
  );
  if (entries.length === 0) {
    return [];
  }
  return [
    {
      id: 'no-platform-entry-point',
      record: 'TD-0020',
      project: manifest.project,
      file: manifest.file,
      message: `TD-0020: ${manifest.file} exports the platform entry ${entries.join(', ')} — platform code is its own library (libs/shared/infrastructure-<platform>), written by shared-kernel`,
    },
  ];
}

/**
 * The findings on the root and project `package.json` files, read and never
 * written: `eslint-plugin-dev-dependency`, `inversify-range`,
 * `no-inversify-react` and `no-platform-entry-point` (TD-0028 signal
 * inventory). One finding per manifest and id.
 */
export const manifests: FindingFunction = (tree, context) => {
  const all = manifestsOf(tree, context);
  return [
    ...all.flatMap(eslintPluginDevDependency),
    ...all.flatMap(inversifyRange),
    ...all.flatMap(noInversifyReact),
    ...all.flatMap(noPlatformEntryPoint),
  ];
};
