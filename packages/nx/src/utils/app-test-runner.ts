import { joinPathFragments, Tree } from '@nx/devkit';

import { JEST_CONFIG_FILES } from './jest-container-transform';

/** The test runner of an application, and whether its API is global. */
export interface AppTestRunner {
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
