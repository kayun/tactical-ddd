import { type Tree } from '@nx/devkit';

import { declaredPackages } from './declared-packages';

/**
 * The jest test environment a generated library needs declared in the
 * workspace: `jest-environment-<environment>` at the workspace's own `jest`
 * range, since the two are released in lockstep. `@nx/jest` adds it when it
 * writes a config, unless the framework generator was run with
 * `skipPackageJson` — as the React path is — and `@nx/react` up to Nx 22
 * passes that flag on. Empty when the workspace already declares the package
 * (a pin is never bumped) or declares no `jest` to match.
 */
export function jestEnvironmentDependencies(
  tree: Tree,
  environment: 'jsdom' | 'node',
): Record<string, string> {
  const declared = declaredPackages(tree);
  const name = `jest-environment-${environment}`;
  const jest = declared['jest'];

  if (declared[name] !== undefined || jest === undefined) {
    return {};
  }

  return { [name]: jest };
}
