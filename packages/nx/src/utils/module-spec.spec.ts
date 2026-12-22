import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { Tree } from '@nx/devkit';

import { moduleSpecRunnerImport } from './module-spec';

describe('moduleSpecRunnerImport', () => {
  const root = 'libs/orders/core';
  let tree: Tree;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  it('imports nothing under jest, whose API is global', () => {
    tree.write(`${root}/jest.config.cts`, 'module.exports = {};\n');

    expect(moduleSpecRunnerImport(tree, root)).toBe('');
  });

  it('imports from vitest when vitest runs without globals', () => {
    tree.write(
      `${root}/vitest.config.mts`,
      "export default defineConfig({ test: { environment: 'node' } });\n",
    );

    expect(moduleSpecRunnerImport(tree, root)).toBe('vitest');
  });

  it('imports nothing when vitest runs with globals', () => {
    tree.write(
      `${root}/vitest.config.mts`,
      'export default defineConfig({ test: { globals: true } });\n',
    );

    expect(moduleSpecRunnerImport(tree, root)).toBe('');
  });

  it('reads the test block of a vite config', () => {
    tree.write(
      `${root}/vite.config.ts`,
      "export default defineConfig({ test: { environment: 'node' } });\n",
    );

    expect(moduleSpecRunnerImport(tree, root)).toBe('vitest');
  });

  it('is undefined when the library has no test configuration', () => {
    expect(moduleSpecRunnerImport(tree, root)).toBeUndefined();

    // A vite config without a `test` block builds and tests nothing.
    tree.write(`${root}/vite.config.ts`, 'export default defineConfig({});\n');

    expect(moduleSpecRunnerImport(tree, root)).toBeUndefined();
  });
});
