import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { readJson, Tree, updateJson } from '@nx/devkit';

import {
  eslintPluginDevDependencies,
  eslintPluginVersion,
} from './eslint-plugin-runtime';
import { PLUGIN_PACKAGE } from './lint-rules';

type Manifest = {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

const expectedCaret = `^${
  jest.requireActual<{ version: string }>('../../package.json').version
}`;

describe('eslint-plugin-runtime', () => {
  let tree: Tree;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  const seed = (
    dependencies: Record<string, string>,
    devDependencies?: Record<string, string>,
  ) =>
    updateJson<Manifest>(tree, 'package.json', (json) => {
      json.dependencies = { ...json.dependencies, ...dependencies };
      if (devDependencies) {
        json.devDependencies = { ...json.devDependencies, ...devDependencies };
      }
      return json;
    });

  const mergeIntoDevDependencies = (entries: Record<string, string>) =>
    updateJson<Manifest>(tree, 'package.json', (json) => {
      json.devDependencies = { ...json.devDependencies, ...entries };
      return json;
    });

  describe('eslintPluginVersion', () => {
    it('falls back to a caret over the plugin version when the workspace declares none', () => {
      const version = eslintPluginVersion(tree);

      expect(version).toBe(expectedCaret);
      expect(version).toMatch(/^\^\d+\.\d+\.\d+/);
    });

    it('keeps the range declared in devDependencies', () => {
      seed({}, { [PLUGIN_PACKAGE]: '^0.4.0' });
      expect(eslintPluginVersion(tree)).toBe('^0.4.0');
    });

    it('keeps the range declared in dependencies', () => {
      seed({ [PLUGIN_PACKAGE]: '0.4.1' });
      expect(eslintPluginVersion(tree)).toBe('0.4.1');
    });

    it('keeps a range that names no version as written', () => {
      seed({}, { [PLUGIN_PACKAGE]: 'workspace:*' });
      expect(eslintPluginVersion(tree)).toBe('workspace:*');
    });

    it('reads the manifest view the caller hands in instead of the tree', () => {
      seed({}, { [PLUGIN_PACKAGE]: '^0.4.0' });
      expect(eslintPluginVersion(tree, {})).toBe(expectedCaret);
      expect(eslintPluginVersion(tree, { [PLUGIN_PACKAGE]: '0.3.0' })).toBe(
        '0.3.0',
      );
    });
  });

  describe('eslintPluginDevDependencies', () => {
    it('adds the plugin at a caret range when the workspace has none', () => {
      expect(eslintPluginDevDependencies(tree)).toEqual({
        [PLUGIN_PACKAGE]: expectedCaret,
      });
    });

    it('adds nothing and leaves the manifest untouched when declared in devDependencies', () => {
      seed({}, { [PLUGIN_PACKAGE]: '^0.4.0' });
      const before = tree.read('package.json', 'utf-8');

      expect(eslintPluginDevDependencies(tree)).toEqual({});
      expect(tree.read('package.json', 'utf-8')).toBe(before);
    });

    it('adds nothing and leaves the manifest untouched when declared in dependencies', () => {
      seed({ [PLUGIN_PACKAGE]: '0.4.1' });
      const before = tree.read('package.json', 'utf-8');

      expect(eslintPluginDevDependencies(tree)).toEqual({});
      expect(tree.read('package.json', 'utf-8')).toBe(before);
    });

    it('is a no-op on a second call once the first result is merged', () => {
      mergeIntoDevDependencies(eslintPluginDevDependencies(tree));
      const afterFirst = tree.read('package.json', 'utf-8');

      const second = eslintPluginDevDependencies(tree);
      expect(second).toEqual({});

      mergeIntoDevDependencies(second);
      expect(tree.read('package.json', 'utf-8')).toBe(afterFirst);
    });

    it('declares the plugin in devDependencies, never in dependencies', () => {
      mergeIntoDevDependencies(eslintPluginDevDependencies(tree));
      const manifest = readJson<Manifest>(tree, 'package.json');

      expect(manifest.devDependencies?.[PLUGIN_PACKAGE]).toBe(expectedCaret);
      expect(manifest.dependencies?.[PLUGIN_PACKAGE]).toBeUndefined();
    });
  });

  describe('when the @tactical-ddd/nx version cannot be read', () => {
    type Runtime = typeof import('./eslint-plugin-runtime');

    const loadWith = (load: (id: string) => unknown): Runtime => {
      let runtime: Runtime | undefined;
      jest.isolateModules(() => {
        jest.doMock('node:module', () => ({
          ...jest.requireActual<object>('node:module'),
          createRequire: () => load,
        }));
        runtime = jest.requireActual<Runtime>('./eslint-plugin-runtime');
      });
      jest.dontMock('node:module');
      if (!runtime) {
        throw new Error('eslint-plugin-runtime did not load');
      }
      return runtime;
    };

    it('throws with the cause instead of declaring a wildcard when the manifest is unresolvable', () => {
      const cause = new Error(
        "Cannot find module '@tactical-ddd/nx/package.json'",
      );
      const runtime = loadWith(() => {
        throw cause;
      });

      expect(() => runtime.eslintPluginDevDependencies(tree)).toThrow(
        expect.objectContaining({
          message: expect.stringContaining(
            `declare ${PLUGIN_PACKAGE} in the workspace's devDependencies`,
          ),
          cause,
        }),
      );
      expect(() => runtime.eslintPluginVersion(tree)).toThrow(
        /Cannot read the version of @tactical-ddd\/nx/,
      );
    });

    it('throws instead of declaring a wildcard when the manifest has no version', () => {
      const runtime = loadWith(() => ({}));

      expect(() => runtime.eslintPluginDevDependencies(tree)).toThrow(
        /has no version to pin/,
      );
    });

    it('still keeps a declared range without reading the manifest', () => {
      const runtime = loadWith(() => {
        throw new Error('unreachable');
      });
      seed({}, { [PLUGIN_PACKAGE]: '^0.4.0' });

      expect(runtime.eslintPluginVersion(tree)).toBe('^0.4.0');
      expect(runtime.eslintPluginDevDependencies(tree)).toEqual({});
    });
  });
});
