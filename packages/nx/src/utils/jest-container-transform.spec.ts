import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { readJson, type Tree, updateJson } from '@nx/devkit';

import {
  applyContainerJestTransform,
  BABEL_PRESET_ENV_PACKAGE,
  BABEL_PRESET_ENV_VERSION,
  CONTAINER_TRANSFORM_IGNORE_PATTERN,
  ensureContainerJestPreset,
} from './jest-container-transform';

const ROOT = 'libs/orders/core';

/** What `@nx/jest` writes for the workspace preset. */
const WORKSPACE_PRESET = `const nxPreset = require('@nx/jest/preset').default;

module.exports = { ...nxPreset };
`;

/** The ESM flavour `@nx/jest` writes for a \`"type": "module"\` workspace. */
const WORKSPACE_PRESET_MJS = `import { nxPreset } from '@nx/jest/preset.js';

export default { ...nxPreset };
`;

const PRESET_ENTRY = `transformIgnorePatterns: ['${CONTAINER_TRANSFORM_IGNORE_PATTERN}'],`;

/** What `@nx/jest` writes for a `tsc` library in an integrated workspace. */
const TS_JEST_CONFIG = `module.exports = {
  displayName: '@proj/orders-core',
  preset: '../../../jest.preset.js',
  testEnvironment: 'node',
  transform: {
    '^.+\\\\.[tj]s$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.spec.json' }],
  },
  moduleFileExtensions: ['ts', 'js', 'html'],
  coverageDirectory: '../../../coverage/libs/orders/core',
};
`;

/** What `@nx/react` writes for a features library (babel-jest). */
const BABEL_JEST_CONFIG = `export default {
  displayName: '@proj/orders-features',
  preset: '../../../jest.preset.js',
  transform: {
    '^(?!.*\\\\.(js|jsx|ts|tsx|css|json)$)': '@nx/react/plugins/jest',
    '^.+\\\\.[tj]sx?$': ['babel-jest', { presets: ['@nx/react/babel'] }],
  },
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx'],
  coverageDirectory: '../../../coverage/libs/orders/features',
};
`;

describe('ensureContainerJestPreset', () => {
  let tree: Tree;
  let warn: jest.SpyInstance;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('appends the pattern after the Nx preset spread, so the spread cannot override it', () => {
    tree.write('jest.preset.js', WORKSPACE_PRESET);

    expect(ensureContainerJestPreset(tree)).toBe('names-container');

    const preset = tree.read('jest.preset.js', 'utf-8') ?? '';

    expect(preset).toContain(PRESET_ENTRY);
    expect(preset).toMatch(
      /module\.exports = \{ \.\.\.nxPreset,\n(\s*\/\/.*\n)*\s*transformIgnorePatterns: \[[^\]]*\],\n\};/,
    );
    expect(warn).not.toHaveBeenCalled();
  });

  it('finds the preset under the extensions @nx/jest writes', () => {
    for (const [name, content] of [
      ['jest.preset.cjs', WORKSPACE_PRESET],
      ['jest.preset.mjs', WORKSPACE_PRESET_MJS],
    ]) {
      const t = createTreeWithEmptyWorkspace();
      t.write(name, content);

      expect(ensureContainerJestPreset(t)).toBe('names-container');
      expect(t.read(name, 'utf-8')).toContain(PRESET_ENTRY);
    }
  });

  it('keeps a trailing comma the preset already has, and a nested object', () => {
    tree.write(
      'jest.preset.js',
      `module.exports = {\n  ...nxPreset,\n  transform: { '^.+\\\\.ts$': 'ts-jest' },\n};\n`,
    );

    ensureContainerJestPreset(tree);

    const preset = tree.read('jest.preset.js', 'utf-8') ?? '';

    expect(preset).not.toContain(',,');
    expect(preset.indexOf("'ts-jest' }")).toBeLessThan(
      preset.indexOf('transformIgnorePatterns'),
    );
    expect(preset.trimEnd().endsWith('};')).toBe(true);
  });

  it('is idempotent', () => {
    tree.write('jest.preset.js', WORKSPACE_PRESET);
    ensureContainerJestPreset(tree);
    const once = tree.read('jest.preset.js', 'utf-8');

    expect(ensureContainerJestPreset(tree)).toBe('names-container');
    expect(tree.read('jest.preset.js', 'utf-8')).toBe(once);
  });

  it('reports a workspace without a preset', () => {
    expect(ensureContainerJestPreset(tree)).toBe('no-preset');
    expect(tree.exists('jest.preset.js')).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });

  it('reports, rather than rewrites, a preset with transformIgnorePatterns of its own', () => {
    const preset = `module.exports = {\n  ...nxPreset,\n  transformIgnorePatterns: ['node_modules/(?!lodash-es/)'],\n};\n`;
    tree.write('jest.preset.js', preset);

    expect(ensureContainerJestPreset(tree)).toBe('own-patterns');
    expect(tree.read('jest.preset.js', 'utf-8')).toBe(preset);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('jest.preset.js sets transformIgnorePatterns'),
    );
  });

  it('reports a preset whose export the generator does not recognise', () => {
    const preset = `module.exports = require('./jest.shared');\n`;
    tree.write('jest.preset.js', preset);

    expect(ensureContainerJestPreset(tree)).toBe('own-patterns');
    expect(tree.read('jest.preset.js', 'utf-8')).toBe(preset);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('no preset object'),
    );
  });
});

describe('applyContainerJestTransform with the workspace preset', () => {
  let tree: Tree;
  let warn: jest.SpyInstance;

  const read = (file = 'jest.config.cts') =>
    tree.read(`${ROOT}/${file}`, 'utf-8') ?? '';
  const preset = () => tree.read('jest.preset.js', 'utf-8') ?? '';

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    tree.write('jest.preset.js', WORKSPACE_PRESET);
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('puts the pattern into the preset and leaves a ts-jest config as @nx/jest wrote it', () => {
    tree.write(`${ROOT}/jest.config.cts`, TS_JEST_CONFIG);

    const install = applyContainerJestTransform(tree, ROOT);

    expect(preset()).toContain(PRESET_ENTRY);
    expect(read()).toBe(TS_JEST_CONFIG);
    expect(install).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it('writes the preset once for every library on it', () => {
    tree.write(`${ROOT}/jest.config.cts`, TS_JEST_CONFIG);
    tree.write('libs/orders/features/jest.config.ts', TS_JEST_CONFIG);

    applyContainerJestTransform(tree, ROOT);
    const once = preset();
    applyContainerJestTransform(tree, 'libs/orders/features');
    applyContainerJestTransform(tree, ROOT);

    expect(preset()).toBe(once);
    expect(read()).toBe(TS_JEST_CONFIG);
  });

  it('still gives a babel-jest config its own transform entry, without a pattern of its own', () => {
    tree.write(`${ROOT}/jest.config.ts`, BABEL_JEST_CONFIG);

    const install = applyContainerJestTransform(tree, ROOT);

    const config = read('jest.config.ts');

    expect(preset()).toContain(PRESET_ENTRY);
    expect(config).not.toContain('transformIgnorePatterns');
    expect(config).toContain(
      "'[\\\\/]node_modules[\\\\/](inversify|@inversifyjs)[\\\\/].+\\\\.js$': [",
    );
    expect(config).toContain(`'${BABEL_PRESET_ENV_PACKAGE}'`);
    expect(install).toBeDefined();
  });

  it('writes nothing for a library when the preset has transformIgnorePatterns of its own', () => {
    tree.write(
      'jest.preset.js',
      `module.exports = {\n  ...nxPreset,\n  transformIgnorePatterns: ['node_modules/(?!lodash-es/)'],\n};\n`,
    );
    tree.write(`${ROOT}/jest.config.ts`, BABEL_JEST_CONFIG);

    const install = applyContainerJestTransform(tree, ROOT);

    expect(read('jest.config.ts')).toBe(BABEL_JEST_CONFIG);
    expect(install).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('jest.preset.js sets transformIgnorePatterns'),
    );
  });

  it('splices the pattern into a config that does not run on the workspace preset', () => {
    tree.write(
      `${ROOT}/jest.config.cts`,
      TS_JEST_CONFIG.replace("  preset: '../../../jest.preset.js',\n", ''),
    );

    applyContainerJestTransform(tree, ROOT);

    expect(read()).toContain(PRESET_ENTRY);
    expect(preset()).not.toContain('transformIgnorePatterns');
  });
});

describe('applyContainerJestTransform without a workspace preset (fallback)', () => {
  let tree: Tree;
  let warn: jest.SpyInstance;

  const read = (file = 'jest.config.cts') =>
    tree.read(`${ROOT}/${file}`, 'utf-8') ?? '';
  const devDependencies = (): Record<string, string> =>
    readJson(tree, 'package.json').devDependencies ?? {};

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('lets the container through transformIgnorePatterns of a ts-jest config', () => {
    tree.write(`${ROOT}/jest.config.cts`, TS_JEST_CONFIG);

    const install = applyContainerJestTransform(tree, ROOT);

    expect(read()).toContain(
      `transformIgnorePatterns: ['${CONTAINER_TRANSFORM_IGNORE_PATTERN}'],`,
    );
    expect(read()).toContain("'^.+\\\\.[tj]s$': ['ts-jest'");
    // No transformer of its own: ts-jest compiles the container's .js files,
    // so the workspace needs no babel preset either.
    expect(read()).not.toContain('@babel/preset-env');
    expect(devDependencies()).not.toHaveProperty(BABEL_PRESET_ENV_PACKAGE);
    expect(install).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps the entry inside the exported object', () => {
    tree.write(`${ROOT}/jest.config.cts`, TS_JEST_CONFIG);

    applyContainerJestTransform(tree, ROOT);

    expect(read()).toMatch(
      /module\.exports = \{\n(\s*\/\/.*\n)*\s*transformIgnorePatterns:/,
    );
  });

  it('finds the config under the names @nx/jest writes', () => {
    for (const name of ['jest.config.ts', 'jest.config.js']) {
      const t = createTreeWithEmptyWorkspace();
      t.write(`${ROOT}/${name}`, TS_JEST_CONFIG);

      applyContainerJestTransform(t, ROOT);

      expect(t.read(`${ROOT}/${name}`, 'utf-8')).toContain(
        'transformIgnorePatterns',
      );
    }
  });

  it('adds a transform of its own for the container to a babel-jest config', () => {
    tree.write(`${ROOT}/jest.config.ts`, BABEL_JEST_CONFIG);

    applyContainerJestTransform(tree, ROOT);

    const config = read('jest.config.ts');

    expect(config).toContain(
      `transformIgnorePatterns: ['${CONTAINER_TRANSFORM_IGNORE_PATTERN}'],`,
    );
    expect(config).toContain(
      "'[\\\\/]node_modules[\\\\/](inversify|@inversifyjs)[\\\\/].+\\\\.js$': [",
    );
    expect(config).toContain(
      "presets: [['@babel/preset-env', { targets: { node: 'current' } }]]",
    );
    // First entry wins in jest, so the container's entry precedes the preset's.
    expect(config.indexOf('@inversifyjs')).toBeLessThan(
      config.indexOf('@nx/react/plugins/jest'),
    );
  });

  it('declares the preset the babel entry names and returns its install callback', () => {
    // A React workspace declares `@babel/core` and `@babel/preset-react`, not
    // `@babel/preset-env`; babel-jest resolves the entry's preset from the
    // workspace root, so it has to be declared there.
    tree.write(`${ROOT}/jest.config.ts`, BABEL_JEST_CONFIG);

    const install = applyContainerJestTransform(tree, ROOT);

    expect(devDependencies()[BABEL_PRESET_ENV_PACKAGE]).toBe(
      BABEL_PRESET_ENV_VERSION,
    );
    expect(install).toBeDefined();
  });

  it('leaves a preset version the workspace already manages untouched', () => {
    updateJson(tree, 'package.json', (pkg) => ({
      ...pkg,
      devDependencies: {
        ...pkg.devDependencies,
        [BABEL_PRESET_ENV_PACKAGE]: '7.20.0',
      },
    }));
    tree.write(`${ROOT}/jest.config.ts`, BABEL_JEST_CONFIG);

    const install = applyContainerJestTransform(tree, ROOT);

    expect(read('jest.config.ts')).toContain(`'${BABEL_PRESET_ENV_PACKAGE}'`);
    expect(devDependencies()[BABEL_PRESET_ENV_PACKAGE]).toBe('7.20.0');
    expect(install).toBeUndefined();
  });

  it('leaves a config that already names the container alone', () => {
    tree.write(`${ROOT}/jest.config.cts`, TS_JEST_CONFIG);
    applyContainerJestTransform(tree, ROOT);
    const once = read();

    applyContainerJestTransform(tree, ROOT);

    expect(read()).toBe(once);
  });

  it('reports, rather than overrides, a hand-written transformIgnorePatterns', () => {
    const config = TS_JEST_CONFIG.replace(
      'moduleFileExtensions',
      "transformIgnorePatterns: ['node_modules/(?!lodash-es/)'],\n  moduleFileExtensions",
    );
    tree.write(`${ROOT}/jest.config.cts`, config);

    applyContainerJestTransform(tree, ROOT);

    expect(read()).toBe(config);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('inversify|@inversifyjs'),
    );
  });

  it('reports, rather than overrides, a framework preset', () => {
    const config = TS_JEST_CONFIG.replace(
      "preset: '../../../jest.preset.js'",
      "preset: 'react-native'",
    );
    tree.write(`${ROOT}/jest.config.ts`, config);

    applyContainerJestTransform(tree, ROOT);

    expect(read('jest.config.ts')).toBe(config);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('framework jest preset'),
    );
  });

  it('is a no-op on a library without a jest config', () => {
    expect(() => applyContainerJestTransform(tree, ROOT)).not.toThrow();
    expect(tree.exists(`${ROOT}/jest.config.cts`)).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });
});
