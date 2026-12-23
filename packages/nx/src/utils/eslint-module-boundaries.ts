import { type Tree } from '@nx/devkit';

import type { Linter } from 'eslint';

import { warning } from './logger';

/**
 * The slice of `@nx/eslint`'s flat-config AST utilities this module and
 * `eslint-lint-rules.ts` rely on.
 */
export type EslintConfigUtils = Pick<
  typeof import('@nx/eslint/internal'),
  | 'addOverrideToLintConfig'
  | 'addPluginsToLintConfig'
  | 'findEslintFile'
  | 'isEslintConfigSupported'
  | 'lintConfigHasOverride'
  | 'updateOverrideInLintConfig'
>;

/**
 * Loads `@nx/eslint`'s ESLint-config AST utilities across Nx major versions.
 *
 * Nx >= 23 exposes them through the curated `@nx/eslint/internal` subpath. Nx 22
 * has no such subpath (requiring it throws "Cannot find module
 * '@nx/eslint/internal'"), but ships no `package.json` `exports` map either, so
 * the utilities can be required directly from their module path instead.
 */
function loadEslintConfigUtils(): EslintConfigUtils {
  try {
    return require('@nx/eslint/internal');
  } catch {
    return require('@nx/eslint/src/generators/utils/eslint-file');
  }
}

const loadedEslintConfigUtils = loadEslintConfigUtils();

/**
 * The `@nx/eslint` config utilities, loaded once by this module so the
 * `@nx/eslint/internal` require and its Nx 22 fallback stay in one place
 * (ADR-0012).
 */
export function eslintConfigUtils(): EslintConfigUtils {
  return loadedEslintConfigUtils;
}

const {
  addOverrideToLintConfig,
  isEslintConfigSupported,
  lintConfigHasOverride,
  updateOverrideInLintConfig,
} = loadedEslintConfigUtils;

/** The module-boundaries rule whose `depConstraints` encode the dependency graph. */
export const MODULE_BOUNDARIES_RULE = '@nx/enforce-module-boundaries';

/**
 * A single `@nx/enforce-module-boundaries` dependency constraint. An entry read
 * back from a workspace config may carry further keys of the rule
 * (`bannedExternalImports`, `allowedExternalImports`, …); the helpers below
 * pass such entries through unchanged, so those keys survive.
 */
export interface DepConstraint {
  sourceTag: string;
  onlyDependOnLibsWithTags?: string[];
  notDependOnLibsWithTags?: string[];
  /** The rule's other keys, kept as a workspace wrote them (see above). */
  [key: string]: unknown;
}

/** A single `no-restricted-imports` pattern group with its violation message. */
interface RestrictedImportPattern {
  group: string[];
  message: string;
}

/**
 * Baseline options every `@nx/enforce-module-boundaries` rule we write carries.
 * The `allow` glob keeps libraries free to import the workspace's flat ESLint
 * config files (which live outside any project's source) without tripping the
 * boundary check.
 */
const DEFAULT_RULE_OPTIONS = {
  enforceBuildableLibDependency: true,
  allow: ['^.*/eslint(\\.base)?\\.config\\.[cm]?[jt]s$'],
};

/** The two tag lists of a constraint a generator extends. */
const CONSTRAINT_TAG_LISTS = [
  'onlyDependOnLibsWithTags',
  'notDependOnLibsWithTags',
] as const;

/**
 * `existing` extended by the tags of `incoming` (same source tag): each tag
 * list gains the tags it lacks, appended after the ones it has; every other
 * key and tag of `existing` is kept. An `existing` entry without an
 * `onlyDependOnLibsWithTags` list allows every tag already, so it gets none —
 * giving it one would narrow it. A missing `notDependOnLibsWithTags` list is
 * an empty one and gains the incoming tags. Returns `existing` itself when it
 * lacks nothing, so an unchanged config is not rewritten.
 */
function extendConstraint(
  existing: DepConstraint,
  incoming: DepConstraint,
): DepConstraint {
  let next = existing;
  for (const key of CONSTRAINT_TAG_LISTS) {
    const wanted = incoming[key];
    const current = existing[key];
    if (!wanted || (key === 'onlyDependOnLibsWithTags' && !current)) {
      continue;
    }
    const list = Array.isArray(current) ? current : [];
    const missing = wanted.filter((tag) => !list.includes(tag));
    if (missing.length > 0) {
      next = { ...next, [key]: [...list, ...missing] };
    }
  }
  return next;
}

/**
 * Merges `incoming` into `existing`, keyed by `sourceTag`, without removing
 * anything: an entry whose source tag exists extends that entry
 * ({@link extendConstraint}), any other is appended as a copy. The order of
 * `existing` is kept, so a rerun changes nothing (idempotent). Entries without
 * a `sourceTag` (combo constraints) are never matched.
 */
function extendConstraints(
  existing: DepConstraint[],
  incoming: DepConstraint[],
): DepConstraint[] {
  const next = [...existing];
  for (const entry of incoming) {
    const index = next.findIndex(
      (candidate) => candidate.sourceTag === entry.sourceTag,
    );
    if (index === -1) {
      next.push(structuredClone(entry));
    } else {
      next[index] = extendConstraint(next[index], entry);
    }
  }
  return next;
}

/** The boundary rule as stored in a config, split into its parts. */
interface ParsedRule {
  severity: Linter.RuleSeverity;
  options: Record<string, unknown>;
  constraints: DepConstraint[];
}

type LintOverride = Parameters<Parameters<typeof lintConfigHasOverride>[2]>[0];

/**
 * Splits the boundary rule of `override` into severity, options and
 * constraints. The rule may be a bare severity string (`'error'`) or the usual
 * `[severity, options]` tuple; the bare form yields empty options, and the
 * writer layers the baseline options under them so that
 * `enforceBuildableLibDependency`/`allow` are never silently dropped.
 */
function parseRule(override: LintOverride): ParsedRule {
  const rule = override.rules?.[MODULE_BOUNDARIES_RULE];
  const severity: Linter.RuleSeverity = Array.isArray(rule)
    ? (rule[0] as Linter.RuleSeverity)
    : ((rule as Linter.RuleSeverity | undefined) ?? 'error');
  const options = (Array.isArray(rule) ? (rule[1] ?? {}) : {}) as Record<
    string,
    unknown
  >;
  const constraints = Array.isArray(options.depConstraints)
    ? (options.depConstraints as DepConstraint[])
    : [];
  return { severity, options, constraints };
}

const hasBoundaryRule = (override: LintOverride): boolean =>
  Boolean(override.rules?.[MODULE_BOUNDARIES_RULE]);

interface EditOptions {
  /**
   * The list a new rule starts from when the config lacks one: the rule is
   * then added with the baseline options and `edit(seed)`. Without it, a
   * config without the rule is skipped with a warning.
   */
  seed?: DepConstraint[];
}

/**
 * The shared core of the `depConstraints` helpers: reads the current list of
 * the root `@nx/enforce-module-boundaries` rule, passes it to `edit` and writes
 * the result back through the `@nx/eslint` AST utilities.
 *
 * A config whose every block `edit` leaves equal is not rewritten.
 *
 * Returns `false` (and warns) when there is no supported ESLint config at the
 * root, or — without a `seed` — when the config has no boundary rule.
 */
function editDepConstraints(
  tree: Tree,
  edit: (current: DepConstraint[]) => DepConstraint[],
  { seed }: EditOptions,
): boolean {
  if (!isEslintConfigSupported(tree)) {
    warning(
      'No supported ESLint config found at the workspace root — skipping module boundary rules.',
    );
    return false;
  }

  // Every block that carries the rule, in config order: the predicate never
  // matches, so the lookup visits them all.
  const blocks: ParsedRule[] = [];
  lintConfigHasOverride(tree, '', (override) => {
    if (hasBoundaryRule(override)) {
      blocks.push(parseRule(override));
    }
    return false;
  });

  if (blocks.length === 0) {
    if (!seed) {
      warning(
        `No ${MODULE_BOUNDARIES_RULE} rule in the root ESLint config — skipping module boundary rules.`,
      );
      return false;
    }
    addOverrideToLintConfig(tree, '', {
      files: ['**/*.ts', '**/*.js'],
      rules: {
        [MODULE_BOUNDARIES_RULE]: [
          'error',
          { ...DEFAULT_RULE_OPTIONS, depConstraints: edit(seed) },
        ],
      },
    });
    return true;
  }

  if (
    blocks.every(
      ({ constraints }) =>
        JSON.stringify(edit(constraints)) === JSON.stringify(constraints),
    )
  ) {
    return true;
  }

  // Each block is edited from its own list: `@nx/eslint` calls the update for
  // every matching block, and one shared result would overwrite the others.
  updateOverrideInLintConfig(tree, '', hasBoundaryRule, (override) => {
    const { severity, options, constraints } = parseRule(override);
    const updatedRule: Linter.RuleEntry = [
      severity,
      {
        ...DEFAULT_RULE_OPTIONS,
        ...options,
        depConstraints: edit(constraints),
      },
    ];
    return {
      ...override,
      rules: { ...override.rules, [MODULE_BOUNDARIES_RULE]: updatedRule },
    };
  });
  return true;
}

/**
 * The `depConstraints` of every root block that carries the
 * `@nx/enforce-module-boundaries` rule, in config order, read through the
 * `@nx/eslint` AST helpers; nothing is written. An empty list means the root
 * config has no boundary rule; `undefined` that the workspace root has no
 * supported ESLint config (e.g. `linter: none`).
 */
export function readDepConstraints(tree: Tree): DepConstraint[][] | undefined {
  if (!isEslintConfigSupported(tree)) {
    return undefined;
  }

  const blocks: DepConstraint[][] = [];
  lintConfigHasOverride(tree, '', (override) => {
    if (hasBoundaryRule(override)) {
      blocks.push(parseRule(override).constraints);
    }
    return false;
  });
  return blocks;
}

/**
 * Extends the root `@nx/enforce-module-boundaries` rule with `constraints`
 * (ADR-0012): an entry whose source tag the rule has gains the tags it lacks,
 * any other is appended. Nothing is removed or replaced, so the tags and keys
 * a workspace added to an entry (`bannedExternalImports`, …) survive every
 * run. Existing rule options are kept; the baseline options are filled in for
 * any that are missing. A call that adds nothing leaves the config as it is.
 *
 * When the root config has no boundary rule, it is created from `seed`
 * extended by `constraints` — the caller passes the full baseline table, so a
 * rule a generator creates is never a partial one.
 *
 * Returns `false` (and warns) when there is no supported ESLint config at the
 * workspace root — e.g. the workspace was set up with `linter: none`.
 */
export function extendDepConstraints(
  tree: Tree,
  constraints: DepConstraint[],
  seed: DepConstraint[],
): boolean {
  return editDepConstraints(
    tree,
    (current) => extendConstraints(current, constraints),
    { seed },
  );
}

/**
 * Edits the `depConstraints` of the root `@nx/enforce-module-boundaries` rule
 * in place: `edit` receives the current list and returns the next one. Entries
 * the callback does not change must be returned as they are, so keys and tags
 * a workspace added survive. A callback that changes nothing leaves the config
 * as it is.
 *
 * Returns `false` (and warns) when there is no supported ESLint config or the
 * config has no boundary rule — the signal for a migration to skip the
 * workspace (TD-0018). The rule is never created here.
 */
export function updateDepConstraints(
  tree: Tree,
  edit: (current: DepConstraint[]) => DepConstraint[],
): boolean {
  return editDepConstraints(tree, edit, {});
}

/**
 * The `no-restricted-imports` patterns enforcing Clean Architecture layering
 * *inside* a domain's `core` library (TD-0004): `domain` may not reach into
 * `application` or `infrastructure`, and `application` may not reach into
 * `infrastructure`.
 *
 * The patterns are written as `../**\/<layer>` rather than `../<layer>`, so
 * they also catch a file in a nested folder climbing two or more levels
 * (`../../application/x` from `domain/entities/`). `**` matches an empty span
 * too, so this one form covers the sibling case as well. The leading `../` is
 * what keeps the pattern relative: without it, an unrelated package whose path
 * happens to contain an `infrastructure` segment would be blocked.
 *
 * There is no absolute-path pattern: a file of the library that imports the
 * library through its own alias (`<prefix>/<name>-core`, deep path or not) is
 * already reported by `@nx/enforce-module-boundaries`
 * (`noSelfCircularDependencies`), and an alias never names a layer folder.
 */
const DOMAIN_LAYER_PATTERNS: RestrictedImportPattern[] = [
  {
    group: [
      '../**/application/*',
      '../**/application',
      '../**/infrastructure/*',
      '../**/infrastructure',
    ],
    message:
      'Clean Architecture violation: Domain layer must be independent and cannot import from Application or Infrastructure layers.',
  },
];

const APPLICATION_LAYER_PATTERNS: RestrictedImportPattern[] = [
  {
    group: ['../**/infrastructure/*', '../**/infrastructure'],
    message:
      'Clean Architecture violation: Application layer cannot import from Infrastructure layer.',
  },
];

/** The spec and test files of a layer folder: they run in Node (TD-0021). */
const layerSpecs = (layer: string): string[] => [
  `src/lib/${layer}/**/*.spec.ts`,
  `src/lib/${layer}/**/*.test.ts`,
];

/**
 * The two blocks of one layer: its sources, specs and tests excepted — the
 * block TD-0021 joins `node:*` to — and its specs and tests, with the same
 * layering and no `node:*` (a specs-only block is never joined). In flat
 * config the source block's `ignores` keeps it off the specs, so a spec gets
 * only the second block's options; a legacy `.eslintrc*` gets the same shape
 * through `excludedFiles`.
 */
function layerBlocks(
  layer: string,
  patterns: RestrictedImportPattern[],
): Parameters<typeof addOverrideToLintConfig>[2][] {
  const rules = {
    'no-restricted-imports': ['error', { patterns }] as Linter.RuleEntry,
  };
  return [
    {
      files: [`src/lib/${layer}/**/*.ts`],
      excludedFiles: layerSpecs(layer),
      rules,
    },
    { files: layerSpecs(layer), rules },
  ];
}

/** The four layering blocks of a `core` library, in the order they are written. */
export const coreLayerBlocks = (): Parameters<
  typeof addOverrideToLintConfig
>[2][] => [
  ...layerBlocks('domain', DOMAIN_LAYER_PATTERNS),
  ...layerBlocks('application', APPLICATION_LAYER_PATTERNS),
];

/**
 * Adds Clean Architecture import boundaries to a `core` library's own ESLint
 * config (`<libraryRoot>/eslint.config.*` or `.eslintrc*`) via
 * `no-restricted-imports` blocks scoped to the `domain` and `application`
 * layer folders, sources and specs apart (see {@link layerBlocks}).
 * `@nx/enforce-module-boundaries` guards dependencies *between* projects;
 * these rules guard the layering *within* the core library.
 *
 * No-op (returning `false`) when the library has no ESLint config — e.g. it was
 * generated with `linter: none`.
 */
export function applyCleanArchitectureBoundaries(
  tree: Tree,
  libraryRoot: string,
): boolean {
  if (!isEslintConfigSupported(tree, libraryRoot)) {
    return false;
  }

  for (const block of coreLayerBlocks()) {
    addOverrideToLintConfig(tree, libraryRoot, block);
  }

  return true;
}

/** The message prefix of every layering pattern the generators write. */
const LAYER_MESSAGE_PREFIX = 'Clean Architecture violation:';

const LAYER_PATTERNS: Readonly<Record<string, RestrictedImportPattern[]>> = {
  domain: DOMAIN_LAYER_PATTERNS,
  application: APPLICATION_LAYER_PATTERNS,
};

const sameGlobs = (value: unknown, globs: readonly string[]): boolean => {
  const list = asList(value);
  return (
    list.length === globs.length && globs.every((glob) => list.includes(glob))
  );
};

/** Whether `override` is a generator-written layering block of `layer`'s sources. */
const isLayerSourceBlock =
  (layer: string) =>
  (override: LintOverride): boolean =>
    sameGlobs(override.files, [`src/lib/${layer}/**/*.ts`]) &&
    hasActiveRestrictedImports(override);

/**
 * The layering patterns of `rule` replaced by the current ones of `layer`:
 * every object pattern whose message starts with "Clean Architecture
 * violation:" — the relative `../<layer>` forms and the absolute-path forms
 * older versions wrote — gives way to the current set, placed first; every
 * other pattern (`node:*`, the workspace's own) is kept after it.
 */
function withCurrentLayerPatterns(rule: unknown, layer: string): unknown {
  if (!Array.isArray(rule) || !isRecord(rule[1])) {
    return rule;
  }
  const options = rule[1];
  const patterns: unknown[] = Array.isArray(options.patterns)
    ? options.patterns
    : [];
  const kept = patterns.filter(
    (pattern) =>
      !(
        isRecord(pattern) &&
        typeof pattern.message === 'string' &&
        pattern.message.startsWith(LAYER_MESSAGE_PREFIX)
      ),
  );
  return [
    rule[0],
    { ...options, patterns: [...LAYER_PATTERNS[layer], ...kept] },
    ...rule.slice(2),
  ];
}

/**
 * Brings the TD-0004 layering blocks of an existing `core` library to the
 * shape {@link applyCleanArchitectureBoundaries} writes today, through the
 * `@nx/eslint` AST helpers — for the 0.6.0 migration:
 *
 * - the source block of `src/lib/domain/**` and `src/lib/application/**`
 *   gets the current patterns (the `../**\/<layer>` forms, no absolute-path
 *   forms), keeping every other pattern of its rule, and leaves specs and
 *   tests out (`ignores` in a flat config, `excludedFiles` in a legacy one);
 * - the specs-only block of each layer is added when missing.
 *
 * Only blocks whose `files` are exactly the generated glob are touched, so a
 * hand-written block is left alone. Idempotent: a library already in shape is
 * not rewritten. Returns `false` when the library has no supported ESLint
 * config or no generated layering block — nothing to bring up to date.
 */
export function upgradeCoreLayerBlocks(
  tree: Tree,
  libraryRoot: string,
): boolean {
  if (!isEslintConfigSupported(tree, libraryRoot)) {
    return false;
  }
  const flat = tree
    .children(libraryRoot)
    .some((file) => file.startsWith('eslint.config.'));
  const ignoresKey = flat ? 'ignores' : 'excludedFiles';
  let found = false;

  for (const [index, layer] of ['domain', 'application'].entries()) {
    const isSource = isLayerSourceBlock(layer);
    if (!lintConfigHasOverride(tree, libraryRoot, isSource)) {
      continue;
    }
    found = true;

    const needsUpgrade = (override: LintOverride): boolean => {
      if (!isSource(override)) {
        return false;
      }
      const rule = override.rules?.[RESTRICTED_IMPORTS_RULE];
      const ignores = (override as unknown as Record<string, unknown>)[
        ignoresKey
      ];
      return (
        !sameGlobs(ignores, layerSpecs(layer)) ||
        JSON.stringify(withCurrentLayerPatterns(rule, layer)) !==
          JSON.stringify(rule)
      );
    };
    if (lintConfigHasOverride(tree, libraryRoot, needsUpgrade)) {
      updateOverrideInLintConfig(
        tree,
        libraryRoot,
        needsUpgrade,
        (override) => ({
          ...override,
          [ignoresKey]: layerSpecs(layer),
          rules: {
            ...override.rules,
            [RESTRICTED_IMPORTS_RULE]: withCurrentLayerPatterns(
              override.rules?.[RESTRICTED_IMPORTS_RULE],
              layer,
            ) as Linter.RuleEntry,
          },
        }),
      );
    }

    const specBlock = coreLayerBlocks()[index * 2 + 1];
    if (
      !lintConfigHasOverride(tree, libraryRoot, (override) =>
        sameGlobs(override.files, layerSpecs(layer)),
      )
    ) {
      addOverrideToLintConfig(tree, libraryRoot, specBlock);
    }
  }

  return found;
}

/** The ESLint core rule that carries the TD-0021 Node built-ins block. */
const RESTRICTED_IMPORTS_RULE = 'no-restricted-imports';

/** The one pattern the TD-0021 block rejects: every `node:` specifier. */
const NODE_BUILTINS_GROUP = 'node:*';

/** The violation message of the TD-0021 block, verbatim from the record. */
const NODE_BUILTINS_MESSAGE =
  'Node built-in: not available in a browser or React Native bundle (TD-0021).';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Whether one entry of a `no-restricted-imports` `patterns` list rejects
 * `node:*`: the bare string form, or an object form whose `group` lists it.
 * `regex` entries are not read.
 */
const patternRejectsNodeBuiltins = (pattern: unknown): boolean =>
  pattern === NODE_BUILTINS_GROUP ||
  (isRecord(pattern) &&
    Array.isArray(pattern.group) &&
    pattern.group.includes(NODE_BUILTINS_GROUP));

/**
 * Whether `override` already carries a `no-restricted-imports` rule with a
 * `node:*` pattern — the "no such block yet" test of TD-0021. A hand-written
 * group that lists `node:*` next to other patterns counts as present. A bare
 * severity or a `paths`-only option rejects no built-in and does not count.
 */
function hasNodeBuiltinsPattern(override: LintOverride): boolean {
  const rule: unknown = override.rules?.[RESTRICTED_IMPORTS_RULE];
  if (!Array.isArray(rule)) {
    return false;
  }
  return rule
    .slice(1)
    .some(
      (option: unknown) =>
        isRecord(option) &&
        Array.isArray(option.patterns) &&
        option.patterns.some(patternRejectsNodeBuiltins),
    );
}

const isRuleSeverity = (value: unknown): value is Linter.RuleSeverity =>
  value === 0 ||
  value === 1 ||
  value === 2 ||
  value === 'off' ||
  value === 'warn' ||
  value === 'error';

/**
 * Whether `override` turns `no-restricted-imports` on (any severity but
 * `off`/`0`). A block that switches the rule off — typically for specs — is
 * left alone.
 */
function hasActiveRestrictedImports(override: LintOverride): boolean {
  const rule: unknown = override.rules?.[RESTRICTED_IMPORTS_RULE];
  const severity: unknown = Array.isArray(rule) ? rule[0] : rule;
  return isRuleSeverity(severity) && severity !== 'off' && severity !== 0;
}

/**
 * The TD-0021 group joined to the `patterns` of an existing
 * `no-restricted-imports` entry, keeping its severity, `paths` and patterns.
 *
 * ESLint takes either one `{ paths, patterns }` object or a list of path
 * names/objects; the list form becomes `{ paths: <list> }`. A `patterns` list
 * may not mix strings and objects, so string patterns are kept together as
 * one `{ group }` object — a group is matched as one gitignore set, exactly as
 * the string list was.
 */
function withNodeBuiltinsGroup(rule: unknown): Linter.RuleEntry {
  const nodeGroup: RestrictedImportPattern = {
    group: [NODE_BUILTINS_GROUP],
    message: NODE_BUILTINS_MESSAGE,
  };
  const severity: Linter.RuleSeverity = Array.isArray(rule)
    ? isRuleSeverity(rule[0])
      ? rule[0]
      : 'error'
    : isRuleSeverity(rule)
      ? rule
      : 'error';
  const options: unknown[] = Array.isArray(rule) ? rule.slice(1) : [];
  const [first] = options;
  const objectForm =
    options.length === 1 &&
    isRecord(first) &&
    ('paths' in first || 'patterns' in first);
  const base: Record<string, unknown> = objectForm
    ? first
    : options.length > 0
      ? { paths: options }
      : {};

  const existing: unknown[] = Array.isArray(base.patterns) ? base.patterns : [];
  const strings = existing.filter(
    (pattern): pattern is string => typeof pattern === 'string',
  );
  const objects = existing.filter((pattern) => typeof pattern !== 'string');
  const patterns: unknown[] = [
    ...(strings.length > 0 ? [{ group: strings }] : []),
    ...objects,
    nodeGroup,
  ];

  return [severity, { ...base, patterns }];
}

/** The sources the TD-0021 block covers, specs and tests excepted. */
const NODE_BUILTINS_FILES = ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx'];
const NODE_BUILTINS_IGNORES = ['**/*.spec.*', '**/*.test.*'];

const asList = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : value === undefined ? [] : [value];

/** Whether `override` is the TD-0021 block itself: its files and a `node:*` pattern. */
function isNodeBuiltinsBlock(override: LintOverride): boolean {
  const files = asList(override.files);
  return (
    hasNodeBuiltinsPattern(override) &&
    NODE_BUILTINS_FILES.every((glob) => files.includes(glob))
  );
}

/** Whether every glob of `override` names specs or tests only — they run in Node. */
const targetsSpecsOnly = (override: LintOverride): boolean => {
  const files = asList(override.files);
  return (
    files.length > 0 &&
    files.every(
      (glob) =>
        typeof glob === 'string' &&
        (glob.includes('.spec.') || glob.includes('.test.')),
    )
  );
};

/**
 * A project block that turns `no-restricted-imports` on for sources and does
 * not reject `node:*` yet: in flat config it replaces the TD-0021 block's
 * options for the files both match, so it needs the group in its own options.
 */
const needsNodeBuiltinsGroup = (override: LintOverride): boolean =>
  hasActiveRestrictedImports(override) &&
  !hasNodeBuiltinsPattern(override) &&
  !targetsSpecsOnly(override);

/**
 * Adds the TD-0021 Node built-ins block to the project's **own** flat ESLint
 * config (`<projectRoot>/eslint.config.*`), through the `@nx/eslint` AST
 * helpers: every `node:*` import is rejected in the project's sources, specs
 * and tests excepted. Meant for a `platform:web` or `platform:native` project
 * and for a `type:core`, `type:contracts` or `type:ports` library.
 *
 * Bare built-in names (`fs`, `crypto`, `buffer`) are left out — bundlers alias
 * them to polyfills — and no library-name pattern is written: every boundary
 * between projects stays a tag rule (TD-0006). Nothing goes to the root config.
 *
 * In flat config the last block that sets a rule for a file wins, options and
 * all. So the block goes **first** in the project's array, and every project
 * block that already turns `no-restricted-imports` on for sources gets the
 * `node:*` group joined to its own options (TD-0021, Consequences): a file such
 * a block matches keeps the project's restrictions and gains `node:*`; a file
 * it does not match is covered by the TD-0021 block. Neither the project's
 * restrictions nor the built-ins are dropped, whatever the blocks' `files`.
 *
 * A root config that turns the rule on for the same files would still win over
 * a block placed before its spread; that case is reported with a warning.
 *
 * Idempotent: a second call finds the block and every joined group and writes
 * nothing. No-op returning `false` when the project has no ESLint config (e.g.
 * it was generated with `linter: none`); the caller decides whether to log.
 */
export function applyNodeBuiltinsBlock(
  tree: Tree,
  projectRoot: string,
): boolean {
  if (!isEslintConfigSupported(tree, projectRoot)) {
    return false;
  }

  if (lintConfigHasOverride(tree, projectRoot, needsNodeBuiltinsGroup)) {
    updateOverrideInLintConfig(
      tree,
      projectRoot,
      needsNodeBuiltinsGroup,
      (override) => ({
        ...override,
        rules: {
          ...override.rules,
          [RESTRICTED_IMPORTS_RULE]: withNodeBuiltinsGroup(
            override.rules?.[RESTRICTED_IMPORTS_RULE],
          ),
        },
      }),
    );
  }

  if (!lintConfigHasOverride(tree, projectRoot, isNodeBuiltinsBlock)) {
    // `excludedFiles` is the typed key of an override; `@nx/eslint` writes it
    // as `ignores` in a flat config (the globs already hold a `/`, so unchanged).
    addOverrideToLintConfig(
      tree,
      projectRoot,
      {
        files: NODE_BUILTINS_FILES,
        excludedFiles: NODE_BUILTINS_IGNORES,
        rules: {
          [RESTRICTED_IMPORTS_RULE]: [
            'error',
            {
              patterns: [
                {
                  group: [NODE_BUILTINS_GROUP],
                  message: NODE_BUILTINS_MESSAGE,
                },
              ],
            },
          ],
        },
      },
      { insertAtTheEnd: false },
    );
  }

  if (
    isEslintConfigSupported(tree) &&
    lintConfigHasOverride(tree, '', needsNodeBuiltinsGroup)
  ) {
    warning(
      `The root ESLint config turns "no-restricted-imports" on without "node:*"; ` +
        `for the files it matches it replaces the TD-0021 block of ${projectRoot}. ` +
        `Add { group: ['node:*'] } to its patterns or narrow its files.`,
    );
  }

  return true;
}

/**
 * Whether the project's supported ESLint config lacks the TD-0021 block that
 * {@link applyNodeBuiltinsBlock} writes: no block over the project's sources
 * with a `node:*` pattern. Read only; `false` when the project has no
 * supported config, since there is nothing the block could go into.
 */
export function nodeBuiltinsBlockMissing(
  tree: Tree,
  projectRoot: string,
): boolean {
  return (
    isEslintConfigSupported(tree, projectRoot) &&
    !lintConfigHasOverride(tree, projectRoot, isNodeBuiltinsBlock)
  );
}

/**
 * {@link applyNodeBuiltinsBlock} for a library a generator has just created,
 * with the linter that generator was asked for. A library that was meant to be
 * linted (`linter: 'eslint'`) and has no ESLint config the block could go into
 * gets a warning, so the missing block is not silent; a library generated
 * without a linter has nothing to carry the block and is left alone.
 *
 * Returns what {@link applyNodeBuiltinsBlock} returns: whether the project has
 * an ESLint config that now carries the block.
 */
export function applyNodeBuiltinsBlockOrWarn(
  tree: Tree,
  projectRoot: string,
  linter: 'eslint' | 'none' | undefined,
): boolean {
  const applied = applyNodeBuiltinsBlock(tree, projectRoot);

  if (!applied && linter === 'eslint') {
    warning(
      `No ESLint config found in ${projectRoot}: the TD-0021 block rejecting node:* imports was not added. Add it by hand.`,
    );
  }

  return applied;
}
