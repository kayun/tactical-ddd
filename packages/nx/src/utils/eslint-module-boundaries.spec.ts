import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { Tree, readJson, writeJson } from '@nx/devkit';
import { lintConfigHasOverride } from '@nx/eslint/internal';
import { Linter } from 'eslint';

import {
  applyCleanArchitectureBoundaries,
  applyNodeBuiltinsBlock,
  applyNodeBuiltinsBlockOrWarn,
  extendDepConstraints,
  MODULE_BOUNDARIES_RULE,
  nodeBuiltinsBlockMissing,
  readDepConstraints,
  updateDepConstraints,
  upgradeCoreLayerBlocks,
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

describe('extendDepConstraints', () => {
  let tree: Tree;
  const originalFlatConfig = process.env.ESLINT_USE_FLAT_CONFIG;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  // `@nx/eslint`'s utils pick the flat vs legacy code path from this env var;
  // each suite pins it, so restore it between tests.
  afterEach(() => restoreFlatConfigEnv(originalFlatConfig));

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

  const seedLegacyConfig = (rule: unknown) =>
    writeJson(tree, '.eslintrc.json', {
      root: true,
      overrides: [
        { files: ['*.ts'], rules: { [MODULE_BOUNDARIES_RULE]: rule } },
      ],
    });

  it('returns false and warns when no ESLint config is present', () => {
    const warn = spyOnWarn();

    expect(extendDepConstraints(tree, [SHARED], [])).toBe(false);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('No supported ESLint config'),
    );

    warn.mockRestore();
  });

  describe('legacy .eslintrc.json', () => {
    beforeEach(() => {
      process.env.ESLINT_USE_FLAT_CONFIG = 'false';
    });

    it('populates an empty depConstraints and keeps the rule options', () => {
      seedLegacyConstraints(tree, []);

      expect(extendDepConstraints(tree, [SHARED, DOMAIN], [])).toBe(true);

      expect(readLegacyConstraints(tree)).toEqual([SHARED, DOMAIN]);
      expect(readRuleOptions().enforceBuildableLibDependency).toBe(true);
    });

    it('appends the missing tags of a same-tag entry after its own, never replacing it', () => {
      const workspaceShared = {
        sourceTag: 'scope:shared',
        onlyDependOnLibsWithTags: ['scope:shared', 'scope:vendor'],
        bannedExternalImports: ['lodash'],
      };
      seedLegacyConstraints(tree, [workspaceShared]);

      extendDepConstraints(
        tree,
        [
          {
            sourceTag: 'scope:shared',
            onlyDependOnLibsWithTags: ['scope:shared', 'type:contracts'],
          },
        ],
        [],
      );

      expect(readLegacyConstraints(tree)).toStrictEqual([
        {
          ...workspaceShared,
          onlyDependOnLibsWithTags: [
            'scope:shared',
            'scope:vendor',
            'type:contracts',
          ],
        },
      ]);
    });

    it('extends a workspace platform entry with the tags it lacks and keeps its keys', () => {
      seedLegacyConstraints(tree, [SHARED, WORKSPACE_WEB]);

      extendDepConstraints(tree, [PLATFORM_WEB, PLATFORM_NODE], []);

      expect(readLegacyConstraints(tree)).toStrictEqual([
        SHARED,
        {
          ...WORKSPACE_WEB,
          notDependOnLibsWithTags: ['platform:node', 'platform:native'],
        },
        PLATFORM_NODE,
      ]);
    });

    it('gives no onlyDependOnLibsWithTags list to an entry that has none', () => {
      const unrestricted = {
        sourceTag: 'type:core',
        bannedExternalImports: ['axios'],
      };
      seedLegacyConstraints(tree, [unrestricted]);

      extendDepConstraints(
        tree,
        [{ sourceTag: 'type:core', onlyDependOnLibsWithTags: ['type:core'] }],
        [],
      );

      expect(readLegacyConstraints(tree)).toStrictEqual([unrestricted]);
    });

    it('adds a notDependOnLibsWithTags list to an entry that has none', () => {
      seedLegacyConstraints(tree, [
        { sourceTag: 'platform:web', bannedExternalImports: ['fs-extra'] },
      ]);

      extendDepConstraints(tree, [PLATFORM_WEB], []);

      expect(readLegacyConstraints(tree)).toStrictEqual([
        { ...PLATFORM_WEB, bannedExternalImports: ['fs-extra'] },
      ]);
    });

    it('leaves the config untouched when nothing is missing, and on a second call', () => {
      seedLegacyConstraints(tree, [SHARED, WORKSPACE_WEB]);
      extendDepConstraints(tree, [PLATFORM_WEB, PLATFORM_NODE], []);
      const afterFirst = tree.read('.eslintrc.json', 'utf-8');

      extendDepConstraints(tree, [PLATFORM_WEB, PLATFORM_NODE], []);

      expect(tree.read('.eslintrc.json', 'utf-8')).toBe(afterFirst);
    });

    it('rebuilds a bare severity with the baseline options', () => {
      seedLegacyConfig('error');

      extendDepConstraints(tree, [SHARED], []);

      const options = readRuleOptions();
      expect(options.enforceBuildableLibDependency).toBe(true);
      expect(options.allow).toBeDefined();
      expect(options.depConstraints).toEqual([SHARED]);
    });
  });

  describe('flat config', () => {
    beforeEach(() => {
      process.env.ESLINT_USE_FLAT_CONFIG = 'true';
    });

    it('creates the rule from the seed extended by the entries when the config has none', () => {
      tree.write('eslint.config.mjs', 'export default [];\n');

      expect(
        extendDepConstraints(tree, [PLATFORM_NODE], [SHARED, PLATFORM_WEB]),
      ).toBe(true);

      // A new block is serialised with bare keys: compare without quotes.
      const unquoted = (text: string): string =>
        compact(text).replace(/"/g, '');
      const config = unquoted(tree.read('eslint.config.mjs', 'utf-8') ?? '');
      expect(config).toContain(MODULE_BOUNDARIES_RULE);
      expect(config).toContain('enforceBuildableLibDependency');
      expect(config).toContain(
        unquoted(JSON.stringify([SHARED, PLATFORM_WEB, PLATFORM_NODE])),
      );
    });

    it('extends the existing entry in place with its extra keys', () => {
      tree.write('eslint.config.mjs', flatConfigWith([SHARED, WORKSPACE_WEB]));

      expect(
        extendDepConstraints(tree, [PLATFORM_WEB, PLATFORM_NODE], []),
      ).toBe(true);

      const config = compact(tree.read('eslint.config.mjs', 'utf-8') ?? '');
      expect(config).toContain(
        JSON.stringify({
          ...WORKSPACE_WEB,
          notDependOnLibsWithTags: ['platform:node', 'platform:native'],
        }),
      );
      expect(config.match(/"sourceTag":"platform:web"/g)).toHaveLength(1);
      expect(config).toContain(JSON.stringify(PLATFORM_NODE));
    });

    it('changes nothing on a second call', () => {
      tree.write('eslint.config.mjs', flatConfigWith([SHARED, WORKSPACE_WEB]));
      extendDepConstraints(tree, [PLATFORM_WEB, PLATFORM_NODE], []);
      const afterFirst = tree.read('eslint.config.mjs', 'utf-8');

      extendDepConstraints(tree, [PLATFORM_WEB, PLATFORM_NODE], []);

      expect(tree.read('eslint.config.mjs', 'utf-8')).toBe(afterFirst);
    });

    it('edits each boundary block from its own list', () => {
      tree.write(
        'eslint.config.mjs',
        flatConfigWithTwoBlocks([SHARED, PLATFORM_WEB], [DOMAIN]),
      );

      expect(extendDepConstraints(tree, [PLATFORM_NODE], [])).toBe(true);

      const config = compact(tree.read('eslint.config.mjs', 'utf-8') ?? '');
      const [tsBlock, jsBlock] = config.split(`files:['**/*.js']`);
      expect(tsBlock).toContain(
        compact(JSON.stringify([SHARED, PLATFORM_WEB, PLATFORM_NODE], null, 2)),
      );
      expect(jsBlock).toContain(
        compact(JSON.stringify([DOMAIN, PLATFORM_NODE], null, 2)),
      );
      expect(jsBlock).not.toContain('"sourceTag":"scope:shared"');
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
    expect(applyCleanArchitectureBoundaries(tree, 'libs/other/core')).toBe(
      false,
    );
  });

  it('restricts the domain layer from importing application or infrastructure', () => {
    expect(applyCleanArchitectureBoundaries(tree, LIB)).toBe(true);

    const config = readConfig();
    expect(config).toContain('src/lib/domain/**/*.ts');
    expect(config).toContain('no-restricted-imports');
    expect(config).toContain('../**/application');
    expect(config).toContain('../**/infrastructure');
    expect(config).toContain('Domain layer must be independent');
  });

  it('restricts the application layer from importing infrastructure', () => {
    applyCleanArchitectureBoundaries(tree, LIB);

    const config = readConfig();
    expect(config).toContain('src/lib/application/**/*.ts');
    expect(config).toContain(
      'Application layer cannot import from Infrastructure',
    );
  });

  it('writes no absolute-path pattern: an alias never names a layer folder', () => {
    applyCleanArchitectureBoundaries(tree, LIB);

    const config = readConfig();
    expect(config).toContain('../**/infrastructure');
    expect(config).not.toContain('/core/infrastructure');
    expect(config).not.toContain('absolute paths');
  });

  /** The blocks of the library config, as the AST helpers read them back. */
  const blocks = (): Array<Record<string, unknown>> => {
    const found: Array<Record<string, unknown>> = [];
    lintConfigHasOverride(tree, LIB, (override) => {
      found.push(override as unknown as Record<string, unknown>);
      return false;
    });
    return found;
  };
  const blockWithFiles = (files: string[]) =>
    blocks().find(
      (block) => JSON.stringify(block.files) === JSON.stringify(files),
    );

  it.each(['domain', 'application'])(
    'keeps the specs of %s/ out of the source block and gives them a layering block of their own',
    (layer) => {
      applyCleanArchitectureBoundaries(tree, LIB);
      const specs = [
        `src/lib/${layer}/**/*.spec.ts`,
        `src/lib/${layer}/**/*.test.ts`,
      ];

      const source = blockWithFiles([`src/lib/${layer}/**/*.ts`]);
      expect(source?.ignores).toEqual(specs);
      const specBlock = blockWithFiles(specs);
      expect(JSON.stringify(specBlock?.rules)).toContain(
        'Clean Architecture violation',
      );
    },
  );

  it('lets the node:* block join the source blocks only, never a spec block (TD-0021)', () => {
    applyCleanArchitectureBoundaries(tree, LIB);
    applyNodeBuiltinsBlock(tree, LIB);

    for (const layer of ['domain', 'application']) {
      const source = blockWithFiles([`src/lib/${layer}/**/*.ts`]);
      expect(JSON.stringify(source?.rules)).toContain('node:*');
      expect(JSON.stringify(source?.rules)).toContain(
        'Clean Architecture violation',
      );
      const specBlock = blockWithFiles([
        `src/lib/${layer}/**/*.spec.ts`,
        `src/lib/${layer}/**/*.test.ts`,
      ]);
      expect(JSON.stringify(specBlock?.rules)).not.toContain('node:*');
    }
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
      applyCleanArchitectureBoundaries(tree, LIB);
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

describe('upgradeCoreLayerBlocks', () => {
  let tree: Tree;
  const originalFlatConfig = process.env.ESLINT_USE_FLAT_CONFIG;
  const LIB = 'libs/payments/core';
  const DOMAIN_SPECS = [
    'src/lib/domain/**/*.spec.ts',
    'src/lib/domain/**/*.test.ts',
  ];

  /** The layering blocks a `core` library got before 0.2.0, with a prefix. */
  const OLD_DOMAIN_RULE = [
    'error',
    {
      patterns: [
        {
          group: [
            '../application/*',
            '../application',
            '../infrastructure/*',
            '../infrastructure',
          ],
          message:
            'Clean Architecture violation: Domain layer must be independent and cannot import from Application or Infrastructure layers.',
        },
        {
          group: [
            '@my-org/*/core/infrastructure/*',
            '@my-org/*/core/application/*',
          ],
          message:
            'Clean Architecture violation: Domain layer cannot import upper layers via absolute paths.',
        },
        { group: ['lodash'], message: 'A pattern of the workspace.' },
      ],
    },
  ];
  const OLD_APPLICATION_RULE = [
    'error',
    {
      patterns: [
        {
          group: ['../infrastructure/*', '../infrastructure'],
          message:
            'Clean Architecture violation: Application layer cannot import from Infrastructure layer.',
        },
      ],
    },
  ];

  afterEach(() => restoreFlatConfigEnv(originalFlatConfig));

  const blocks = (): Array<Record<string, unknown>> => {
    const found: Array<Record<string, unknown>> = [];
    lintConfigHasOverride(tree, LIB, (override) => {
      found.push(override as unknown as Record<string, unknown>);
      return false;
    });
    return found;
  };
  const blockWithFiles = (files: string[]) =>
    blocks().find(
      (block) => JSON.stringify(block.files) === JSON.stringify(files),
    );

  describe('flat config', () => {
    beforeEach(() => {
      tree = createTreeWithEmptyWorkspace();
      process.env.ESLINT_USE_FLAT_CONFIG = 'true';
      tree.write(
        `${LIB}/eslint.config.mjs`,
        `import baseConfig from '../../../eslint.config.mjs';

export default [
  ...baseConfig,
  {
    files: ['src/lib/domain/**/*.ts'],
    rules: { 'no-restricted-imports': ${JSON.stringify(OLD_DOMAIN_RULE)} },
  },
  {
    files: ['src/lib/application/**/*.ts'],
    rules: { 'no-restricted-imports': ${JSON.stringify(OLD_APPLICATION_RULE)} },
  },
];
`,
      );
    });

    it('brings the source blocks to the current patterns, keeping the workspace pattern', () => {
      expect(upgradeCoreLayerBlocks(tree, LIB)).toBe(true);

      const rule = JSON.stringify(
        blockWithFiles(['src/lib/domain/**/*.ts'])?.rules,
      );
      expect(rule).toContain('../**/application');
      expect(rule).not.toContain('"../application"');
      expect(rule).not.toContain('absolute paths');
      expect(rule).toContain('lodash');
      expect(blockWithFiles(['src/lib/domain/**/*.ts'])?.ignores).toEqual(
        DOMAIN_SPECS,
      );
    });

    it('adds the specs-only block of each layer', () => {
      upgradeCoreLayerBlocks(tree, LIB);

      expect(blockWithFiles(DOMAIN_SPECS)).toBeDefined();
      expect(
        blockWithFiles([
          'src/lib/application/**/*.spec.ts',
          'src/lib/application/**/*.test.ts',
        ]),
      ).toBeDefined();
    });

    it('changes nothing on a second call, nor on a library the generator wrote today', () => {
      upgradeCoreLayerBlocks(tree, LIB);
      const afterFirst = tree.read(`${LIB}/eslint.config.mjs`, 'utf-8');

      upgradeCoreLayerBlocks(tree, LIB);
      expect(tree.read(`${LIB}/eslint.config.mjs`, 'utf-8')).toBe(afterFirst);

      const fresh = 'libs/orders/core';
      tree.write(
        `${fresh}/eslint.config.mjs`,
        "import baseConfig from '../../../eslint.config.mjs';\n\nexport default [...baseConfig];\n",
      );
      applyCleanArchitectureBoundaries(tree, fresh);
      const written = tree.read(`${fresh}/eslint.config.mjs`, 'utf-8');
      upgradeCoreLayerBlocks(tree, fresh);
      expect(tree.read(`${fresh}/eslint.config.mjs`, 'utf-8')).toBe(written);
    });

    it('returns false for a library without layering blocks', () => {
      tree.write('libs/orders/core/eslint.config.mjs', 'export default [];\n');

      expect(upgradeCoreLayerBlocks(tree, 'libs/orders/core')).toBe(false);
      expect(tree.read('libs/orders/core/eslint.config.mjs', 'utf-8')).toBe(
        'export default [];\n',
      );
    });
  });

  describe('legacy .eslintrc.json', () => {
    beforeEach(() => {
      tree = createTreeWithEmptyWorkspace();
      process.env.ESLINT_USE_FLAT_CONFIG = 'false';
      writeJson(tree, `${LIB}/.eslintrc.json`, {
        extends: ['../../../.eslintrc.json'],
        overrides: [
          {
            files: ['src/lib/domain/**/*.ts'],
            rules: { 'no-restricted-imports': OLD_DOMAIN_RULE },
          },
        ],
      });
    });

    it('leaves specs out through excludedFiles and adds the spec block', () => {
      expect(upgradeCoreLayerBlocks(tree, LIB)).toBe(true);

      const { overrides } = readJson(tree, `${LIB}/.eslintrc.json`);
      const source = overrides.find(
        (o: { files: string[] }) => o.files[0] === 'src/lib/domain/**/*.ts',
      );
      expect(source.excludedFiles).toEqual(DOMAIN_SPECS);
      expect(
        overrides.some(
          (o: { files: string[] }) =>
            JSON.stringify(o.files) === JSON.stringify(DOMAIN_SPECS),
        ),
      ).toBe(true);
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

describe('readDepConstraints', () => {
  let tree: Tree;
  const originalFlatConfig = process.env.ESLINT_USE_FLAT_CONFIG;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    process.env.ESLINT_USE_FLAT_CONFIG = 'false';
  });

  afterEach(() => {
    restoreFlatConfigEnv(originalFlatConfig);
  });

  it('is undefined without a supported root config', () => {
    expect(readDepConstraints(tree)).toBeUndefined();
  });

  it('reads the rows of every boundary block and writes nothing', () => {
    seedLegacyConstraints(tree, [SHARED, DOMAIN]);
    const before = tree.read('.eslintrc.json', 'utf-8');

    expect(readDepConstraints(tree)).toEqual([[SHARED, DOMAIN]]);
    expect(tree.read('.eslintrc.json', 'utf-8')).toBe(before);
  });
});

describe('nodeBuiltinsBlockMissing', () => {
  let tree: Tree;
  const originalFlatConfig = process.env.ESLINT_USE_FLAT_CONFIG;
  const PROJECT = 'libs/shop/features-web';

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    process.env.ESLINT_USE_FLAT_CONFIG = 'true';
    tree.write('eslint.config.mjs', 'export default [];\n');
    tree.write(
      `${PROJECT}/eslint.config.mjs`,
      "import baseConfig from '../../../eslint.config.mjs';\n\nexport default [...baseConfig];\n",
    );
  });

  afterEach(() => {
    restoreFlatConfigEnv(originalFlatConfig);
  });

  it('is true when the project config has no node:* block', () => {
    expect(nodeBuiltinsBlockMissing(tree, PROJECT)).toBe(true);
  });

  it('is false after applyNodeBuiltinsBlock', () => {
    applyNodeBuiltinsBlock(tree, PROJECT);

    expect(nodeBuiltinsBlockMissing(tree, PROJECT)).toBe(false);
  });

  it('is false for a project without a config', () => {
    expect(nodeBuiltinsBlockMissing(tree, 'libs/shop/ui-web')).toBe(false);
  });
});
