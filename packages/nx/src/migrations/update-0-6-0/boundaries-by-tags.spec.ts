import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import {
  addProjectConfiguration,
  readJson,
  updateJson,
  writeJson,
  type Tree,
} from '@nx/devkit';

import boundariesByTags from './boundaries-by-tags';
import {
  APP_DEP_CONSTRAINT,
  PLATFORM_DEP_CONSTRAINTS,
  PORTS_DEP_CONSTRAINT,
} from '../../generators/init/module-boundaries';
import {
  MODULE_BOUNDARIES_RULE,
  type DepConstraint,
} from '../../utils/eslint-module-boundaries';
import {
  depConstraintsOf,
  normaliseEslintConfig,
} from '../../utils/dep-constraints.testing';

const LINT_HINT = 'nx run-many -t lint';

/** The constraints `init` wrote before TD-0018 (the relevant subset). */
const SHARED: DepConstraint = {
  sourceTag: 'scope:shared',
  onlyDependOnLibsWithTags: ['scope:shared'],
};
const OLD_CORE: DepConstraint = {
  sourceTag: 'type:core',
  onlyDependOnLibsWithTags: [
    'type:contracts',
    'type:utils',
    'type:infrastructure',
    'type:core',
  ],
};
const OLD_FEATURES: DepConstraint = {
  sourceTag: 'type:features',
  onlyDependOnLibsWithTags: [
    'type:contracts',
    'type:utils',
    'type:infrastructure',
    'type:core',
    'type:ui',
    'type:testing',
    'type:features',
  ],
};
const TESTING: DepConstraint = {
  sourceTag: 'type:testing',
  onlyDependOnLibsWithTags: ['type:contracts', 'type:core', 'type:testing'],
};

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
let logs: string[];
let warnings: string[];

const config = (): string => tree.read('eslint.config.mjs', 'utf-8') ?? '';

/** The constraints whose source tag is `sourceTag`, parsed from the config. */
const entriesOf = (sourceTag: string): DepConstraint[] =>
  depConstraintsOf(config(), sourceTag);

const entryOf = (sourceTag: string): DepConstraint | undefined => {
  const entries = entriesOf(sourceTag);
  expect(entries.length).toBeLessThanOrEqual(1);
  return entries[0];
};

const tagsOf = (root: string): string[] =>
  readJson<{ tags?: string[] }>(tree, `${root}/project.json`).tags ?? [];

const addApp = (
  name: string,
  compositionRoot: boolean,
  tags: string[] = [],
) => {
  addProjectConfiguration(tree, name, {
    root: `apps/${name}`,
    projectType: 'application',
    tags,
  });
  if (compositionRoot) {
    tree.write(
      `apps/${name}/src/composition-root.ts`,
      'export const container = {};\n',
    );
  }
};

const addLib = (name: string, root: string, tags: string[]) => {
  addProjectConfiguration(tree, name, {
    root,
    projectType: 'library',
    tags,
  });
};

const addDomainLayers = (domain: string) => {
  for (const layer of ['contracts', 'core', 'ui', 'features']) {
    addLib(`${domain}-${layer}`, `libs/${domain}/${layer}`, [
      'scope:domain',
      `domain:${domain}`,
      `type:${layer}`,
    ]);
  }
};

const setDomainPreset = (preset: string) => {
  updateJson(tree, 'nx.json', (nxJson) => ({
    ...nxJson,
    generators: { '@tactical-ddd/nx': { domain: { preset } } },
  }));
};

const addWorkspaceDeps = (deps: Record<string, string>) => {
  updateJson(tree, 'package.json', (pkg) => ({
    ...pkg,
    dependencies: { ...pkg.dependencies, ...deps },
  }));
};

beforeEach(() => {
  tree = createTreeWithEmptyWorkspace();
  logs = [];
  warnings = [];
  jest.spyOn(console, 'log').mockImplementation((message: string) => {
    logs.push(message);
  });
  jest.spyOn(console, 'warn').mockImplementation((message: string) => {
    warnings.push(message);
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('0-6-0-boundaries-by-tags', () => {
  const originalFlatConfig = process.env.ESLINT_USE_FLAT_CONFIG;

  beforeEach(() => {
    process.env.ESLINT_USE_FLAT_CONFIG = 'true';
  });

  afterEach(() => {
    if (originalFlatConfig === undefined) {
      delete process.env.ESLINT_USE_FLAT_CONFIG;
    } else {
      process.env.ESLINT_USE_FLAT_CONFIG = originalFlatConfig;
    }
  });

  describe('a workspace initialised before TD-0018', () => {
    beforeEach(() => {
      tree.write(
        'eslint.config.mjs',
        flatConfigWith([SHARED, OLD_CORE, OLD_FEATURES, TESTING]),
      );
    });

    it('narrows type:features and type:core and adds the type:app entry', async () => {
      await boundariesByTags(tree);

      expect(entryOf('type:features')?.onlyDependOnLibsWithTags).toEqual([
        'type:contracts',
        'type:utils',
        'type:ui',
        'type:testing',
        'type:features',
      ]);
      // TD-0024 appends type:ports to the narrowed type:core list.
      expect(entryOf('type:core')?.onlyDependOnLibsWithTags).toEqual([
        'type:contracts',
        'type:utils',
        'type:core',
        'type:ports',
      ]);
      expect(entryOf('type:app')).toEqual(APP_DEP_CONSTRAINT);
    });

    it('leaves every other entry as it is', async () => {
      await boundariesByTags(tree);

      expect(entryOf('scope:shared')).toEqual(SHARED);
      // TD-0024: a fake implements a port, so the testing list gains type:ports.
      expect(entryOf('type:testing')).toEqual({
        ...TESTING,
        onlyDependOnLibsWithTags: [
          ...(TESTING.onlyDependOnLibsWithTags ?? []),
          'type:ports',
        ],
      });
      // TD-0006: lint is the authority, the rule is never downgraded.
      expect(normaliseEslintConfig(config())).toContain(
        `"${MODULE_BOUNDARIES_RULE}":["error",`,
      );
    });

    it('tags type:app on the app that owns a composition root and logs it', async () => {
      addApp('web', true, ['scope:web']);

      await boundariesByTags(tree);

      expect(tagsOf('apps/web')).toEqual(['scope:web', 'type:app']);
      const output = logs.join('\n');
      expect(output).toContain('TD-0018');
      expect(output).toMatch(/Tagged type:app: web\./);
      expect(output).toContain(LINT_HINT);
    });

    it('finds the composition root in the source root the project declares', async () => {
      addProjectConfiguration(tree, 'api', {
        root: 'apps/api',
        sourceRoot: 'apps/api/source',
        projectType: 'application',
        tags: [],
      });
      tree.write(
        'apps/api/source/composition-root.ts',
        'export const container = {};\n',
      );

      await boundariesByTags(tree);

      expect(tagsOf('apps/api')).toEqual(['type:app']);
    });

    it('does not tag an app without a composition root, nor a library', async () => {
      addApp('web-e2e', false, ['scope:e2e']);
      addProjectConfiguration(tree, 'orders-core', {
        root: 'libs/orders/core',
        projectType: 'library',
        tags: ['type:core'],
      });
      tree.write('libs/orders/core/src/composition-root.ts', 'export {};\n');
      const e2eBefore = tree.read('apps/web-e2e/project.json', 'utf-8');

      await boundariesByTags(tree);

      expect(tree.read('apps/web-e2e/project.json', 'utf-8')).toBe(e2eBefore);
      expect(tagsOf('libs/orders/core')).toEqual(['type:core']);
      expect(logs.join('\n')).toMatch(
        /Not tagged \(no composition-root\.ts in the source root\): web-e2e\./,
      );
    });

    it('lists an app that already carries type:app in neither list', async () => {
      addApp('web', true, ['type:app']);

      await boundariesByTags(tree);

      expect(tagsOf('apps/web')).toEqual(['type:app']);
      const output = logs.join('\n');
      expect(output).toMatch(/Tagged type:app: none\./);
      expect(output).toMatch(
        /Not tagged \(no composition-root\.ts in the source root\): none\./,
      );
    });

    it('tags an app that keeps its tags in package.json nx.tags there', async () => {
      updateJson(tree, 'package.json', (pkg) => ({
        ...pkg,
        workspaces: ['apps/*'],
      }));
      writeJson(tree, 'apps/api/package.json', {
        name: 'api',
        nx: { projectType: 'application', tags: ['scope:api'] },
      });
      tree.write('apps/api/src/composition-root.ts', 'export {};\n');

      await boundariesByTags(tree);

      expect(
        readJson<{ nx: { tags: string[] } }>(tree, 'apps/api/package.json').nx
          .tags,
      ).toEqual(['scope:api', 'type:app']);
      expect(tree.exists('apps/api/project.json')).toBe(false);
    });

    it('tags a TS-solution app with no projectType, read from its tsconfig.app.json', async () => {
      updateJson(tree, 'package.json', (pkg) => ({
        ...pkg,
        workspaces: ['apps/*'],
      }));
      writeJson(tree, 'apps/api/package.json', {
        name: 'api',
        nx: { tags: ['scope:api'] },
      });
      writeJson(tree, 'apps/api/tsconfig.app.json', { compilerOptions: {} });
      tree.write('apps/api/src/composition-root.ts', 'export {};\n');

      await boundariesByTags(tree);

      expect(
        readJson<{ nx: { tags: string[] } }>(tree, 'apps/api/package.json').nx
          .tags,
      ).toContain('type:app');
    });

    it('changes nothing on a second run', async () => {
      addApp('web', true);
      addApp('web-e2e', false);
      await boundariesByTags(tree);
      const configAfterFirst = config();
      const webAfterFirst = tree.read('apps/web/project.json', 'utf-8');
      const e2eAfterFirst = tree.read('apps/web-e2e/project.json', 'utf-8');

      await boundariesByTags(tree);

      expect(config()).toBe(configAfterFirst);
      expect(tree.read('apps/web/project.json', 'utf-8')).toBe(webAfterFirst);
      expect(tree.read('apps/web-e2e/project.json', 'utf-8')).toBe(
        e2eAfterFirst,
      );
      expect(entriesOf('type:app')).toHaveLength(1);
    });
  });

  describe('a workspace that extended the generated constraints', () => {
    it('keeps an extra tag and an extra key on type:features', async () => {
      const extended = {
        ...OLD_FEATURES,
        onlyDependOnLibsWithTags: [
          ...(OLD_FEATURES.onlyDependOnLibsWithTags ?? []),
          'type:data-access',
        ],
        bannedExternalImports: ['lodash'],
      };
      tree.write('eslint.config.mjs', flatConfigWith([OLD_CORE, extended]));

      await boundariesByTags(tree);

      expect(entryOf('type:features')).toEqual({
        sourceTag: 'type:features',
        onlyDependOnLibsWithTags: [
          'type:contracts',
          'type:utils',
          'type:ui',
          'type:testing',
          'type:features',
          'type:data-access',
        ],
        bannedExternalImports: ['lodash'],
      });
    });

    it('keeps a custom type:app list and appends type:ports', async () => {
      const customApp = {
        sourceTag: 'type:app',
        onlyDependOnLibsWithTags: ['type:core', 'type:features'],
      };
      tree.write(
        'eslint.config.mjs',
        flatConfigWith([OLD_CORE, OLD_FEATURES, customApp]),
      );

      await boundariesByTags(tree);

      expect(entryOf('type:app')).toEqual({
        sourceTag: 'type:app',
        onlyDependOnLibsWithTags: ['type:core', 'type:features', 'type:ports'],
      });
    });

    it('keeps a hand-made app constraint that lists type:core and names it in the log', async () => {
      const handMade = {
        sourceTag: 'app',
        onlyDependOnLibsWithTags: ['type:core', 'type:infrastructure'],
      };
      tree.write(
        'eslint.config.mjs',
        flatConfigWith([OLD_CORE, OLD_FEATURES, handMade]),
      );

      await boundariesByTags(tree);

      expect(entryOf('app')).toEqual(handMade);
      const reports = logs.filter((line) => line.includes('"app"'));
      expect(reports).toHaveLength(1);
      expect(reports[0]).toContain('TD-0018');
      expect(reports[0]).toContain('type:app');
      // Generator-written source tags that list type:core are not reported.
      expect(logs.join('\n')).not.toContain('"type:core"');
      expect(logs.join('\n')).not.toContain('"type:app"');
    });
  });

  describe('a workspace without module boundaries', () => {
    it('skips with a warning when there is no ESLint config', async () => {
      addApp('web', true);

      await boundariesByTags(tree);

      expect(tree.exists('eslint.config.mjs')).toBe(false);
      expect(tagsOf('apps/web')).toEqual([]);
      expect(warnings.join('\n')).toContain('TD-0018');
      expect(warnings.join('\n')).toContain('TD-0021');
      expect(logs.join('\n')).not.toContain(LINT_HINT);
    });

    it('skips with a warning when the config has no boundary rule', async () => {
      const original = 'export default [];\n';
      tree.write('eslint.config.mjs', original);
      addApp('web', true);
      tree.write('apps/web/vite.config.ts', 'export default {};\n');
      addLib('api-node', 'libs/shared/api-node', ['type:infrastructure']);

      await boundariesByTags(tree);

      expect(config()).toBe(original);
      expect(tagsOf('apps/web')).toEqual([]);
      expect(tagsOf('libs/shared/api-node')).toEqual(['type:infrastructure']);
      expect(warnings.join('\n')).toContain('TD-0018');
      expect(warnings.join('\n')).toContain('TD-0021');
      expect(logs.join('\n')).not.toContain(LINT_HINT);
    });
  });

  describe('TD-0024: type:ports constraints', () => {
    /** Entries the step must never touch, in the shape TD-0018 leaves them. */
    const FEATURES: DepConstraint = {
      sourceTag: 'type:features',
      onlyDependOnLibsWithTags: [
        'type:contracts',
        'type:utils',
        'type:ui',
        'type:testing',
        'type:features',
      ],
    };
    const UI: DepConstraint = {
      sourceTag: 'type:ui',
      onlyDependOnLibsWithTags: ['type:contracts', 'type:utils', 'type:ui'],
    };
    const UTILS: DepConstraint = {
      sourceTag: 'type:utils',
      onlyDependOnLibsWithTags: ['type:contracts', 'type:utils'],
    };
    const CONTRACTS: DepConstraint = {
      sourceTag: 'type:contracts',
      onlyDependOnLibsWithTags: ['type:contracts'],
    };
    const DOMAIN_ORDERS: DepConstraint = {
      sourceTag: 'domain:orders',
      onlyDependOnLibsWithTags: ['domain:orders', 'scope:shared'],
    };
    const INFRASTRUCTURE: DepConstraint = {
      sourceTag: 'type:infrastructure',
      onlyDependOnLibsWithTags: [
        'type:contracts',
        'type:utils',
        'type:infrastructure',
      ],
    };

    const portsLogs = (): string[] =>
      logs.filter((line) => line.includes('TD-0024'));
    const portsWarnings = (): string[] =>
      warnings.filter((line) => line.includes('TD-0024'));

    describe('a workspace with the boundary rule', () => {
      beforeEach(() => {
        tree.write(
          'eslint.config.mjs',
          flatConfigWith([
            SHARED,
            OLD_CORE,
            OLD_FEATURES,
            INFRASTRUCTURE,
            TESTING,
          ]),
        );
      });

      it('adds the type:ports entry when it is missing', async () => {
        await boundariesByTags(tree);

        expect(entryOf('type:ports')).toEqual(PORTS_DEP_CONSTRAINT);
      });

      it('appends type:ports to the infrastructure, testing and app lists', async () => {
        await boundariesByTags(tree);

        expect(entryOf('type:infrastructure')).toEqual({
          ...INFRASTRUCTURE,
          onlyDependOnLibsWithTags: [
            ...(INFRASTRUCTURE.onlyDependOnLibsWithTags ?? []),
            'type:ports',
          ],
        });
        expect(entryOf('type:testing')?.onlyDependOnLibsWithTags).toEqual([
          'type:contracts',
          'type:core',
          'type:testing',
          'type:ports',
        ]);
        expect(entryOf('type:app')).toEqual(APP_DEP_CONSTRAINT);
      });

      it('keeps the tags and keys of a custom type:core list and appends type:ports once', async () => {
        const customCore = {
          sourceTag: 'type:core',
          onlyDependOnLibsWithTags: [
            'type:contracts',
            'type:utils',
            'type:core',
            'type:data-access',
          ],
          bannedExternalImports: ['lodash'],
        };
        tree.write(
          'eslint.config.mjs',
          flatConfigWith([customCore, OLD_FEATURES]),
        );

        await boundariesByTags(tree);

        expect(entryOf('type:core')).toEqual({
          sourceTag: 'type:core',
          onlyDependOnLibsWithTags: [
            'type:contracts',
            'type:utils',
            'type:core',
            'type:data-access',
            'type:ports',
          ],
          bannedExternalImports: ['lodash'],
        });
      });

      it('leaves the features, ui, utils, contracts and domain lists as they are', async () => {
        const untouched = [FEATURES, UI, UTILS, CONTRACTS, DOMAIN_ORDERS];
        tree.write(
          'eslint.config.mjs',
          flatConfigWith([OLD_CORE, ...untouched]),
        );

        await boundariesByTags(tree);

        for (const entry of untouched) {
          expect(entryOf(entry.sourceTag)).toEqual(entry);
        }
        expect(entryOf('type:ports')).toEqual(PORTS_DEP_CONSTRAINT);
      });

      it('keeps a hand-written type:ports entry as it is', async () => {
        const handWritten = {
          sourceTag: 'type:ports',
          onlyDependOnLibsWithTags: ['type:contracts'],
          bannedExternalImports: ['inversify'],
        };
        tree.write(
          'eslint.config.mjs',
          flatConfigWith([OLD_CORE, OLD_FEATURES, handWritten]),
        );

        await boundariesByTags(tree);

        expect(entryOf('type:ports')).toEqual(handWritten);
      });

      it('changes nothing and says nothing about ports on a second run', async () => {
        await boundariesByTags(tree);
        const configAfterFirst = config();
        logs = [];

        await boundariesByTags(tree);

        expect(config()).toBe(configAfterFirst);
        expect(entriesOf('type:ports')).toHaveLength(1);
        expect(
          entryOf('type:core')?.onlyDependOnLibsWithTags?.filter(
            (tag) => tag === 'type:ports',
          ),
        ).toHaveLength(1);
        expect(portsLogs()).toEqual([]);
        expect(portsWarnings()).toEqual([]);
      });

      it('moves, renames, deletes and creates nothing in the libraries', async () => {
        addLib('orders-contracts', 'libs/orders/contracts', [
          'scope:domain',
          'domain:orders',
          'type:contracts',
        ]);
        const port =
          "export const PAYMENT_PORT = Symbol.for('orders/PaymentPort');\n";
        tree.write('libs/orders/contracts/src/lib/payment.port.ts', port);
        const libraryFiles = (): [string, string | undefined][] =>
          tree
            .listChanges()
            .filter(({ path }) => path.startsWith('libs/'))
            .map(({ path, content }) => [path, content?.toString()]);
        const before = libraryFiles();

        await boundariesByTags(tree);

        expect(
          tree.read('libs/orders/contracts/src/lib/payment.port.ts', 'utf-8'),
        ).toBe(port);
        expect(tree.exists('libs/orders/ports')).toBe(false);
        expect(libraryFiles()).toEqual(before);
        expect(
          tree.listChanges().filter(({ type }) => type === 'DELETE'),
        ).toEqual([]);
      });

      it('says once where TD-0024 puts the ports', async () => {
        await boundariesByTags(tree);

        expect(portsLogs()).toHaveLength(1);
        const [line] = portsLogs();
        expect(line).toContain('libs/<context>/ports/src/lib/<x>.port.ts');
        expect(line).toContain(
          'nx g @tactical-ddd/nx:domain <context> --layers=ports',
        );
        expect(line).toContain('Symbol.for');
        expect(portsWarnings()).toEqual([]);
        expect(logs.join('\n')).toContain(LINT_HINT);
      });
    });

    describe('a workspace without the boundary rule', () => {
      it('skips with one warning when there is no ESLint config', async () => {
        await boundariesByTags(tree);

        expect(tree.exists('eslint.config.mjs')).toBe(false);
        expect(portsWarnings()).toHaveLength(1);
        expect(portsWarnings()[0]).toContain('skipped');
        expect(portsLogs()).toEqual([]);
      });

      it('skips with one warning when the config has no boundary rule', async () => {
        const original = 'export default [];\n';
        tree.write('eslint.config.mjs', original);

        await boundariesByTags(tree);

        expect(config()).toBe(original);
        expect(portsWarnings()).toHaveLength(1);
        expect(portsWarnings()[0]).toContain('skipped');
        expect(portsLogs()).toEqual([]);
        expect(logs.join('\n')).not.toContain(LINT_HINT);
      });
    });
  });

  describe('TD-0021: platform boundaries', () => {
    const output = (): string => logs.join('\n');

    beforeEach(() => {
      tree.write(
        'eslint.config.mjs',
        flatConfigWith([SHARED, OLD_CORE, OLD_FEATURES, TESTING]),
      );
    });

    it('adds the three platform constraints to an old config', async () => {
      await boundariesByTags(tree);

      for (const constraint of PLATFORM_DEP_CONSTRAINTS) {
        expect(entryOf(constraint.sourceTag)).toEqual(constraint);
      }
      expect(output()).toContain('TD-0021');
    });

    it('keeps a workspace platform:web entry with bannedExternalImports as it is', async () => {
      const webEntry: DepConstraint = {
        sourceTag: 'platform:web',
        notDependOnLibsWithTags: ['platform:node'],
        bannedExternalImports: ['react-native', 'react-native-*'],
      };
      tree.write(
        'eslint.config.mjs',
        flatConfigWith([SHARED, OLD_CORE, OLD_FEATURES, webEntry]),
      );

      await boundariesByTags(tree);

      expect(entryOf('platform:web')).toEqual(webEntry);
      expect(entryOf('platform:native')).toEqual(PLATFORM_DEP_CONSTRAINTS[1]);
      expect(entryOf('platform:node')).toEqual(PLATFORM_DEP_CONSTRAINTS[2]);
    });

    it('tags libraries whose directory ends -node, -web or -native and that have a type tag', async () => {
      addLib('orders-infrastructure-node', 'libs/orders/infrastructure-node', [
        'scope:domain',
        'type:infrastructure',
      ]);
      addLib('orders-features-native', 'libs/orders/features-native', [
        'type:features',
      ]);
      addLib('shared-ui-web', 'libs/shared/ui-web', ['type:ui']);
      addLib('tools-node', 'libs/tools-node', ['scope:tools']);

      await boundariesByTags(tree);

      expect(tagsOf('libs/orders/infrastructure-node')).toEqual([
        'scope:domain',
        'type:infrastructure',
        'platform:node',
      ]);
      expect(tagsOf('libs/orders/features-native')).toEqual([
        'type:features',
        'platform:native',
      ]);
      expect(tagsOf('libs/shared/ui-web')).toEqual(['type:ui', 'platform:web']);
      expect(tagsOf('libs/tools-node')).toEqual(['scope:tools']);
      expect(output()).toMatch(
        /Tagged platform:node: orders-infrastructure-node\./,
      );
      expect(output()).toMatch(/Tagged platform:web: shared-ui-web\./);
      expect(output()).toMatch(
        /Tagged platform:native: orders-features-native\./,
      );
    });

    it('tags the ui and features of a domain with the nx.json preset platform', async () => {
      setDomainPreset('react-native');
      addWorkspaceDeps({ 'react-dom': '19.0.0' });
      addDomainLayers('orders');

      await boundariesByTags(tree);

      expect(tagsOf('libs/orders/ui')).toContain('platform:native');
      expect(tagsOf('libs/orders/features')).toContain('platform:native');
      expect(tagsOf('libs/orders/core')).toEqual([
        'scope:domain',
        'domain:orders',
        'type:core',
      ]);
      expect(tagsOf('libs/orders/contracts')).toEqual([
        'scope:domain',
        'domain:orders',
        'type:contracts',
      ]);
    });

    it('falls back to the framework dependencies when nx.json names no preset', async () => {
      addWorkspaceDeps({ 'react-dom': '19.0.0' });
      addDomainLayers('orders');
      addLib('shared-utils', 'libs/shared/utils', [
        'scope:shared',
        'type:utils',
      ]);

      await boundariesByTags(tree);

      expect(tagsOf('libs/orders/ui')).toContain('platform:web');
      expect(tagsOf('libs/orders/features')).toContain('platform:web');
      expect(tagsOf('libs/orders/core')).not.toContain('platform:web');
      expect(tagsOf('libs/shared/utils')).toEqual([
        'scope:shared',
        'type:utils',
      ]);
    });

    it('tags no preset library when both web and native frameworks are declared', async () => {
      addWorkspaceDeps({ 'react-dom': '19.0.0', 'react-native': '0.79.0' });
      addDomainLayers('orders');

      await boundariesByTags(tree);

      expect(tagsOf('libs/orders/ui')).toEqual([
        'scope:domain',
        'domain:orders',
        'type:ui',
      ]);
      expect(output()).toMatch(/Not classified .*orders-ui \(both native/);
      expect(output()).toContain('orders-features');
    });

    it('tags no preset library when nx.json says preset none', async () => {
      setDomainPreset('none');
      addWorkspaceDeps({ 'react-dom': '19.0.0' });
      addDomainLayers('orders');

      await boundariesByTags(tree);

      expect(tagsOf('libs/orders/ui')).not.toContain('platform:web');
      expect(output()).toContain("orders-ui (nx.json preset 'none')");
    });

    it('tags the composition-root apps the classifier can classify', async () => {
      addApp('shop', true);
      tree.write('apps/shop/vite.config.ts', 'export default {};\n');
      addProjectConfiguration(tree, 'api', {
        root: 'apps/api',
        projectType: 'application',
        targets: { serve: { executor: '@nx/node:node' } },
      });
      tree.write('apps/api/src/composition-root.ts', 'export {};\n');
      addApp('docs', false);
      tree.write('apps/docs/vite.config.ts', 'export default {};\n');

      await boundariesByTags(tree);

      expect(tagsOf('apps/shop')).toEqual(['type:app', 'platform:web']);
      expect(tagsOf('apps/api')).toEqual(['type:app', 'platform:node']);
      expect(tagsOf('apps/docs')).toEqual([]);
    });

    it('logs an app it cannot classify and leaves it untagged', async () => {
      addApp('bare', true);

      await boundariesByTags(tree);

      expect(tagsOf('apps/bare')).toEqual(['type:app']);
      expect(output()).toMatch(
        /TD-0021.*Not classified \(tag by hand with platform:node, platform:web or platform:native\): bare \(/,
      );
    });

    it('does not tag a sign-less composition-root app from the framework dependencies', async () => {
      addApp('bare', true);
      addWorkspaceDeps({ 'react-dom': '19.0.0' });

      await boundariesByTags(tree);

      expect(tagsOf('apps/bare')).toEqual(['type:app']);
      expect(output()).toMatch(/Not classified .*: bare \(/);
    });

    it('tags a sign-less composition-root app with the nx.json preset platform', async () => {
      addApp('bare', true);
      setDomainPreset('react-native');

      await boundariesByTags(tree);

      expect(tagsOf('apps/bare')).toEqual(['type:app', 'platform:native']);
    });

    it.each(['react', 'vue', 'lit'])(
      'tags the ui and features of a domain platform:web for the nx.json preset %s',
      async (preset) => {
        setDomainPreset(preset);
        addDomainLayers('orders');

        await boundariesByTags(tree);

        expect(tagsOf('libs/orders/ui')).toContain('platform:web');
        expect(tagsOf('libs/orders/features')).toContain('platform:web');
      },
    );

    it.each([
      ['vue', 'platform:web'],
      ['lit', 'platform:web'],
      ['expo', 'platform:native'],
    ])(
      'falls back to the %s dependency for the ui and features of a domain',
      async (dependency, tag) => {
        addWorkspaceDeps({ [dependency]: '1.0.0' });
        addDomainLayers('orders');

        await boundariesByTags(tree);

        expect(tagsOf('libs/orders/ui')).toContain(tag);
        expect(tagsOf('libs/orders/features')).toContain(tag);
      },
    );

    it('leaves a project that already carries a platform tag as it is', async () => {
      addApp('shop', true, ['type:app', 'platform:node']);
      tree.write('apps/shop/vite.config.ts', 'export default {};\n');
      addLib('ui-web', 'libs/shared/ui-web', ['type:ui', 'platform:native']);
      const appBefore = tree.read('apps/shop/project.json', 'utf-8');
      const libBefore = tree.read('libs/shared/ui-web/project.json', 'utf-8');

      await boundariesByTags(tree);

      expect(tree.read('apps/shop/project.json', 'utf-8')).toBe(appBefore);
      expect(tree.read('libs/shared/ui-web/project.json', 'utf-8')).toBe(
        libBefore,
      );
    });

    it('reports hand-written no-restricted-imports library-name patterns', async () => {
      tree.write(
        'eslint.config.mjs',
        `export const nodeOnly = {
  rules: {
    'no-restricted-imports': [
      'error',
      { patterns: [{ group: ['@acme/*-node', '@acme/*-node/*', 'node:*'] }] },
    ],
  },
};
${flatConfigWith([SHARED, OLD_CORE, OLD_FEATURES])}`,
      );
      addLib('shop-ui', 'libs/shop/ui', ['type:ui']);
      tree.write(
        'libs/shop/ui/eslint.config.mjs',
        `export default [{ rules: { 'no-restricted-imports': ['error', { paths: ['react-native', 'react-native/*', 'react-native-*'] }] } }];\n`,
      );

      await boundariesByTags(tree);

      const reports = logs.filter((line) =>
        line.includes('restricts imports by library name'),
      );
      expect(reports).toHaveLength(1);
      expect(reports[0]).toContain('TD-0021');
      expect(reports[0]).toContain('eslint.config.mjs');
      expect(reports[0]).toContain('@acme/*-node, @acme/*-node/*');
      expect(reports[0]).not.toContain('node:*');
      expect(reports[0]).toContain('retire it');
    });

    it('changes nothing on a second run', async () => {
      addWorkspaceDeps({ 'react-dom': '19.0.0' });
      addDomainLayers('orders');
      addLib('api-node', 'libs/shared/api-node', ['type:infrastructure']);
      addApp('shop', true);
      tree.write('apps/shop/vite.config.ts', 'export default {};\n');
      addApp('bare', true);
      const projectFiles = [
        'apps/shop/project.json',
        'apps/bare/project.json',
        'libs/shared/api-node/project.json',
        ...['contracts', 'core', 'ui', 'features'].map(
          (layer) => `libs/orders/${layer}/project.json`,
        ),
      ];
      await boundariesByTags(tree);
      const configAfterFirst = config();
      const filesAfterFirst = projectFiles.map((file) =>
        tree.read(file, 'utf-8'),
      );
      logs = [];

      await boundariesByTags(tree);

      expect(config()).toBe(configAfterFirst);
      expect(projectFiles.map((file) => tree.read(file, 'utf-8'))).toEqual(
        filesAfterFirst,
      );
      for (const platform of ['node', 'web', 'native']) {
        expect(output()).toContain(`Tagged platform:${platform}: none.`);
        expect(entriesOf(`platform:${platform}`)).toHaveLength(1);
      }
    });

    describe('node:* block', () => {
      // The AST helpers write the rule options as JSON, so either quote may appear.
      const NODE_GROUP = /["']?group["']?: \[\s*["']node:\*["']\s*\]/g;
      const ownConfigText = (root: string): string => {
        const depth = root.split('/').length;
        return `import baseConfig from '${'../'.repeat(depth)}eslint.config.mjs';

export default [...baseConfig];
`;
      };
      const ownConfig = (root: string): string =>
        tree.read(`${root}/eslint.config.mjs`, 'utf-8') ?? '';
      const addLibWithConfig = (
        name: string,
        root: string,
        text?: string,
        tags: string[] = ['type:ui'],
      ) => {
        addLib(name, root, tags);
        tree.write(`${root}/eslint.config.mjs`, text ?? ownConfigText(root));
      };
      const addedLine = (): string =>
        logs.find((line) => line.includes('node:* block added:')) ?? '';

      it('adds the block to web and native projects and lists them', async () => {
        addLibWithConfig('shared-ui-web', 'libs/shared/ui-web');
        addLibWithConfig('shared-ui-native', 'libs/shared/ui-native');

        await boundariesByTags(tree);

        for (const root of ['libs/shared/ui-web', 'libs/shared/ui-native']) {
          expect(ownConfig(root).match(NODE_GROUP)).toHaveLength(1);
          expect(ownConfig(root)).toContain('(TD-0021)');
        }
        expect(output()).toContain(
          'node:* block added: shared-ui-web, shared-ui-native.',
        );
      });

      it('leaves a node project unchanged and does not list it', async () => {
        addLibWithConfig('shared-ui-node', 'libs/shared/ui-node');

        await boundariesByTags(tree);

        expect(ownConfig('libs/shared/ui-node')).toBe(
          ownConfigText('libs/shared/ui-node'),
        );
        expect(output()).toContain('node:* block added: none.');
      });

      it("keeps a project's own no-restricted-imports and joins node:* to it", async () => {
        addLibWithConfig(
          'shared-ui-web',
          'libs/shared/ui-web',
          `import baseConfig from '../../../eslint.config.mjs';

export default [
  ...baseConfig,
  {
    files: ['**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ group: ['lodash'] }] }],
    },
  },
];
`,
        );

        await boundariesByTags(tree);

        const text = ownConfig('libs/shared/ui-web');
        expect(text).toMatch(/["']lodash["']/);
        expect(text).toMatch(NODE_GROUP);
        expect(output()).toContain('node:* block added: shared-ui-web.');
      });

      it('creates no config for a web project without one and lists it', async () => {
        addLib('shared-ui-web', 'libs/shared/ui-web', ['type:ui']);

        await boundariesByTags(tree);

        expect(
          tree
            .children('libs/shared/ui-web')
            .filter((file) => file.startsWith('eslint.config')),
        ).toEqual([]);
        expect(output()).toContain(
          'node:* block not added, no ESLint config: shared-ui-web.',
        );
      });

      it('adds the block to a legacy .eslintrc.json project and lists it', async () => {
        process.env.ESLINT_USE_FLAT_CONFIG = 'false';
        tree.delete('eslint.config.mjs');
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
                    depConstraints: [SHARED, OLD_CORE, OLD_FEATURES, TESTING],
                  },
                ],
              },
            },
          ],
        });
        addLib('shared-ui-web', 'libs/shared/ui-web', ['type:ui']);
        writeJson(tree, 'libs/shared/ui-web/.eslintrc.json', {
          extends: ['../../../.eslintrc.json'],
          overrides: [],
        });

        await boundariesByTags(tree);

        expect(
          tree.read('libs/shared/ui-web/.eslintrc.json', 'utf-8') ?? '',
        ).toMatch(NODE_GROUP);
        expect(output()).toContain('node:* block added: shared-ui-web.');
        expect(output()).toContain(
          'node:* block not added, no ESLint config: none.',
        );
      });

      it('adds the block to a browser composition-root app', async () => {
        addApp('shop', true);
        tree.write('apps/shop/vite.config.ts', 'export default {};\n');
        tree.write('apps/shop/eslint.config.mjs', ownConfigText('apps/shop'));

        await boundariesByTags(tree);

        expect(ownConfig('apps/shop').match(NODE_GROUP)).toHaveLength(1);
        expect(output()).toContain('node:* block added: shop.');
      });

      it('adds the block to core, contracts and ports libraries and lists them', async () => {
        const layers = ['core', 'contracts', 'ports'];
        for (const layer of layers) {
          addLibWithConfig(
            `orders-${layer}`,
            `libs/orders/${layer}`,
            undefined,
            ['scope:domain', 'domain:orders', `type:${layer}`],
          );
        }

        await boundariesByTags(tree);

        for (const layer of layers) {
          const root = `libs/orders/${layer}`;
          expect(ownConfig(root).match(NODE_GROUP)).toHaveLength(1);
          expect(ownConfig(root)).toContain('(TD-0021)');
          expect(addedLine()).toContain(`orders-${layer}`);
          // Platform-free: the block comes without a platform tag.
          expect(tagsOf(root)).toEqual([
            'scope:domain',
            'domain:orders',
            `type:${layer}`,
          ]);
        }
        expect(output()).toContain(
          'node:* block not added, no ESLint config: none.',
        );
      });

      it('leaves a platform:node infrastructure library unchanged and does not list it', async () => {
        const root = 'libs/orders/infrastructure-node';
        addLibWithConfig('orders-infrastructure-node', root, undefined, [
          'scope:domain',
          'domain:orders',
          'type:infrastructure',
        ]);

        await boundariesByTags(tree);

        expect(tagsOf(root)).toContain('platform:node');
        expect(ownConfig(root)).toBe(ownConfigText(root));
        expect(output()).toContain('node:* block added: none.');
        expect(output()).toContain(
          'node:* block not added, no ESLint config: none.',
        );
      });

      it('keeps the layering block of a core library and joins node:* to it', async () => {
        addLibWithConfig(
          'orders-core',
          'libs/orders/core',
          `import baseConfig from '../../../eslint.config.mjs';

export default [
  ...baseConfig,
  {
    files: ['**/src/lib/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['../**/application/*'], message: 'TD-0004' }] },
      ],
    },
  },
];
`,
          ['scope:domain', 'domain:orders', 'type:core'],
        );

        await boundariesByTags(tree);

        const text = ownConfig('libs/orders/core');
        expect(text).toMatch(/["']\.\.\/\*\*\/application\/\*["']/);
        expect(text).toContain('TD-0004');
        // The TD-0021 block and the layering block both carry node:*.
        expect(text.match(NODE_GROUP)).toHaveLength(2);
        expect(output()).toContain('node:* block added: orders-core.');
      });

      it('brings an old core layering block to the current shape and keeps node:* off its specs', async () => {
        addLibWithConfig(
          'billing-core',
          'libs/billing/core',
          `import baseConfig from '../../../eslint.config.mjs';

export default [
  ...baseConfig,
  {
    files: ['src/lib/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['../application/*', '../application', '../infrastructure/*', '../infrastructure'],
              message: 'Clean Architecture violation: Domain layer must be independent and cannot import from Application or Infrastructure layers.',
            },
            {
              group: ['@acme/*/core/infrastructure/*', '@acme/*/core/application/*'],
              message: 'Clean Architecture violation: Domain layer cannot import upper layers via absolute paths.',
            },
          ],
        },
      ],
    },
  },
];
`,
          ['scope:domain', 'domain:billing', 'type:core'],
        );

        await boundariesByTags(tree);

        const text = normaliseEslintConfig(ownConfig('libs/billing/core'));
        expect(text).toContain('../**/application/*');
        expect(text).not.toContain('@acme/');
        expect(text).toContain(
          '"ignores":["src/lib/domain/**/*.spec.ts","src/lib/domain/**/*.test.ts"]',
        );
        // The specs-only block carries the layering and no node:* pattern.
        const specBlock = text.slice(
          text.indexOf(
            '"files":["src/lib/domain/**/*.spec.ts","src/lib/domain/**/*.test.ts"]',
          ),
        );
        // (`normaliseEslintConfig` drops whitespace, messages included.)
        expect(specBlock).toContain('CleanArchitectureviolation');
        expect(specBlock.slice(0, specBlock.indexOf('}]}'))).not.toContain(
          'node:*',
        );
        expect(output()).toContain(
          '[TD-0004] Layering blocks brought up to date: billing-core.',
        );

        const afterFirst = ownConfig('libs/billing/core');
        await boundariesByTags(tree);
        expect(ownConfig('libs/billing/core')).toBe(afterFirst);
      });

      it('creates no config for a contracts library without one and lists it', async () => {
        addLib('orders-contracts', 'libs/orders/contracts', [
          'scope:domain',
          'domain:orders',
          'type:contracts',
        ]);

        await boundariesByTags(tree);

        expect(
          tree
            .children('libs/orders/contracts')
            .filter(
              (file) =>
                file.startsWith('eslint.config') ||
                file.startsWith('.eslintrc'),
            ),
        ).toEqual([]);
        expect(output()).toContain(
          'node:* block not added, no ESLint config: orders-contracts.',
        );
      });

      it('changes nothing in core, contracts and ports libraries on a second run', async () => {
        const roots = ['core', 'contracts', 'ports'].map((layer) => {
          const root = `libs/orders/${layer}`;
          addLibWithConfig(`orders-${layer}`, root, undefined, [
            'scope:domain',
            'domain:orders',
            `type:${layer}`,
          ]);
          return root;
        });

        await boundariesByTags(tree);
        const afterFirst = roots.map(ownConfig);
        logs = [];

        await boundariesByTags(tree);

        expect(roots.map(ownConfig)).toEqual(afterFirst);
        for (const root of roots) {
          expect(ownConfig(root).match(NODE_GROUP)).toHaveLength(1);
        }
        expect(output()).toContain('node:* block added: none.');
      });

      it('changes nothing on a second run', async () => {
        addLibWithConfig('shared-ui-web', 'libs/shared/ui-web');
        addLibWithConfig('shared-ui-native', 'libs/shared/ui-native');
        addApp('shop', true);
        tree.write('apps/shop/vite.config.ts', 'export default {};\n');
        tree.write('apps/shop/eslint.config.mjs', ownConfigText('apps/shop'));
        const roots = [
          'libs/shared/ui-web',
          'libs/shared/ui-native',
          'apps/shop',
        ];

        await boundariesByTags(tree);
        const afterFirst = roots.map(ownConfig);
        logs = [];

        await boundariesByTags(tree);

        expect(roots.map(ownConfig)).toEqual(afterFirst);
        for (const root of roots) {
          expect(ownConfig(root).match(NODE_GROUP)).toHaveLength(1);
        }
        expect(output()).toContain('node:* block added: none.');
        expect(output()).toContain(
          'node:* block not added, no ESLint config: none.',
        );
      });
    });
  });
});
