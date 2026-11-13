import {
  detectPackageManager,
  readNxJson,
  type PackageManager,
  type Tree,
} from '@nx/devkit';

/**
 * The package manager the workspace is managed with, read from what the
 * `Tree` sees: `nx.json`'s `cli.packageManager` first, then the lock file at
 * the root — the same order `detectPackageManager` uses on disk, which is the
 * fallback (the invoking package manager, from `npm_config_user_agent`).
 */
export function workspacePackageManager(tree: Tree): PackageManager {
  const configured = readNxJson(tree)?.cli?.packageManager;

  if (configured) {
    return configured;
  }

  if (tree.exists('bun.lockb') || tree.exists('bun.lock')) {
    return 'bun';
  }

  if (tree.exists('yarn.lock')) {
    return 'yarn';
  }

  if (tree.exists('pnpm-lock.yaml')) {
    return 'pnpm';
  }

  if (tree.exists('package-lock.json')) {
    return 'npm';
  }

  return detectPackageManager(tree.root);
}

/**
 * The range one workspace package declares for another: the `workspace:`
 * protocol where the package manager has it (pnpm, yarn, bun), `*` for npm,
 * which has no such protocol and links a workspace package whenever the range
 * matches it. A literal manifest version would send pnpm to the registry for a
 * package that was never published (`ERR_PNPM_NO_MATCHING_VERSION`).
 */
export function workspacePackageRange(tree: Tree): string {
  return workspacePackageManager(tree) === 'npm' ? '*' : 'workspace:*';
}
