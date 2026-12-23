import {
  addDependenciesToPackageJson,
  formatFiles,
  NX_VERSION,
  readNxJson,
  runTasksInSerial,
  updateNxJson,
  type GeneratorCallback,
  type NxJsonConfiguration,
  type Tree,
} from '@nx/devkit';

import type { InitGeneratorSchema } from './schema';
import {
  BASELINE_DEP_CONSTRAINTS,
  extendBoundaryRule,
} from './module-boundaries';
import {
  reactNativeRuntimeDependencies,
  reactRuntimeDependencies,
} from '../../utils/react-runtime';
import { vueRuntimeDependencies } from '../../utils/vue-runtime';
import { litRuntimeDependencies } from '../../utils/lit-runtime';
import {
  TACTICAL_DDD_LIT,
  TACTICAL_DDD_REACT,
  TACTICAL_DDD_VUE,
  tacticalDddVersion,
} from '../../utils/bindings-runtime';
import sharedKernelGenerator from '../shared-kernel/shared-kernel';
import agentsContextSyncGenerator, {
  readRecordedChoices,
} from '../agents-context-sync/agents-context-sync';
import { ensureContainerJestPreset } from '../../utils/jest-container-transform';
import { eslintPluginDevDependencies } from '../../utils/eslint-plugin-runtime';
import { registerTacticalPlugin } from '../../utils/eslint-lint-rules';
import { warning } from '../../utils/logger';

/**
 * Collection name this plugin publishes its generators under. Used as the key
 * in `nx.json`'s `generators` map so defaults apply to every generator we ship.
 */
const COLLECTION = '@tactical-ddd/nx';

/**
 * Generators that accept (and should inherit) the workspace-wide `prefix`.
 * Extend this list as new generators are added — for now only `shared-kernel`
 * consumes the prefix.
 */
const PREFIXED_GENERATORS = ['shared-kernel', 'domain'] as const;

/**
 * Built-in Nx library generators that should inherit the workspace-wide
 * build/lint/test defaults so hand-rolled libraries match the conventions.
 * `@nx/js:library` always applies; the framework library generator is layered
 * on only for the matching preset (see {@link setGeneratorDefaults}).
 */
const BASE_LIBRARY_GENERATORS = ['@nx/js:library'] as const;
const REACT_LIBRARY_GENERATORS = ['@nx/react:library'] as const;
const REACT_NATIVE_LIBRARY_GENERATORS = ['@nx/react-native:library'] as const;
const VUE_LIBRARY_GENERATORS = ['@nx/vue:library'] as const;

export async function initGenerator(
  tree: Tree,
  options: InitGeneratorSchema,
): Promise<GeneratorCallback> {
  setGeneratorDefaults(tree, options);

  // Make sure every Nx plugin the configured/invoked generators rely on is
  // present; the returned task installs whatever was missing once the generator
  // finishes writing to the tree.
  const installDependencies = ensureGeneratorDependencies(tree, options);

  // Generate the shared kernel first: in a fresh workspace the root ESLint
  // config does not exist until the first library is generated, so this is what
  // establishes the config that `extendBoundaryRule` then extends.
  const installKernel = await sharedKernelGenerator(tree, {
    directory: options.sharedDirectory,
    prefix: options.prefix,
    linter: options.linter,
    unitTestRunner: options.unitTestRunner,
    bundler: options.bundler,
  });

  // Populate the root ESLint config with the Tactical DDD dependency graph so
  // the architecture is enforced at lint time, platform exclusions (TD-0021)
  // included. Only adds: an entry the workspace extended (e.g. with
  // `bannedExternalImports` or a tag of its own) keeps what it has (ADR-0012).
  // Skipped (with a warning) when the workspace has no ESLint config — e.g.
  // `linter: none`.
  extendBoundaryRule(tree, BASELINE_DEP_CONSTRAINTS);

  // Register the `@tactical-ddd` lint plugin in the root config (TD-0028),
  // under the same condition that declares the package, so the config never
  // imports a package the workspace does not list. Idempotent: a config that
  // already registers the plugin is left untouched.
  if (options.linter === 'eslint') {
    const plugin = registerTacticalPlugin(tree);
    if (plugin.status === 'no-config') {
      warning(plugin.warning);
    }
  }

  // The workspace jest preset exists once the first jest library is generated
  // (the shared kernel above); it carries the `transformIgnorePatterns` that
  // lets every library on it compile the container (TD-0017). No-op without
  // a preset (`unitTestRunner: vitest`/`none`) and on a second run.
  ensureContainerJestPreset(tree);

  // Everything written for AI agents — the architecture guide, the decision
  // records behind it, and the pointer between them — is owned by one generator,
  // so a workspace can refresh it later without re-running `init`. The agent
  // skills are copied only when `skillsDirectory` is given (a blank answer
  // counts as omitted); the sync records it in `nx.json` as its own default.
  // Nx applies `nx.json` defaults to CLI invocations only, never to this
  // programmatic call, so a later `init` without the option falls back to the
  // recorded directory itself and refreshes the skills with the records.
  await agentsContextSyncGenerator(tree, {
    prefix: options.prefix,
    skillsDirectory:
      options.skillsDirectory?.trim() ||
      readRecordedChoices(tree).skillsDirectory,
  });

  await formatFiles(tree);

  // Run both the plugin-dependency install and the shared kernel's own install
  // callbacks (the latter installs the packages backing the inferred ESLint/Jest
  // plugins the generated libraries registered).
  return runTasksInSerial(installDependencies, installKernel);
}

/**
 * Ensures the Nx plugin packages the configured/invoked generators depend on are
 * declared in the workspace `package.json`, installing any that are missing.
 *
 * `addDependenciesToPackageJson` is itself the presence check: it only adds (or
 * bumps) entries that are absent or older, leaving existing versions untouched,
 * and returns a task that runs the package manager install for whatever changed.
 * All versions are pinned to `NX_VERSION` — the Nx version this plugin runs
 * against — so the added plugins stay in lockstep with the workspace's Nx core.
 *
 * Dependencies are scoped to the chosen options: the ESLint tooling —
 * `@nx/eslint`, `@nx/eslint-plugin` and our own lint plugin (`PLUGIN_PACKAGE`)
 * (TD-0028, at the range the workspace already declares, if any) — is only
 * required when `linter: 'eslint'`, and the test-runner plugin follows
 * `unitTestRunner`. A framework preset additionally pulls in its Nx generator
 * plugin (dev-time) plus the matching `@tactical-ddd/*` bindings as a production
 * dependency — `@tactical-ddd/react` for `react`/`react-native`,
 * `@tactical-ddd/vue` for `vue`. The `lit` preset has no generator plugin to
 * pull in — Nx ships none for Lit, and its libraries come from `@nx/js`, which
 * is always declared — so it adds `@tactical-ddd/lit` and the Lit runtime only.
 *
 * The `react`/`react-dom` runtime is treated carefully: a React workspace
 * already ships its own React, and declaring our own range on top adds nothing
 * but forces the package manager to re-resolve — which can surface a latent
 * peer-dependency conflict already present in the workspace (e.g. an exactly
 * pinned `react` that a newer `react-dom` patch no longer satisfies) and abort
 * the install. So we only add `react` and `react-dom` when *neither* is already
 * present, and add them together at the same {@link REACT_VERSION} specifier —
 * never introducing a skew of our own.
 */
function ensureGeneratorDependencies(
  tree: Tree,
  options: InitGeneratorSchema,
): GeneratorCallback {
  const dependencies: Record<string, string> = {};
  const devDependencies: Record<string, string> = {
    // Powers the shared-kernel generator (`@nx/js:library`) and the
    // `@nx/js:library` defaults written above.
    '@nx/js': NX_VERSION,
  };

  if (options.linter === 'eslint') {
    // `@nx/eslint` provides the flat-config AST utilities and lint target;
    // `@nx/eslint-plugin` provides the `@nx/enforce-module-boundaries` rule.
    devDependencies['@nx/eslint'] = NX_VERSION;
    devDependencies['@nx/eslint-plugin'] = NX_VERSION;
    // The lint plugin (`PLUGIN_PACKAGE`) carries the architecture rules the root
    // config registers (TD-0028); added only when the workspace declares it in
    // neither half, so a pinned range is never bumped (ADR-0013).
    Object.assign(devDependencies, eslintPluginDevDependencies(tree));
  }

  if (options.unitTestRunner === 'jest') {
    devDependencies['@nx/jest'] = NX_VERSION;
  } else if (options.unitTestRunner === 'vitest') {
    devDependencies['@nx/vite'] = NX_VERSION;
  }

  if (options.preset === 'react') {
    // Dev-time: powers the `@nx/react:library` defaults and React generators.
    devDependencies['@nx/react'] = NX_VERSION;
    // Run-time: our React bindings always ship in the app.
    dependencies[TACTICAL_DDD_REACT] = tacticalDddVersion();

    // Only provide the React runtime when the workspace manages neither half of
    // it yet; if it already has `react` (or `react-dom`), defer to whatever
    // versions it pinned rather than re-resolving and risking a peer conflict.
    Object.assign(dependencies, reactRuntimeDependencies(tree));
  } else if (options.preset === 'react-native') {
    // Dev-time: powers the `@nx/react-native:library` defaults and generators.
    devDependencies['@nx/react-native'] = NX_VERSION;
    // Run-time: our React bindings always ship in the app.
    dependencies[TACTICAL_DDD_REACT] = tacticalDddVersion();

    // Run-time: `react` + `react-native` (no `react-dom` — native views, not
    // the DOM), added only when the workspace manages neither `react` nor
    // `react-native` yet, for the same skew/`ERESOLVE` reasons as above.
    Object.assign(dependencies, reactNativeRuntimeDependencies(tree));
  } else if (options.preset === 'vue') {
    // Dev-time: powers the `@nx/vue:library` defaults and Vue generators.
    devDependencies['@nx/vue'] = NX_VERSION;
    // Run-time: our Vue bindings always ship in the app.
    dependencies[TACTICAL_DDD_VUE] = tacticalDddVersion();

    // Run-time: `vue` alone — compiler and runtime ship in the one package, so
    // there are no halves to keep in step. Still only added when the workspace
    // manages none yet, so an existing pin is never re-resolved.
    Object.assign(dependencies, vueRuntimeDependencies(tree));
  } else if (options.preset === 'lit') {
    // Run-time: our Lit bindings always ship in the app. There is no dev-time
    // half: Lit libraries are generated with `@nx/js`, declared above.
    dependencies[TACTICAL_DDD_LIT] = tacticalDddVersion();

    // Run-time: `lit` and `@lit/context` (the protocol the bindings carry the
    // container through), each only when the workspace manages none yet.
    Object.assign(dependencies, litRuntimeDependencies(tree));
  }

  return addDependenciesToPackageJson(tree, dependencies, devDependencies);
}

/**
 * Persists workspace-wide generator defaults into `nx.json` so choices like the
 * organization `prefix`, linter and test runner are configured once during
 * `init` and then transparently injected by Nx into every subsequent generator
 * invocation (e.g. `nx g @tactical-ddd/nx:shared-kernel`, or even the built-in
 * `nx g @nx/js:library`) without the user re-typing them.
 *
 * Two groups of defaults are written:
 *
 *   "generators": {
 *     // 1. Our own collection — inherit the prefix and linting/testing choices.
 *     "@tactical-ddd/nx": {
 *       "shared-kernel": { "prefix": "@my-org", "linter": "eslint", "unitTestRunner": "jest" },
 *       "composition-root": { "preset": "react" }
 *     },
 *     // 2. The built-in library generators — so hand-rolled libs match conventions.
 *     "@nx/js:library":    { "bundler": "none", "linter": "eslint", "unitTestRunner": "jest" },
 *     // `@nx/react:library` is added only under the `react` preset.
 *     "@nx/react:library": { "bundler": "none", "linter": "eslint", "unitTestRunner": "jest" },
 *     // `@nx/react-native:library` is added only under the `react-native` preset
 *     // (no `bundler` — Metro is fixed; `unitTestRunner` is `jest` or `none`).
 *     "@nx/react-native:library": { "linter": "eslint", "unitTestRunner": "jest" },
 *     // `@nx/vue:library` is added only under the `vue` preset (`bundler` is
 *     // `vite` or `none`; `unitTestRunner` is `vitest` or `none`).
 *     "@nx/vue:library": { "bundler": "none", "linter": "eslint", "unitTestRunner": "vitest" }
 *   }
 */
function setGeneratorDefaults(tree: Tree, options: InitGeneratorSchema) {
  const nxJson = readNxJson(tree) ?? ({} as NxJsonConfiguration);

  const generators = (nxJson.generators ??= {}) as Record<
    string,
    Record<string, unknown>
  >;

  // 1. Our own collection's generators inherit the prefix + linting/testing.
  const collectionDefaults = (generators[COLLECTION] ??= {}) as Record<
    string,
    Record<string, unknown>
  >;

  for (const generator of PREFIXED_GENERATORS) {
    collectionDefaults[generator] = {
      ...collectionDefaults[generator],
      prefix: options.prefix,
      linter: options.linter,
      unitTestRunner: options.unitTestRunner,
      preset: options.preset,
    };
  }

  // `composition-root` takes no prefix and no tooling, but its preset decides
  // the application's platform when its configuration does not (TD-0021).
  collectionDefaults['composition-root'] = {
    ...collectionDefaults['composition-root'],
    preset: options.preset,
  };

  // 2. The built-in library generators get the same workspace-wide build/lint/
  // test defaults, so a plain `nx g @nx/js:library` (or the framework library
  // generator) produces a library that already matches the Tactical DDD
  // conventions. The framework generator's defaults are written only under its
  // matching preset, so we don't advertise tooling a workspace never installed.
  const libraryDefaults: Record<string, unknown> = {
    bundler: options.bundler ?? 'none',
    linter: options.linter,
    unitTestRunner: options.unitTestRunner,
  };

  for (const generator of [
    ...BASE_LIBRARY_GENERATORS,
    ...(options.preset === 'react' ? REACT_LIBRARY_GENERATORS : []),
  ]) {
    generators[generator] = {
      ...generators[generator],
      ...libraryDefaults,
    };
  }

  // `@nx/react-native:library` has no `bundler` option (Metro is fixed) and
  // supports only `jest`/`none` for `unitTestRunner`, so it gets its own,
  // narrower defaults rather than the shared `libraryDefaults`.
  if (options.preset === 'react-native') {
    for (const generator of REACT_NATIVE_LIBRARY_GENERATORS) {
      generators[generator] = {
        ...generators[generator],
        linter: options.linter,
        unitTestRunner: options.unitTestRunner === 'jest' ? 'jest' : 'none',
      };
    }
  }

  // `@nx/vue:library` accepts a narrower set than the shared `libraryDefaults`:
  // `vite` or `none` for `bundler`, `vitest` or `none` for `unitTestRunner`
  // (Vue libraries are tested with Vitest — there is no jest path). Anything
  // else is coerced rather than written through as a default Nx would reject.
  if (options.preset === 'vue') {
    for (const generator of VUE_LIBRARY_GENERATORS) {
      generators[generator] = {
        ...generators[generator],
        bundler: options.bundler === 'vite' ? 'vite' : 'none',
        linter: options.linter,
        unitTestRunner: options.unitTestRunner === 'vitest' ? 'vitest' : 'none',
      };
    }
  }

  updateNxJson(tree, nxJson);
}

export default initGenerator;
