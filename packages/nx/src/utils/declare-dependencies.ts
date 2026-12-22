import { joinPathFragments, readJson, type Tree, updateJson } from '@nx/devkit';

import { workspacePackageRange } from './workspace-package-range';

/**
 * Declares packages in a generated library's `package.json`, keeping whatever
 * is already there. No-op when the workspace shape writes no per-library
 * manifest (an integrated workspace without a bundler).
 */
export function declareDependencies(
  tree: Tree,
  root: string,
  dependencies: Record<string, string>,
): void {
  if (!tree.exists(`${root}/package.json`)) {
    return;
  }

  updateJson(tree, `${root}/package.json`, (pkg) => {
    pkg.dependencies = { ...pkg.dependencies, ...dependencies };
    return pkg;
  });
}

/**
 * Declares `packageName` at `range` in a library's manifest, for a file a
 * generator wrote that imports it. A range already in `dependencies` or
 * `peerDependencies` is kept, and a library without a manifest is left alone.
 * Returns whether it wrote.
 */
export function declarePackage(
  tree: Tree,
  root: string,
  packageName: string,
  range: string,
): boolean {
  const manifest = joinPathFragments(root, 'package.json');
  if (!tree.exists(manifest)) {
    return false;
  }

  const pkg = readJson<{
    dependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
  }>(tree, manifest);
  if (
    pkg.dependencies?.[packageName] !== undefined ||
    pkg.peerDependencies?.[packageName] !== undefined
  ) {
    return false;
  }

  declareDependencies(tree, root, { [packageName]: range });
  return true;
}

/**
 * Declares a package of this workspace in a library's manifest at
 * `workspacePackageRange(tree)`, through {@link declarePackage}: a range
 * already declared is kept and a library without a manifest is left alone.
 * Returns whether it wrote.
 */
export function declareWorkspacePackage(
  tree: Tree,
  root: string,
  packageName: string,
): boolean {
  return declarePackage(tree, root, packageName, workspacePackageRange(tree));
}
