import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { readJson, type Tree, updateJson } from '@nx/devkit';

import {
  applyContainerJestTransform,
  BABEL_PRESET_ENV_PACKAGE,
  BABEL_PRESET_ENV_VERSION,
  CONTAINER_TRANSFORM_IGNORE_PATTERN,
  ensureContainerJestPreset,
  JEST_CONFIG_FILES,
  KERNEL_TRANSFORM_IGNORE_PATTERN,
  transformIgnorePatternFor,
  transformPatternFor,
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

  it('finds a jest.config.mjs, which jest reads although @nx/jest writes none', () => {
    expect(JEST_CONFIG_FILES).toEqual([
      'jest.config.cts',
      'jest.config.ts',
      'jest.config.cjs',
      'jest.config.js',
      'jest.config.mjs',
    ]);
    tree.write(
      `${ROOT}/jest.config.mjs`,
      TS_JEST_CONFIG.replace('module.exports =', 'export default'),
    );

    applyContainerJestTransform(tree, ROOT);

    expect(read('jest.config.mjs')).toMatch(
      /export default \{\n(\s*\/\/.*\n)*\s*transformIgnorePatterns:/,
    );
    expect(warn).not.toHaveBeenCalled();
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

describe('applyContainerJestTransform with the kernel (an application)', () => {
  const APP_ROOT = 'apps/web';
  const KERNEL_ENTRY = `transformIgnorePatterns: ['${KERNEL_TRANSFORM_IGNORE_PATTERN}'],`;
  /** What `@nx/jest` writes for an application on the workspace preset. */
  const APP_CONFIG = TS_JEST_CONFIG.replace(
    "'../../../jest.preset.js'",
    "'../../jest.preset.js'",
  );
  const APP_BABEL_CONFIG = BABEL_JEST_CONFIG.replace(
    "'../../../jest.preset.js'",
    "'../../jest.preset.js'",
  );

  let tree: Tree;
  let warn: jest.SpyInstance;

  const read = (file = 'jest.config.ts') =>
    tree.read(`${APP_ROOT}/${file}`, 'utf-8') ?? '';
  const preset = () => tree.read('jest.preset.js', 'utf-8') ?? '';

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    tree.write('jest.preset.js', WORKSPACE_PRESET);
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('names the container and the kernel in one lookahead', () => {
    expect(KERNEL_TRANSFORM_IGNORE_PATTERN).toBe(
      'node_modules/(?!(inversify|@inversifyjs|@tactical-ddd/core)/)',
    );
  });

  it('lets through what the container pattern lets through, and the kernel', () => {
    const container = new RegExp(CONTAINER_TRANSFORM_IGNORE_PATTERN);
    const kernel = new RegExp(KERNEL_TRANSFORM_IGNORE_PATTERN);

    for (const path of [
      '/ws/node_modules/inversify/lib/index.js',
      '/ws/node_modules/@inversifyjs/core/lib/index.js',
    ]) {
      expect(container.test(path)).toBe(false);
      expect(kernel.test(path)).toBe(false);
    }
    expect(container.test('/ws/node_modules/@tactical-ddd/core/index.js')).toBe(
      true,
    );
    expect(kernel.test('/ws/node_modules/@tactical-ddd/core/index.js')).toBe(
      false,
    );
    expect(kernel.test('/ws/node_modules/lodash/index.js')).toBe(true);
  });

  it('writes the superset entry into the application config, although the preset names the container', () => {
    tree.write(`${APP_ROOT}/jest.config.ts`, APP_CONFIG);

    const install = applyContainerJestTransform(tree, APP_ROOT, {
      kernel: true,
    });

    expect(read()).toContain(KERNEL_ENTRY);
    expect(read()).toMatch(
      /module\.exports = \{\n(\s*\/\/.*\n)*\s*transformIgnorePatterns:/,
    );
    // The preset still gets the container entry every library inherits, and
    // nothing about the kernel.
    expect(preset()).toContain(PRESET_ENTRY);
    expect(preset()).not.toContain('@tactical-ddd/core');
    expect(install).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it('writes nothing on a second run', () => {
    tree.write(`${APP_ROOT}/jest.config.ts`, APP_CONFIG);
    applyContainerJestTransform(tree, APP_ROOT, { kernel: true });
    const once = [read(), preset()];

    applyContainerJestTransform(tree, APP_ROOT, { kernel: true });

    expect([read(), preset()]).toEqual(once);
    expect(read().match(/transformIgnorePatterns/g)).toHaveLength(1);
  });

  it('leaves the default call as it was: the config of a library never names the kernel', () => {
    tree.write(`${APP_ROOT}/jest.config.ts`, APP_CONFIG);

    applyContainerJestTransform(tree, APP_ROOT);
    applyContainerJestTransform(tree, APP_ROOT, { kernel: false });

    expect(read()).toBe(APP_CONFIG);
    expect(preset()).not.toContain('@tactical-ddd/core');
  });

  it('splices the entry into a config that does not run on the workspace preset', () => {
    tree.delete('jest.preset.js');
    tree.write(
      `${APP_ROOT}/jest.config.ts`,
      APP_CONFIG.replace("  preset: '../../jest.preset.js',\n", ''),
    );

    applyContainerJestTransform(tree, APP_ROOT, { kernel: true });

    expect(read()).toContain(KERNEL_ENTRY);
    expect(tree.exists('jest.preset.js')).toBe(false);
  });

  it('gives a babel-jest config a transform entry for the container and the kernel', () => {
    tree.write(`${APP_ROOT}/jest.config.ts`, APP_BABEL_CONFIG);

    const install = applyContainerJestTransform(tree, APP_ROOT, {
      kernel: true,
    });

    const config = read();

    expect(config).toContain(KERNEL_ENTRY);
    expect(config).toContain(
      "'[\\\\/]node_modules[\\\\/](inversify|@inversifyjs|@tactical-ddd[\\\\/]core)[\\\\/].+\\\\.js$': [",
    );
    expect(config).toContain(`'${BABEL_PRESET_ENV_PACKAGE}'`);
    // First entry wins in jest, so this one precedes the framework's.
    expect(config.indexOf('@tactical-ddd[')).toBeLessThan(
      config.indexOf('@nx/react/plugins/jest'),
    );
    expect(install).toBeDefined();
  });

  it('leaves a config that names the kernel by hand alone', () => {
    const config = APP_CONFIG.replace(
      'moduleFileExtensions',
      "transformIgnorePatterns: ['node_modules/(?!(@tactical-ddd/core|inversify|@inversifyjs)/)'],\n  moduleFileExtensions",
    );
    tree.write(`${APP_ROOT}/jest.config.ts`, config);

    applyContainerJestTransform(tree, APP_ROOT, { kernel: true });

    expect(read()).toBe(config);
    expect(warn).not.toHaveBeenCalled();
  });

  it('extends a transformIgnorePatterns of its own that names the container only', () => {
    const config = APP_CONFIG.replace(
      'moduleFileExtensions',
      `${PRESET_ENTRY}\n  moduleFileExtensions`,
    );
    tree.write(`${APP_ROOT}/jest.config.ts`, config);

    applyContainerJestTransform(tree, APP_ROOT, { kernel: true });

    expect(read()).toBe(config.replace(PRESET_ENTRY, KERNEL_ENTRY));
    expect(warn).not.toHaveBeenCalled();
  });

  it('reports, rather than overrides, a framework preset', () => {
    const config = APP_CONFIG.replace(
      "preset: '../../jest.preset.js'",
      "preset: 'react-native'",
    );
    tree.write(`${APP_ROOT}/jest.config.ts`, config);

    applyContainerJestTransform(tree, APP_ROOT, { kernel: true });

    expect(read()).toBe(config);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('inversify|@inversifyjs|@tactical-ddd/core'),
    );
  });

  it('writes nothing when the preset has transformIgnorePatterns of its own, and names the kernel too', () => {
    const ownPreset = `module.exports = {\n  ...nxPreset,\n  transformIgnorePatterns: ['node_modules/(?!lodash-es/)'],\n};\n`;
    tree.write('jest.preset.js', ownPreset);
    tree.write(`${APP_ROOT}/jest.config.ts`, APP_CONFIG);

    const install = applyContainerJestTransform(tree, APP_ROOT, {
      kernel: true,
    });

    expect(read()).toBe(APP_CONFIG);
    expect(preset()).toBe(ownPreset);
    expect(install).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('jest.preset.js sets transformIgnorePatterns'),
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(
        'apps/web/jest.config.ts runs on that preset: add `@tactical-ddd/core`',
      ),
    );
  });

  it('names the kernel when a babel-jest config declares no transform block', () => {
    const config = `const transform = {
  '^.+\\\\.[tj]sx?$': ['babel-jest', { presets: ['@nx/react/babel'] }],
};

export default {
  displayName: '@proj/web',
  preset: '../../jest.preset.js',
  transform,
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx'],
};
`;
    tree.write(`${APP_ROOT}/jest.config.ts`, config);

    const install = applyContainerJestTransform(tree, APP_ROOT, {
      kernel: true,
    });

    expect(read()).toBe(config);
    expect(install).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(
        'declares no transform block. Add one with the container and @tactical-ddd/core compiled by',
      ),
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(
        'so jest can load inversify and @tactical-ddd/core.',
      ),
    );
  });

  it('is a no-op on an application without a jest config', () => {
    expect(
      applyContainerJestTransform(tree, APP_ROOT, { kernel: true }),
    ).toBeUndefined();
    expect(preset()).toBe(WORKSPACE_PRESET);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('applyContainerJestTransform with a bindings package (a features library)', () => {
  const FEATURES_ROOT = 'libs/orders/features';
  const BINDINGS_PATTERN =
    'node_modules/(?!(inversify|@inversifyjs|@tactical-ddd/core|@tactical-ddd/react)/)';
  const FEATURES_CONFIG = BABEL_JEST_CONFIG;

  /** What `@nx/react-native` writes for a library (`addJest`). */
  const REACT_NATIVE_CONFIG = `/// <reference types="jest" />
/// <reference types="node" />
module.exports = {
  displayName: 'orders-features',
  preset: 'react-native',
  resolver: '@nx/jest/plugins/resolver',
  moduleFileExtensions: ['ts', 'js', 'html', 'tsx', 'jsx'],
  setupFilesAfterEnv: ['<rootDir>/src/test-setup.ts'],
  moduleNameMapper: {
    '[.]svg$': '@nx/react-native/plugins/jest/svg-mock'
  },
  transform: {
    '^.+[.](js|ts|tsx)$': [
      'babel-jest',
      {
        configFile: __dirname + '/.babelrc.js',
      },
    ],
    '^.+[.](bmp|gif|jpg|jpeg|mp4|png|psd|svg|webp)$': require.resolve(
      'react-native/jest/assetFileTransformer.js'
    ),
  },
  transformIgnorePatterns: [
    'node_modules/(?!(.pnpm/.+/node_modules/)?(react-native|@react-native(-community)?)/)',
  ],
  coverageDirectory: '../../../coverage/libs/orders/features'
};`;

  let tree: Tree;
  let warn: jest.SpyInstance;

  const read = (file = 'jest.config.ts') =>
    tree.read(`${FEATURES_ROOT}/${file}`, 'utf-8') ?? '';

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    tree.write('jest.preset.js', WORKSPACE_PRESET);
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('names the container, the kernel and the bindings in one lookahead', () => {
    expect(
      transformIgnorePatternFor(['@tactical-ddd/core', '@tactical-ddd/react']),
    ).toBe(BINDINGS_PATTERN);

    const pattern = new RegExp(BINDINGS_PATTERN);
    for (const path of [
      '/ws/node_modules/inversify/lib/index.js',
      '/ws/node_modules/@tactical-ddd/core/index.js',
      '/ws/node_modules/@tactical-ddd/react/index.js',
    ]) {
      expect(pattern.test(path)).toBe(false);
    }
    expect(pattern.test('/ws/node_modules/@tactical-ddd/vue/index.js')).toBe(
      true,
    );
    expect(pattern.test('/ws/node_modules/react/index.js')).toBe(true);
  });

  it('writes the three packages into a babel-jest features config and compiles them with preset-env', () => {
    tree.write(`${FEATURES_ROOT}/jest.config.ts`, FEATURES_CONFIG);

    const install = applyContainerJestTransform(tree, FEATURES_ROOT, {
      bindings: '@tactical-ddd/react',
    });
    const config = read();

    expect(config).toContain(
      `transformIgnorePatterns: ['${BINDINGS_PATTERN}'],`,
    );
    expect(config).toContain(
      `'${transformPatternFor(['@tactical-ddd/core', '@tactical-ddd/react'])}': [`,
    );
    expect(config).toContain(BABEL_PRESET_ENV_PACKAGE);
    // The key is written inside a quoted JS literal, so its backslashes are
    // escaped once more than the regular expression jest builds from it.
    const key = transformPatternFor([
      '@tactical-ddd/core',
      '@tactical-ddd/react',
    ]).replace(/\\\\/g, '\\');
    expect(
      new RegExp(key).test('/ws/node_modules/@tactical-ddd/react/index.js'),
    ).toBe(true);
    expect(
      new RegExp(key).test('/ws/node_modules/@tactical-ddd/vue/index.js'),
    ).toBe(false);
    expect(install).toBeDefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it('is idempotent', () => {
    tree.write(`${FEATURES_ROOT}/jest.config.ts`, FEATURES_CONFIG);

    applyContainerJestTransform(tree, FEATURES_ROOT, {
      bindings: '@tactical-ddd/react',
    });
    const once = read();
    applyContainerJestTransform(tree, FEATURES_ROOT, {
      bindings: '@tactical-ddd/react',
    });

    expect(read()).toBe(once);
  });

  it('extends the react-native list instead of replacing it, and compiles the packages with preset-env', () => {
    tree.write(`${FEATURES_ROOT}/jest.config.cts`, REACT_NATIVE_CONFIG);

    const install = applyContainerJestTransform(tree, FEATURES_ROOT, {
      bindings: '@tactical-ddd/react',
    });
    const config = read('jest.config.cts');

    expect(config).toContain(
      `'node_modules/(?!(.pnpm/.+/node_modules/)?(react-native|@react-native(-community)?|inversify|@inversifyjs|@tactical-ddd/core|@tactical-ddd/react)/)',`,
    );
    expect(config.match(/transformIgnorePatterns/g)).toHaveLength(1);
    expect(config).toContain("preset: 'react-native'");
    expect(config).toContain(BABEL_PRESET_ENV_PACKAGE);
    expect(install).toBeDefined();
    expect(warn).not.toHaveBeenCalled();

    const pattern = new RegExp(
      'node_modules/(?!(.pnpm/.+/node_modules/)?(react-native|@react-native(-community)?|inversify|@inversifyjs|@tactical-ddd/core|@tactical-ddd/react)/)',
    );
    for (const path of [
      '/ws/node_modules/react-native/index.js',
      '/ws/node_modules/@react-native-community/x/index.js',
      '/ws/node_modules/inversify/lib/index.js',
      '/ws/node_modules/@tactical-ddd/react/index.js',
    ]) {
      expect(pattern.test(path)).toBe(false);
    }
    expect(pattern.test('/ws/node_modules/lodash/index.js')).toBe(true);
  });

  it('leaves an extended react-native config alone on a second run', () => {
    tree.write(`${FEATURES_ROOT}/jest.config.cts`, REACT_NATIVE_CONFIG);

    applyContainerJestTransform(tree, FEATURES_ROOT, {
      bindings: '@tactical-ddd/react',
    });
    const once = read('jest.config.cts');
    applyContainerJestTransform(tree, FEATURES_ROOT, {
      bindings: '@tactical-ddd/react',
    });

    expect(read('jest.config.cts')).toBe(once);
  });

  it('adds only the missing packages to a list that names some of them', () => {
    const config = TS_JEST_CONFIG.replace(
      'moduleFileExtensions',
      `${PRESET_ENTRY}\n  moduleFileExtensions`,
    );
    tree.write(`${FEATURES_ROOT}/jest.config.ts`, config);

    applyContainerJestTransform(tree, FEATURES_ROOT, {
      bindings: '@tactical-ddd/react',
    });

    expect(read()).toContain(
      `transformIgnorePatterns: ['${BINDINGS_PATTERN}'],`,
    );
    expect(read().match(/inversify\|/g)).toHaveLength(1);
  });

  it('reports a list of several entries, naming every package to add', () => {
    const config = TS_JEST_CONFIG.replace(
      'moduleFileExtensions',
      "transformIgnorePatterns: ['node_modules/(?!(lodash-es)/)', '\\\\.pnp\\\\.[^\\\\/]+$'],\n  moduleFileExtensions",
    );
    tree.write(`${FEATURES_ROOT}/jest.config.ts`, config);

    applyContainerJestTransform(tree, FEATURES_ROOT, {
      bindings: '@tactical-ddd/react',
    });

    expect(read()).toBe(config);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(
        'inversify|@inversifyjs|@tactical-ddd/core|@tactical-ddd/react',
      ),
    );
  });
});
