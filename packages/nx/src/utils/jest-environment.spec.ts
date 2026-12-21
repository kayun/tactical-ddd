import { readJson, writeJson } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';

import { jestEnvironmentDependencies } from './jest-environment';

describe('jestEnvironmentDependencies', () => {
  const withDevDependencies = (devDependencies: Record<string, string>) => {
    const tree = createTreeWithEmptyWorkspace();
    const packageJson = readJson(tree, 'package.json');
    writeJson(tree, 'package.json', { ...packageJson, devDependencies });
    return tree;
  };

  it('matches the workspace jest range', () => {
    const tree = withDevDependencies({ jest: '^30.0.2' });

    expect(jestEnvironmentDependencies(tree, 'jsdom')).toEqual({
      'jest-environment-jsdom': '^30.0.2',
    });
  });

  it('keeps a declared environment as it is', () => {
    const tree = withDevDependencies({
      jest: '^30.0.2',
      'jest-environment-jsdom': '29.7.0',
    });

    expect(jestEnvironmentDependencies(tree, 'jsdom')).toEqual({});
  });

  it('adds nothing to a workspace without jest', () => {
    const tree = withDevDependencies({});

    expect(jestEnvironmentDependencies(tree, 'jsdom')).toEqual({});
  });
});
