import { joinPathFragments, readJson, type Tree } from '@nx/devkit';

import type { Linter } from 'eslint';

import { eslintConfigUtils } from './eslint-module-boundaries';
import {
  PLUGIN_NAMESPACE,
  PLUGIN_PACKAGE,
  ruleKeysFor,
  type LintLayer,
} from './lint-rules';
import { loadEnsureTypescript, type Ts } from './module-bindings';

/**
 * What one of the helpers below did to an ESLint config.
 *
 * - `no-config`: the directory has no ESLint config `@nx/eslint` can edit;
 *   nothing was written, and `warning` is the text the caller logs through
 *   `logger.ts` (`warning(result.warning)`).
 * - `unchanged`: everything was already there; no write call was made, so the
 *   file stays byte-identical.
 * - `written`: `added` went in; `skipped` were already present and were left
 *   as written.
 */
export type LintConfigEdit =
  | { readonly status: 'no-config'; readonly warning: string }
  | {
      readonly status: 'unchanged' | 'written';
      readonly added: readonly string[];
      readonly skipped: readonly string[];
    };

type LintOverride = Parameters<
  Parameters<ReturnType<typeof eslintConfigUtils>['lintConfigHasOverride']>[2]
>[0];

/** The sources the block of a layer's keys covers, specs included. */
const LINT_RULES_FILES = ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx'];

const FLAT_CONFIG_SUFFIXES = ['.config.js', '.config.cjs', '.config.mjs'];

function noConfig(root: string, what: string): LintConfigEdit {
  const where = root === '' ? 'the workspace root' : root;
  return {
    status: 'no-config',
    warning: `No supported ESLint config in ${where} — ${what} was not added. Add it by hand.`,
  };
}

const asList = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : value === undefined ? [] : [value];

const sameGlobs = (value: unknown, globs: readonly string[]): boolean => {
  const list = asList(value);
  return (
    list.length === globs.length && globs.every((glob) => list.includes(glob))
  );
};

/** Whether `source` has a `plugins: { … }` object with the plugin's namespace as a key. */
function flatConfigRegistersPlugin(
  ts: Ts,
  fileName: string,
  source: string,
): boolean {
  const sourceFile = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith('.cjs') ? ts.ScriptKind.JS : ts.ScriptKind.TS,
  );
  let found = false;
  const visit = (node: Parameters<Ts['forEachChild']>[0]): void => {
    if (found) {
      return;
    }
    if (
      ts.isPropertyAssignment(node) &&
      (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
      node.name.text === 'plugins' &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      found = node.initializer.properties.some(
        (property) =>
          property.name !== undefined &&
          (ts.isStringLiteral(property.name) ||
            ts.isIdentifier(property.name)) &&
          property.name.text === PLUGIN_NAMESPACE,
      );
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

/**
 * The keys of every `rules: { … }` object literal in a flat config, in any
 * block, with or without `files`.
 */
function flatConfigRuleKeys(
  ts: Ts,
  fileName: string,
  source: string,
): Set<string> {
  const sourceFile = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith('.cjs') ? ts.ScriptKind.JS : ts.ScriptKind.TS,
  );
  const keys = new Set<string>();
  const visit = (node: Parameters<Ts['forEachChild']>[0]): void => {
    if (
      ts.isPropertyAssignment(node) &&
      (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
      node.name.text === 'rules' &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      for (const property of node.initializer.properties) {
        if (
          property.name !== undefined &&
          (ts.isStringLiteral(property.name) ||
            ts.isIdentifier(property.name) ||
            ts.isNoSubstitutionTemplateLiteral(property.name))
        ) {
          keys.add(property.name.text);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return keys;
}

const ruleKeysOf = (rules: unknown): string[] =>
  typeof rules === 'object' && rules !== null ? Object.keys(rules) : [];

/**
 * Every rule key the ESLint config of `root` names, in any block: for a flat
 * config each `rules` object, whether or not its block has `files`; for a
 * legacy `.eslintrc.json` the top-level `rules` and each `overrides[].rules`.
 */
function presentRuleKeys(tree: Tree, root: string): Set<string> {
  const { findEslintFile } = eslintConfigUtils();
  const file = findEslintFile(tree, root);
  if (file === null) {
    return new Set();
  }
  const path = joinPathFragments(root, file);

  if (FLAT_CONFIG_SUFFIXES.some((suffix) => file.endsWith(suffix))) {
    const source = tree.read(path, 'utf-8');
    return source === null
      ? new Set()
      : flatConfigRuleKeys(loadEnsureTypescript()(), path, source);
  }

  const config = readJson<{ rules?: unknown; overrides?: unknown }>(tree, path);
  const overrides: unknown[] = Array.isArray(config.overrides)
    ? config.overrides
    : [];
  return new Set([
    ...ruleKeysOf(config.rules),
    ...overrides.flatMap((override) =>
      typeof override === 'object' && override !== null && 'rules' in override
        ? ruleKeysOf(override.rules)
        : [],
    ),
  ]);
}

/**
 * Whether the ESLint config of `root` (the workspace root by default) already
 * registers the `@tactical-ddd` plugin: a flat config with a `plugins` entry
 * under the namespace, or a legacy `.eslintrc.json` whose `plugins` lists the
 * namespace or the package. `false` when `root` has no supported config.
 */
export function hasTacticalPlugin(tree: Tree, root = ''): boolean {
  const { findEslintFile, isEslintConfigSupported } = eslintConfigUtils();
  if (!isEslintConfigSupported(tree, root)) {
    return false;
  }
  const file = findEslintFile(tree, root);
  if (file === null) {
    return false;
  }
  const path = joinPathFragments(root, file);

  if (FLAT_CONFIG_SUFFIXES.some((suffix) => file.endsWith(suffix))) {
    const source = tree.read(path, 'utf-8');
    return (
      source !== null &&
      flatConfigRegistersPlugin(loadEnsureTypescript()(), path, source)
    );
  }

  const plugins: unknown = readJson<{ plugins?: unknown }>(tree, path).plugins;
  return (
    Array.isArray(plugins) &&
    (plugins.includes(PLUGIN_NAMESPACE) || plugins.includes(PLUGIN_PACKAGE))
  );
}

/**
 * Registers the `@tactical-ddd` plugin in the ESLint config of `configPath`
 * (the config's directory; `''` for the workspace root), through the
 * `@nx/eslint` AST helpers: the import of the plugin package and a first
 * block whose `plugins` maps {@link PLUGIN_NAMESPACE} to it (TD-0028).
 *
 * Idempotent: a config that already registers the plugin is not touched.
 * Nothing is written when `configPath` has no supported config.
 */
export function registerTacticalPlugin(
  tree: Tree,
  configPath = '',
): LintConfigEdit {
  const { addPluginsToLintConfig, isEslintConfigSupported } =
    eslintConfigUtils();
  if (!isEslintConfigSupported(tree, configPath)) {
    return noConfig(configPath, `the ${PLUGIN_PACKAGE} plugin`);
  }
  if (hasTacticalPlugin(tree, configPath)) {
    return { status: 'unchanged', added: [], skipped: [] };
  }
  // `@nx/eslint` maps the namespace to the package it imports from.
  addPluginsToLintConfig(tree, configPath, PLUGIN_NAMESPACE);
  return { status: 'written', added: [PLUGIN_NAMESPACE], skipped: [] };
}

/** Whether `override` is the block a layer's keys go into. */
const isLintRulesBlock = (override: LintOverride): boolean =>
  sameGlobs(override.files, LINT_RULES_FILES) &&
  !('ignores' in override) &&
  override.excludedFiles === undefined;

/**
 * Adds each `@tactical-ddd/*` key of `layer` as `'error'` to the project's own
 * ESLint config, through the `@nx/eslint` AST helpers. A key already present in
 * any block of that config, at any severity (`'off'` included), is left as
 * written and returned in `skipped` (TD-0028: a rerun never changes a
 * severity).
 *
 * The keys go into the block whose `files` are exactly the sources and that
 * ignores nothing; it is appended when the config has none. Idempotent: when
 * every key is present no write call is made. Nothing is written when the
 * project has no supported config.
 */
export function addLayerRuleKeys(
  tree: Tree,
  projectRoot: string,
  layer: LintLayer,
): LintConfigEdit {
  const {
    addOverrideToLintConfig,
    isEslintConfigSupported,
    lintConfigHasOverride,
    updateOverrideInLintConfig,
  } = eslintConfigUtils();
  const keys = ruleKeysFor(layer);
  if (!isEslintConfigSupported(tree, projectRoot)) {
    return noConfig(projectRoot, keys.join(', '));
  }

  const present = presentRuleKeys(tree, projectRoot);
  const skipped = keys.filter((key) => present.has(key));
  const missing = keys.filter((key) => !present.has(key));
  if (missing.length === 0) {
    return { status: 'unchanged', added: [], skipped };
  }

  const rules: Linter.RulesRecord = Object.fromEntries(
    missing.map((key) => [key, 'error' as const]),
  );
  if (lintConfigHasOverride(tree, projectRoot, isLintRulesBlock)) {
    let updated = false;
    updateOverrideInLintConfig(
      tree,
      projectRoot,
      (override) => !updated && isLintRulesBlock(override),
      (override) => {
        updated = true;
        return { ...override, rules: { ...override.rules, ...rules } };
      },
    );
  } else {
    addOverrideToLintConfig(tree, projectRoot, {
      files: LINT_RULES_FILES,
      rules,
    });
  }
  return { status: 'written', added: missing, skipped };
}
