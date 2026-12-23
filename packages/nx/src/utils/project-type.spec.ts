import { type Tree, writeJson } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';

import { projectTypeOf } from './project-type';

describe('projectTypeOf', () => {
  let tree: Tree;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  it('takes the projectType the configuration sets', () => {
    tree.write('apps/api/tsconfig.lib.json', '{}');

    expect(
      projectTypeOf(tree, { root: 'apps/api', projectType: 'application' }),
    ).toBe('application');
  });

  it('reads an application from its tsconfig.app.json when no projectType is set (TS solution)', () => {
    tree.write('apps/api/tsconfig.app.json', '{}');
    writeJson(tree, 'apps/api/package.json', { name: '@org/api', nx: {} });

    expect(projectTypeOf(tree, { root: 'apps/api' })).toBe('application');
  });

  it('reads a library from its tsconfig.lib.json when no projectType is set', () => {
    tree.write('libs/orders/core/tsconfig.lib.json', '{}');

    expect(projectTypeOf(tree, { root: 'libs/orders/core' })).toBe('library');
  });

  it('falls back to the manifest: a library entry point makes a library', () => {
    writeJson(tree, 'packages/util/package.json', {
      name: '@org/util',
      exports: { '.': './src/index.ts' },
    });

    expect(projectTypeOf(tree, { root: 'packages/util' })).toBe('library');
  });

  it('falls back to the manifest: no library entry point makes an application', () => {
    writeJson(tree, 'apps/web/package.json', { name: '@org/web', nx: {} });

    expect(projectTypeOf(tree, { root: 'apps/web' })).toBe('application');
  });
});
