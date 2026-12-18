import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { Tree, readJson, writeJson } from '@nx/devkit';
import { lintConfigHasOverride } from '@nx/eslint/internal';
import { Linter } from 'eslint';

import {
  addMissingDepConstraints,
  applyCleanArchitectureBoundaries,
  applyDepConstraints,
  applyNodeBuiltinsBlock,
  applyNodeBuiltinsBlockOrWarn,
  MODULE_BOUNDARIES_RULE,
  updateDepConstraints,
  type DepConstraint,
} from './eslint-module-boundaries';

const SHARED: DepConstraint = {
  sourceTag: 'scope:shared',
  onlyDependOnLibsWithTags: ['scope:shared'],
};
const DOMAIN: DepConstraint = {
  sourceTag: 'scope:domain',
  onlyDependOnLibsWithTags: ['scope:domain', 'scope:shared'],
};
const PLATFORM_WEB: DepConstraint = {
  sourceTag: 'platform:web',
  notDependOnLibsWithTags: ['platform:node', 'platform:native'],
};
const PLATFORM_NODE: DepConstraint = {
  sourceTag: 'platform:node',
  notDependOnLibsWithTags: ['platform:web', 'platform:native'],
};
/** A workspace-extended entry: a key the helpers' interface does not name. */
const WORKSPACE_WEB = {
  sourceTag: 'platform:web',
  notDependOnLibsWithTags: ['platform:node'],
  bannedExternalImports: ['lodash'],
};

const restoreFlatConfigEnv = (original: string | undefined): void => {
  if (original === undefined) {
    delete process.env.ESLINT_USE_FLAT_CONFIG;
  } else {
    process.env.ESLINT_USE_FLAT_CONFIG = original;
  }
};

const readLegacyConstraints = (tree: Tree): DepConstraint[] => {
  const overrides = readJson(tree, '.eslintrc.json').overrides as Array<{
    rules?: Record<string, unknown>;
  }>;
  const override = overrides.find((o) => o.rules?.[MODULE_BOUNDARIES_RULE]);
  const [, options] = override?.rules?.[MODULE_BOUNDARIES_RULE] as [
    string,
    { depConstraints: DepConstraint[] },
  ];
  return options.depConstraints;
};

const seedLegacyConstraints = (tree: Tree, constraints: object[]): void =>
  writeJson(tree, '.eslintrc.json', {
    root: true,
    overrides: [
      {
        files: ['*.ts'],
        rules: {
          [MODULE_BOUNDARIES_RULE]: [
            'error',
            {
              enforceBuildableLibDependency: true,
              depConstraints: constraints,
            },
          ],
        },
      },
    ],
  });

/** A flat root config whose boundary rule holds `constraints` verbatim. */
const flatConfigWith = (constraints: object[]): string =>
  `export default [
  {
    files: ['**/*.ts'],
    rules: {
      '${MODULE_BOUNDARIES_RULE}': [
        'error',
        {
          enforceBuildableLibDependency: true,
          depConstraints: ${JSON.stringify(constraints, null, 2)},
        },
      ],
    },
  },
];
`;

/** A flat root config with two boundary blocks, each holding its own list. */
const flatConfigWithTwoBlocks = (
  tsConstraints: object[],
  jsConstraints: object[],
): string =>
  `export default [
${[
  ['**/*.ts', tsConstraints],
  ['**/*.js', jsConstraints],
]
  .map(
    ([files, constraints]) => `  {
    files: ['${String(files)}'],
    rules: {
      '${MODULE_BOUNDARIES_RULE}': [
        'error',
        {
          enforceBuildableLibDependency: true,
          depConstraints: ${JSON.stringify(constraints, null, 2)},
        },
      ],
    },
  },`,
  )
  .join('\n')}
];
`;

/** Config text without whitespace, so it compares against `JSON.stringify`. */
const compact = (text: string): string => text.replace(/\s/g, '');

const spyOnWarn = () =>
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);

describe('applyDepConstraints', () => {
  let tree: Tree;
  const originalFlatConfig = process.env.ESLINT_USE_FLAT_CONFIG;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  afterEach(() => {
    // `@nx/eslint`'s utils pick the flat vs legacy code path from this env var;
    // each suite pins it, so restore it between tests.
    if (originalFlatConfig === undefined) {
      delete process.env.ESLINT_USE_FLAT_CONFIG;
    } else {
      process.env.ESLINT_USE_FLAT_CONFIG = originalFlatConfig;
    }
  });

  // Reads the boundary rule's options object from a legacy `.eslintrc.json`.
  const readRuleOptions = (): Record<string, unknown> => {
    const overrides = readJson(tree, '.eslintrc.json').overrides as Array<{
      rules?: Record<string, unknown>;
    }>;
    const override = overrides.find((o) => o.rules?.[MODULE_BOUNDARIES_RULE]);
    return (
      override?.rules?.[MODULE_BOUNDARIES_RULE] as [string, object]
    )[1] as Record<string, unknown>;
  };
  const readConstraints = (): DepConstraint[] =>
    readRuleOptions().depConstraints as DepConstraint[];

  const seedLegacyConfig = (rule: unknown) =>
    writeJson(tree, '.eslintrc.json', {
      root: true,
      overrides: [
        { files: ['*.ts'], rules: { [MODULE_BOUNDARIES_RULE]: rule } },
      ],
    });

  describe('when no ESLint config is present', () => {
    it('returns false and warns rather than throwing', () => {
      const warn = jest
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);

      expect(applyDepConstraints(tree, [SHARED])).toBe(false);
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('No supported ESLint config'),
      );

      warn.mockRestore();
    });
  });

  // Pin the legacy (`.eslintrc.json`) code path so the rule can be read back as
  // JSON and asserted on exactly, independent of the host ESLint version.
  describe('legacy .eslintrc.json — existing empty rule', () => {
    beforeEach(() => {
      process.env.ESLINT_USE_FLAT_CONFIG = 'false';
      seedLegacyConfig([
        'error',
        { enforceBuildableLibDependency: true, depConstraints: [] },
      ]);
    });

    it('returns true and populates the empty depConstraints', () => {
      expect(applyDepConstraints(tree, [SHARED, DOMAIN])).toBe(true);
      expect(readConstraints()).toEqual([SHARED, DOMAIN]);
    });

    it('preserves the existing rule options', () => {
      applyDepConstraints(tree, [SHARED]);

      expect(readRuleOptions().enforceBuildableLibDependency).toBe(true);
    });

    it('merges by sourceTag — replacing a same-tag constraint, appending new ones', () => {
      applyDepConstraints(tree, [SHARED]);

      const sharedUpdated: DepConstraint = {
        sourceTag: 'scope:shared',
        onlyDependOnLibsWithTags: ['scope:shared', 'type:contracts'],
      };
      applyDepConstraints(tree, [sharedUpdated, DOMAIN]);

      const constraints = readConstraints();
      expect(constraints).toContainEqual(sharedUpdated);
      expect(constraints).toContainEqual(DOMAIN);
      // The same sourceTag is replaced in place, never duplicated.
      expect(
        constraints.filter((c) => c.sourceTag === 'scope:shared'),
      ).toHaveLength(1);
    });

    it('is idempotent — re-applying the same constraints does not duplicate', () => {
      applyDepConstraints(tree, [SHARED, DOMAIN]);
      applyDepConstraints(tree, [SHARED, DOMAIN]);

      expect(readConstraints()).toEqual([SHARED, DOMAIN]);
    });
  });

  describe('legacy .eslintrc.json — rule stored as a bare severity string', () => {
    beforeEach(() => {
      process.env.ESLINT_USE_FLAT_CONFIG = 'false';
      seedLegacyConfig('error');
    });

    it('rebuilds the rule with baseline options instead of dropping them', () => {
      applyDepConstraints(tree, [SHARED]);

      const options = readRuleOptions();
      expect(options.enforceBuildableLibDependency).toBe(true);
      expect(options.allow).toBeDefined();
      expect(options.depConstraints).toEqual([SHARED]);
    });
  });

  describe('flat config without a boundary rule yet', () => {
    beforeEach(() => {
      process.env.ESLINT_USE_FLAT_CONFIG = 'true';
    });

    it('appends an override carrying the rule, baseline options and constraints', () => {
      tree.write('eslint.config.mjs', 'export default [];\n');

      expect(applyDepConstraints(tree, [SHARED])).toBe(true);

      const config = tree.read('eslint.config.mjs', 'utf-8') ?? '';
      expect(config).toContain(MODULE_BOUNDARIES_RULE);
      expect(config).toContain('onlyDependOnLibsWithTags');
      expect(config).toContain('enforceBuildableLibDependency');
      expect(config).toContain('scope:shared');
    });

    it('writes a notDependOnLibsWithTags constraint into the config AST', () => {
      tree.write('eslint.config.mjs', 'export default [];\n');

      expect(applyDepConstraints(tree, [PLATFORM_WEB])).toBe(true);

      const config = tree.read('eslint.config.mjs', 'utf-8') ?? '';
      expect(config).toContain('notDependOnLibsWithTags');
      expect(config).toContain('platform:web');
      expect(config).toContain('platform:node');
      expect(config).toContain('platform:native');
    });
  });
});

describe('addMissingDepConstraints', () => {
  let tree: Tree;
  const originalFlatConfig = process.env.ESLINT_USE_FLAT_CONFIG;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  afterEach(() => restoreFlatConfigEnv(originalFlatConfig));

  it('returns false and warns when no ESLint config is present', () => {
    const warn = spyOnWarn();

    expect(addMissingDepConstraints(tree, [PLATFORM_WEB])).toBe(false);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('No supported ESLint config'),
    );

    warn.mockRestore();
  });

  describe('legacy .eslintrc.json', () => {
    beforeEach(() => {
      process.env.ESLINT_USE_FLAT_CONFIG = 'false';
      seedLegacyConstraints(tree, [SHARED, WORKSPACE_WEB]);
    });

    it('appends a missing source tag and leaves an existing entry as it is', () => {
      expect(
        addMissingDepConstraints(tree, [PLATFORM_WEB, PLATFORM_NODE]),
      ).toBe(true);

      const constraints = readLegacyConstraints(tree);
      expect(constraints).toStrictEqual([SHARED, WORKSPACE_WEB, PLATFORM_NODE]);
    });

    it('changes nothing on a second call', () => {
      addMissingDepConstraints(tree, [PLATFORM_WEB, PLATFORM_NODE]);
      const afterFirst = tree.read('.eslintrc.json', 'utf-8');

      addMissingDepConstraints(tree, [PLATFORM_WEB, PLATFORM_NODE]);

      expect(tree.read('.eslintrc.json', 'utf-8')).toBe(afterFirst);
    });

    it('leaves the config untouched when every source tag is present', () => {
      const before = tree.read('.eslintrc.json', 'utf-8');

      expect(addMissingDepConstraints(tree, [PLATFORM_WEB])).toBe(true);

      expect(tree.read('.eslintrc.json', 'utf-8')).toBe(before);
    });
  });

  describe('flat config', () => {
    beforeEach(() => {
      process.env.ESLINT_USE_FLAT_CONFIG = 'true';
    });

    it('creates the rule when the config has none', () => {
      tree.write('eslint.config.mjs', 'export default [];\n');

      expect(addMissingDepConstraints(tree, [PLATFORM_WEB])).toBe(true);

      const config = tree.read('eslint.config.mjs', 'utf-8') ?? '';
      expect(config).toContain(MODULE_BOUNDARIES_RULE);
      expect(config).toContain('notDependOnLibsWithTags');
    });

    it('appends a missing source tag and keeps the existing entry with its extra keys', () => {
      tree.write('eslint.config.mjs', flatConfigWith([SHARED, WORKSPACE_WEB]));

      expect(
        addMissingDepConstraints(tree, [PLATFORM_WEB, PLATFORM_NODE]),
      ).toBe(true);

      const config = compact(tree.read('eslint.config.mjs', 'utf-8') ?? '');
      // The seeded entry, extra key included, is still there verbatim…
      expect(config).toContain(JSON.stringify(WORKSPACE_WEB));
      // …and is not replaced by, or doubled with, the incoming one.
      expect(config.match(/"sourceTag":"platform:web"/g)).toHaveLength(1);
      expect(config).toContain(JSON.stringify(PLATFORM_NODE));
    });

    it('changes nothing on a second call', () => {
      tree.write('eslint.config.mjs', flatConfigWith([SHARED, WORKSPACE_WEB]));
      addMissingDepConstraints(tree, [PLATFORM_WEB, PLATFORM_NODE]);
      const afterFirst = tree.read('eslint.config.mjs', 'utf-8');

      addMissingDepConstraints(tree, [PLATFORM_WEB, PLATFORM_NODE]);

      expect(tree.read('eslint.config.mjs', 'utf-8')).toBe(afterFirst);
    });

    it('edits each boundary block from its own list', () => {
      tree.write(
        'eslint.config.mjs',
        flatConfigWithTwoBlocks([SHARED, WORKSPACE_WEB], [DOMAIN]),
      );

      expect(addMissingDepConstraints(tree, [PLATFORM_NODE])).toBe(true);

      const config = compact(tree.read('eslint.config.mjs', 'utf-8') ?? '');
      const [tsBlock, jsBlock] = config.split(`files:['**/*.js']`);
      expect(tsBlock).toContain(
        compact(
          JSON.stringify([SHARED, WORKSPACE_WEB, PLATFORM_NODE], null, 2),
        ),
      );
      expect(jsBlock).toContain(
        compact(JSON.stringify([DOMAIN, PLATFORM_NODE], null, 2)),
      );
      expect(jsBlock).not.toContain('"sourceTag":"scope:shared"');
    });

    it('updates a later block when only that block is missing the entry', () => {
      tree.write(
        'eslint.config.mjs',
        flatConfigWithTwoBlocks([PLATFORM_NODE], [DOMAIN]),
      );

      expect(addMissingDepConstraints(tree, [PLATFORM_NODE])).toBe(true);

      const config = compact(tree.read('eslint.config.mjs', 'utf-8') ?? '');
      const [, jsBlock] = config.split(`files:['**/*.js']`);
      expect(jsBlock).toContain(
        compact(JSON.stringify([DOMAIN, PLATFORM_NODE], null, 2)),
      );
    });
  });
});

describe('updateDepConstraints', () => {
  let tree: Tree;
  const originalFlatConfig = process.env.ESLINT_USE_FLAT_CONFIG;

  const CORE_OLD: DepConstraint = {
    sourceTag: 'type:core',
    onlyDependOnLibsWithTags: [
      'type:contracts',
      'type:utils',
      'type:infrastructure',
      'type:core',
    ],
  };
  const FEATURES_OLD: DepConstraint = {
    sourceTag: 'type:features',
    onlyDependOnLibsWithTags: [
      'type:contracts',
      'type:core',
      'type:infrastructure',
      'type:features',
      'type:custom',
    ],
  };

  /** What a migration does: drop tags from two lists, keep everything else. */
  const without =
    (sourceTag: string, removed: string[]) =>
    (entry: DepConstraint): DepConstraint =>
      entry.sourceTag === sourceTag && entry.onlyDependOnLibsWithTags
        ? {
            ...entry,
            onlyDependOnLibsWithTags: entry.onlyDependOnLibsWithTags.filter(
              (tag) => !removed.includes(tag),
            ),
          }
        : entry;
  const migrate = (current: DepConstraint[]): DepConstraint[] =>
    current
      .map(without('type:core', ['type:infrastructure']))
      .map(without('type:features', ['type:core', 'type:infrastructure']));

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  afterEach(() => restoreFlatConfigEnv(originalFlatConfig));

  it('returns false and warns when no ESLint config is present', () => {
    const warn = spyOnWarn();

    expect(updateDepConstraints(tree, migrate)).toBe(false);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('No supported ESLint config'),
    );

    warn.mockRestore();
  });

  describe('legacy .eslintrc.json', () => {
    beforeEach(() => {
      process.env.ESLINT_USE_FLAT_CONFIG = 'false';
    });

    it('edits the lists without dropping other entries or tags', () => {
      seedLegacyConstraints(tree, [CORE_OLD, FEATURES_OLD, SHARED]);

      expect(updateDepConstraints(tree, migrate)).toBe(true);

      expect(readLegacyConstraints(tree)).toStrictEqual([
        {
          sourceTag: 'type:core',
          onlyDependOnLibsWithTags: [
            'type:contracts',
            'type:utils',
            'type:core',
          ],
        },
        {
          sourceTag: 'type:features',
          onlyDependOnLibsWithTags: [
            'type:contracts',
            'type:features',
            'type:custom',
          ],
        },
        SHARED,
      ]);
    });

    it('changes nothing on a second call', () => {
      seedLegacyConstraints(tree, [CORE_OLD, FEATURES_OLD, SHARED]);
      updateDepConstraints(tree, migrate);
      const afterFirst = tree.read('.eslintrc.json', 'utf-8');

      expect(updateDepConstraints(tree, migrate)).toBe(true);

      expect(tree.read('.eslintrc.json', 'utf-8')).toBe(afterFirst);
    });

    it('returns false and warns when the config has no boundary rule', () => {
      writeJson(tree, '.eslintrc.json', { root: true, overrides: [] });
      const before = tree.read('.eslintrc.json', 'utf-8');
      const warn = spyOnWarn();

      expect(updateDepConstraints(tree, migrate)).toBe(false);
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining(`No ${MODULE_BOUNDARIES_RULE} rule`),
      );
      expect(tree.read('.eslintrc.json', 'utf-8')).toBe(before);

      warn.mockRestore();
    });
  });

  describe('flat config', () => {
    beforeEach(() => {
      process.env.ESLINT_USE_FLAT_CONFIG = 'true';
    });

    it('edits the lists in the config AST and is a no-op the second time', () => {
      tree.write(
        'eslint.config.mjs',
        flatConfigWith([CORE_OLD, FEATURES_OLD, SHARED]),
      );

      expect(updateDepConstraints(tree, migrate)).toBe(true);
      const afterFirst = tree.read('eslint.config.mjs', 'utf-8') ?? '';
      expect(afterFirst).toContain('type:custom');
      expect(compact(afterFirst)).toContain(JSON.stringify(SHARED));
      expect(afterFirst).not.toContain('type:infrastructure');

      updateDepConstraints(tree, migrate);
      expect(tree.read('eslint.config.mjs', 'utf-8')).toBe(afterFirst);
    });

    it('keeps the entries of every boundary block', () => {
      tree.write(
        'eslint.config.mjs',
        flatConfigWithTwoBlocks([CORE_OLD, SHARED], [FEATURES_OLD, DOMAIN]),
      );

      expect(updateDepConstraints(tree, migrate)).toBe(true);

      const config = compact(tree.read('eslint.config.mjs', 'utf-8') ?? '');
      const [tsBlock, jsBlock] = config.split(`files:['**/*.js']`);
      expect(tsBlock).toContain(JSON.stringify(SHARED));
      expect(tsBlock).not.toContain('type:features');
      expect(jsBlock).toContain(JSON.stringify(DOMAIN));
      expect(jsBlock).toContain('type:custom');
      expect(jsBlock).not.toContain('"sourceTag":"scope:shared"');
      expect(config).not.toContain('type:infrastructure');
    });
  });
});

describe('applyCleanArchitectureBoundaries', () => {
  let tree: Tree;
  const originalFlatConfig = process.env.ESLINT_USE_FLAT_CONFIG;
  const LIB = 'libs/payments/core';

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    process.env.ESLINT_USE_FLAT_CONFIG = 'true';
    tree.write(
      `${LIB}/eslint.config.mjs`,
      "import baseConfig from '../../../eslint.config.mjs';\n\nexport default [...baseConfig];\n",
    );
  });

  afterEach(() => {
    if (originalFlatConfig === undefined) {
      delete process.env.ESLINT_USE_FLAT_CONFIG;
    } else {
      process.env.ESLINT_USE_FLAT_CONFIG = originalFlatConfig;
    }
  });

  const readConfig = (): string =>
    tree.read(`${LIB}/eslint.config.mjs`, 'utf-8') ?? '';

  it('returns false when the library has no ESLint config', () => {
    expect(
      applyCleanArchitectureBoundaries(tree, 'libs/other/core', '@my-org'),
    ).toBe(false);
  });

  it('restricts the domain layer from importing application or infrastructure', () => {
    expect(applyCleanArchitectureBoundaries(tree, LIB, '@my-org')).toBe(true);

    const config = readConfig();
    expect(config).toContain('src/lib/domain/**/*.ts');
    expect(config).toContain('no-restricted-imports');
    expect(config).toContain('../**/application');
    expect(config).toContain('../**/infrastructure');
    expect(config).toContain('Domain layer must be independent');
  });

  it('restricts the application layer from importing infrastructure', () => {
    applyCleanArchitectureBoundaries(tree, LIB, '@my-org');

    const config = readConfig();
    expect(config).toContain('src/lib/application/**/*.ts');
    expect(config).toContain(
      'Application layer cannot import from Infrastructure',
    );
  });

  it('adds absolute-path guards scoped to the organization prefix', () => {
    applyCleanArchitectureBoundaries(tree, LIB, '@my-org');

    expect(readConfig()).toContain('@my-org/*/core/infrastructure/*');
  });

  it('omits the absolute-path guards when no prefix is given', () => {
    applyCleanArchitectureBoundaries(tree, LIB);

    const config = readConfig();
    // Relative-path rules still apply…
    expect(config).toContain('../**/infrastructure');
    // …but there is no absolute alias rule to anchor on.
    expect(config).not.toContain('/core/infrastructure/*');
  });

  /**
   * The patterns are only worth what ESLint makes of them, and the difference
   * between `../infrastructure/*` and `../**\/infrastructure/*` is invisible in
   * a substring assertion. So run the real rule over the groups the generator
   * just wrote, rather than trusting the text.
   */
  describe('the patterns as ESLint reads them', () => {
    /** Patterns from the override scoped to one layer's folder. */
    const groupsFor = (layer: 'domain' | 'application'): string[] => {
      const config = readConfig();
      const start = config.indexOf(`src/lib/${layer}/**/*.ts`);
      const end = config.indexOf('src/lib/', start + 1);
      const block = config.slice(start, end === -1 ? undefined : end);

      // The written config quotes with `"`, but do not depend on that.
      const patterns = [...block.matchAll(/group:\s*\[([^\]]*)\]/g)].flatMap(
        ([, body]) =>
          [...body.matchAll(/["']([^"']+)["']/g)].map(([, pattern]) => pattern),
      );

      return [...new Set(patterns)];
    };

    const isBlocked = (patterns: string[], specifier: string): boolean =>
      new Linter({ configType: 'flat' })
        .verify(`import { a } from '${specifier}';`, {
          languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
          rules: {
            'no-restricted-imports': [
              'error',
              { patterns: [{ group: patterns, message: 'nope' }] },
            ],
          },
        })
        .some((message) => message.ruleId === 'no-restricted-imports');

    beforeEach(() => {
      applyCleanArchitectureBoundaries(tree, LIB, '@my-org');
    });

    describe('in the domain layer', () => {
      it.each([
        ['../application/use-case', 'a sibling layer folder'],
        ['../infrastructure/repo', 'the other sibling layer folder'],
        [
          '../../application/use-case',
          'a layer two levels up, from a nested folder',
        ],
        ['../../../infrastructure/repo', 'a layer three levels up'],
        ['../../infrastructure', 'a layer folder itself, from a nested folder'],
        [
          '@my-org/auth/core/infrastructure/repo',
          'the same folder via a workspace alias',
        ],
      ])('blocks %s (%s)', (specifier) => {
        expect(isBlocked(groupsFor('domain'), specifier)).toBe(true);
      });

      it.each([
        ['../value-objects/pin', 'a sibling folder within the same layer'],
        ['./neighbour', 'a file next to this one'],
        ['@my-org/auth-contracts', "the domain's own contracts"],
        ['@my-org/shared-infrastructure', 'the shared kernel'],
        [
          '@other/infrastructure/client',
          'an unrelated package with such a segment',
        ],
      ])('leaves %s alone (%s)', (specifier) => {
        expect(isBlocked(groupsFor('domain'), specifier)).toBe(false);
      });
    });

    describe('in the application layer', () => {
      it.each([
        ['../infrastructure/repo', 'a sibling layer folder'],
        [
          '../../infrastructure/repo',
          'a layer two levels up, from a nested folder',
        ],
        ['../../infrastructure', 'the folder itself, from a nested folder'],
      ])('blocks %s (%s)', (specifier) => {
        expect(isBlocked(groupsFor('application'), specifier)).toBe(true);
      });

      it.each([
        [
          '../domain/pin-credential.entity',
          'the layer it is allowed to build on',
        ],
        ['../../domain/pin.value-object', 'that layer from a nested folder'],
        ['./ports/token-repository.port', 'a port beside it'],
      ])('leaves %s alone (%s)', (specifier) => {
        expect(isBlocked(groupsFor('application'), specifier)).toBe(false);
      });
    });
  });
});

describe('applyNodeBuiltinsBlock', () => {
  let tree: Tree;
  const originalFlatConfig = process.env.ESLINT_USE_FLAT_CONFIG;
  const PROJECT = 'libs/shop/features-web';
  const MESSAGE =
    'Node built-in: not available in a browser or React Native bundle (TD-0021).';
  const PROJECT_CONFIG =
    "import baseConfig from '../../../eslint.config.mjs';\n\nexport default [...baseConfig];\n";

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    process.env.ESLINT_USE_FLAT_CONFIG = 'true';
    tree.write('eslint.config.mjs', 'export default [];\n');
    tree.write(`${PROJECT}/eslint.config.mjs`, PROJECT_CONFIG);
  });

  afterEach(() => {
    restoreFlatConfigEnv(originalFlatConfig);
  });

  const readConfig = (file = 'eslint.config.mjs'): string =>
    tree.read(`${PROJECT}/${file}`, 'utf-8') ?? '';

  const count = (text: string, needle: string): number =>
    text.split(needle).length - 1;

  it('writes the TD-0021 block into the project config', () => {
    expect(applyNodeBuiltinsBlock(tree, PROJECT)).toBe(true);

    const config = compact(readConfig());
    expect(config).toContain(
      'files:["**/*.ts","**/*.tsx","**/*.js","**/*.jsx"]',
    );
    expect(config).toContain('ignores:["**/*.spec.*","**/*.test.*"]');
    expect(config).toContain('"no-restricted-imports":["error"');
    expect(config).toContain('group:["node:*"]');
    expect(readConfig()).toContain(MESSAGE);
  });

  it('writes a block the AST helpers read back as one node:* pattern', () => {
    applyNodeBuiltinsBlock(tree, PROJECT);

    const rules: unknown[] = [];
    lintConfigHasOverride(tree, PROJECT, (override) => {
      const rule = override.rules?.['no-restricted-imports'];
      if (rule !== undefined) {
        rules.push(rule);
      }
      return false;
    });

    expect(rules).toEqual([
      ['error', { patterns: [{ group: ['node:*'], message: MESSAGE }] }],
    ]);
  });

  it('adds no bare built-in and no library-name pattern', () => {
    applyNodeBuiltinsBlock(tree, PROJECT);

    const config = readConfig();
    expect(config).not.toMatch(/["'](fs|crypto|buffer)["']/);
    expect(config).not.toContain('-node');
  });

  it('leaves the root ESLint config untouched', () => {
    const before = tree.read('eslint.config.mjs', 'utf-8');

    applyNodeBuiltinsBlock(tree, PROJECT);

    expect(tree.read('eslint.config.mjs', 'utf-8')).toBe(before);
  });

  it('adds no second block on a second call', () => {
    applyNodeBuiltinsBlock(tree, PROJECT);
    const first = readConfig();

    expect(applyNodeBuiltinsBlock(tree, PROJECT)).toBe(true);

    expect(readConfig()).toBe(first);
    expect(count(first, '"node:*"')).toBe(1);
  });

  it('counts a hand-written block over the same sources that lists node:* as present', () => {
    tree.write(
      `${PROJECT}/eslint.config.mjs`,
      [
        "import baseConfig from '../../../eslint.config.mjs';",
        '',
        'export default [',
        '  ...baseConfig,',
        '  {',
        "    files: ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx'],",
        '    rules: {',
        "      'no-restricted-imports': ['error', { patterns: [{ group: ['@acme/*-node', 'node:*'], message: 'no' }] }],",
        '    },',
        '  },',
        '];',
        '',
      ].join('\n'),
    );
    const before = readConfig();

    expect(applyNodeBuiltinsBlock(tree, PROJECT)).toBe(true);

    expect(readConfig()).toBe(before);
  });

  const projectConfigWith = (rule: string, files = "['**/*.ts']"): string =>
    [
      "import baseConfig from '../../../eslint.config.mjs';",
      '',
      'export default [',
      '  ...baseConfig,',
      '  {',
      `    files: ${files},`,
      '    rules: {',
      `      'no-restricted-imports': ${rule},`,
      '    },',
      '  },',
      '];',
      '',
    ].join('\n');

  const restrictedImportRules = (): Linter.RuleEntry[] => {
    const rules: Linter.RuleEntry[] = [];
    lintConfigHasOverride(tree, PROJECT, (override) => {
      const rule = override.rules?.['no-restricted-imports'];
      if (rule !== undefined) {
        rules.push(rule);
      }
      return false;
    });
    return rules;
  };

  const rejectedBy = (rule: Linter.RuleEntry, specifier: string): boolean =>
    new Linter({ configType: 'flat' })
      .verify(`import { a } from '${specifier}';`, {
        languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
        rules: { 'no-restricted-imports': rule },
      })
      .some((message) => message.ruleId === 'no-restricted-imports');

  it('joins node:* to a project rule without it and keeps its restrictions', () => {
    tree.write(
      `${PROJECT}/eslint.config.mjs`,
      projectConfigWith("['error', { paths: ['lodash'], patterns: ['../*'] }]"),
    );

    expect(applyNodeBuiltinsBlock(tree, PROJECT)).toBe(true);

    const rules = restrictedImportRules();
    expect(rules).toHaveLength(2);
    const [, rule] = rules;
    expect(rules[0]).toEqual([
      'error',
      { patterns: [{ group: ['node:*'], message: MESSAGE }] },
    ]);
    expect(rule).toEqual([
      'error',
      {
        paths: ['lodash'],
        patterns: [
          { group: ['../*'] },
          { group: ['node:*'], message: MESSAGE },
        ],
      },
    ]);
    expect(rejectedBy(rule, 'lodash')).toBe(true);
    expect(rejectedBy(rule, '../x')).toBe(true);
    expect(rejectedBy(rule, 'node:fs')).toBe(true);
    expect(rejectedBy(rule, '@acme/shop-contracts')).toBe(false);
  });

  it('adds nothing more on a second call after joining node:*', () => {
    tree.write(
      `${PROJECT}/eslint.config.mjs`,
      projectConfigWith("['error', { paths: ['lodash'] }]"),
    );
    applyNodeBuiltinsBlock(tree, PROJECT);
    const first = readConfig();

    expect(applyNodeBuiltinsBlock(tree, PROJECT)).toBe(true);

    expect(readConfig()).toBe(first);
    expect(count(first, '"node:*"')).toBe(2);
  });

  it('turns a bare severity or a path list into the object form', () => {
    tree.write(
      `${PROJECT}/eslint.config.mjs`,
      projectConfigWith("['warn', 'lodash', { name: 'moment' }]"),
    );

    applyNodeBuiltinsBlock(tree, PROJECT);

    const [, rule] = restrictedImportRules();
    expect(rule).toEqual([
      'warn',
      {
        paths: ['lodash', { name: 'moment' }],
        patterns: [{ group: ['node:*'], message: MESSAGE }],
      },
    ]);
    expect(rejectedBy(rule, 'moment')).toBe(true);
    expect(rejectedBy(rule, 'node:path')).toBe(true);
  });

  it('puts its block first and leaves a rule switched off for specs alone', () => {
    tree.write(
      `${PROJECT}/eslint.config.mjs`,
      projectConfigWith("'off'", "['**/*.spec.ts']"),
    );

    applyNodeBuiltinsBlock(tree, PROJECT);

    expect(restrictedImportRules()).toEqual([
      ['error', { patterns: [{ group: ['node:*'], message: MESSAGE }] }],
      'off',
    ]);
  });

  it('does not join node:* to a block that targets specs only', () => {
    tree.write(
      `${PROJECT}/eslint.config.mjs`,
      projectConfigWith("['error', { paths: ['lodash'] }]", "['**/*.spec.ts']"),
    );

    applyNodeBuiltinsBlock(tree, PROJECT);

    expect(restrictedImportRules()[1]).toEqual([
      'error',
      { paths: ['lodash'] },
    ]);
  });

  /** The project's blocks, in order, as ESLint's flat config would apply them. */
  const projectFlatConfig = (): Linter.Config[] => {
    const blocks: Linter.Config[] = [];
    lintConfigHasOverride(tree, PROJECT, (override) => {
      const block = override as Linter.Config & { excludedFiles?: string[] };
      const ignores = block.ignores ?? block.excludedFiles;
      blocks.push({
        files: block.files,
        ...(ignores === undefined ? {} : { ignores }),
        rules: block.rules,
      });
      return false;
    });
    return blocks;
  };

  const rejectedIn = (file: string, specifier: string): boolean =>
    new Linter({ configType: 'flat' })
      .verify(
        `import { a } from '${specifier}';`,
        [
          {
            languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
          },
          ...projectFlatConfig(),
        ],
        file,
      )
      .some((message) => message.ruleId === 'no-restricted-imports');

  it('keeps the project restrictions and rejects node:* in files inside and outside its block', () => {
    tree.write(
      `${PROJECT}/eslint.config.mjs`,
      projectConfigWith(
        "['error', { paths: ['lodash'], patterns: ['../*'] }]",
        "['src/lib/screens/**/*.ts']",
      ),
    );

    applyNodeBuiltinsBlock(tree, PROJECT);

    const inside = 'src/lib/screens/home.ts';
    const outside = 'src/lib/hooks/use-home.ts';
    expect(rejectedIn(inside, 'lodash')).toBe(true);
    expect(rejectedIn(inside, '../x')).toBe(true);
    expect(rejectedIn(inside, 'node:fs')).toBe(true);
    expect(rejectedIn(outside, 'node:fs')).toBe(true);
    expect(rejectedIn(outside, 'lodash')).toBe(false);
    expect(rejectedIn('src/lib/hooks/use-home.spec.ts', 'node:fs')).toBe(false);
  });

  it('warns when the root config turns the rule on without node:*', () => {
    tree.write(
      'eslint.config.mjs',
      "export default [{ files: ['**/*.ts'], rules: { 'no-restricted-imports': ['error', { paths: ['lodash'] }] } }];\n",
    );
    const warn = spyOnWarn();

    applyNodeBuiltinsBlock(tree, PROJECT);

    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('replaces the TD-0021 block'),
    );
    warn.mockRestore();
  });

  it('returns false and creates no config when the project has none', () => {
    const root = 'libs/shop/ui-web';

    expect(applyNodeBuiltinsBlock(tree, root)).toBe(false);

    expect(
      tree
        .listChanges()
        .some((change) => change.path.startsWith(`${root}/eslint`)),
    ).toBe(false);
  });

  it('writes the same block into an eslint.config.cjs', () => {
    tree.delete(`${PROJECT}/eslint.config.mjs`);
    tree.write(
      `${PROJECT}/eslint.config.cjs`,
      "const baseConfig = require('../../../eslint.config.cjs');\n\nmodule.exports = [...baseConfig];\n",
    );

    expect(applyNodeBuiltinsBlock(tree, PROJECT)).toBe(true);

    const config = compact(readConfig('eslint.config.cjs'));
    expect(config).toContain('ignores:["**/*.spec.*","**/*.test.*"]');
    expect(config).toContain('group:["node:*"]');
    expect(readConfig('eslint.config.cjs')).toContain(MESSAGE);
  });

  describe('the pattern as ESLint reads it', () => {
    const isBlocked = (specifier: string): boolean => {
      const groups = [
        ...readConfig().matchAll(/group:\s*\[([^\]]*)\]/g),
      ].flatMap(([, body]) =>
        [...body.matchAll(/["']([^"']+)["']/g)].map(([, pattern]) => pattern),
      );
      return new Linter({ configType: 'flat' })
        .verify(`import { a } from '${specifier}';`, {
          languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
          rules: {
            'no-restricted-imports': [
              'error',
              { patterns: [{ group: groups, message: MESSAGE }] },
            ],
          },
        })
        .some((message) => message.ruleId === 'no-restricted-imports');
    };

    beforeEach(() => {
      applyNodeBuiltinsBlock(tree, PROJECT);
    });

    it.each(['node:fs', 'node:crypto', 'node:fs/promises'])(
      'rejects %s',
      (specifier) => {
        expect(isBlocked(specifier)).toBe(true);
      },
    );

    it.each(['fs', 'buffer', 'node-fetch', '@acme/shop-contracts'])(
      'leaves %s alone',
      (specifier) => {
        expect(isBlocked(specifier)).toBe(false);
      },
    );
  });
});

describe('applyNodeBuiltinsBlockOrWarn', () => {
  let tree: Tree;
  let warn: jest.SpyInstance;
  const originalFlatConfig = process.env.ESLINT_USE_FLAT_CONFIG;
  const PROJECT = 'libs/orders/contracts';
  const PROJECT_CONFIG = `${PROJECT}/eslint.config.mjs`;
  const MISSING_CONFIG = `No ESLint config found in ${PROJECT}: the TD-0021 block rejecting node:* imports was not added. Add it by hand.`;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    process.env.ESLINT_USE_FLAT_CONFIG = 'true';
    tree.write('eslint.config.mjs', 'export default [];\n');
    warn = spyOnWarn();
  });

  afterEach(() => {
    warn.mockRestore();
    restoreFlatConfigEnv(originalFlatConfig);
  });

  const warnings = (): string[] =>
    warn.mock.calls.map(([message]) => String(message));

  const hasNodeBuiltinsBlock = (): boolean =>
    lintConfigHasOverride(tree, PROJECT, (override) => {
      const rule = override.rules?.['no-restricted-imports'];
      return (
        Array.isArray(rule) &&
        JSON.stringify(rule[1] ?? null).includes('"group":["node:*"]')
      );
    });

  describe('on a project with a flat config', () => {
    beforeEach(() => {
      tree.write(
        PROJECT_CONFIG,
        "import baseConfig from '../../../eslint.config.mjs';\n\nexport default [...baseConfig];\n",
      );
    });

    it.each(['eslint', 'none', undefined] as const)(
      'writes the block and stays silent with linter %s',
      (linter) => {
        expect(applyNodeBuiltinsBlockOrWarn(tree, PROJECT, linter)).toBe(true);

        expect(hasNodeBuiltinsBlock()).toBe(true);
        expect(warnings()).toEqual([]);
      },
    );

    it('writes the block once over two calls', () => {
      applyNodeBuiltinsBlockOrWarn(tree, PROJECT, 'eslint');
      const first = tree.read(PROJECT_CONFIG, 'utf-8');

      expect(applyNodeBuiltinsBlockOrWarn(tree, PROJECT, 'eslint')).toBe(true);

      expect(tree.read(PROJECT_CONFIG, 'utf-8')).toBe(first);
    });
  });

  describe('on a project without an ESLint config', () => {
    it('warns once, naming the project, when the library was meant to be linted', () => {
      expect(applyNodeBuiltinsBlockOrWarn(tree, PROJECT, 'eslint')).toBe(false);

      expect(warnings()).toEqual([expect.stringContaining(MISSING_CONFIG)]);
      expect(tree.exists(PROJECT_CONFIG)).toBe(false);
    });

    it.each(['none', undefined] as const)(
      'stays silent with linter %s',
      (linter) => {
        expect(applyNodeBuiltinsBlockOrWarn(tree, PROJECT, linter)).toBe(false);

        expect(warnings()).toEqual([]);
        expect(tree.exists(PROJECT_CONFIG)).toBe(false);
      },
    );
  });
});
