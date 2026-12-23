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

type TsNode = Parameters<Ts['forEachChild']>[0];

function parseFlatConfig(
  ts: Ts,
  fileName: string,
  source: string,
): ReturnType<Ts['createSourceFile']> {
  return ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith('.cjs') ? ts.ScriptKind.JS : ts.ScriptKind.TS,
  );
}

/**
 * Every property of every `rules: { … }` object literal in a flat config, in
 * any block, with or without `files`: its key and its value node.
 */
function flatConfigRuleEntries(
  ts: Ts,
  fileName: string,
  source: string,
): Array<[string, TsNode]> {
  const entries: Array<[string, TsNode]> = [];
  const visit = (node: TsNode): void => {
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
          // A shorthand or method has no value literal: it reads as not off.
          entries.push([
            property.name.text,
            ts.isPropertyAssignment(property) ? property.initializer : property,
          ]);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(parseFlatConfig(ts, fileName, source));
  return entries;
}

/** Whether a flat-config rule value is `'off'`, `0`, or a list starting with one. */
function isOffNode(ts: Ts, node: TsNode): boolean {
  const severity =
    ts.isArrayLiteralExpression(node) && node.elements.length > 0
      ? node.elements[0]
      : node;
  return (
    ((ts.isStringLiteral(severity) ||
      ts.isNoSubstitutionTemplateLiteral(severity)) &&
      severity.text === 'off') ||
    (ts.isNumericLiteral(severity) && severity.text === '0')
  );
}

/** Whether a JSON rule value is `'off'`, `0`, or a list starting with one. */
const isOffValue = (value: unknown): boolean => {
  const severity: unknown = Array.isArray(value) ? value[0] : value;
  return severity === 'off' || severity === 0;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Every rule of the ESLint config of `root`, in any block, as key → value: for
 * a flat config each `rules` object, whether or not its block has `files`
 * (the value is the AST node); for a legacy `.eslintrc.json` the top-level
 * `rules` and each `overrides[].rules`. Empty when `root` has no config.
 */
function ruleEntries(
  tree: Tree,
  root: string,
): Array<[string, { off: boolean }]> {
  const { findEslintFile } = eslintConfigUtils();
  const file = findEslintFile(tree, root);
  if (file === null) {
    return [];
  }
  const path = joinPathFragments(root, file);

  if (FLAT_CONFIG_SUFFIXES.some((suffix) => file.endsWith(suffix))) {
    const source = tree.read(path, 'utf-8');
    if (source === null) {
      return [];
    }
    const ts = loadEnsureTypescript()();
    return flatConfigRuleEntries(ts, path, source).map(([key, node]) => [
      key,
      { off: isOffNode(ts, node) },
    ]);
  }

  if (!file.endsWith('.json')) {
    return [];
  }
  const config = readJson<{ rules?: unknown; overrides?: unknown }>(tree, path);
  const overrides: unknown[] = Array.isArray(config.overrides)
    ? config.overrides
    : [];
  return [
    config.rules,
    ...overrides.map((override) =>
      typeof override === 'object' && override !== null && 'rules' in override
        ? override.rules
        : undefined,
    ),
  ].flatMap((rules) =>
    isRecord(rules)
      ? Object.entries(rules).map(
          ([key, value]): [string, { off: boolean }] => [
            key,
            { off: isOffValue(value) },
          ],
        )
      : [],
  );
}

/**
 * Every rule key the ESLint config of `root` names, in any block: for a flat
 * config each `rules` object, whether or not its block has `files`; for a
 * legacy `.eslintrc.json` the top-level `rules` and each `overrides[].rules`.
 */
export function presentRuleKeys(tree: Tree, root: string): Set<string> {
  return new Set(ruleEntries(tree, root).map(([key]) => key));
}

/**
 * The rule keys the ESLint config of `root` sets to `'off'` or `0` (bare or
 * as the first element of a list) in any block, read like
 * {@link presentRuleKeys}.
 */
export function offRuleKeys(tree: Tree, root: string): Set<string> {
  return new Set(
    ruleEntries(tree, root)
      .filter(([, { off }]) => off)
      .map(([key]) => key),
  );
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
 * The module specifier each `plugins: { '@tactical-ddd': X }` entry of a flat
 * config binds the namespace to, in source order: `X` read through
 * `import X from`, `import * as X from`, a named import, `const X =
 * require(…)` or `await import(…)` (`.default` included), or an inline
 * `require(…)`/`import(…)`. An entry whose value cannot be traced to a module
 * gives `undefined`.
 */
function flatConfigNamespaceBindings(
  ts: Ts,
  fileName: string,
  source: string,
): Array<string | undefined> {
  const sourceFile = parseFlatConfig(ts, fileName, source);
  const modules = new Map<string, string>();

  const moduleOf = (node: TsNode): string | undefined => {
    if (ts.isParenthesizedExpression(node) || ts.isAwaitExpression(node)) {
      return moduleOf(node.expression);
    }
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'default') {
      return moduleOf(node.expression);
    }
    if (ts.isIdentifier(node)) {
      return modules.get(node.text);
    }
    if (
      ts.isCallExpression(node) &&
      ((ts.isIdentifier(node.expression) &&
        node.expression.text === 'require') ||
        node.expression.kind === ts.SyntaxKind.ImportKeyword)
    ) {
      const [specifier] = node.arguments;
      return specifier !== undefined && ts.isStringLiteralLike(specifier)
        ? specifier.text
        : undefined;
    }
    return undefined;
  };

  const collect = (node: TsNode): void => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const specifier = node.moduleSpecifier.text;
      const clause = node.importClause;
      if (clause?.name !== undefined) {
        modules.set(clause.name.text, specifier);
      }
      const bindings = clause?.namedBindings;
      if (bindings !== undefined && ts.isNamespaceImport(bindings)) {
        modules.set(bindings.name.text, specifier);
      } else if (bindings !== undefined) {
        for (const element of bindings.elements) {
          modules.set(element.name.text, specifier);
        }
      }
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer !== undefined
    ) {
      const specifier = moduleOf(node.initializer);
      if (specifier !== undefined) {
        modules.set(node.name.text, specifier);
      }
    }
    ts.forEachChild(node, collect);
  };
  collect(sourceFile);

  const bindings: Array<string | undefined> = [];
  const visit = (node: TsNode): void => {
    if (
      ts.isPropertyAssignment(node) &&
      (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
      node.name.text === 'plugins' &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      for (const property of node.initializer.properties) {
        if (
          ts.isPropertyAssignment(property) &&
          ts.isStringLiteral(property.name) &&
          property.name.text === PLUGIN_NAMESPACE
        ) {
          bindings.push(moduleOf(property.initializer));
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return bindings;
}

/**
 * What each `@tactical-ddd` entry of the flat config of `root` (the workspace
 * root by default) is bound to: the module specifier its value resolves to,
 * or `undefined` when it cannot be traced (see
 * {@link flatConfigNamespaceBindings}). Read only. Empty for a legacy
 * `.eslintrc.json`, where ESLint resolves the namespace to its package by
 * name, and when `root` has no supported config.
 */
export function pluginNamespaceBindings(
  tree: Tree,
  root = '',
): ReadonlyArray<string | undefined> {
  const { findEslintFile, isEslintConfigSupported } = eslintConfigUtils();
  const file = isEslintConfigSupported(tree, root)
    ? findEslintFile(tree, root)
    : null;
  if (
    file === null ||
    !FLAT_CONFIG_SUFFIXES.some((suffix) => file.endsWith(suffix))
  ) {
    return [];
  }
  const path = joinPathFragments(root, file);
  const source = tree.read(path, 'utf-8');
  return source === null
    ? []
    : flatConfigNamespaceBindings(loadEnsureTypescript()(), path, source);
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
