import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { Tree, updateJson } from '@nx/devkit';

import {
  INVERSIFY_PACKAGE,
  INVERSIFY_VERSION,
  inversifyRuntimeDependencies,
  inversifyVersion,
} from './inversify-runtime';

describe('inversify-runtime', () => {
  let tree: Tree;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  const seed = (
    dependencies: Record<string, string>,
    devDependencies?: Record<string, string>,
  ) =>
    updateJson(tree, 'package.json', (json) => {
      json.dependencies = { ...json.dependencies, ...dependencies };
      if (devDependencies) {
        json.devDependencies = { ...json.devDependencies, ...devDependencies };
      }
      return json;
    });

  describe('inversifyVersion', () => {
    it('falls back to the supported range when the workspace declares none', () => {
      expect(inversifyVersion(tree)).toBe(INVERSIFY_VERSION);
    });

    it('follows the range the workspace already declares', () => {
      seed({ [INVERSIFY_PACKAGE]: '8.2.0' });
      expect(inversifyVersion(tree)).toBe('8.2.0');
    });

    it('counts a devDependency as declared', () => {
      seed({}, { [INVERSIFY_PACKAGE]: '^8.1.0' });
      expect(inversifyVersion(tree)).toBe('^8.1.0');
    });

    it('declares the supported range instead of a workspace major the generated code cannot compile against', () => {
      seed({ [INVERSIFY_PACKAGE]: '^6.2.2' });
      expect(inversifyVersion(tree)).toBe(INVERSIFY_VERSION);
    });

    it('follows a range that names no version', () => {
      seed({ [INVERSIFY_PACKAGE]: 'workspace:*' });
      expect(inversifyVersion(tree)).toBe('workspace:*');
    });

    it('reads the manifest view the caller hands in instead of the tree', () => {
      seed({ [INVERSIFY_PACKAGE]: '8.2.0' });
      expect(inversifyVersion(tree, {})).toBe(INVERSIFY_VERSION);
      expect(inversifyVersion(tree, { [INVERSIFY_PACKAGE]: '8.3.0' })).toBe(
        '8.3.0',
      );
    });
  });

  describe('inversifyRuntimeDependencies', () => {
    let warn: jest.SpyInstance;

    beforeEach(() => {
      warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    afterEach(() => {
      warn.mockRestore();
    });

    it('adds the container when the workspace has none', () => {
      expect(inversifyRuntimeDependencies(tree)).toEqual({
        [INVERSIFY_PACKAGE]: INVERSIFY_VERSION,
      });
      expect(warn).not.toHaveBeenCalled();
    });

    it('adds nothing when the container is already declared', () => {
      seed({ [INVERSIFY_PACKAGE]: '8.0.0' });
      expect(inversifyRuntimeDependencies(tree)).toEqual({});
      expect(warn).not.toHaveBeenCalled();
    });

    it('warns, without rewriting, when the declared major is below 8', () => {
      seed({ [INVERSIFY_PACKAGE]: '^6.2.2' });

      expect(inversifyRuntimeDependencies(tree)).toEqual({});
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('inversify@^6.2.2'),
      );
    });

    it('does not warn about a range that names no version', () => {
      seed({ [INVERSIFY_PACKAGE]: '*' });

      expect(inversifyRuntimeDependencies(tree)).toEqual({});
      expect(warn).not.toHaveBeenCalled();
    });
  });
});
