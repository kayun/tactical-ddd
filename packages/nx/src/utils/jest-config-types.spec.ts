import { readJson, type Tree, writeJson } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';

import { applyJestConfigNodeTypes } from './jest-config-types';

const ROOT = 'libs/auth/core';
const TS_CONFIG = `${ROOT}/tsconfig.json`;

/** What `@nx/js` writes for a library: a solution-style file with no `types`. */
const SOLUTION_TS_CONFIG = {
  extends: '../../../tsconfig.base.json',
  compilerOptions: { module: 'commonjs' },
  files: [],
  include: [],
  references: [{ path: './tsconfig.lib.json' }],
};

describe('applyJestConfigNodeTypes', () => {
  let tree: Tree;

  const types = () => readJson(tree, TS_CONFIG).compilerOptions?.types;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    writeJson(tree, TS_CONFIG, SOLUTION_TS_CONFIG);
  });

  it.each(['jest.config.cts', 'jest.config.ts'])(
    'names the node types next to a %s',
    (jestConfig) => {
      tree.write(`${ROOT}/${jestConfig}`, 'module.exports = {};\n');

      applyJestConfigNodeTypes(tree, ROOT);

      expect(types()).toEqual(['node']);
    },
  );

  it('keeps the compiler options and the rest of the file', () => {
    tree.write(`${ROOT}/jest.config.cts`, 'module.exports = {};\n');

    applyJestConfigNodeTypes(tree, ROOT);

    expect(readJson(tree, TS_CONFIG)).toEqual({
      ...SOLUTION_TS_CONFIG,
      compilerOptions: { module: 'commonjs', types: ['node'] },
    });
  });

  it('adds node to the types the file already declares', () => {
    tree.write(`${ROOT}/jest.config.cts`, 'module.exports = {};\n');
    writeJson(tree, TS_CONFIG, {
      ...SOLUTION_TS_CONFIG,
      compilerOptions: { types: ['jest'] },
    });

    applyJestConfigNodeTypes(tree, ROOT);

    expect(types()).toEqual(['jest', 'node']);
  });

  it.each([[['node', 'jest']], [['*']]])(
    'leaves types that already cover node alone: %j',
    (declared) => {
      tree.write(`${ROOT}/jest.config.cts`, 'module.exports = {};\n');
      writeJson(tree, TS_CONFIG, {
        ...SOLUTION_TS_CONFIG,
        compilerOptions: { types: declared },
      });

      applyJestConfigNodeTypes(tree, ROOT);

      expect(types()).toEqual(declared);
    },
  );

  it('creates the compiler options when the file has none', () => {
    tree.write(`${ROOT}/jest.config.cts`, 'module.exports = {};\n');
    writeJson(tree, TS_CONFIG, { files: [], include: [] });

    applyJestConfigNodeTypes(tree, ROOT);

    expect(types()).toEqual(['node']);
  });

  it('is idempotent', () => {
    tree.write(`${ROOT}/jest.config.cts`, 'module.exports = {};\n');

    applyJestConfigNodeTypes(tree, ROOT);
    applyJestConfigNodeTypes(tree, ROOT);

    expect(types()).toEqual(['node']);
  });

  it.each(['jest.config.js', 'jest.config.cjs', 'vitest.config.mts'])(
    'leaves a library configured through %s alone',
    (config) => {
      tree.write(`${ROOT}/${config}`, 'module.exports = {};\n');

      applyJestConfigNodeTypes(tree, ROOT);

      expect(types()).toBeUndefined();
    },
  );

  it('leaves a library without a test runner alone', () => {
    applyJestConfigNodeTypes(tree, ROOT);

    expect(types()).toBeUndefined();
  });

  it('does nothing for a library without a tsconfig.json', () => {
    tree.delete(TS_CONFIG);
    tree.write(`${ROOT}/jest.config.cts`, 'module.exports = {};\n');

    expect(() => applyJestConfigNodeTypes(tree, ROOT)).not.toThrow();
    expect(tree.exists(TS_CONFIG)).toBe(false);
  });
});
