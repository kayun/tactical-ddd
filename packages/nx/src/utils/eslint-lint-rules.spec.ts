import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { readJson, type Tree } from '@nx/devkit';
import { lintConfigHasOverride } from '@nx/eslint/internal';
import type { Linter } from 'eslint';

import {
  addLayerRuleKeys,
  hasTacticalPlugin,
  offRuleKeys,
  pluginNamespaceBindings,
  presentRuleKeys,
  registerTacticalPlugin,
} from './eslint-lint-rules';
import {
  LINT_LAYERS,
  PLUGIN_NAMESPACE,
  PLUGIN_PACKAGE,
  ruleKeysFor,
  type LintLayer,
} from './lint-rules';

const ROOT_MJS = `import nx from '@nx/eslint-plugin';

export default [...nx.configs['flat/base']];
`;
const ROOT_CJS = `const nx = require('@nx/eslint-plugin');

module.exports = [...nx.configs['flat/base']];
`;
const LIB = 'libs/payments/core';
const LIB_CONFIG = `${LIB}/eslint.config.mjs`;
const LIB_MJS =
  "import baseConfig from '../../../eslint.config.mjs';\n\nexport default [...baseConfig];\n";

/** The paths the tree holds changes for, with their content. */
const changedPaths = (tree: Tree): Array<[string, string]> =>
  tree
    .listChanges()
    .map((change) => [change.path, change.content?.toString() ?? '']);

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

describe('registerTacticalPlugin', () => {
  let tree: Tree;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  it.each([
    ['eslint.config.mjs', ROOT_MJS],
    ['eslint.config.cjs', ROOT_CJS],
  ])('registers the plugin in a root %s', (file, content) => {
    tree.write(file, content);
    expect(hasTacticalPlugin(tree)).toBe(false);

    expect(registerTacticalPlugin(tree)).toEqual({
      status: 'written',
      added: [PLUGIN_NAMESPACE],
      skipped: [],
    });

    const config = tree.read(file, 'utf-8') ?? '';
    expect(config).toMatch(new RegExp(`["']${PLUGIN_PACKAGE}["']`));
    expect(config).toMatch(new RegExp(`["']${PLUGIN_NAMESPACE}["']:`));
    expect(hasTacticalPlugin(tree)).toBe(true);
  });

  it('leaves an already-registered config byte-identical', () => {
    tree.write('eslint.config.mjs', ROOT_MJS);
    registerTacticalPlugin(tree);
    const before = tree.read('eslint.config.mjs', 'utf-8');

    expect(registerTacticalPlugin(tree)).toEqual({
      status: 'unchanged',
      added: [],
      skipped: [],
    });
    expect(tree.read('eslint.config.mjs', 'utf-8')).toBe(before);
  });

  it('writes nothing and returns a warning when the root has no config', () => {
    const before = changedPaths(tree);
    const result = registerTacticalPlugin(tree);

    expect(result.status).toBe('no-config');
    expect(result).toEqual(
      expect.objectContaining({
        warning: expect.stringContaining('the workspace root'),
      }),
    );
    expect(changedPaths(tree)).toEqual(before);
    expect(hasTacticalPlugin(tree)).toBe(false);
  });

  it('reads a legacy .eslintrc.json that lists the plugin', () => {
    process.env.ESLINT_USE_FLAT_CONFIG = 'false';
    tree.write(
      '.eslintrc.json',
      JSON.stringify({ root: true, plugins: [PLUGIN_NAMESPACE] }),
    );

    expect(hasTacticalPlugin(tree)).toBe(true);
    expect(registerTacticalPlugin(tree).status).toBe('unchanged');
  });

  it('reads a legacy .eslintrc.json that lists the plugin package', () => {
    process.env.ESLINT_USE_FLAT_CONFIG = 'false';
    tree.write(
      '.eslintrc.json',
      JSON.stringify({ root: true, plugins: [PLUGIN_PACKAGE] }),
    );

    expect(hasTacticalPlugin(tree)).toBe(true);
    expect(registerTacticalPlugin(tree).status).toBe('unchanged');
  });

  it('registers the plugin in a legacy .eslintrc.json without it', () => {
    process.env.ESLINT_USE_FLAT_CONFIG = 'false';
    tree.write(
      '.eslintrc.json',
      JSON.stringify({ root: true, plugins: ['@nx'] }),
    );
    expect(hasTacticalPlugin(tree)).toBe(false);

    expect(registerTacticalPlugin(tree)).toEqual({
      status: 'written',
      added: [PLUGIN_NAMESPACE],
      skipped: [],
    });

    const { plugins } = readJson<{ plugins: string[] }>(tree, '.eslintrc.json');
    expect([...plugins].sort()).toEqual(['@nx', PLUGIN_NAMESPACE].sort());
    expect(hasTacticalPlugin(tree)).toBe(true);
  });
});

describe('addLayerRuleKeys', () => {
  let tree: Tree;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    tree.write('eslint.config.mjs', ROOT_MJS);
    tree.write(LIB_CONFIG, LIB_MJS);
  });

  /** Every `rules` entry of the library config, as the AST helpers read it back. */
  const ruleEntries = (): Array<[string, Linter.RuleEntry | undefined]> => {
    const entries: Array<[string, Linter.RuleEntry | undefined]> = [];
    lintConfigHasOverride(tree, LIB, (override) => {
      entries.push(...Object.entries(override.rules ?? {}));
      return false;
    });
    return entries;
  };
  const severityOf = (key: string): Linter.RuleEntry | undefined =>
    ruleEntries().find(([entry]) => entry === key)?.[1];
  const namespaced = (key: string): boolean =>
    key.startsWith(`${PLUGIN_NAMESPACE}/`);

  /** A library config with one rule block for `files`. */
  const seed = (files: string[], rules: Linter.RulesRecord): void => {
    tree.write(
      LIB_CONFIG,
      `import baseConfig from '../../../eslint.config.mjs';

export default [
  ...baseConfig,
  { files: ${JSON.stringify(files)}, rules: ${JSON.stringify(rules)} },
];
`,
    );
  };

  const layers: LintLayer[] = LINT_LAYERS.filter(
    (layer) => ruleKeysFor(layer).length >= 2,
  );

  it('covers the contracts and core layers', () => {
    expect(layers.map(String)).toEqual(
      expect.arrayContaining(
        LINT_LAYERS.filter((layer) =>
          ['contracts', 'core'].includes(layer),
        ).map(String),
      ),
    );
  });

  describe.each(layers)('layer %s', (layer) => {
    const keys = ruleKeysFor(layer);

    it("adds every key of the layer as 'error'", () => {
      expect(addLayerRuleKeys(tree, LIB, layer)).toEqual({
        status: 'written',
        added: keys,
        skipped: [],
      });
      for (const key of keys) {
        expect(severityOf(key)).toBe('error');
      }
    });

    it('writes no key of another layer', () => {
      addLayerRuleKeys(tree, LIB, layer);

      const written = ruleEntries()
        .map(([key]) => key)
        .filter(namespaced);
      expect([...written].sort()).toEqual([...keys]);
    });

    it("keeps an existing 'off' or 'warn' key and skips it", () => {
      const [off, warn] = keys;
      seed(['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx'], {
        [off]: 'off',
        [warn]: 'warn',
      });

      const result = addLayerRuleKeys(tree, LIB, layer);

      expect(result).toEqual({
        status: 'written',
        added: keys.filter((key) => key !== off && key !== warn),
        skipped: [off, warn],
      });
      expect(severityOf(off)).toBe('off');
      expect(severityOf(warn)).toBe('warn');
      expect(ruleEntries().filter(([key]) => key === off)).toHaveLength(1);
      expect(ruleEntries().filter(([key]) => key === warn)).toHaveLength(1);
    });

    it("keeps an 'off' key of another block and skips it", () => {
      const [off] = keys;
      seed(['src/legacy/**/*.ts'], { [off]: 'off' });

      const result = addLayerRuleKeys(tree, LIB, layer);

      expect(result).toEqual(
        expect.objectContaining({ status: 'written', skipped: [off] }),
      );
      expect(ruleEntries().filter(([key]) => key === off)).toEqual([
        [off, 'off'],
      ]);
    });

    it("keeps an 'off' key of a block without files and skips it", () => {
      const [off] = keys;
      tree.write(
        LIB_CONFIG,
        `import baseConfig from '../../../eslint.config.mjs';

export default [...baseConfig, { rules: { '${off}': 'off' } }];
`,
      );

      const result = addLayerRuleKeys(tree, LIB, layer);

      expect(result).toEqual({
        status: 'written',
        added: keys.filter((key) => key !== off),
        skipped: [off],
      });
      expect(severityOf(off)).toBeUndefined();
      const source = tree.read(LIB_CONFIG, 'utf-8') ?? '';
      expect(source.split(off)).toHaveLength(2);
    });

    it('leaves the file byte-identical on a second run', () => {
      addLayerRuleKeys(tree, LIB, layer);
      const before = tree.read(LIB_CONFIG, 'utf-8');

      expect(addLayerRuleKeys(tree, LIB, layer)).toEqual({
        status: 'unchanged',
        added: [],
        skipped: keys,
      });
      expect(tree.read(LIB_CONFIG, 'utf-8')).toBe(before);
    });
  });

  describe('legacy .eslintrc.json', () => {
    const LEGACY = `${LIB}/.eslintrc.json`;
    const [layer] = layers;
    const keys = ruleKeysFor(layer);

    interface LegacyConfig {
      rules?: Linter.RulesRecord;
      overrides?: Array<{ files: string[]; rules?: Linter.RulesRecord }>;
    }

    beforeEach(() => {
      process.env.ESLINT_USE_FLAT_CONFIG = 'false';
      tree = createTreeWithEmptyWorkspace();
      tree.write('.eslintrc.json', JSON.stringify({ root: true }));
    });

    it("adds the layer's keys as 'error' in an override", () => {
      tree.write(
        LEGACY,
        JSON.stringify({ extends: ['../../../.eslintrc.json'], overrides: [] }),
      );

      expect(addLayerRuleKeys(tree, LIB, layer)).toEqual({
        status: 'written',
        added: keys,
        skipped: [],
      });

      const { overrides } = readJson<LegacyConfig>(tree, LEGACY);
      expect(overrides).toEqual([
        {
          files: ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx'],
          rules: Object.fromEntries(keys.map((key) => [key, 'error'])),
        },
      ]);
      expect(addLayerRuleKeys(tree, LIB, layer).status).toBe('unchanged');
    });

    it("keeps an 'off' key of the top-level rules and skips it", () => {
      const [off] = keys;
      tree.write(
        LEGACY,
        JSON.stringify({
          extends: ['../../../.eslintrc.json'],
          rules: { [off]: 'off' },
          overrides: [],
        }),
      );

      expect(addLayerRuleKeys(tree, LIB, layer)).toEqual({
        status: 'written',
        added: keys.filter((key) => key !== off),
        skipped: [off],
      });

      const config = readJson<LegacyConfig>(tree, LEGACY);
      expect(config.rules).toEqual({ [off]: 'off' });
      expect(
        (config.overrides ?? []).some(
          (override) => override.rules?.[off] !== undefined,
        ),
      ).toBe(false);
    });
  });

  it('writes nothing and returns a warning when the project has no config', () => {
    tree = createTreeWithEmptyWorkspace();
    const [layer] = layers;
    const before = changedPaths(tree);

    const result = addLayerRuleKeys(tree, 'libs/other/core', layer);

    expect(result.status).toBe('no-config');
    expect(result).toEqual(
      expect.objectContaining({
        warning: expect.stringContaining('libs/other/core'),
      }),
    );
    expect(changedPaths(tree)).toEqual(before);
  });
});

describe('pluginNamespaceBindings', () => {
  let tree: Tree;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  it('reads the binding registerTacticalPlugin writes', () => {
    tree.write('eslint.config.mjs', ROOT_MJS);
    registerTacticalPlugin(tree);

    expect(pluginNamespaceBindings(tree)).toEqual([PLUGIN_PACKAGE]);
  });

  it.each([
    [
      'a default import in mjs',
      'eslint.config.mjs',
      `import tactical from '${PLUGIN_PACKAGE}';\nexport default [{ plugins: { '${PLUGIN_NAMESPACE}': tactical } }];\n`,
      [PLUGIN_PACKAGE],
    ],
    [
      'a require in cjs',
      'eslint.config.cjs',
      `const tactical = require('${PLUGIN_PACKAGE}');\nmodule.exports = [{ plugins: { '${PLUGIN_NAMESPACE}': tactical } }];\n`,
      [PLUGIN_PACKAGE],
    ],
    [
      'a local module',
      'eslint.config.mjs',
      `import * as local from './local-rules.mjs';\nexport default [{ plugins: { '${PLUGIN_NAMESPACE}': local } }];\n`,
      ['./local-rules.mjs'],
    ],
    [
      'an inline require',
      'eslint.config.cjs',
      `module.exports = [{ plugins: { '${PLUGIN_NAMESPACE}': require('./rules') } }];\n`,
      ['./rules'],
    ],
    [
      'a value it cannot trace',
      'eslint.config.mjs',
      `export default [{ plugins: { '${PLUGIN_NAMESPACE}': { rules: {} } } }];\n`,
      [undefined],
    ],
  ])('reads %s', (_name, file, content, expected) => {
    tree.write(file, content);

    expect(pluginNamespaceBindings(tree)).toEqual(expected);
    expect(tree.listChanges().map((change) => change.path)).toContain(file);
  });

  it('reads nothing from a legacy .eslintrc.json', () => {
    tree.write(
      '.eslintrc.json',
      JSON.stringify({ plugins: ['@tactical-ddd'] }),
    );

    expect(pluginNamespaceBindings(tree)).toEqual([]);
  });
});

describe('presentRuleKeys and offRuleKeys', () => {
  let tree: Tree;
  const off = `${PLUGIN_NAMESPACE}/a`;
  const offTuple = `${PLUGIN_NAMESPACE}/b`;
  const offZero = `${PLUGIN_NAMESPACE}/c`;
  const on = `${PLUGIN_NAMESPACE}/d`;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  it('reads every block of a flat config, with or without files', () => {
    tree.write(
      'eslint.config.mjs',
      `export default [
  { rules: { '${off}': 'off' } },
  { files: ['**/*.ts'], rules: { '${offTuple}': ['off', {}], '${offZero}': 0, '${on}': ['error'] } },
];
`,
    );

    expect([...presentRuleKeys(tree, '')].sort()).toEqual(
      [off, offTuple, offZero, on].sort(),
    );
    expect([...offRuleKeys(tree, '')].sort()).toEqual(
      [off, offTuple, offZero].sort(),
    );
  });

  it('reads the top-level rules and the overrides of a legacy config', () => {
    process.env.ESLINT_USE_FLAT_CONFIG = 'false';
    tree.write(
      '.eslintrc.json',
      JSON.stringify({
        rules: { [off]: 'off' },
        overrides: [{ files: ['*.ts'], rules: { [offTuple]: [0], [on]: 2 } }],
      }),
    );

    expect([...offRuleKeys(tree, '')].sort()).toEqual([off, offTuple].sort());
    expect(presentRuleKeys(tree, '').has(on)).toBe(true);
  });
});
