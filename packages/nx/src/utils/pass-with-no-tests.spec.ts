import type { Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';

import {
  KERNEL_TRANSFORM_IGNORE_PATTERN,
  applyContainerJestTransform,
} from './jest-container-transform';
import {
  applyPassWithNoTests,
  setsPassWithNoTests,
  testConfigFile,
} from './pass-with-no-tests';

const ROOT = 'libs/orders/core';

const JEST_CTS = `module.exports = {
  displayName: 'orders-core',
  preset: '../../../jest.preset.js',
  testEnvironment: 'node',
  coverageDirectory: '../../../coverage/libs/orders/core',
};
`;

const JEST_TS = `export default {
  displayName: 'orders-core',
  preset: '../../../jest.preset.js',
};
`;

const VITE_TS = `import { defineConfig } from 'vite';

export default defineConfig(() => ({
  root: __dirname,
  test: {
    name: 'orders-core',
    watch: false,
    environment: 'node',
  },
}));
`;

const occurrences = (content: string): number =>
  content.split('passWithNoTests: true').length - 1;

describe('applyPassWithNoTests (ADR-0018)', () => {
  let tree: Tree;
  let warn: jest.SpyInstance;

  const read = (file: string): string =>
    tree.read(`${ROOT}/${file}`, 'utf-8') ?? '';

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it.each([
    ['jest.config.cts', JEST_CTS],
    ['jest.config.ts', JEST_TS],
  ])('adds the key once to the object %s exports', (file, content) => {
    tree.write(`${ROOT}/${file}`, content);

    applyPassWithNoTests(tree, ROOT);

    const written = read(file);
    expect(occurrences(written)).toBe(1);
    expect(written).toMatch(
      /(module\.exports = |export default )\{\n {2}\/\/ No spec yet[^\n]*\n {2}passWithNoTests: true,\n {2}displayName/,
    );
  });

  it.each(['vite.config.ts', 'vitest.config.mts'])(
    'adds the key once to the test block of %s',
    (file) => {
      tree.write(`${ROOT}/${file}`, VITE_TS);

      applyPassWithNoTests(tree, ROOT);

      const written = read(file);
      expect(occurrences(written)).toBe(1);
      expect(written).toContain(
        "  test: {\n    // No spec yet: the test target passes until the library's first one.\n    passWithNoTests: true,\n    name: 'orders-core',",
      );
      expect(written).toContain("environment: 'node'");
    },
  );

  it('never rewrites a key the config already sets, whatever its value', () => {
    const content = JEST_CTS.replace(
      "displayName: 'orders-core',",
      "displayName: 'orders-core',\n  passWithNoTests: false,",
    );
    tree.write(`${ROOT}/jest.config.cts`, content);

    applyPassWithNoTests(tree, ROOT);

    expect(read('jest.config.cts')).toBe(content);
  });

  it('writes nothing for a library with no test config', () => {
    tree.write(`${ROOT}/src/index.ts`, '');
    // A vite config that only builds the library is no test config.
    const build = 'export default defineConfig(() => ({ root: __dirname }));\n';
    tree.write(`${ROOT}/vite.config.ts`, build);

    const snapshot = (): string[] =>
      tree
        .listChanges()
        .map(({ path, content }) => `${path}:${content?.toString() ?? ''}`);
    const before = snapshot();

    applyPassWithNoTests(tree, ROOT);

    expect(snapshot()).toEqual(before);
    expect(read('vite.config.ts')).toBe(build);
    expect(warn).not.toHaveBeenCalled();
  });

  it('changes nothing on a second call', () => {
    tree.write(`${ROOT}/jest.config.cts`, JEST_CTS);
    tree.write(`${ROOT}/vitest.config.mts`, VITE_TS);

    applyPassWithNoTests(tree, ROOT);
    const jest = read('jest.config.cts');
    applyPassWithNoTests(tree, ROOT);

    expect(read('jest.config.cts')).toBe(jest);
    // The jest config wins: the vitest one is not the library's runner.
    expect(read('vitest.config.mts')).toBe(VITE_TS);
  });

  it('reports a config with no recognised anchor and leaves it unchanged', () => {
    const content = 'const config = { displayName: "x" };\nexport = config;\n';
    tree.write(`${ROOT}/jest.config.ts`, content);

    applyPassWithNoTests(tree, ROOT);

    expect(read('jest.config.ts')).toBe(content);
    expect(String(warn.mock.calls[0]?.[0])).toContain(
      `${ROOT}/jest.config.ts has no exported config object`,
    );
    expect(String(warn.mock.calls[0]?.[0])).toContain('passWithNoTests: true');
  });

  it('reports a vitest config whose test block is not an object literal', () => {
    const content = 'export default defineConfig({ test: shared });\n';
    tree.write(`${ROOT}/vitest.config.ts`, content);

    applyPassWithNoTests(tree, ROOT);

    expect(read('vitest.config.ts')).toBe(content);
    expect(String(warn.mock.calls[0]?.[0])).toContain('`test` block');
  });

  it.each([
    ['before', true],
    ['after', false],
  ])(
    'keeps the container transform entries intact when it runs %s them',
    (_, first) => {
      tree.write(
        `${ROOT}/jest.config.cts`,
        JEST_CTS.replace(/preset[^\n]*\n/, ''),
      );

      if (first) {
        applyPassWithNoTests(tree, ROOT);
      }
      applyContainerJestTransform(tree, ROOT, { kernel: true });
      if (!first) {
        applyPassWithNoTests(tree, ROOT);
      }

      const written = read('jest.config.cts');
      expect(occurrences(written)).toBe(1);
      expect(written).toContain(
        `transformIgnorePatterns: ['${KERNEL_TRANSFORM_IGNORE_PATTERN}'],`,
      );
      // A second pass of both adds nothing.
      applyContainerJestTransform(tree, ROOT, { kernel: true });
      applyPassWithNoTests(tree, ROOT);
      expect(read('jest.config.cts')).toBe(written);
    },
  );
});

describe('testConfigFile and setsPassWithNoTests (ADR-0018)', () => {
  let tree: Tree;

  const VITEST_TS = `import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'orders-core',
  },
});
`;
  const VITE_BUILD_ONLY = `import { defineConfig } from 'vite';

export default defineConfig({ root: __dirname });
`;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  it.each([
    ['jest.config.cts', JEST_CTS],
    ['jest.config.ts', JEST_TS],
    ['vitest.config.ts', VITEST_TS],
    ['vite.config.ts', VITE_TS],
  ])(
    'finds %s and reads the key as applyPassWithNoTests writes it',
    (file, content) => {
      tree.write(`${ROOT}/${file}`, content);

      const config = testConfigFile(tree, ROOT);
      expect(config).toBe(`${ROOT}/${file}`);
      expect(setsPassWithNoTests(tree, `${ROOT}/${file}`)).toBe(false);

      applyPassWithNoTests(tree, ROOT);

      expect(setsPassWithNoTests(tree, `${ROOT}/${file}`)).toBe(true);
    },
  );

  it('prefers jest over vitest, and vitest over vite', () => {
    tree.write(`${ROOT}/vite.config.ts`, VITE_TS);
    expect(testConfigFile(tree, ROOT)).toBe(`${ROOT}/vite.config.ts`);

    tree.write(`${ROOT}/vitest.config.ts`, VITEST_TS);
    expect(testConfigFile(tree, ROOT)).toBe(`${ROOT}/vitest.config.ts`);

    tree.write(`${ROOT}/jest.config.cts`, JEST_CTS);
    expect(testConfigFile(tree, ROOT)).toBe(`${ROOT}/jest.config.cts`);
  });

  it('ignores a vite config without a test key, and a library with none', () => {
    expect(testConfigFile(tree, ROOT)).toBeUndefined();

    tree.write(`${ROOT}/vite.config.ts`, VITE_BUILD_ONLY);

    expect(testConfigFile(tree, ROOT)).toBeUndefined();
  });

  it('reads a key set to any value, and false for a missing file', () => {
    tree.write(
      `${ROOT}/jest.config.cts`,
      JEST_CTS.replace('{', '{\n  passWithNoTests: false,'),
    );

    expect(setsPassWithNoTests(tree, `${ROOT}/jest.config.cts`)).toBe(true);
    expect(setsPassWithNoTests(tree, `${ROOT}/jest.config.ts`)).toBe(false);
  });
});
