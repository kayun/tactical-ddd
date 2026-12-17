import { type Tree } from '@nx/devkit';

import type { Linter } from 'eslint';

import { warning } from './logger';

/**
 * The slice of `@nx/eslint`'s flat-config AST utilities this module relies on.
 */
type EslintConfigUtils = Pick<
  typeof import('@nx/eslint/internal'),
  | 'addOverrideToLintConfig'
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

const {
  addOverrideToLintConfig,
  isEslintConfigSupported,
  lintConfigHasOverride,
  updateOverrideInLintConfig,
} = loadEslintConfigUtils();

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

/**
 * Merges `incoming` constraints into `existing`, keyed by `sourceTag`: an
 * incoming constraint replaces any existing one with the same `sourceTag`,
 * otherwise it is appended. Order of first appearance is preserved so the
 * config stays stable across re-runs (idempotent).
 */
function mergeConstraints(
  existing: DepConstraint[],
  incoming: DepConstraint[],
): DepConstraint[] {
  const bySource = new Map<string, DepConstraint>();
  for (const constraint of [...existing, ...incoming]) {
    bySource.set(constraint.sourceTag, constraint);
  }
  return [...bySource.values()];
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
  /** Add the rule (baseline options + `edit([])`) when the config lacks it. */
  createRule: boolean;
  /** Leave the config untouched when `edit` returns an equal list. */
  skipUnchanged: boolean;
}

/**
 * The shared core of the `depConstraints` helpers: reads the current list of
 * the root `@nx/enforce-module-boundaries` rule, passes it to `edit` and writes
 * the result back through the `@nx/eslint` AST utilities.
 *
 * Returns `false` (and warns) when there is no supported ESLint config at the
 * root, or — without `createRule` — when the config has no boundary rule.
 */
function editDepConstraints(
  tree: Tree,
  edit: (current: DepConstraint[]) => DepConstraint[],
  { createRule, skipUnchanged }: EditOptions,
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
    if (!createRule) {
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
          { ...DEFAULT_RULE_OPTIONS, depConstraints: edit([]) },
        ],
      },
    });
    return true;
  }

  if (
    skipUnchanged &&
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
 * Ensures the root `@nx/enforce-module-boundaries` rule exists and that every
 * constraint in `constraints` is present in its `depConstraints` (merged by
 * `sourceTag`). Existing rule options are preserved; the baseline options are
 * filled in for any that are missing.
 *
 * Returns `false` (and warns) when there is no ESLint config to update — e.g.
 * the workspace was set up with `linter: none`.
 */
export function applyDepConstraints(
  tree: Tree,
  constraints: DepConstraint[],
): boolean {
  return editDepConstraints(
    tree,
    (current) => mergeConstraints(current, constraints),
    { createRule: true, skipUnchanged: false },
  );
}

/**
 * Adds each constraint whose `sourceTag` has no entry in the root
 * `@nx/enforce-module-boundaries` rule yet, creating the rule when it is
 * missing. An existing entry with the same `sourceTag` is left untouched, with
 * any keys the workspace added to it — never replaced (TD-0018, TD-0021). A
 * call that adds nothing leaves the config as it is.
 *
 * Returns `false` (and warns) when there is no supported ESLint config at the
 * workspace root.
 */
export function addMissingDepConstraints(
  tree: Tree,
  constraints: DepConstraint[],
): boolean {
  return editDepConstraints(
    tree,
    (current) => [
      ...current,
      ...constraints.filter(
        (constraint) =>
          !current.some((entry) => entry.sourceTag === constraint.sourceTag),
      ),
    ],
    { createRule: true, skipUnchanged: true },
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
  return editDepConstraints(tree, edit, {
    createRule: false,
    skipUnchanged: true,
  });
}

/**
 * The `no-restricted-imports` patterns enforcing Clean Architecture layering
 * *inside* a domain's `core` library: `domain` may not reach into `application`
 * or `infrastructure`, and `application` may not reach into `infrastructure`.
 *
 * Each layer gets a relative-path rule and, when an organization `prefix` is
 * known, an absolute-path rule that closes the loophole of bypassing the
 * relative rule through a workspace alias.
 *
 * The relative patterns are written as `../**\/<layer>` rather than
 * `../<layer>`, so they also catch a file in a nested folder climbing two or
 * more levels (`../../application/x` from `domain/entities/`). `**` matches an
 * empty span too, so this one form covers the sibling case as well. The leading
 * `../` is what keeps the pattern relative: without it, an unrelated package
 * whose path happens to contain an `infrastructure` segment would be blocked.
 */
function domainLayerPatterns(prefix?: string): RestrictedImportPattern[] {
  const patterns: RestrictedImportPattern[] = [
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

  if (prefix) {
    patterns.push({
      group: [
        `${prefix}/*/core/infrastructure/*`,
        `${prefix}/*/core/application/*`,
      ],
      message:
        'Clean Architecture violation: Domain layer cannot import upper layers via absolute paths.',
    });
  }

  return patterns;
}

function applicationLayerPatterns(prefix?: string): RestrictedImportPattern[] {
  const patterns: RestrictedImportPattern[] = [
    {
      group: ['../**/infrastructure/*', '../**/infrastructure'],
      message:
        'Clean Architecture violation: Application layer cannot import from Infrastructure layer.',
    },
  ];

  if (prefix) {
    patterns.push({
      group: [`${prefix}/*/core/infrastructure/*`],
      message:
        'Clean Architecture violation: Application layer cannot import Infrastructure via absolute paths.',
    });
  }

  return patterns;
}

/**
 * Adds Clean Architecture import boundaries to a `core` library's own ESLint
 * config (`<libraryRoot>/eslint.config.*`) via `no-restricted-imports` overrides
 * scoped to the `domain` and `application` layer folders. `@nx/enforce-module-
 * boundaries` guards dependencies *between* projects; these rules guard the
 * layering *within* the core library.
 *
 * No-op (returning `false`) when the library has no ESLint config — e.g. it was
 * generated with `linter: none`.
 */
export function applyCleanArchitectureBoundaries(
  tree: Tree,
  libraryRoot: string,
  prefix?: string,
): boolean {
  if (!isEslintConfigSupported(tree, libraryRoot)) {
    return false;
  }

  addOverrideToLintConfig(tree, libraryRoot, {
    files: ['src/lib/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: domainLayerPatterns(prefix) },
      ],
    },
  });

  addOverrideToLintConfig(tree, libraryRoot, {
    files: ['src/lib/application/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: applicationLayerPatterns(prefix) },
      ],
    },
  });

  return true;
}
