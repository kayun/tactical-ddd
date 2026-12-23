import {
  addProjectConfiguration,
  readNxJson,
  readProjectConfiguration,
  type Tree,
  updateJson,
  updateNxJson,
  updateProjectConfiguration,
} from '@nx/devkit';

import { changesDuring, scaffoldedTree } from '../check.testing';
import { buildCheckContext } from '../context';
import type { Finding } from '../finding';
import { CONTEXT_MAP_PATH } from '../../../utils/context-map';
import { tagsAndPaths } from './tags-and-paths';

// See init.spec.ts: prettier's ESM shim does not load under jest's VM, and the
// delegated `@nx/js` generators load it eagerly.
jest.mock('prettier', () => ({
  __esModule: true,
  resolveConfig: async () => ({}),
  getFileInfo: async () => ({ ignored: false, inferredParser: 'typescript' }),
  format: async (content: string) => content,
}));

jest.setTimeout(60_000);

const CORE = '@proj/orders-core';
const PORTS = '@proj/orders-ports';
const INFRASTRUCTURE = '@proj/orders-infrastructure-node';
const APP = 'shop';
const MISC = 'misc-util';
const MISC_ALIAS = '@proj/misc-util';

describe('tags-and-paths findings', () => {
  let tree: Tree;
  let findings: Finding[];

  const run = (): Finding[] => tagsAndPaths(tree, buildCheckContext(tree));

  const setTags = (
    project: string,
    edit: (tags: string[]) => string[],
  ): void => {
    const configuration = readProjectConfiguration(tree, project);
    updateProjectConfiguration(tree, project, {
      ...configuration,
      tags: edit([...(configuration.tags ?? [])]),
    });
  };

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

  it('reports library-path for a library under a non-context directory', () => {
    addProjectConfiguration(tree, 'web-core', {
      root: 'libs/web/core',
      projectType: 'library',
      tags: ['scope:domain', 'type:core'],
    });

    findings = run();

    expect(ids()).toEqual(['library-path']);
    expect(findings).toEqual([
      expect.objectContaining({ project: 'web-core', record: 'TD-0019' }),
    ]);
    expect(findings[0].fix).toBeUndefined();
  });

  it('reports scope-and-type-tags for a library without scope:* and type:*', () => {
    setTags(PORTS, () => ['domain:orders']);

    findings = run();

    expect(ids()).toEqual(['scope-and-type-tags']);
    expect(findings).toEqual([
      expect.objectContaining({ project: PORTS, record: 'TD-0006' }),
    ]);
  });

  it('reports tsconfig-referenced for a library the root tsconfig does not know', () => {
    updateJson(tree, 'tsconfig.base.json', (json) => {
      delete json.compilerOptions.paths[CORE];
      return json;
    });

    findings = run();

    expect(ids()).toEqual(['tsconfig-referenced']);
    expect(findings).toEqual([
      expect.objectContaining({
        project: CORE,
        record: 'TD-0007',
        file: 'libs/orders/core/tsconfig.json',
      }),
    ]);
    expect(findings[0].fix).toBeUndefined();
  });

  it('reports domain-tag-matches-folder for a domain tag that differs from the folder', () => {
    setTags(PORTS, (tags) =>
      tags.map((tag) => (tag === 'domain:orders' ? 'domain:billing' : tag)),
    );
    tree.write(
      CONTEXT_MAP_PATH,
      `${tree.read(CONTEXT_MAP_PATH, 'utf-8') ?? ''}| billing | Invoices | billing-ports | shop |\n`,
    );

    findings = run();

    expect(ids()).toEqual(['domain-tag-matches-folder']);
    expect(findings).toEqual([
      expect.objectContaining({ project: PORTS, record: 'TD-0019' }),
    ]);
  });

  it('reports platform-tag-matches-suffix for a suffixed library without a platform tag', () => {
    setTags(INFRASTRUCTURE, (tags) =>
      tags.filter((tag) => tag !== 'platform:node'),
    );

    findings = run();

    expect(ids()).toEqual(['platform-tag-matches-suffix']);
    expect(findings).toEqual([
      expect.objectContaining({ project: INFRASTRUCTURE, record: 'TD-0021' }),
    ]);
  });

  it('reports no-platform-tag-on-core-layers for a platform tag on core', () => {
    setTags(CORE, (tags) => [...tags, 'platform:node']);

    findings = run();

    expect(ids()).toEqual(['no-platform-tag-on-core-layers']);
    expect(findings).toEqual([
      expect.objectContaining({ project: CORE, record: 'TD-0020' }),
    ]);
  });

  it('reports type-tag-without-suffix for a platform-suffixed type tag', () => {
    setTags(INFRASTRUCTURE, (tags) =>
      tags.map((tag) =>
        tag === 'type:infrastructure' ? 'type:infrastructure-node' : tag,
      ),
    );

    findings = run();

    expect(ids()).toEqual(['type-tag-without-suffix']);
    expect(findings).toEqual([
      expect.objectContaining({ project: INFRASTRUCTURE, record: 'TD-0020' }),
    ]);
  });

  it('reports one-platform-tag for two platform tags', () => {
    setTags(INFRASTRUCTURE, (tags) => [...tags, 'platform:web']);

    findings = run();

    expect(ids()).toEqual(['one-platform-tag']);
    expect(findings).toEqual([
      expect.objectContaining({ project: INFRASTRUCTURE, record: 'TD-0021' }),
    ]);
  });

  it('reports one-library-per-layer-and-platform for each of two libraries with one type and platform', () => {
    addProjectConfiguration(tree, 'orders-adapters-node', {
      root: 'libs/orders/adapters-node',
      projectType: 'library',
      tags: [
        'scope:domain',
        'domain:orders',
        'type:infrastructure',
        'platform:node',
      ],
    });

    findings = run();

    expect(ids()).toEqual(['one-library-per-layer-and-platform']);
    expect(findings.map((finding) => finding.project).sort()).toEqual([
      INFRASTRUCTURE,
      'orders-adapters-node',
    ]);
    expect(findings.every((finding) => finding.record === 'TD-0020')).toBe(
      true,
    );
  });

  it('reports shared-scope-placement for a scope:shared library outside libs/shared', () => {
    setTags(CORE, (tags) =>
      tags.map((tag) => (tag === 'scope:domain' ? 'scope:shared' : tag)),
    );

    findings = run();

    expect(ids()).toEqual(['shared-scope-placement']);
    expect(findings).toEqual([
      expect.objectContaining({ project: CORE, record: 'TD-0019' }),
    ]);
  });

  it('reports context-map-rows for a domain tag without a row in the map', () => {
    const map = tree.read(CONTEXT_MAP_PATH, 'utf-8') ?? '';
    tree.write(
      CONTEXT_MAP_PATH,
      map
        .split('\n')
        .filter((line) => !line.startsWith('| orders '))
        .join('\n'),
    );

    findings = run();

    expect(ids()).toEqual(['context-map-rows']);
    expect(findings).toEqual([
      expect.objectContaining({
        project: '@proj/orders-contracts',
        record: 'TD-0019',
        file: CONTEXT_MAP_PATH,
      }),
    ]);
    expect(findings[0].fix).toBeUndefined();
  });

  it('reports app-has-platform-tag for an app with a composition root and no platform tag', () => {
    setTags(APP, (tags) => tags.filter((tag) => !tag.startsWith('platform:')));

    findings = run();

    expect(ids()).toEqual(['app-has-platform-tag']);
    expect(findings).toEqual([
      expect.objectContaining({ project: APP, record: 'TD-0021' }),
    ]);
    expect(findings[0].fix).toBeUndefined();
  });
  describe('library-path branches', () => {
    it('reports a library whose root is not three segments deep', () => {
      addProjectConfiguration(tree, 'misc', {
        root: 'libs/misc',
        projectType: 'library',
        tags: ['scope:domain', 'type:utils'],
      });

      findings = run();

      expect(ids()).toEqual(['library-path']);
      expect(findings).toEqual([
        expect.objectContaining({ project: 'misc', record: 'TD-0019' }),
      ]);
      expect(findings[0].fix).toBeUndefined();
    });

    it('reports a platform suffix on core under TD-0020 and asks for no platform tag', () => {
      addProjectConfiguration(tree, 'billing-core-node', {
        root: 'libs/billing/core-node',
        projectType: 'library',
        tags: ['scope:domain', 'type:core'],
      });

      findings = run();

      expect(ids()).toEqual(['library-path']);
      expect(findings).toEqual([
        expect.objectContaining({
          project: 'billing-core-node',
          record: 'TD-0020',
        }),
      ]);
      expect(findings[0].message).toContain('move it to libs/billing/core');
    });

    it('reports a platform suffix on contracts under TD-0020', () => {
      addProjectConfiguration(tree, 'billing-contracts-web', {
        root: 'libs/billing/contracts-web',
        projectType: 'library',
        tags: ['scope:domain', 'type:contracts'],
      });

      findings = run();

      expect(ids()).toEqual(['library-path']);
      expect(findings).toEqual([
        expect.objectContaining({
          project: 'billing-contracts-web',
          record: 'TD-0020',
        }),
      ]);
    });

    it('reports a platform suffix on ports under TD-0024', () => {
      addProjectConfiguration(tree, 'billing-ports-web', {
        root: 'libs/billing/ports-web',
        projectType: 'library',
        tags: ['scope:domain', 'type:ports'],
      });

      findings = run();

      expect(ids()).toEqual(['library-path']);
      expect(findings).toEqual([
        expect.objectContaining({
          project: 'billing-ports-web',
          record: 'TD-0024',
        }),
      ]);
    });

    it('reports an unsuffixed context infrastructure under TD-0020', () => {
      addProjectConfiguration(tree, 'billing-infrastructure', {
        root: 'libs/billing/infrastructure',
        projectType: 'library',
        tags: ['scope:domain', 'type:infrastructure'],
      });

      findings = run();

      expect(ids()).toEqual(['library-path']);
      expect(findings).toEqual([
        expect.objectContaining({
          project: 'billing-infrastructure',
          record: 'TD-0020',
        }),
      ]);
    });
  });

  it('reports scope-and-type-tags under TD-0007 for a library without tags', () => {
    setTags(PORTS, () => []);

    findings = run();

    expect(ids()).toEqual(['scope-and-type-tags']);
    expect(findings).toEqual([
      expect.objectContaining({ project: PORTS, record: 'TD-0007' }),
    ]);
  });

  describe('tsconfig-referenced branches', () => {
    it('names nx sync when the root tsconfig.json has a references array', () => {
      updateJson(tree, 'tsconfig.base.json', (json) => {
        delete json.compilerOptions.paths[CORE];
        return json;
      });
      tree.write('tsconfig.json', JSON.stringify({ references: [] }));

      findings = run();

      expect(ids()).toEqual(['tsconfig-referenced']);
      expect(findings).toEqual([
        expect.objectContaining({ project: CORE, fix: 'nx sync' }),
      ]);
    });

    it('reports the parse error of the root tsconfig instead of unregistered libraries', () => {
      tree.write('tsconfig.base.json', '{ "compilerOptions": ');

      findings = run();

      expect(ids()).toEqual(['tsconfig-referenced']);
      expect(findings.length).toBeGreaterThan(0);
      for (const reported of findings) {
        expect(reported).toMatchObject({
          record: 'TD-0007',
          file: 'tsconfig.base.json',
        });
        expect(reported.message).toContain('tsconfig.base.json does not parse');
        expect(reported.fix).toBeUndefined();
      }
    });
  });

  describe('platform tags', () => {
    it('reports platform-tag-matches-suffix under TD-0020 for a tag that differs from the suffix', () => {
      setTags(INFRASTRUCTURE, (tags) =>
        tags.map((tag) => (tag === 'platform:node' ? 'platform:web' : tag)),
      );

      findings = run();

      expect(ids()).toEqual(['platform-tag-matches-suffix']);
      expect(findings).toEqual([
        expect.objectContaining({ project: INFRASTRUCTURE, record: 'TD-0020' }),
      ]);
    });

    it('reports no-platform-tag-on-core-layers under TD-0024 for a platform tag on ports', () => {
      setTags(PORTS, (tags) => [...tags, 'platform:node']);

      findings = run();

      expect(ids()).toEqual(['no-platform-tag-on-core-layers']);
      expect(findings).toEqual([
        expect.objectContaining({ project: PORTS, record: 'TD-0024' }),
      ]);
    });

    it('reports no-platform-tag-on-core-layers under TD-0021 for a platform tag on shared contracts', () => {
      const shared = [...buildCheckContext(tree).projects.values()].find(
        (project) => project.scope === 'shared' && project.type === 'contracts',
      );
      if (shared === undefined) {
        throw new Error('the fixture has no shared contracts library');
      }
      setTags(shared.name, (tags) => [...tags, 'platform:web']);

      findings = run();

      expect(ids()).toEqual(['no-platform-tag-on-core-layers']);
      expect(findings).toEqual([
        expect.objectContaining({ project: shared.name, record: 'TD-0021' }),
      ]);
    });
  });

  describe('shared-scope-placement for a library one application uses', () => {
    beforeEach(() => {
      addProjectConfiguration(tree, MISC, {
        root: 'libs/misc/util',
        sourceRoot: 'libs/misc/util/src',
        projectType: 'library',
        tags: ['scope:domain', 'type:utils'],
      });
      tree.write('libs/misc/util/src/index.ts', 'export const util = 1;\n');
      updateJson(tree, 'tsconfig.base.json', (json) => {
        json.compilerOptions.paths[MISC_ALIAS] = [
          'libs/misc/util/src/index.ts',
        ];
        return json;
      });
    });

    it('reports a library without a domain tag that only one app imports', () => {
      tree.write(
        'apps/shop/src/main.ts',
        `import { util } from '${MISC_ALIAS}';\nconsole.log(util);\n`,
      );

      findings = run();

      expect(ids()).toEqual(['shared-scope-placement']);
      expect(findings).toEqual([
        expect.objectContaining({ project: MISC, record: 'TD-0019' }),
      ]);
      expect(findings[0].message).toContain(
        'only shop imports it — move it into apps/shop',
      );
    });

    it('counts a second consumer that has only an implicit dependency', () => {
      tree.write(
        'apps/shop/src/main.ts',
        `import { util } from '${MISC_ALIAS}';\n`,
      );
      addProjectConfiguration(tree, 'admin', {
        root: 'apps/admin',
        projectType: 'application',
        tags: ['type:app', 'platform:node'],
        implicitDependencies: [MISC],
      });

      findings = run();

      expect(findings).toEqual([]);
    });

    it('ignores an import that is commented out', () => {
      tree.write(
        'apps/shop/src/main.ts',
        `// import { util } from '${MISC_ALIAS}';\n/* import { util } from '${MISC_ALIAS}'; */\n`,
      );

      findings = run();

      expect(findings).toEqual([]);
    });

    it('reports an unparsable manifest instead of guessing the consumers', () => {
      tree.write(
        'apps/shop/src/main.ts',
        `import { util } from '${MISC_ALIAS}';\n`,
      );
      tree.write('libs/misc/util/package.json', '{ "name": ');

      findings = run();

      expect(ids()).toEqual(['shared-scope-placement']);
      expect(findings).toEqual([
        expect.objectContaining({
          project: MISC,
          file: 'libs/misc/util/package.json',
        }),
      ]);
      expect(findings[0].message).toContain(
        'libs/misc/util/package.json does not parse',
      );
    });
  });

  describe('context-map-rows for a row without a library', () => {
    const addBillingRow = (): void => {
      tree.write(
        CONTEXT_MAP_PATH,
        `${tree.read(CONTEXT_MAP_PATH, 'utf-8') ?? ''}| billing | Invoices | billing-core | shop |\n`,
      );
    };

    it('names the full domain command with the nx.json defaults', () => {
      addBillingRow();

      findings = run();

      expect(ids()).toEqual(['context-map-rows']);
      expect(findings).toEqual([
        expect.objectContaining({
          record: 'TD-0019',
          file: CONTEXT_MAP_PATH,
          fix: 'nx g @tactical-ddd/nx:domain --name=billing --directory=libs/billing --layers=contracts,core --prefix=@proj --linter=eslint',
        }),
      ]);
    });

    it('reads the prefix from the aliases and the linter from the root config without nx.json defaults', () => {
      const nxJson = readNxJson(tree);
      if (nxJson === null) {
        throw new Error('the fixture has no nx.json');
      }
      updateNxJson(tree, { ...nxJson, generators: {} });
      tree.write('eslint.config.mjs', 'export default [];\n');
      addBillingRow();

      findings = run();

      expect(findings).toEqual([
        expect.objectContaining({
          fix: 'nx g @tactical-ddd/nx:domain --name=billing --directory=libs/billing --layers=contracts,core --prefix=@proj --linter=eslint',
        }),
      ]);
    });
  });
});
