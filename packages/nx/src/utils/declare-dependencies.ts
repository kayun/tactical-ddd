import { type Tree, updateJson } from '@nx/devkit';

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
