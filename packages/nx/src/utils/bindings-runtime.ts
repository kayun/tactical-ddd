import { type Tree } from '@nx/devkit';

import { declaredPackages } from './declared-packages';

/** The Tactical DDD React runtime bindings package (web and React Native). */
export const TACTICAL_DDD_REACT = '@tactical-ddd/react';

/** The Tactical DDD Vue runtime bindings package. */
export const TACTICAL_DDD_VUE = '@tactical-ddd/vue';

/** The Tactical DDD Lit runtime bindings package. */
export const TACTICAL_DDD_LIT = '@tactical-ddd/lit';

/** A framework preset the generators accept. */
export type FrameworkPreset = 'none' | 'react' | 'react-native' | 'vue' | 'lit';

/**
 * Version specifier to install the `@tactical-ddd/*` bindings at. Every runtime
 * package is released in lockstep with this plugin, so we mirror the running
 * plugin's own version. This also makes the e2e suite resolve the
 * locally-published build: all packages are published to the local registry
 * under the same e2e version.
 */
export function tacticalDddVersion(): string {
  try {
    // Resolves from the workspace the generator runs in, where the plugin is
    // installed (real usage and e2e).
    return require('@tactical-ddd/nx/package.json').version as string;
  } catch {
    // Source / unit-test fallback: this package's own manifest.
    return require('../../package.json').version as string;
  }
}

/**
 * The bindings package a preset's `features` layer is written against:
 * `@tactical-ddd/react` for both React presets (the hooks are the same on the
 * web and on native), `@tactical-ddd/vue` for Vue, `@tactical-ddd/lit` for Lit,
 * nothing for `none`.
 */
export function bindingsPackage(
  preset: FrameworkPreset | undefined,
): string | undefined {
  switch (preset) {
    case 'react':
    case 'react-native':
      return TACTICAL_DDD_REACT;
    case 'vue':
      return TACTICAL_DDD_VUE;
    case 'lit':
      return TACTICAL_DDD_LIT;
    default:
      return undefined;
  }
}

/**
 * The range a generated library declares for a bindings package: the one the
 * workspace already manages, otherwise the plugin's own version, which the
 * bindings are released in lockstep with.
 */
export function bindingsVersion(tree: Tree, pkg: string): string {
  return declaredPackages(tree)[pkg] ?? tacticalDddVersion();
}

/**
 * The bindings dependency a generator should add to the *workspace* for a
 * preset: absent when the package is already declared, so a version the
 * workspace manages (an `init` pin, a manual install) is never bumped.
 */
export function bindingsRuntimeDependencies(
  tree: Tree,
  preset: FrameworkPreset | undefined,
): Record<string, string> {
  const pkg = bindingsPackage(preset);

  if (pkg === undefined || pkg in declaredPackages(tree)) {
    return {};
  }

  return { [pkg]: tacticalDddVersion() };
}
