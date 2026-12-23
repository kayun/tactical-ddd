import {
  joinPathFragments,
  type ProjectConfiguration,
  readJson,
  type Tree,
} from '@nx/devkit';

/**
 * Whether `project` is an application or a library. Its `projectType` when the
 * configuration sets one, which `project.json` does. A project configured in
 * the `nx` block of its `package.json` (a TS-solution workspace) usually has
 * none, and `getProjects` runs no inference, so the type follows the files the
 * Nx generators write — `tsconfig.lib.json` for a library, `tsconfig.app.json`
 * for an application — and, lacking both, a manifest with no library entry
 * point (`exports`, `main`, `module`, `bin`) is an application. The same order
 * as `getProjectType` in `@nx/js`, which is not a public entry point.
 */
export function projectTypeOf(
  tree: Tree,
  project: Pick<ProjectConfiguration, 'root' | 'projectType'>,
): 'application' | 'library' {
  if (project.projectType) {
    return project.projectType;
  }
  if (tree.exists(joinPathFragments(project.root, 'tsconfig.lib.json'))) {
    return 'library';
  }
  if (tree.exists(joinPathFragments(project.root, 'tsconfig.app.json'))) {
    return 'application';
  }

  const manifestPath = joinPathFragments(project.root, 'package.json');
  if (!tree.exists(manifestPath)) {
    return 'application';
  }
  const manifest = readJson<Record<string, unknown>>(tree, manifestPath);
  return ['exports', 'main', 'module', 'bin'].some(
    (entry) => manifest[entry] !== undefined,
  )
    ? 'library'
    : 'application';
}
