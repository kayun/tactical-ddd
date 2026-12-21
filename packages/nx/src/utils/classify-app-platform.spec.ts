import {
  addProjectConfiguration,
  ProjectConfiguration,
  TargetConfiguration,
  Tree,
  writeJson,
} from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';

import { LibraryPlatform } from '../types';
import {
  classifyAppPlatform,
  platformFromPreset,
} from './classify-app-platform';

const ROOT = 'apps/app';

describe('classifyAppPlatform', () => {
  let tree: Tree;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  function addApp(
    targets: Record<string, TargetConfiguration> = {},
  ): ProjectConfiguration {
    const project: ProjectConfiguration = {
      root: ROOT,
      projectType: 'application',
      targets,
    };
    addProjectConfiguration(tree, 'app', project);
    return project;
  }

  function writeManifest(dependencies: Record<string, string>): void {
    writeJson(tree, `${ROOT}/package.json`, { name: 'app', dependencies });
  }

  describe('native', () => {
    it.each([
      ['@nx/react-native:run-ios', 'run-ios'],
      ['@nx/expo:start', 'start'],
    ])('classifies the executor %s', (executor, target) => {
      const project = addApp({ [target]: { executor } });

      const result = classifyAppPlatform(tree, project);

      expect(result.platform).toBe(LibraryPlatform.Native);
      expect(result.source).toBe('config');
      expect(result.reason).toContain(executor);
    });

    it('classifies a metro.config.js in the app root', () => {
      const project = addApp();
      tree.write(`${ROOT}/metro.config.js`, 'module.exports = {};');

      const result = classifyAppPlatform(tree, project);

      expect(result.platform).toBe(LibraryPlatform.Native);
      expect(result.source).toBe('config');
      expect(result.reason).toContain('metro.config.js');
    });

    it.each(['react-native', 'expo'])(
      'classifies %s in the app manifest',
      (dependency) => {
        const project = addApp();
        writeManifest({ [dependency]: '*' });

        const result = classifyAppPlatform(tree, project);

        expect(result.platform).toBe(LibraryPlatform.Native);
        expect(result.source).toBe('config');
        expect(result.reason).toContain(dependency);
      },
    );
  });

  describe('node', () => {
    it.each([['@nx/node:execute'], ['@nx/js:node']])(
      'classifies the executor %s',
      (executor) => {
        const project = addApp({ serve: { executor } });

        const result = classifyAppPlatform(tree, project);

        expect(result.platform).toBe(LibraryPlatform.Node);
        expect(result.source).toBe('config');
        expect(result.reason).toContain(executor);
      },
    );

    it.each([
      ['@nx/webpack:webpack', { target: 'node' }],
      ['@nx/rspack:rspack', { target: 'node' }],
      ['@nx/esbuild:esbuild', { platform: 'node' }],
    ])('classifies %s with a node target', (executor, options) => {
      const project = addApp({ build: { executor, options } });

      const result = classifyAppPlatform(tree, project);

      expect(result.platform).toBe(LibraryPlatform.Node);
      expect(result.source).toBe('config');
      expect(result.reason).toContain(executor);
      expect(result.reason).toContain("'node'");
    });

    it('classifies @nestjs/core in the app manifest', () => {
      const project = addApp();
      writeManifest({ '@nestjs/core': '*' });

      const result = classifyAppPlatform(tree, project);

      expect(result.platform).toBe(LibraryPlatform.Node);
      expect(result.source).toBe('config');
      expect(result.reason).toContain('@nestjs/core');
    });

    // Inferred tasks: the build target has no executor options; the config
    // file the plugin infers it from names the run-time.
    it.each([
      [
        'webpack.config.js',
        "module.exports = composePlugins(withNx(), () => ({ plugins: [new NxAppWebpackPlugin({ target: 'node', compiler: 'tsc' })] }));",
      ],
      ['rspack.config.ts', 'export default { target: "node" };'],
    ])('classifies %s with a node target', (file, content) => {
      const project = addApp();
      tree.write(`${ROOT}/${file}`, content);

      const result = classifyAppPlatform(tree, project);

      expect(result.platform).toBe(LibraryPlatform.Node);
      expect(result.source).toBe('config');
      expect(result.reason).toContain(file);
    });

    it('prefers a webpack.config.* node target over an index.html', () => {
      const project = addApp();
      tree.write(
        `${ROOT}/webpack.config.js`,
        "module.exports = { target: 'node' };",
      );
      tree.write(`${ROOT}/src/index.html`, '');

      expect(classifyAppPlatform(tree, project).platform).toBe(
        LibraryPlatform.Node,
      );
    });
  });

  describe('web', () => {
    it.each([['@nx/vite:build'], ['@nx/web:file-server']])(
      'classifies the executor %s',
      (executor) => {
        const project = addApp({ build: { executor } });

        const result = classifyAppPlatform(tree, project);

        expect(result.platform).toBe(LibraryPlatform.Web);
        expect(result.source).toBe('config');
        expect(result.reason).toContain(executor);
      },
    );

    it('classifies a webpack build with an explicit web target', () => {
      const project = addApp({
        build: { executor: '@nx/webpack:webpack', options: { target: 'web' } },
      });

      const result = classifyAppPlatform(tree, project);

      expect(result.platform).toBe(LibraryPlatform.Web);
      expect(result.source).toBe('config');
      expect(result.reason).toContain('@nx/webpack:webpack');
    });

    it('classifies a webpack.config.* with a web target', () => {
      const project = addApp();
      tree.write(
        `${ROOT}/webpack.config.js`,
        "module.exports = { plugins: [new NxAppWebpackPlugin({ target: 'web' })] };",
      );

      const result = classifyAppPlatform(tree, project);

      expect(result.platform).toBe(LibraryPlatform.Web);
      expect(result.reason).toContain('webpack.config.js');
    });

    it('does not take a webpack.config.* without a target for either', () => {
      const project = addApp();
      tree.write(`${ROOT}/webpack.config.js`, 'module.exports = {};');

      expect(classifyAppPlatform(tree, project).platform).toBeUndefined();
    });

    it('does not take a webpack build without a target for web', () => {
      const project = addApp({ build: { executor: '@nx/webpack:webpack' } });

      expect(classifyAppPlatform(tree, project).platform).toBeUndefined();
    });

    it.each(['vite.config.ts', 'index.html', 'src/index.html'])(
      'classifies the file %s',
      (file) => {
        const project = addApp();
        tree.write(`${ROOT}/${file}`, '');

        const result = classifyAppPlatform(tree, project);

        expect(result.platform).toBe(LibraryPlatform.Web);
        expect(result.source).toBe('config');
        expect(result.reason).toContain(file);
      },
    );
  });

  describe('order', () => {
    it('prefers native signs over web signs', () => {
      const project = addApp();
      tree.write(`${ROOT}/metro.config.js`, '');
      tree.write(`${ROOT}/index.html`, '');

      const result = classifyAppPlatform(tree, project);

      expect(result.platform).toBe(LibraryPlatform.Native);
      expect(result.reason).toContain('metro.config.js');
    });

    it('prefers node signs over web signs', () => {
      const project = addApp({ serve: { executor: '@nx/js:node' } });
      tree.write(`${ROOT}/vite.config.ts`, '');

      const result = classifyAppPlatform(tree, project);

      expect(result.platform).toBe(LibraryPlatform.Node);
      expect(result.reason).toContain('@nx/js:node');
    });

    it('prefers a config sign over a disagreeing preset', () => {
      const project = addApp();
      tree.write(`${ROOT}/vite.config.ts`, '');

      const result = classifyAppPlatform(tree, project, 'react-native');

      expect(result.platform).toBe(LibraryPlatform.Web);
      expect(result.source).toBe('config');
    });
  });

  describe('preset fallback', () => {
    it('classifies the react-native preset as native', () => {
      const project = addApp();

      const result = classifyAppPlatform(tree, project, 'react-native');

      expect(result.platform).toBe(LibraryPlatform.Native);
      expect(result.source).toBe('preset');
      expect(result.reason).toContain('react-native');
    });

    it.each(['react', 'vue', 'lit'])(
      'classifies the %s preset as web',
      (preset) => {
        const project = addApp();

        const result = classifyAppPlatform(tree, project, preset);

        expect(result.platform).toBe(LibraryPlatform.Web);
        expect(result.source).toBe('preset');
        expect(result.reason).toContain(preset);
      },
    );
  });

  describe('unclassifiable', () => {
    it.each([['none'], [undefined], ['angular']])(
      'returns no platform for preset %s',
      (preset) => {
        const project = addApp({ build: { executor: '@nx/js:tsc' } });

        const result = classifyAppPlatform(tree, project, preset);

        expect(result.platform).toBeUndefined();
        expect(result.source).toBe('none');
        expect(result.reason).toContain('no platform sign');
      },
    );

    it('handles a project without targets or manifest', () => {
      const result = classifyAppPlatform(tree, { root: ROOT });

      expect(result).toEqual({
        platform: undefined,
        source: 'none',
        reason: 'no platform sign and no preset',
      });
    });
  });

  describe('pure read', () => {
    it('writes nothing to the tree', () => {
      const project = addApp({ serve: { executor: '@nx/js:node' } });
      writeManifest({ '@nestjs/core': '*' });
      tree.write(`${ROOT}/index.html`, '');
      const before = tree.listChanges().map((c) => ({ ...c }));

      classifyAppPlatform(tree, project, 'react');
      classifyAppPlatform(tree, { root: 'apps/missing' }, 'none');

      expect(tree.listChanges()).toEqual(before);
    });
  });
});

describe('platformFromPreset', () => {
  it.each([
    ['react', LibraryPlatform.Web],
    ['vue', LibraryPlatform.Web],
    ['lit', LibraryPlatform.Web],
    ['react-native', LibraryPlatform.Native],
  ])('maps the %s preset to %s', (preset, platform) => {
    expect(platformFromPreset(preset)).toBe(platform);
  });

  it.each([['none'], [undefined], ['angular']])(
    'maps %s to no platform',
    (preset) => {
      expect(platformFromPreset(preset)).toBeUndefined();
    },
  );
});
