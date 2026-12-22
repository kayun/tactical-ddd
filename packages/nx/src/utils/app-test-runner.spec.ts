import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { Tree } from '@nx/devkit';

import { appTestRunner } from './app-test-runner';

describe('appTestRunner', () => {
  let tree: Tree;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  it.each(['cts', 'ts', 'cjs', 'js', 'mjs'])(
    'reads a jest.config.%s as jest',
    (extension) => {
      tree.write(`apps/web/jest.config.${extension}`, 'export default {};\n');

      expect(appTestRunner(tree, 'apps/web')).toEqual({
        name: 'jest',
        globals: true,
      });
    },
  );

  it('reads a vitest.config.* as vitest, whatever it contains', () => {
    tree.write('apps/web/vitest.config.mts', 'export default {};\n');

    expect(appTestRunner(tree, 'apps/web')).toEqual({
      name: 'vitest',
      globals: false,
    });
  });

  it('reads a vite.config.* as vitest only when it has a test block', () => {
    tree.write('apps/web/vite.config.ts', 'export default {};\n');
    expect(appTestRunner(tree, 'apps/web')).toBeUndefined();

    tree.write(
      'apps/web/vite.config.ts',
      "export default defineConfig({ test: { environment: 'node' } });\n",
    );
    expect(appTestRunner(tree, 'apps/web')).toEqual({
      name: 'vitest',
      globals: false,
    });
  });

  it('sees the globals of a vitest configuration', () => {
    tree.write(
      'apps/web/vite.config.ts',
      'export default defineConfig({ test: { globals: true } });\n',
    );

    expect(appTestRunner(tree, 'apps/web')).toEqual({
      name: 'vitest',
      globals: true,
    });
  });

  it('prefers jest when the application has both configurations', () => {
    tree.write('apps/web/jest.config.ts', 'export default {};\n');
    tree.write(
      'apps/web/vite.config.ts',
      'export default defineConfig({ test: {} });\n',
    );

    expect(appTestRunner(tree, 'apps/web')?.name).toBe('jest');
  });

  it('finds no runner in an application without a test configuration', () => {
    expect(appTestRunner(tree, 'apps/web')).toBeUndefined();
  });
});
