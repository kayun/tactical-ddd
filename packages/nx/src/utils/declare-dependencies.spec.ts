import { readJson, type Tree, writeJson } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';

import {
  declarePackage,
  declareWorkspacePackage,
} from './declare-dependencies';

const ROOT = 'libs/orders/core';
const MANIFEST = `${ROOT}/package.json`;
const PACKAGE = '@proj/shared-contracts';

describe('declareWorkspacePackage', () => {
  let tree: Tree;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  it('declares the package once at the workspace range', () => {
    writeJson(tree, MANIFEST, { name: '@proj/orders-core' });

    expect(declareWorkspacePackage(tree, ROOT, PACKAGE)).toBe(true);
    expect(declareWorkspacePackage(tree, ROOT, PACKAGE)).toBe(false);

    expect(readJson(tree, MANIFEST).dependencies).toEqual({ [PACKAGE]: '*' });
  });

  it.each(['dependencies', 'peerDependencies'])(
    'keeps a range already in %s',
    (field) => {
      writeJson(tree, MANIFEST, {
        name: '@proj/orders-core',
        [field]: { [PACKAGE]: '^1.0.0' },
      });
      const before = tree.read(MANIFEST, 'utf-8');

      expect(declareWorkspacePackage(tree, ROOT, PACKAGE)).toBe(false);
      expect(tree.read(MANIFEST, 'utf-8')).toBe(before);
    },
  );

  it('leaves a library without a manifest alone', () => {
    expect(declareWorkspacePackage(tree, ROOT, PACKAGE)).toBe(false);
    expect(tree.exists(MANIFEST)).toBe(false);
  });
});

describe('declarePackage', () => {
  let tree: Tree;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  it('declares the package once at the range it is given', () => {
    writeJson(tree, MANIFEST, { name: '@proj/orders-core' });

    expect(declarePackage(tree, ROOT, '@tactical-ddd/core', '^0.6.0')).toBe(
      true,
    );
    expect(declarePackage(tree, ROOT, '@tactical-ddd/core', '^0.7.0')).toBe(
      false,
    );

    expect(readJson(tree, MANIFEST).dependencies).toEqual({
      '@tactical-ddd/core': '^0.6.0',
    });
  });

  it('keeps a range already in peerDependencies', () => {
    writeJson(tree, MANIFEST, {
      name: '@proj/orders-core',
      peerDependencies: { '@tactical-ddd/core': '^0.1.0' },
    });
    const before = tree.read(MANIFEST, 'utf-8');

    expect(declarePackage(tree, ROOT, '@tactical-ddd/core', '^0.6.0')).toBe(
      false,
    );
    expect(tree.read(MANIFEST, 'utf-8')).toBe(before);
  });

  it('leaves a library without a manifest alone', () => {
    expect(declarePackage(tree, ROOT, '@tactical-ddd/core', '^0.6.0')).toBe(
      false,
    );
    expect(tree.exists(MANIFEST)).toBe(false);
  });
});
