import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { Tree, updateJson } from '@nx/devkit';

import {
  bindingsPackage,
  bindingsRuntimeDependencies,
  bindingsVersion,
  TACTICAL_DDD_LIT,
  TACTICAL_DDD_REACT,
  TACTICAL_DDD_VUE,
  tacticalDddVersion,
} from './bindings-runtime';

describe('bindings-runtime', () => {
  let tree: Tree;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  describe('tacticalDddVersion', () => {
    it('mirrors the plugin version so the bindings stay in lockstep', () => {
      expect(tacticalDddVersion()).toMatch(/^\d+\.\d+\.\d+/);
    });
  });

  describe('bindingsPackage', () => {
    it('maps both React presets to the React bindings', () => {
      expect(bindingsPackage('react')).toBe(TACTICAL_DDD_REACT);
      expect(bindingsPackage('react-native')).toBe(TACTICAL_DDD_REACT);
    });

    it('maps vue to the Vue bindings', () => {
      expect(bindingsPackage('vue')).toBe(TACTICAL_DDD_VUE);
    });

    it('maps lit to the Lit bindings', () => {
      expect(bindingsPackage('lit')).toBe(TACTICAL_DDD_LIT);
    });

    it('maps none (and an absent preset) to no package', () => {
      expect(bindingsPackage('none')).toBeUndefined();
      expect(bindingsPackage(undefined)).toBeUndefined();
    });
  });

  describe('bindingsVersion', () => {
    it('follows the range the workspace already declares', () => {
      updateJson(tree, 'package.json', (json) => {
        json.dependencies = {
          ...json.dependencies,
          [TACTICAL_DDD_REACT]: '0.3.0',
        };
        return json;
      });

      expect(bindingsVersion(tree, TACTICAL_DDD_REACT)).toBe('0.3.0');
    });

    it('falls back to the plugin version', () => {
      expect(bindingsVersion(tree, TACTICAL_DDD_VUE)).toBe(
        tacticalDddVersion(),
      );
    });
  });

  describe('bindingsRuntimeDependencies', () => {
    it('adds the bindings at the plugin version when the workspace has none', () => {
      expect(bindingsRuntimeDependencies(tree, 'react')).toEqual({
        [TACTICAL_DDD_REACT]: tacticalDddVersion(),
      });
    });

    it('adds nothing when the bindings are already declared', () => {
      updateJson(tree, 'package.json', (json) => {
        json.dependencies = {
          ...json.dependencies,
          [TACTICAL_DDD_VUE]: '0.1.0',
        };
        return json;
      });

      expect(bindingsRuntimeDependencies(tree, 'vue')).toEqual({});
    });

    it('adds nothing for the framework-agnostic preset', () => {
      expect(bindingsRuntimeDependencies(tree, 'none')).toEqual({});
    });
  });
});
