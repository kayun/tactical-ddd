import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import {
  addProjectConfiguration,
  readJson,
  updateJson,
  type Tree,
} from '@nx/devkit';
import { readFileSync } from 'fs';
import { resolve } from 'path';

import lintRules from './lint-rules';
import { hasTacticalPlugin } from '../../utils/eslint-lint-rules';
import { eslintConfigUtils } from '../../utils/eslint-module-boundaries';
import {
  PLUGIN_NAMESPACE,
  PLUGIN_PACKAGE,
  ruleKeysFor,
  type LintLayer,
} from '../../utils/lint-rules';

type Manifest = {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

const expectedCaret = `^${
  jest.requireActual<{ version: string }>('../../../package.json').version
}`;

/** The root config a 0.5.0 workspace has: no `@tactical-ddd` plugin. */
const ROOT_MJS = `import nx from '@nx/eslint-plugin';

export default [
  ...nx.configs['flat/base'],
  ...nx.configs['flat/typescript'],
  {
    ignores: ['**/dist'],
  },
  {
    files: ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx'],
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        {
          enforceBuildableLibDependency: true,
          allow: [],
          depConstraints: [
            { sourceTag: '*', onlyDependOnLibsWithTags: ['*'] },
          ],
        },
      ],
    },
  },
];
`;

const projectConfig = (root: string): string => {
  const rel = root
    .split('/')
    .map(() => '..')
    .join('/');
  return `import baseConfig from '${rel}/eslint.config.mjs';\n\nexport default [...baseConfig];\n`;
};

/** The 0.5.0 workspace: each library and the app with its layer. */
const WORKSPACE: ReadonlyArray<{
  root: string;
  tags: string[];
  layer: LintLayer;
}> = [
  {
    root: 'libs/shared/contracts',
    tags: ['scope:shared', 'type:contracts'],
    layer: 'contracts',
  },
  {
    root: 'libs/shared/infrastructure',
    tags: ['scope:shared', 'type:infrastructure'],
    layer: 'infrastructure',
  },
  {
    root: 'libs/shared/utils',
    tags: ['scope:shared', 'type:utils'],
    layer: 'utils',
  },
  ...(['contracts', 'ports', 'core', 'ui', 'features'] as const).map(
    (layer) => ({
      root: `libs/orders/${layer}`,
      tags: ['scope:orders', 'domain:orders', `type:${layer}`],
      layer,
    }),
  ),
  { root: 'apps/shop', tags: ['type:app'], layer: 'application' },
];

let tree: Tree;
let logs: string[];
let warnings: string[];

const addProject = (
  root: string,
  tags: string[],
  { eslint = true }: { eslint?: boolean } = {},
): void => {
  addProjectConfiguration(tree, root.replace(/\//g, '-'), {
    root,
    projectType: root.startsWith('apps/') ? 'application' : 'library',
    tags,
  });
  if (eslint) {
    tree.write(`${root}/eslint.config.mjs`, projectConfig(root));
  }
};

const seedWorkspace = (withoutConfig: readonly string[] = []): void => {
  tree.write('eslint.config.mjs', ROOT_MJS);
  for (const { root, tags } of WORKSPACE) {
    addProject(root, tags, { eslint: !withoutConfig.includes(root) });
  }
};

/** The `@tactical-ddd/*` rules of each block of `root`'s config. */
const tacticalBlocks = (root: string): Array<Record<string, unknown>> => {
  const blocks: Array<Record<string, unknown>> = [];
  eslintConfigUtils().lintConfigHasOverride(tree, root, (override) => {
    const rules = Object.entries(override.rules ?? {}).filter(([key]) =>
      key.startsWith(`${PLUGIN_NAMESPACE}/`),
    );
    if (rules.length > 0) {
      blocks.push(Object.fromEntries(rules));
    }
    return false;
  });
  return blocks;
};

/** The blocks a layer's config holds after the migration. */
const layerBlock = (layer: LintLayer): Array<Record<string, unknown>> => {
  const keys = ruleKeysFor(layer);
  return keys.length === 0
    ? []
    : [Object.fromEntries(keys.map((key) => [key, 'error']))];
};

const devDependencies = (): Record<string, string> =>
  readJson<Manifest>(tree, 'package.json').devDependencies ?? {};

/** Every file of the tree with its content. */
const snapshot = (): Map<string, string> =>
  new Map(
    tree
      .listChanges()
      .filter((change) => change.type !== 'DELETE')
      .map((change) => [change.path, tree.read(change.path, 'utf-8') ?? '']),
  );

const originalFlatConfig = process.env.ESLINT_USE_FLAT_CONFIG;

beforeEach(() => {
  process.env.ESLINT_USE_FLAT_CONFIG = 'true';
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
  if (originalFlatConfig === undefined) {
    delete process.env.ESLINT_USE_FLAT_CONFIG;
  } else {
    process.env.ESLINT_USE_FLAT_CONFIG = originalFlatConfig;
  }
});

describe('0-6-0-lint-rules', () => {
  it('writes each layer keys, registers the plugin and declares it on a 0.5.0 workspace', async () => {
    seedWorkspace();

    const task = await lintRules(tree);

    for (const { root, layer } of WORKSPACE) {
      expect({ root, blocks: tacticalBlocks(root) }).toEqual({
        root,
        blocks: layerBlock(layer),
      });
    }
    const rootConfig = tree.read('eslint.config.mjs', 'utf-8') ?? '';
    expect(rootConfig).toMatch(/["']@tactical-ddd\/eslint-plugin["']/);
    expect(rootConfig).toMatch(/["']@tactical-ddd["']:/);
    expect(hasTacticalPlugin(tree)).toBe(true);
    expect(devDependencies()[PLUGIN_PACKAGE]).toBe(expectedCaret);
    expect(
      readJson<Manifest>(tree, 'package.json').dependencies ?? {},
    ).not.toHaveProperty(PLUGIN_PACKAGE);
    expect(typeof task).toBe('function');
    expect(warnings).toEqual([]);
  });

  it("keeps a key a project already set to 'off' and logs it", async () => {
    seedWorkspace();
    const [offKey, ...otherKeys] = ruleKeysFor('core');
    tree.write(
      'libs/orders/core/eslint.config.mjs',
      `import baseConfig from '../../../eslint.config.mjs';

export default [
  ...baseConfig,
  {
    files: ['**/*.ts'],
    rules: {
      '${offKey}': 'off',
    },
  },
];
`,
    );

    await lintRules(tree);

    const merged = Object.assign({}, ...tacticalBlocks('libs/orders/core'));
    expect(merged).toEqual({
      [offKey]: 'off',
      ...Object.fromEntries(otherKeys.map((key) => [key, 'error'])),
    });
    expect(logs).toContainEqual(
      expect.stringContaining(
        `libs/orders/core: kept ${offKey} as written (TD-0028).`,
      ),
    );
  });

  it('logs a project without an ESLint config and writes nothing for it', async () => {
    seedWorkspace(['libs/orders/ui']);

    await lintRules(tree);

    expect(tree.exists('libs/orders/ui/eslint.config.mjs')).toBe(false);
    expect(logs).toContainEqual(
      expect.stringContaining(
        `No supported ESLint config in libs/orders/ui — ${ruleKeysFor('ui').join(', ')} was not added.`,
      ),
    );
    expect(warnings).toEqual([]);
    expect(tacticalBlocks('libs/orders/core')).toEqual(layerBlock('core'));
    expect(hasTacticalPlugin(tree)).toBe(true);
  });

  it('touches neither the root config nor package.json when no project has a config', async () => {
    seedWorkspace(WORKSPACE.map(({ root }) => root));
    const rootBefore = tree.read('eslint.config.mjs', 'utf-8');
    const manifestBefore = tree.read('package.json', 'utf-8');

    const task = await lintRules(tree);

    expect(task).toBeUndefined();
    expect(tree.read('eslint.config.mjs', 'utf-8')).toBe(rootBefore);
    expect(tree.read('package.json', 'utf-8')).toBe(manifestBefore);
    expect(logs).toHaveLength(WORKSPACE.length);
  });

  it('leaves type:testing and untagged projects untouched', async () => {
    seedWorkspace();
    addProject('libs/orders/testing', [
      'scope:orders',
      'domain:orders',
      'type:testing',
    ]);
    addProject('libs/legacy', []);
    const testingBefore = tree.read(
      'libs/orders/testing/eslint.config.mjs',
      'utf-8',
    );
    const legacyBefore = tree.read('libs/legacy/eslint.config.mjs', 'utf-8');

    await lintRules(tree);

    expect(tree.read('libs/orders/testing/eslint.config.mjs', 'utf-8')).toBe(
      testingBefore,
    );
    expect(tree.read('libs/legacy/eslint.config.mjs', 'utf-8')).toBe(
      legacyBefore,
    );
    expect(
      logs.filter(
        (line) =>
          line.includes('libs/orders/testing') || line.includes('libs/legacy'),
      ),
    ).toEqual([]);
  });

  it('keeps a plugin range the workspace already pins', async () => {
    seedWorkspace();
    updateJson<Manifest>(tree, 'package.json', (json) => ({
      ...json,
      devDependencies: { ...json.devDependencies, [PLUGIN_PACKAGE]: '1.2.3' },
    }));

    const task = await lintRules(tree);

    expect(devDependencies()[PLUGIN_PACKAGE]).toBe('1.2.3');
    expect(task).toBeUndefined();
    expect(hasTacticalPlugin(tree)).toBe(true);
  });

  it('warns when the workspace root has no ESLint config and still declares the plugin', async () => {
    seedWorkspace();
    tree.delete('eslint.config.mjs');

    await lintRules(tree);

    expect(warnings).toContainEqual(
      expect.stringContaining(
        `No supported ESLint config in the workspace root — the ${PLUGIN_PACKAGE} plugin was not added.`,
      ),
    );
    expect(tree.exists('eslint.config.mjs')).toBe(false);
    expect(devDependencies()[PLUGIN_PACKAGE]).toBe(expectedCaret);
  });

  it('changes nothing and returns no task on a second run', async () => {
    seedWorkspace();
    await lintRules(tree);
    const afterFirst = snapshot();

    const task = await lintRules(tree);

    expect(task).toBeUndefined();
    expect(snapshot()).toEqual(afterFirst);
  });

  it('is registered for 0.6.0 right after 0-6-0-boundaries-by-tags', () => {
    const pkgRoot = resolve(__dirname, '../../..');
    const { generators } = JSON.parse(
      readFileSync(resolve(pkgRoot, 'migrations.json'), 'utf-8'),
    ) as { generators: Record<string, { version: string; factory: string }> };
    const keys = Object.keys(generators);
    const entry = generators['0-6-0-lint-rules'];

    expect(entry).toMatchObject({
      version: '0.6.0',
      factory: './src/migrations/update-0-6-0/lint-rules',
    });
    expect(keys.indexOf('0-6-0-boundaries-by-tags')).not.toBe(-1);
    expect(keys.indexOf('0-6-0-lint-rules')).toBe(
      keys.indexOf('0-6-0-boundaries-by-tags') + 1,
    );
    expect(require.resolve(resolve(pkgRoot, entry.factory))).toBe(
      require.resolve('./lint-rules'),
    );
  });
});
