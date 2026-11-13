import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { readJson, Tree, writeJson } from '@nx/devkit';

import {
  applyDecoratorCompilerOptions,
  applyExportsAwareResolution,
} from './decorator-compiler-options';

describe('applyDecoratorCompilerOptions', () => {
  const ROOT = 'libs/orders/core';
  let tree: Tree;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  it('turns on the decorator options in the lib and spec tsconfigs', () => {
    writeJson(tree, `${ROOT}/tsconfig.lib.json`, { compilerOptions: {} });
    writeJson(tree, `${ROOT}/tsconfig.spec.json`, {});

    applyDecoratorCompilerOptions(tree, ROOT);

    for (const file of ['tsconfig.lib.json', 'tsconfig.spec.json']) {
      expect(readJson(tree, `${ROOT}/${file}`).compilerOptions).toMatchObject({
        experimentalDecorators: true,
        emitDecoratorMetadata: true,
      });
    }
  });

  it('raises a target below es2022', () => {
    writeJson(tree, `${ROOT}/tsconfig.lib.json`, {
      compilerOptions: { target: 'ES2015' },
    });

    applyDecoratorCompilerOptions(tree, ROOT);

    expect(
      readJson(tree, `${ROOT}/tsconfig.lib.json`).compilerOptions.target,
    ).toBe('es2022');
  });

  it('leaves a target at or above es2022, and an inherited one, alone', () => {
    writeJson(tree, `${ROOT}/tsconfig.lib.json`, {
      compilerOptions: { target: 'esnext' },
    });
    writeJson(tree, `${ROOT}/tsconfig.spec.json`, { compilerOptions: {} });

    applyDecoratorCompilerOptions(tree, ROOT);

    expect(
      readJson(tree, `${ROOT}/tsconfig.lib.json`).compilerOptions.target,
    ).toBe('esnext');
    expect(
      readJson(tree, `${ROOT}/tsconfig.spec.json`).compilerOptions,
    ).not.toHaveProperty('target');
  });

  it('switches a classic node resolution next to an ES module kind to bundler', () => {
    // A library that inherits the integrated base (`module: esnext`,
    // `moduleResolution: node`) without overriding the module kind.
    writeJson(tree, 'tsconfig.base.json', {
      compilerOptions: { moduleResolution: 'node', module: 'esnext' },
    });
    writeJson(tree, `${ROOT}/tsconfig.json`, {
      extends: '../../../tsconfig.base.json',
    });
    writeJson(tree, `${ROOT}/tsconfig.lib.json`, {
      extends: './tsconfig.json',
    });
    writeJson(tree, `${ROOT}/tsconfig.spec.json`, {
      extends: './tsconfig.json',
    });

    applyDecoratorCompilerOptions(tree, ROOT);

    for (const file of ['tsconfig.lib.json', 'tsconfig.spec.json']) {
      const { compilerOptions } = readJson(tree, `${ROOT}/${file}`);

      expect(compilerOptions.moduleResolution).toBe('bundler');
      expect(compilerOptions).not.toHaveProperty('module');
    }
  });

  it('never writes bundler on top of an inherited commonjs module (TS5095); nodenext instead', () => {
    // The integrated-workspace shape `@nx/js:library --bundler tsc` produces:
    // lib → project tsconfig (`module: commonjs`) → base (`node`), and a
    // ts-jest spec config with `commonjs`/`node10` of its own.
    writeJson(tree, 'tsconfig.base.json', {
      compilerOptions: { moduleResolution: 'node', module: 'esnext' },
    });
    writeJson(tree, `${ROOT}/tsconfig.json`, {
      extends: '../../../tsconfig.base.json',
      compilerOptions: { module: 'commonjs' },
    });
    writeJson(tree, `${ROOT}/tsconfig.lib.json`, {
      extends: './tsconfig.json',
    });
    writeJson(tree, `${ROOT}/tsconfig.spec.json`, {
      extends: './tsconfig.json',
      compilerOptions: { module: 'commonjs', moduleResolution: 'node10' },
    });

    applyDecoratorCompilerOptions(tree, ROOT);

    for (const file of ['tsconfig.lib.json', 'tsconfig.spec.json']) {
      const { compilerOptions } = readJson(tree, `${ROOT}/${file}`);

      expect(compilerOptions.moduleResolution).toBe('nodenext');
      expect(compilerOptions.module).toBe('nodenext');
      expect(compilerOptions.moduleResolution).not.toBe('bundler');
    }
    // ts-jest needs transpile mode for a nodenext config; the lib build does not.
    expect(
      readJson(tree, `${ROOT}/tsconfig.spec.json`).compilerOptions
        .isolatedModules,
    ).toBe(true);
    expect(
      readJson(tree, `${ROOT}/tsconfig.lib.json`).compilerOptions,
    ).not.toHaveProperty('isolatedModules');
  });

  it('treats a chain that sets no module like commonjs', () => {
    writeJson(tree, `${ROOT}/tsconfig.lib.json`, { compilerOptions: {} });

    applyDecoratorCompilerOptions(tree, ROOT);

    expect(
      readJson(tree, `${ROOT}/tsconfig.lib.json`).compilerOptions,
    ).toMatchObject({ module: 'nodenext', moduleResolution: 'nodenext' });
  });

  it('leaves an exports-aware resolution alone', () => {
    writeJson(tree, 'tsconfig.base.json', {
      compilerOptions: { moduleResolution: 'nodenext' },
    });
    writeJson(tree, `${ROOT}/tsconfig.lib.json`, {
      extends: '../../../tsconfig.base.json',
      compilerOptions: {},
    });

    applyDecoratorCompilerOptions(tree, ROOT);

    expect(
      readJson(tree, `${ROOT}/tsconfig.lib.json`).compilerOptions,
    ).not.toHaveProperty('moduleResolution');
  });

  it('patches the swc configs when they exist', () => {
    writeJson(tree, `${ROOT}/.swcrc`, {
      jsc: { parser: { syntax: 'typescript' }, target: 'es2017' },
    });
    writeJson(tree, `${ROOT}/.spec.swcrc`, {});

    applyDecoratorCompilerOptions(tree, ROOT);

    for (const file of ['.swcrc', '.spec.swcrc']) {
      const { jsc } = readJson(tree, `${ROOT}/${file}`);

      expect(jsc.parser).toMatchObject({ decorators: true });
      expect(jsc.transform).toMatchObject({
        legacyDecorator: true,
        decoratorMetadata: true,
      });
    }
    // Whatever else the config carried stays.
    expect(readJson(tree, `${ROOT}/.swcrc`).jsc.target).toBe('es2017');
  });

  it('is a no-op on a library without the configs', () => {
    expect(() => applyDecoratorCompilerOptions(tree, ROOT)).not.toThrow();
    expect(tree.exists(`${ROOT}/tsconfig.lib.json`)).toBe(false);
  });

  it('changes nothing on a second run', () => {
    writeJson(tree, `${ROOT}/tsconfig.lib.json`, {
      compilerOptions: { target: 'es2015' },
    });
    writeJson(tree, `${ROOT}/.swcrc`, { jsc: {} });

    applyDecoratorCompilerOptions(tree, ROOT);
    const once = [
      tree.read(`${ROOT}/tsconfig.lib.json`, 'utf-8'),
      tree.read(`${ROOT}/.swcrc`, 'utf-8'),
    ];

    applyDecoratorCompilerOptions(tree, ROOT);

    expect([
      tree.read(`${ROOT}/tsconfig.lib.json`, 'utf-8'),
      tree.read(`${ROOT}/.swcrc`, 'utf-8'),
    ]).toEqual(once);
  });
});

describe('applyExportsAwareResolution', () => {
  const ROOT = 'libs/orders/contracts';
  let tree: Tree;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  it('switches the resolution without touching the decorator options', () => {
    // A contracts library: a type-only import of the container, no decorated
    // class — the integrated chain (`moduleResolution: node`, `module:
    // commonjs` in the library's tsconfig.json) still cannot resolve it.
    writeJson(tree, 'tsconfig.base.json', {
      compilerOptions: { moduleResolution: 'node', module: 'esnext' },
    });
    writeJson(tree, `${ROOT}/tsconfig.json`, {
      extends: '../../../tsconfig.base.json',
      compilerOptions: { module: 'commonjs' },
    });
    writeJson(tree, `${ROOT}/tsconfig.lib.json`, {
      extends: './tsconfig.json',
      compilerOptions: { declaration: true },
    });

    applyExportsAwareResolution(tree, ROOT);

    const options = readJson(tree, `${ROOT}/tsconfig.lib.json`).compilerOptions;
    expect(options).toEqual({
      declaration: true,
      module: 'nodenext',
      moduleResolution: 'nodenext',
    });
  });

  it('leaves an exports-aware chain alone', () => {
    writeJson(tree, 'tsconfig.base.json', {
      compilerOptions: { moduleResolution: 'nodenext', module: 'nodenext' },
    });
    writeJson(tree, `${ROOT}/tsconfig.lib.json`, {
      extends: '../../../tsconfig.base.json',
      compilerOptions: { declaration: true },
    });

    applyExportsAwareResolution(tree, ROOT);

    expect(readJson(tree, `${ROOT}/tsconfig.lib.json`).compilerOptions).toEqual(
      { declaration: true },
    );
  });
});
