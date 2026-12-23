import { type Tree, updateJson } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';

import { changesDuring, scaffoldedTree } from '../check.testing';
import { buildCheckContext } from '../context';
import type { Finding } from '../finding';
import {
  MODULE_BOUNDARIES_RULE,
  type DepConstraint,
} from '../../../utils/eslint-module-boundaries';
import {
  LAYERS_BY_RULE_KEY,
  PLUGIN_NAMESPACE,
  ruleKeysFor,
} from '../../../utils/lint-rules';
import { eslintConfig } from './eslint-config';

// See init.spec.ts: prettier's ESM shim does not load under jest's VM, and the
// delegated `@nx/js` generators load it eagerly.
jest.mock('prettier', () => ({
  __esModule: true,
  resolveConfig: async () => ({}),
  getFileInfo: async () => ({ ignored: false, inferredParser: 'typescript' }),
  format: async (content: string) => content,
}));

jest.setTimeout(60_000);

const ROOT_CONFIG = '.eslintrc.json';
const CORE = '@proj/orders-core';
const CORE_CONFIG = 'libs/orders/core/.eslintrc.json';
const PORTS = '@proj/orders-ports';
const PORTS_CONFIG = 'libs/orders/ports/.eslintrc.json';
const UTILS = '@proj/shared-utils';
const UTILS_CONFIG = 'libs/shared/utils/.eslintrc.json';

interface Override {
  files?: string[];
  rules?: Record<string, unknown>;
}

interface LegacyConfig {
  overrides: Override[];
}

describe('eslint-config findings', () => {
  let tree: Tree;
  let findings: Finding[];

  const run = (): Finding[] => eslintConfig(tree, buildCheckContext(tree));

  const ids = (): string[] =>
    [...new Set(findings.map((finding) => finding.id))].sort();

  /** Edits the root boundary rule's rows in place. */
  const editRows = (edit: (rows: DepConstraint[]) => DepConstraint[]): void => {
    updateJson<LegacyConfig>(tree, ROOT_CONFIG, (json) => {
      for (const override of json.overrides) {
        const rule = override.rules?.[MODULE_BOUNDARIES_RULE];
        if (Array.isArray(rule)) {
          const options: { depConstraints: DepConstraint[] } = rule[1];
          options.depConstraints = edit(options.depConstraints);
        }
      }
      return json;
    });
  };

  /** Edits the row of `sourceTag`. */
  const editRow =
    (sourceTag: string, edit: (row: DepConstraint) => DepConstraint) =>
    (rows: DepConstraint[]): DepConstraint[] =>
      rows.map((row) => (row.sourceTag === sourceTag ? edit(row) : row));

  /** The rules of the block that holds the project's `@tactical-ddd/*` keys. */
  const editKeys = (
    file: string,
    edit: (rules: Record<string, unknown>) => void,
  ): void => {
    updateJson<LegacyConfig>(tree, file, (json) => {
      const block = json.overrides.find((override) =>
        Object.keys(override.rules ?? {}).some((key) =>
          key.startsWith(`${PLUGIN_NAMESPACE}/`),
        ),
      );
      if (block?.rules === undefined) {
        throw new Error(`${file} has no ${PLUGIN_NAMESPACE} block`);
      }
      edit(block.rules);
      return json;
    });
  };

  const addOverride = (file: string, override: Override): void => {
    updateJson<LegacyConfig>(tree, file, (json) => {
      json.overrides.push(override);
      return json;
    });
  };

  beforeEach(async () => {
    tree = await scaffoldedTree();
  });

  afterEach(async () => {
    expect(
      await changesDuring(tree, async () => {
        findings = run();
      }),
    ).toEqual([]);
  });

  it('reports nothing on the scaffolded baseline', () => {
    findings = run();

    expect(findings).toEqual([]);
  });

  describe('boundary-table-rows', () => {
    it.each<
      [
        string,
        (rows: DepConstraint[]) => DepConstraint[],
        string,
        Finding['record'],
      ]
    >([
      [
        '(a) a context row allowing another context',
        editRow('domain:orders', (row) => ({
          ...row,
          onlyDependOnLibsWithTags: [
            ...(row.onlyDependOnLibsWithTags ?? []),
            'domain:billing',
          ],
        })),
        'domain:orders',
        'TD-0006',
      ],
      [
        '(b) a ui row allowing ports',
        editRow('type:ui', (row) => ({
          ...row,
          onlyDependOnLibsWithTags: [
            ...(row.onlyDependOnLibsWithTags ?? []),
            'type:ports',
          ],
        })),
        'type:ui',
        'TD-0024',
      ],
      [
        '(c) a features row allowing infrastructure',
        editRow('type:features', (row) => ({
          ...row,
          onlyDependOnLibsWithTags: [
            ...(row.onlyDependOnLibsWithTags ?? []),
            'type:infrastructure',
          ],
        })),
        'type:features',
        'TD-0018',
      ],
      [
        '(d) a utils row allowing core',
        editRow('type:utils', (row) => ({
          ...row,
          onlyDependOnLibsWithTags: [
            ...(row.onlyDependOnLibsWithTags ?? []),
            'type:core',
          ],
        })),
        'type:utils',
        'TD-0018',
      ],
      [
        '(e) built-ins in bannedExternalImports',
        editRow('platform:web', (row) => ({
          ...row,
          bannedExternalImports: ['node:*', 'lodash'],
        })),
        'platform:web',
        'TD-0021',
      ],
      [
        '(f) a platform row with onlyDependOnLibsWithTags',
        editRow('platform:node', (row) => ({
          ...row,
          onlyDependOnLibsWithTags: ['*'],
        })),
        'platform:node',
        'TD-0021',
      ],
    ])('reports %s', (_name, edit, project, record) => {
      editRows(edit);

      findings = run();

      expect(ids()).toEqual(['boundary-table-rows']);
      expect(findings).toEqual([
        expect.objectContaining({ project, record, file: ROOT_CONFIG }),
      ]);
      expect(findings[0].message.startsWith(`${record}: `)).toBe(true);
      expect(findings[0].fix).toBeUndefined();
    });

    it('reports one finding per record when a row widens the table under two records', () => {
      editRows(
        editRow('type:features', (row) => ({
          ...row,
          onlyDependOnLibsWithTags: [
            ...(row.onlyDependOnLibsWithTags ?? []),
            'type:infrastructure',
          ],
          bannedExternalImports: ['fs'],
        })),
      );

      findings = run();

      expect(findings.map(({ record }) => record).sort()).toEqual([
        'TD-0018',
        'TD-0021',
      ]);
      for (const finding of findings) {
        expect(finding).toEqual(
          expect.objectContaining({
            id: 'boundary-table-rows',
            project: 'type:features',
          }),
        );
        expect(finding.message.startsWith(`${finding.record}: `)).toBe(true);
      }
      const byRecord = new Map(
        findings.map((finding) => [finding.record, finding.message]),
      );
      expect(byRecord.get('TD-0018')).toContain('type:infrastructure');
      expect(byRecord.get('TD-0018')).not.toContain('fs');
      expect(byRecord.get('TD-0021')).toContain('fs');
      expect(byRecord.get('TD-0021')).not.toContain('type:infrastructure');
    });

    it('reports nothing for a removed row: no Signals bullet names it (TD-0029)', () => {
      editRows((rows) => rows.filter((row) => row.sourceTag !== 'type:utils'));

      findings = run();

      expect(findings).toEqual([]);
    });

    it('reports nothing for an extra row or an extra tag outside the table', () => {
      editRows((rows) => [
        ...editRow('type:ui', (row) => ({
          ...row,
          onlyDependOnLibsWithTags: [
            ...(row.onlyDependOnLibsWithTags ?? []),
            'type:assets',
          ],
          bannedExternalImports: ['lodash'],
        }))(rows),
        { sourceTag: 'type:assets', onlyDependOnLibsWithTags: ['type:utils'] },
      ]);

      findings = run();

      expect(findings).toEqual([]);
    });
  });

  it('reports node-imports-blocked for a ports library without the node:* block', () => {
    updateJson<LegacyConfig>(tree, PORTS_CONFIG, (json) => {
      json.overrides = json.overrides.filter(
        (override) => !JSON.stringify(override.rules ?? {}).includes('node:*'),
      );
      return json;
    });

    findings = run();

    expect(ids()).toEqual(['node-imports-blocked']);
    expect(findings).toEqual([
      expect.objectContaining({
        project: PORTS,
        record: 'TD-0021',
        file: PORTS_CONFIG,
      }),
    ]);
    expect(findings[0].fix).toBeUndefined();
  });

  it('reports no-library-pattern-in-restricted-imports for a group naming a library', () => {
    addOverride(UTILS_CONFIG, {
      files: ['*.ts'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              { group: ['../**/internal'], message: 'Relative is fine.' },
              {
                group: ['@proj/shared-infrastructure', '@proj/*-node'],
                message: 'No infrastructure.',
              },
            ],
          },
        ],
      },
    });

    findings = run();

    expect(ids()).toEqual(['no-library-pattern-in-restricted-imports']);
    expect(findings).toEqual([
      expect.objectContaining({
        project: UTILS,
        record: 'TD-0021',
        file: UTILS_CONFIG,
      }),
    ]);
    expect(findings[0].message).toContain('@proj/shared-infrastructure');
    expect(findings[0].message).toContain('@proj/*-node');
    expect(findings[0].message).not.toContain('../**/internal');
    expect(findings[0].fix).toBeUndefined();
  });

  it('reports nothing for a restricted npm package that ends in -native or -web', () => {
    addOverride(UTILS_CONFIG, {
      files: ['*.ts'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              {
                group: ['react-native', 'react-native-web', '@react-native/*'],
                message: 'No React Native on the web.',
              },
            ],
          },
        ],
      },
    });

    findings = run();

    expect(findings).toEqual([]);
  });

  describe('layer-rule-keys', () => {
    it('reports a key of the layer removed from a library block', () => {
      const [removed] = ruleKeysFor('core');
      editKeys(CORE_CONFIG, (rules) => {
        delete rules[removed];
      });

      findings = run();

      expect(ids()).toEqual(['layer-rule-keys']);
      expect(findings).toEqual([
        expect.objectContaining({
          project: CORE,
          record: 'TD-0028',
          file: CORE_CONFIG,
        }),
      ]);
      expect(findings[0].message).toContain(removed);
      expect(findings[0].fix).toBeUndefined();
    });

    it("reports a key of another layer in a library's block", () => {
      const foreign = [...LAYERS_BY_RULE_KEY].find(
        ([, layers]) => !layers.includes('core'),
      )?.[0];
      if (foreign === undefined) {
        throw new Error('every rule key is enabled in core');
      }
      editKeys(CORE_CONFIG, (rules) => {
        rules[foreign] = 'error';
      });

      findings = run();

      expect(ids()).toEqual(['layer-rule-keys']);
      expect(findings).toEqual([
        expect.objectContaining({ project: CORE, record: 'TD-0028' }),
      ]);
      expect(findings[0].message).toContain(foreign);
    });
  });

  describe('opt-out-recorded', () => {
    const [key] = ruleKeysFor('core');

    it("reports a key set to 'off' with no line under docs/adr/", () => {
      editKeys(CORE_CONFIG, (rules) => {
        rules[key] = ['off'];
      });

      findings = run();

      expect(ids()).toEqual(['opt-out-recorded']);
      expect(findings).toEqual([
        expect.objectContaining({
          project: CORE,
          record: 'TD-0028',
          file: CORE_CONFIG,
        }),
      ]);
      expect(findings[0].message).toContain(key);
      expect(findings[0].fix).toBeUndefined();
    });

    it("reports nothing once the workspace's own record names the rule", () => {
      editKeys(CORE_CONFIG, (rules) => {
        rules[key] = 'off';
      });
      tree.write(
        'docs/adr/0001-opt-outs.md',
        `# Opt-outs\n\n- \`${key.slice(PLUGIN_NAMESPACE.length + 1)}\` is off in orders-core while the legacy module is ported.\n`,
      );

      findings = run();

      expect(findings).toEqual([]);
    });
  });

  describe('plugin-namespace', () => {
    it('reports a workspace rule under the plugin namespace', () => {
      addOverride(UTILS_CONFIG, {
        files: ['*.ts'],
        rules: { [`${PLUGIN_NAMESPACE}/our-own-rule`]: 'error' },
      });

      findings = run();

      expect(ids()).toEqual(['plugin-namespace']);
      expect(findings).toEqual([
        expect.objectContaining({
          project: UTILS,
          record: 'TD-0028',
          file: UTILS_CONFIG,
        }),
      ]);
      expect(findings[0].message).toContain(`${PLUGIN_NAMESPACE}/our-own-rule`);
      expect(findings[0].fix).toBeUndefined();
    });

    it('reports the namespace bound to another module in a flat config', () => {
      tree = createTreeWithEmptyWorkspace();
      tree.write(
        'eslint.config.mjs',
        `import local from './tools/eslint-rules/index.mjs';\n\nexport default [{ plugins: { '${PLUGIN_NAMESPACE}': local } }];\n`,
      );

      findings = run();

      expect(ids()).toEqual(['plugin-namespace']);
      expect(findings).toEqual([
        expect.objectContaining({
          project: '.',
          record: 'TD-0028',
          file: 'eslint.config.mjs',
        }),
      ]);
      expect(findings[0].message).toContain('./tools/eslint-rules/index.mjs');
    });
  });
});
