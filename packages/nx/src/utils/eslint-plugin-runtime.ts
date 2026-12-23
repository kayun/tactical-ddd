import { type Tree } from '@nx/devkit';
import { createRequire } from 'node:module';

import { declaredPackages } from './declared-packages';
import { PLUGIN_PACKAGE } from './lint-rules';

/**
 * Range used when the workspace does not declare the lint plugin yet: a caret
 * over *this Nx plugin's own* version.
 *
 * `packages/*` are released under one version (ADR-0013), so
 * `@tactical-ddd/nx`'s version is by definition the version of the ESLint
 * plugin whose rule table the generated `eslint.config` blocks use. The plugin's
 * own manifest is not read: `packages/nx/src` imports only its `./rule-table`
 * entry, and only from `lint-rules.ts` (ADR-0025).
 */
function pluginVersionRange(): string {
  let version: string | undefined;

  try {
    ({ version } = createRequire(__filename)(
      '@tactical-ddd/nx/package.json',
    ) as {
      version?: string;
    });
  } catch (error) {
    throw new Error(
      `Cannot read the version of @tactical-ddd/nx to pin ${PLUGIN_PACKAGE}; ` +
        `declare ${PLUGIN_PACKAGE} in the workspace's devDependencies and run the generator again.`,
      { cause: error },
    );
  }

  // No wildcard fallback: the plugin runs inside the user's ESLint, and `*`
  // would accept any future major, including an incompatible or compromised one.
  if (!version) {
    throw new Error(
      `The @tactical-ddd/nx manifest has no version to pin ${PLUGIN_PACKAGE}; ` +
        `declare ${PLUGIN_PACKAGE} in the workspace's devDependencies and run the generator again.`,
    );
  }

  return `^${version}`;
}

/**
 * The range of {@link PLUGIN_PACKAGE} the workspace uses: the one it already
 * declares, in `dependencies` or `devDependencies`, otherwise a caret over the
 * plugin's version. A pinned range is never bumped (ADR-0013). Throws when the
 * workspace declares none and the plugin's version cannot be read.
 *
 * `declared` is the workspace's manifest view when the caller already read it.
 */
export function eslintPluginVersion(
  tree: Tree,
  declared: Record<string, string> = declaredPackages(tree),
): string {
  return declared[PLUGIN_PACKAGE] ?? pluginVersionRange();
}

/**
 * The lint plugin entry a generator should add to the workspace's root
 * manifest, meant for the *devDependencies* argument of
 * `addDependenciesToPackageJson` (TD-0028). Empty when the workspace already
 * declares the plugin in either half, so a pinned range is never bumped
 * (ADR-0013) and a second run adds nothing.
 *
 * `declared` is the workspace's manifest view when the caller already read it.
 */
export function eslintPluginDevDependencies(
  tree: Tree,
  declared: Record<string, string> = declaredPackages(tree),
): Record<string, string> {
  if (PLUGIN_PACKAGE in declared) {
    return {};
  }

  return { [PLUGIN_PACKAGE]: pluginVersionRange() };
}
