import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import type { Tree } from '@nx/devkit';

import {
  APP_DEP_CONSTRAINT,
  DEP_CONSTRAINTS,
  PLATFORM_DEP_CONSTRAINTS,
  PORTS_DEP_CONSTRAINT,
  applyPortsDepConstraints,
  domainDepConstraint,
  type DepConstraint,
} from './module-boundaries';
import { LibraryType } from '../../types';
import { MODULE_BOUNDARIES_RULE } from '../../utils/eslint-module-boundaries';
import { depConstraintsOf } from '../../utils/dep-constraints.testing';

const entryFor = (sourceTag: string): DepConstraint | undefined =>
  DEP_CONSTRAINTS.find((constraint) => constraint.sourceTag === sourceTag);

describe('DEP_CONSTRAINTS (TD-0018)', () => {
  it('lets core reach contracts, utils, ports and core only', () => {
    expect(entryFor('type:core')?.onlyDependOnLibsWithTags).toEqual([
      'type:contracts',
      'type:utils',
      'type:ports',
      'type:core',
    ]);
  });

  it('lets features reach contracts, utils, ui, testing and features only', () => {
    expect(entryFor('type:features')?.onlyDependOnLibsWithTags).toEqual([
      'type:contracts',
      'type:utils',
      'type:ui',
      'type:testing',
      'type:features',
    ]);
  });

  it('keeps infrastructure out of core and features, and core out of features', () => {
    expect(entryFor('type:core')?.onlyDependOnLibsWithTags).not.toContain(
      LibraryType.Infrastructure,
    );
    expect(entryFor('type:features')?.onlyDependOnLibsWithTags).not.toContain(
      LibraryType.Infrastructure,
    );
    expect(entryFor('type:features')?.onlyDependOnLibsWithTags).not.toContain(
      LibraryType.Core,
    );
  });

  it('lists type:core as a target only for type:app and type:testing (besides core itself)', () => {
    const sources = DEP_CONSTRAINTS.filter(
      (constraint) =>
        constraint.sourceTag !== LibraryType.Core &&
        constraint.onlyDependOnLibsWithTags?.includes(LibraryType.Core),
    ).map((constraint) => constraint.sourceTag);

    expect(new Set(sources)).toEqual(new Set(['type:app', 'type:testing']));
  });

  it('carries the type:app entry exactly as TD-0018 shows it', () => {
    expect(DEP_CONSTRAINTS).toContain(APP_DEP_CONSTRAINT);
    expect(APP_DEP_CONSTRAINT).toEqual({
      sourceTag: 'type:app',
      onlyDependOnLibsWithTags: [
        'type:contracts',
        'type:utils',
        'type:ports',
        'type:infrastructure',
        'type:core',
        'type:ui',
        'type:features',
        'type:testing',
      ],
    });
    expect(APP_DEP_CONSTRAINT.onlyDependOnLibsWithTags).not.toContain(
      'type:app',
    );
  });

  it('carries the type:ports entry exactly as TD-0024 shows it', () => {
    expect(DEP_CONSTRAINTS).toContain(PORTS_DEP_CONSTRAINT);
    expect(PORTS_DEP_CONSTRAINT).toEqual({
      sourceTag: 'type:ports',
      onlyDependOnLibsWithTags: ['type:contracts', 'type:ports'],
    });
    expect(LibraryType.Ports).toBe('type:ports');
  });

  it('lists type:ports as a target only for core, infrastructure, testing and app (besides ports itself)', () => {
    const sources = DEP_CONSTRAINTS.filter(
      (constraint) =>
        constraint.sourceTag !== LibraryType.Ports &&
        constraint.onlyDependOnLibsWithTags?.includes(LibraryType.Ports),
    ).map((constraint) => constraint.sourceTag);

    expect(new Set(sources)).toEqual(
      new Set(['type:core', 'type:infrastructure', 'type:testing', 'type:app']),
    );
    expect(sources).toHaveLength(4);
  });

  it('keeps type:ports out of the features, ui, utils, contracts and scope lists', () => {
    for (const sourceTag of [
      'type:features',
      'type:ui',
      'type:utils',
      'type:contracts',
      'scope:shared',
      'scope:domain',
      'domain:*',
    ]) {
      expect(entryFor(sourceTag)?.onlyDependOnLibsWithTags).not.toContain(
        'type:ports',
      );
    }
  });

  it('has one entry per source tag', () => {
    const tags = DEP_CONSTRAINTS.map((constraint) => constraint.sourceTag);

    expect(new Set(tags).size).toBe(tags.length);
  });

  it('holds no platform entry — those are added only when missing', () => {
    expect(
      DEP_CONSTRAINTS.filter((constraint) =>
        constraint.sourceTag.startsWith('platform:'),
      ),
    ).toEqual([]);
  });

  it('matches the import matrix of the landing page (apps/landing/src/data/layer-rules.json)', () => {
    // The landing page draws this table; it is read as data so that neither
    // project imports the other's source.
    const rules = JSON.parse(
      readFileSync(
        path.resolve(
          __dirname,
          '../../../../../apps/landing/src/data/layer-rules.json',
        ),
        'utf-8',
      ),
    ) as Record<string, string[]>;
    const columns = new Set(
      Object.keys(rules)
        .filter((row) => row !== 'app')
        .map((row) => `type:${row}`),
    );
    const byTag = new Map(
      [...DEP_CONSTRAINTS, APP_DEP_CONSTRAINT].map((constraint) => [
        constraint.sourceTag,
        constraint,
      ]),
    );

    for (const [row, allowed] of Object.entries(rules)) {
      const constraint = byTag.get(`type:${row}`);
      expect(constraint).toBeDefined();
      const expected = (constraint?.onlyDependOnLibsWithTags ?? [])
        .filter((tag) => columns.has(tag))
        .map((tag) => tag.replace(/^type:/, ''))
        .sort();
      expect([...allowed].sort()).toEqual(expected);
    }
  });
});

describe('domainDepConstraint (TD-0003)', () => {
  it('confines domain:<name> to itself, the shared kernel and contracts', () => {
    expect(domainDepConstraint('orders')).toEqual({
      sourceTag: 'domain:orders',
      onlyDependOnLibsWithTags: [
        'domain:orders',
        'scope:shared',
        'type:contracts',
      ],
    });
  });
});

describe('PLATFORM_DEP_CONSTRAINTS (TD-0021)', () => {
  it('holds the three platform exclusions exactly as TD-0021 writes them', () => {
    expect(PLATFORM_DEP_CONSTRAINTS).toEqual([
      {
        sourceTag: 'platform:web',
        notDependOnLibsWithTags: ['platform:node', 'platform:native'],
      },
      {
        sourceTag: 'platform:native',
        notDependOnLibsWithTags: ['platform:node', 'platform:web'],
      },
      {
        sourceTag: 'platform:node',
        notDependOnLibsWithTags: ['platform:web', 'platform:native'],
      },
    ]);
  });

  it('writes no onlyDependOnLibsWithTags and no bannedExternalImports', () => {
    for (const constraint of PLATFORM_DEP_CONSTRAINTS) {
      expect(constraint).not.toHaveProperty('onlyDependOnLibsWithTags');
      expect(constraint).not.toHaveProperty('bannedExternalImports');
    }
  });
});

describe('applyPortsDepConstraints (ADR-0007, TD-0024)', () => {
  const ESLINT_CONFIG = 'eslint.config.mjs';
  const originalFlatConfig = process.env.ESLINT_USE_FLAT_CONFIG;

  /** The lists `init` wrote before TD-0024, plus a per-domain entry. */
  const PRE_PORTS: DepConstraint[] = [
    { sourceTag: 'scope:shared', onlyDependOnLibsWithTags: ['scope:shared'] },
    {
      sourceTag: 'scope:domain',
      onlyDependOnLibsWithTags: ['scope:domain', 'scope:shared'],
    },
    {
      sourceTag: 'domain:*',
      onlyDependOnLibsWithTags: ['domain:*', 'scope:shared'],
    },
    {
      sourceTag: 'domain:orders',
      onlyDependOnLibsWithTags: [
        'domain:orders',
        'scope:shared',
        'type:contracts',
      ],
    },
    {
      sourceTag: 'type:contracts',
      onlyDependOnLibsWithTags: ['type:contracts'],
    },
    {
      sourceTag: 'type:utils',
      onlyDependOnLibsWithTags: ['type:contracts', 'type:utils'],
    },
    {
      sourceTag: 'type:infrastructure',
      onlyDependOnLibsWithTags: [
        'type:contracts',
        'type:utils',
        'type:infrastructure',
      ],
    },
    {
      sourceTag: 'type:core',
      onlyDependOnLibsWithTags: ['type:contracts', 'type:utils', 'type:core'],
    },
    {
      sourceTag: 'type:ui',
      onlyDependOnLibsWithTags: ['type:contracts', 'type:utils', 'type:ui'],
    },
    {
      sourceTag: 'type:testing',
      onlyDependOnLibsWithTags: [
        'type:contracts',
        'type:utils',
        'type:infrastructure',
        'type:core',
        'type:ui',
        'type:testing',
      ],
    },
    {
      sourceTag: 'type:features',
      onlyDependOnLibsWithTags: [
        'type:contracts',
        'type:utils',
        'type:ui',
        'type:testing',
        'type:features',
      ],
    },
    {
      sourceTag: 'type:app',
      onlyDependOnLibsWithTags: [
        'type:contracts',
        'type:utils',
        'type:infrastructure',
        'type:core',
        'type:ui',
        'type:features',
        'type:testing',
      ],
    },
    {
      sourceTag: 'platform:web',
      notDependOnLibsWithTags: ['platform:node', 'platform:native'],
    },
  ];

  const CONSUMER_TAGS = [
    'type:core',
    'type:infrastructure',
    'type:testing',
    'type:app',
  ];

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

  let tree: Tree;
  let warnings: string[];

  const config = (): string => tree.read(ESLINT_CONFIG, 'utf-8') ?? '';

  /** The constraints whose source tag is `sourceTag`, parsed from the config. */
  const entriesOf = (sourceTag: string): DepConstraint[] =>
    depConstraintsOf(config(), sourceTag);

  const entryOf = (sourceTag: string): DepConstraint | undefined => {
    const entries = entriesOf(sourceTag);
    expect(entries.length).toBeLessThanOrEqual(1);
    return entries[0];
  };

  beforeEach(() => {
    process.env.ESLINT_USE_FLAT_CONFIG = 'true';
    tree = createTreeWithEmptyWorkspace();
    warnings = [];
    jest.spyOn(console, 'warn').mockImplementation((message: string) => {
      warnings.push(message);
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalFlatConfig === undefined) {
      delete process.env.ESLINT_USE_FLAT_CONFIG;
    } else {
      process.env.ESLINT_USE_FLAT_CONFIG = originalFlatConfig;
    }
  });

  describe('a config written before TD-0024', () => {
    beforeEach(() => {
      tree.write(ESLINT_CONFIG, flatConfigWith(PRE_PORTS));
    });

    it('adds the type:ports entry and reports the change', () => {
      expect(applyPortsDepConstraints(tree)).toBe(true);

      expect(entryOf('type:ports')).toEqual({
        sourceTag: 'type:ports',
        onlyDependOnLibsWithTags: ['type:contracts', 'type:ports'],
      });
      expect(warnings).toEqual([]);
    });

    it('appends type:ports to the core, infrastructure, testing and app lists', () => {
      applyPortsDepConstraints(tree);

      for (const sourceTag of CONSUMER_TAGS) {
        const before = PRE_PORTS.find(
          (entry) => entry.sourceTag === sourceTag,
        )?.onlyDependOnLibsWithTags;

        expect(entryOf(sourceTag)).toEqual({
          sourceTag,
          onlyDependOnLibsWithTags: [...(before ?? []), 'type:ports'],
        });
      }
    });

    it('leaves every other entry as it was', () => {
      applyPortsDepConstraints(tree);

      const untouched = PRE_PORTS.filter(
        (entry) => !CONSUMER_TAGS.includes(entry.sourceTag),
      );
      expect(untouched.map((entry) => entry.sourceTag)).toEqual([
        'scope:shared',
        'scope:domain',
        'domain:*',
        'domain:orders',
        'type:contracts',
        'type:utils',
        'type:ui',
        'type:features',
        'platform:web',
      ]);
      for (const entry of untouched) {
        expect(entryOf(entry.sourceTag)).toEqual(entry);
      }
    });

    it('changes nothing on a second call', () => {
      expect(applyPortsDepConstraints(tree)).toBe(true);
      const once = config();

      expect(applyPortsDepConstraints(tree)).toBe(false);

      expect(config()).toBe(once);
      expect(entriesOf('type:ports')).toHaveLength(1);
      for (const sourceTag of CONSUMER_TAGS) {
        expect(
          entryOf(sourceTag)?.onlyDependOnLibsWithTags?.filter(
            (tag) => tag === 'type:ports',
          ),
        ).toHaveLength(1);
      }
    });
  });

  it('keeps the tags and keys a workspace added to a consumer entry', () => {
    tree.write(
      ESLINT_CONFIG,
      flatConfigWith([
        {
          sourceTag: 'type:core',
          onlyDependOnLibsWithTags: ['type:contracts', 'type:custom'],
        },
        {
          sourceTag: 'type:infrastructure',
          onlyDependOnLibsWithTags: ['type:contracts', 'type:infrastructure'],
          bannedExternalImports: ['react'],
        },
      ]),
    );

    expect(applyPortsDepConstraints(tree)).toBe(true);

    expect(entryOf('type:core')).toEqual({
      sourceTag: 'type:core',
      onlyDependOnLibsWithTags: ['type:contracts', 'type:custom', 'type:ports'],
    });
    expect(entryOf('type:infrastructure')).toEqual({
      sourceTag: 'type:infrastructure',
      onlyDependOnLibsWithTags: [
        'type:contracts',
        'type:infrastructure',
        'type:ports',
      ],
      bannedExternalImports: ['react'],
    });
  });

  it('does not create a consumer entry the config lacks', () => {
    tree.write(
      ESLINT_CONFIG,
      flatConfigWith([
        {
          sourceTag: 'type:core',
          onlyDependOnLibsWithTags: ['type:contracts', 'type:core'],
        },
      ]),
    );

    expect(applyPortsDepConstraints(tree)).toBe(true);

    expect(entriesOf('type:infrastructure')).toEqual([]);
    expect(entriesOf('type:testing')).toEqual([]);
    expect(entriesOf('type:app')).toEqual([]);
    expect(entriesOf('type:ports')).toHaveLength(1);
  });

  it('gives no allow-list to a consumer entry that has none', () => {
    const core = {
      sourceTag: 'type:core',
      notDependOnLibsWithTags: ['type:features'],
    };
    tree.write(ESLINT_CONFIG, flatConfigWith([core]));

    expect(applyPortsDepConstraints(tree)).toBe(true);

    expect(entryOf('type:core')).toEqual(core);
    expect(entriesOf('type:ports')).toHaveLength(1);
  });

  it('keeps a type:ports entry the workspace wrote', () => {
    const ports = {
      sourceTag: 'type:ports',
      onlyDependOnLibsWithTags: ['type:contracts', 'type:utils', 'type:ports'],
      bannedExternalImports: ['axios'],
    };
    tree.write(
      ESLINT_CONFIG,
      flatConfigWith([
        ports,
        {
          sourceTag: 'type:core',
          onlyDependOnLibsWithTags: ['type:contracts', 'type:core'],
        },
      ]),
    );

    expect(applyPortsDepConstraints(tree)).toBe(true);

    expect(entryOf('type:ports')).toEqual(ports);
    expect(entryOf('type:core')?.onlyDependOnLibsWithTags).toEqual([
      'type:contracts',
      'type:core',
      'type:ports',
    ]);
  });

  it('leaves a config that already carries the table untouched', () => {
    tree.write(ESLINT_CONFIG, flatConfigWith(DEP_CONSTRAINTS));
    const before = config();

    expect(applyPortsDepConstraints(tree)).toBe(false);

    expect(config()).toBe(before);
    expect(warnings).toEqual([]);
  });

  it('skips a config without the boundary rule and creates none', () => {
    const withoutRule = `export default [{ files: ['**/*.ts'], rules: {} }];\n`;
    tree.write(ESLINT_CONFIG, withoutRule);

    expect(applyPortsDepConstraints(tree)).toBe(false);

    expect(config()).toBe(withoutRule);
    expect(config()).not.toContain(MODULE_BOUNDARIES_RULE);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(MODULE_BOUNDARIES_RULE);
  });

  it('skips a workspace without an ESLint config and writes none', () => {
    const before = tree.listChanges().map((change) => change.path);

    expect(applyPortsDepConstraints(tree)).toBe(false);

    expect(tree.exists(ESLINT_CONFIG)).toBe(false);
    expect(tree.listChanges().map((change) => change.path)).toEqual(before);
    expect(warnings).toHaveLength(1);
  });
});
