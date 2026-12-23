import { type Tree, updateJson } from '@nx/devkit';

import { changesDuring, scaffoldedTree } from '../check.testing';
import { buildCheckContext } from '../context';
import type { Finding } from '../finding';
import { PLUGIN_PACKAGE } from '../../../utils/lint-rules';
import { manifests } from './manifests';

// See init.spec.ts: prettier's ESM shim does not load under jest's VM, and the
// delegated `@nx/js` generators load it eagerly.
jest.mock('prettier', () => ({
  __esModule: true,
  resolveConfig: async () => ({}),
  getFileInfo: async () => ({ ignored: false, inferredParser: 'typescript' }),
  format: async (content: string) => content,
}));

jest.setTimeout(60_000);

const ROOT = '@proj/source';
const CORE = '@proj/orders-core';
const CORE_MANIFEST = 'libs/orders/core/package.json';
const SHARED_INFRASTRUCTURE = '@proj/shared-infrastructure';
const SHARED_INFRASTRUCTURE_MANIFEST =
  'libs/shared/infrastructure/package.json';
const ORDERS_INFRASTRUCTURE_MANIFEST =
  'libs/orders/infrastructure-node/package.json';

interface Manifest {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  exports?: Record<string, unknown>;
}

describe('manifests findings', () => {
  let tree: Tree;
  let findings: Finding[];

  const run = (): Finding[] => manifests(tree, buildCheckContext(tree));

  const ids = (): string[] =>
    [...new Set(findings.map((finding) => finding.id))].sort();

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

  it('reports eslint-plugin-dev-dependency for the plugin in root dependencies', () => {
    updateJson<Manifest>(tree, 'package.json', (json) => {
      const range = json.devDependencies?.[PLUGIN_PACKAGE] ?? '^0.5.0';
      delete json.devDependencies?.[PLUGIN_PACKAGE];
      json.dependencies = { ...json.dependencies, [PLUGIN_PACKAGE]: range };
      return json;
    });

    findings = run();

    expect(ids()).toEqual(['eslint-plugin-dev-dependency']);
    expect(findings).toEqual([
      expect.objectContaining({
        project: ROOT,
        record: 'TD-0028',
        file: 'package.json',
      }),
    ]);
    expect(findings[0].fix).toBeUndefined();
  });

  it('reports inversify-range for a range below ^8 in a generated package.json', () => {
    updateJson<Manifest>(tree, CORE_MANIFEST, (json) => {
      json.dependencies = { ...json.dependencies, inversify: '^7.5.0' };
      return json;
    });

    findings = run();

    expect(ids()).toEqual(['inversify-range']);
    expect(findings).toEqual([
      expect.objectContaining({
        project: CORE,
        record: 'TD-0017',
        file: CORE_MANIFEST,
      }),
    ]);
    expect(findings[0].message).toContain('inversify@^7.5.0');
    expect(findings[0].fix).toBeUndefined();
  });

  it('reports no-inversify-react for inversify-react in a package.json', () => {
    updateJson<Manifest>(tree, 'package.json', (json) => {
      json.dependencies = { ...json.dependencies, 'inversify-react': '^1.2.0' };
      return json;
    });

    findings = run();

    expect(ids()).toEqual(['no-inversify-react']);
    expect(findings).toEqual([
      expect.objectContaining({
        project: ROOT,
        record: 'TD-0017',
        file: 'package.json',
      }),
    ]);
    expect(findings[0].fix).toBeUndefined();
  });

  describe('no-platform-entry-point', () => {
    const withExports = (file: string): void => {
      updateJson<Manifest>(tree, file, (json) => {
        json.exports = {
          '.': { types: './src/index.d.ts', node: './src/index.js' },
          './node': './src/node/index.js',
        };
        return json;
      });
    };

    it('reports a ./node entry in the shared infrastructure exports', () => {
      withExports(SHARED_INFRASTRUCTURE_MANIFEST);

      findings = run();

      expect(ids()).toEqual(['no-platform-entry-point']);
      expect(findings).toEqual([
        expect.objectContaining({
          project: SHARED_INFRASTRUCTURE,
          record: 'TD-0020',
          file: SHARED_INFRASTRUCTURE_MANIFEST,
        }),
      ]);
      expect(findings[0].message).toContain('./node');
      expect(findings[0].fix).toBeUndefined();
    });

    it("reads neither a condition key nor a context's infrastructure", () => {
      withExports(ORDERS_INFRASTRUCTURE_MANIFEST);

      findings = run();

      expect(findings).toEqual([]);
    });
  });
});
