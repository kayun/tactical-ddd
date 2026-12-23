import { joinPathFragments, type Tree, visitNotIgnoredFiles } from '@nx/devkit';
import { builtinModules } from 'module';

import {
  offRuleKeys,
  pluginNamespaceBindings,
  presentRuleKeys,
} from '../../../utils/eslint-lint-rules';
import {
  eslintConfigUtils,
  nodeBuiltinsBlockMissing,
  readDepConstraints,
  type DepConstraint,
} from '../../../utils/eslint-module-boundaries';
import {
  LAYERS_BY_RULE_KEY,
  lintLayerOfTags,
  PLUGIN_NAMESPACE,
  PLUGIN_PACKAGE,
  ruleKeysFor,
} from '../../../utils/lint-rules';
import type { CheckContext, ProjectContext } from '../context';
import type { Finding, FindingFunction } from '../finding';

/**
 * The check-column ids of the TD-0028 signal inventory this module reports,
 * one per `id` it emits; registered with `eslintConfig` in `./index.ts`.
 */
export const ids = [
  'boundary-table-rows',
  'node-imports-blocked',
  'no-library-pattern-in-restricted-imports',
  'layer-rule-keys',
  'opt-out-recorded',
  'plugin-namespace',
] as const;

/** A finding this module emits: its `id` is one of {@link ids}. */
type Emitted = Finding<(typeof ids)[number]>;

/** The ESLint core rule TD-0021 restricts imports with. */
const RESTRICTED_IMPORTS_RULE = 'no-restricted-imports';

/** The workspace's own records; `td/` holds the stamped TD copies, not decisions. */
const WORKSPACE_ADR_DIR = 'docs/adr';
const STAMPED_ADR_DIR = 'docs/adr/td/';

/** The platforms whose projects must not import `node:*` (TD-0021 #3). */
const NODE_FREE_PLATFORMS: readonly string[] = ['web', 'native'];

/** The library types whose sources must not import `node:*` (TD-0021 #3). */
const NODE_FREE_TYPES: readonly string[] = ['core', 'contracts', 'ports'];

/**
 * A pattern that names a platform library (`*-node`, `*-web/…`, `*-native*`);
 * applied only under a workspace scope, so `react-native` is not a library.
 */
const PLATFORM_LIBRARY_PATTERN = /-(?:node|web|native)(?:\/|\*|$)/;

type LintOverride = Parameters<
  Parameters<ReturnType<typeof eslintConfigUtils>['lintConfigHasOverride']>[2]
>[0];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const stringsOf = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];

/** The path of the ESLint config of `root` (`''` for the workspace root). */
function configPath(tree: Tree, root: string): string | undefined {
  const { findEslintFile, isEslintConfigSupported } = eslintConfigUtils();
  if (!isEslintConfigSupported(tree, root)) {
    return undefined;
  }
  const file = findEslintFile(tree, root);
  return file === null ? undefined : joinPathFragments(root, file);
}

/** A project with a supported config of its own, and that config's path. */
interface LintedProject {
  project: ProjectContext;
  file: string;
}

/** Every project with a supported ESLint config of its own, root projects aside. */
function lintedProjects(tree: Tree, context: CheckContext): LintedProject[] {
  return [...context.projects.values()].flatMap((project) => {
    if (project.root === '' || project.root === '.') {
      return [];
    }
    const file = configPath(tree, project.root);
    return file === undefined ? [] : [{ project, file }];
  });
}

/** The root config and every project config, with the name a finding reports. */
interface LintedConfig {
  name: string;
  root: string;
  file: string;
}

function lintedConfigs(tree: Tree, context: CheckContext): LintedConfig[] {
  const rootFile = configPath(tree, '');
  return [
    ...(rootFile === undefined
      ? []
      : [{ name: '.', root: '', file: rootFile }]),
    ...lintedProjects(tree, context).map(({ project, file }) => ({
      name: project.name,
      root: project.root,
      file,
    })),
  ];
}

// ---------------------------------------------------------------------------
// boundary-table-rows
// ---------------------------------------------------------------------------

/** One widening clause a constraint entry hit: its record and the tags. */
interface Widening {
  record: Finding['record'];
  what: string;
}

const isBuiltinBan = (name: string): boolean =>
  name.startsWith('node:') || builtinModules.includes(name);

/**
 * The clauses of TD-0006 #4, TD-0024 #7, TD-0018 #1/#3, TD-0021 #4/#6 an
 * entry widens the table by, in that order; an empty list when it hits none.
 */
function widenings(entry: DepConstraint): Widening[] {
  // Read back from a workspace config: a hand-written entry may lack the tag.
  const source: unknown = entry.sourceTag;
  if (typeof source !== 'string') {
    return [];
  }
  const allowed = stringsOf(entry.onlyDependOnLibsWithTags);
  const hits: Widening[] = [];
  const add = (
    record: Finding['record'],
    tags: string[],
    what: string,
  ): void => {
    if (tags.length > 0) {
      hits.push({ record, what: `${what} ${tags.join(', ')}` });
    }
  };

  const domain = /^domain:(.+)$/.exec(source)?.[1];
  if (domain !== undefined && domain !== '*') {
    add(
      'TD-0006',
      allowed.filter(
        (tag) =>
          tag === 'type:core' ||
          (tag.startsWith('domain:') && tag !== `domain:${domain}`),
      ),
      'allows core or another context:',
    );
  }

  if (
    source.startsWith('domain:') ||
    ['type:features', 'type:ui', 'type:utils', 'type:contracts'].includes(
      source,
    )
  ) {
    add(
      'TD-0024',
      allowed.filter((tag) => tag === 'type:ports'),
      'allows ports:',
    );
  }

  if (source === 'type:features' || source === 'type:core') {
    add(
      'TD-0018',
      allowed.filter(
        (tag) =>
          tag === 'type:infrastructure' ||
          (source === 'type:features' && tag === 'type:core'),
      ),
      'allows past the composition root:',
    );
  }

  // Features and a single context already report `type:core` above.
  const reportedAbove =
    source === 'type:features' || (domain !== undefined && domain !== '*');
  if (
    !['type:app', 'type:testing', 'type:core'].includes(source) &&
    !reportedAbove
  ) {
    add(
      'TD-0018',
      allowed.filter((tag) => tag === 'type:core'),
      'allows core from outside app, testing and core:',
    );
  }

  add(
    'TD-0021',
    stringsOf(entry['bannedExternalImports']).filter(isBuiltinBan),
    'bans Node built-ins through bannedExternalImports:',
  );

  if (
    source.startsWith('platform:') &&
    entry.onlyDependOnLibsWithTags !== undefined
  ) {
    hits.push({
      record: 'TD-0021',
      what: 'is a platform row with onlyDependOnLibsWithTags',
    });
  }

  return hits;
}

function boundaryTableRows(tree: Tree): Emitted[] {
  const blocks = readDepConstraints(tree);
  const file = configPath(tree, '');
  if (blocks === undefined || file === undefined) {
    return [];
  }

  const findings = new Map<string, Emitted>();
  const report = (finding: Emitted): void => {
    findings.set(`${finding.project}\0${finding.message}`, finding);
  };

  for (const entries of blocks) {
    for (const entry of entries) {
      // One finding per record, so each clause is reported under its own id.
      const byRecord = new Map<Finding['record'], string[]>();
      for (const { record, what } of widenings(entry)) {
        byRecord.set(record, [...(byRecord.get(record) ?? []), what]);
      }
      for (const [record, whats] of byRecord) {
        report({
          id: 'boundary-table-rows',
          record,
          project: entry.sourceTag,
          file,
          message: `${record}: the ${entry.sourceTag} row of @nx/enforce-module-boundaries widens the table (${whats.join('; ')}) — remove those tags; the table is in the record`,
        });
      }
    }
  }

  return [...findings.values()];
}

// ---------------------------------------------------------------------------
// node-imports-blocked
// ---------------------------------------------------------------------------

function nodeImportsBlocked(tree: Tree, context: CheckContext): Emitted[] {
  return lintedProjects(tree, context)
    .filter(
      ({ project }) =>
        ((project.platform !== undefined &&
          NODE_FREE_PLATFORMS.includes(project.platform)) ||
          (project.type !== undefined &&
            NODE_FREE_TYPES.includes(project.type))) &&
        nodeBuiltinsBlockMissing(tree, project.root),
    )
    .map(({ project, file }) => ({
      id: 'node-imports-blocked',
      record: 'TD-0021',
      project: project.name,
      file,
      message: `TD-0021: ${file} has no ${RESTRICTED_IMPORTS_RULE} block rejecting node:* — the domain and shared-kernel generators write it for platform:web/native and core, contracts and ports libraries`,
    }));
}

// ---------------------------------------------------------------------------
// no-library-pattern-in-restricted-imports
// ---------------------------------------------------------------------------

/** Every string an active `no-restricted-imports` rule's `patterns` name. */
function restrictedPatterns(override: LintOverride): string[] {
  const rule: unknown = override.rules?.[RESTRICTED_IMPORTS_RULE];
  if (!Array.isArray(rule)) {
    return [];
  }
  return rule.slice(1).flatMap((option: unknown) => {
    if (!isRecord(option) || !Array.isArray(option['patterns'])) {
      return [];
    }
    return option['patterns'].flatMap((pattern: unknown) =>
      typeof pattern === 'string'
        ? [pattern]
        : isRecord(pattern)
          ? stringsOf(pattern['group'])
          : [],
    );
  });
}

/** The import names of the workspace's libraries: tsconfig aliases and manifest names. */
function libraryNames(context: CheckContext): string[] {
  return [
    ...context.aliases.values(),
    ...[...context.projects.values()].flatMap((project) =>
      project.manifestName === undefined ? [] : [project.manifestName],
    ),
  ];
}

/** The `@scope/` prefixes of the workspace's library names. */
function libraryScopes(names: readonly string[]): string[] {
  return [
    ...new Set(
      names.flatMap((name) => {
        const scope = /^@[^/]+\//.exec(name)?.[0];
        return scope === undefined ? [] : [scope];
      }),
    ),
  ];
}

function namesLibrary(
  pattern: string,
  names: readonly string[],
  scopes: readonly string[],
): boolean {
  const bare = pattern.replace(/^!/, '');
  if (bare.startsWith('.') || bare.startsWith('node:')) {
    return false;
  }
  return (
    (scopes.some((scope) => bare.startsWith(scope)) &&
      PLATFORM_LIBRARY_PATTERN.test(bare)) ||
    names.some(
      (name) =>
        bare === name ||
        bare.startsWith(`${name}/`) ||
        bare.startsWith(`${name}*`),
    )
  );
}

function noLibraryPatternInRestrictedImports(
  tree: Tree,
  context: CheckContext,
): Emitted[] {
  const { lintConfigHasOverride } = eslintConfigUtils();
  const names = libraryNames(context);
  const scopes = libraryScopes(names);

  return lintedConfigs(tree, context).flatMap(({ name, root, file }) => {
    const offending = new Set<string>();
    lintConfigHasOverride(tree, root, (override) => {
      for (const pattern of restrictedPatterns(override)) {
        if (namesLibrary(pattern, names, scopes)) {
          offending.add(pattern);
        }
      }
      return false;
    });
    if (offending.size === 0) {
      return [];
    }
    return [
      {
        id: 'no-library-pattern-in-restricted-imports',
        record: 'TD-0021',
        project: name,
        file,
        message: `TD-0021: ${RESTRICTED_IMPORTS_RULE} in ${file} names a library (${[...offending].join(', ')}) — a boundary between projects is a tag rule of @nx/enforce-module-boundaries`,
      },
    ];
  });
}

// ---------------------------------------------------------------------------
// layer-rule-keys
// ---------------------------------------------------------------------------

function layerRuleKeys(tree: Tree, context: CheckContext): Emitted[] {
  return lintedProjects(tree, context).flatMap(({ project, file }) => {
    const layer = lintLayerOfTags(project.tags);
    if (layer === undefined) {
      return [];
    }
    const present = presentRuleKeys(tree, project.root);
    const missing = ruleKeysFor(layer).filter((key) => !present.has(key));
    const foreign = [...present]
      .filter((key) => {
        const layers = LAYERS_BY_RULE_KEY.get(key);
        return layers !== undefined && !layers.includes(layer);
      })
      .sort();
    if (missing.length === 0 && foreign.length === 0) {
      return [];
    }
    const parts = [
      ...(missing.length > 0 ? [`lacks ${missing.join(', ')}`] : []),
      ...(foreign.length > 0
        ? [`holds keys of another layer: ${foreign.join(', ')}`]
        : []),
    ];
    return [
      {
        id: 'layer-rule-keys',
        record: 'TD-0028',
        project: project.name,
        file,
        message: `TD-0028: the ${layer} config ${file} ${parts.join('; ')} — each layer's block holds exactly its keys; set a key to 'off' instead of removing it`,
      },
    ];
  });
}

// ---------------------------------------------------------------------------
// opt-out-recorded
// ---------------------------------------------------------------------------

const escapeRegExp = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The text of every workspace record under `docs/adr/`, stamped copies aside. */
function workspaceRecords(tree: Tree): string[] {
  if (!tree.exists(WORKSPACE_ADR_DIR)) {
    return [];
  }
  const texts: string[] = [];
  visitNotIgnoredFiles(tree, WORKSPACE_ADR_DIR, (path) => {
    if (!path.startsWith(STAMPED_ADR_DIR)) {
      texts.push(tree.read(path, 'utf-8') ?? '');
    }
  });
  return texts;
}

/** Whether a record names `key`, or its bare rule name, as a whole word. */
function isRecorded(key: string, records: readonly string[]): boolean {
  const rule = key.slice(PLUGIN_NAMESPACE.length + 1);
  const word = new RegExp(
    `(?:^|[^\\w/-])(?:${escapeRegExp(`${PLUGIN_NAMESPACE}/`)})?${escapeRegExp(rule)}(?![\\w-])`,
    'm',
  );
  return records.some((text) => word.test(text));
}

function optOutRecorded(tree: Tree, context: CheckContext): Emitted[] {
  let records: string[] | undefined;

  return lintedConfigs(tree, context).flatMap(({ name, root, file }) =>
    [...offRuleKeys(tree, root)]
      .filter((key) => key.startsWith(`${PLUGIN_NAMESPACE}/`))
      .sort()
      .filter((key) => {
        records ??= workspaceRecords(tree);
        return !isRecorded(key, records);
      })
      .map(
        (key): Emitted => ({
          id: 'opt-out-recorded',
          record: 'TD-0028',
          project: name,
          file,
          message: `TD-0028: ${key} is 'off' in ${file} with no line naming it under ${WORKSPACE_ADR_DIR}/ — record the opt-out in the workspace's own decision record`,
        }),
      ),
  );
}

// ---------------------------------------------------------------------------
// plugin-namespace
// ---------------------------------------------------------------------------

function pluginNamespace(tree: Tree, context: CheckContext): Emitted[] {
  return lintedConfigs(tree, context).flatMap(({ name, root, file }) => {
    const elsewhere = pluginNamespaceBindings(tree, root).filter(
      (binding) => binding !== PLUGIN_PACKAGE,
    );
    const ownRules = [...presentRuleKeys(tree, root)]
      .filter(
        (key) =>
          key.startsWith(`${PLUGIN_NAMESPACE}/`) &&
          !LAYERS_BY_RULE_KEY.has(key),
      )
      .sort();
    if (elsewhere.length === 0 && ownRules.length === 0) {
      return [];
    }
    const parts = [
      ...(elsewhere.length > 0
        ? [
            `binds ${PLUGIN_NAMESPACE} to ${elsewhere.map((binding) => binding ?? 'a value that is not an import').join(', ')}`,
          ]
        : []),
      ...(ownRules.length > 0
        ? [`names rules the plugin does not have: ${ownRules.join(', ')}`]
        : []),
    ];
    return [
      {
        id: 'plugin-namespace',
        record: 'TD-0028',
        project: name,
        file,
        message: `TD-0028: ${file} ${parts.join('; ')} — ${PLUGIN_NAMESPACE} is ${PLUGIN_PACKAGE} only; a workspace rule goes under its own namespace`,
      },
    ];
  });
}

/**
 * The findings on the workspace's flat or legacy JSON ESLint configs, read
 * through the `@nx/eslint` AST helpers (ADR-0012) and never written:
 * `boundary-table-rows`, `node-imports-blocked`,
 * `no-library-pattern-in-restricted-imports`, `layer-rule-keys`,
 * `opt-out-recorded` and `plugin-namespace` (TD-0028 signal inventory).
 */
export const eslintConfig: FindingFunction = (tree, context) => [
  ...boundaryTableRows(tree),
  ...nodeImportsBlocked(tree, context),
  ...noLibraryPatternInRestrictedImports(tree, context),
  ...layerRuleKeys(tree, context),
  ...optOutRecorded(tree, context),
  ...pluginNamespace(tree, context),
];
