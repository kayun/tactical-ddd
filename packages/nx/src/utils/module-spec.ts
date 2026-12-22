import type { Tree } from '@nx/devkit';

import { appTestRunner } from './app-test-runner';

/**
 * Where the spec a generator writes beside a library's `*.module.ts` takes
 * `describe`/`it`/`expect` from (ADR-0018), read from the library's test
 * configuration through the `Tree`:
 *
 * - `undefined` when the library has no test configuration (runner `none`):
 *   the caller deletes the spec, which would otherwise be linted and built as
 *   a source file;
 * - `''` when the API is global (jest, or vitest with `globals: true`);
 * - `'vitest'` when vitest runs without globals.
 *
 * The same rule the use-case spec follows.
 */
export function moduleSpecRunnerImport(
  tree: Tree,
  root: string,
): string | undefined {
  const runner = appTestRunner(tree, root);

  if (runner === undefined) {
    return undefined;
  }

  return runner.globals ? '' : runner.name;
}
