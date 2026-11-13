import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { Tree, updateNxJson, readNxJson } from '@nx/devkit';

import {
  workspacePackageManager,
  workspacePackageRange,
} from './workspace-package-range';

describe('workspacePackageRange', () => {
  let tree: Tree;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  it('uses the workspace protocol for a pnpm workspace', () => {
    tree.write('pnpm-lock.yaml', '');

    expect(workspacePackageManager(tree)).toBe('pnpm');
    expect(workspacePackageRange(tree)).toBe('workspace:*');
  });

  it('uses the workspace protocol for a yarn workspace', () => {
    tree.write('yarn.lock', '');

    expect(workspacePackageManager(tree)).toBe('yarn');
    expect(workspacePackageRange(tree)).toBe('workspace:*');
  });

  it('uses the workspace protocol for a bun workspace', () => {
    tree.write('bun.lock', '');

    expect(workspacePackageManager(tree)).toBe('bun');
    expect(workspacePackageRange(tree)).toBe('workspace:*');
  });

  it('uses the any-version range for an npm workspace, which has no workspace protocol', () => {
    tree.write('package-lock.json', '{}');

    expect(workspacePackageManager(tree)).toBe('npm');
    expect(workspacePackageRange(tree)).toBe('*');
  });

  it('prefers the package manager nx.json names over the lock file', () => {
    tree.write('package-lock.json', '{}');
    updateNxJson(tree, {
      ...readNxJson(tree),
      cli: { packageManager: 'pnpm' },
    });

    expect(workspacePackageRange(tree)).toBe('workspace:*');
  });
});
