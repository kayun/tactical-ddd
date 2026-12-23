import {
  addProjectConfiguration,
  readProjectConfiguration,
  type Tree,
  updateProjectConfiguration,
} from '@nx/devkit';

import { addBinding } from '../../../utils/module-bindings';
import {
  applyPassWithNoTests,
  testConfigFile,
} from '../../../utils/pass-with-no-tests';
import { changesDuring, scaffoldedTree } from '../check.testing';
import { buildCheckContext } from '../context';
import type { Finding } from '../finding';
import { moduleSpecs } from './module-specs';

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
const CORE_ROOT = 'libs/orders/core';
const CORE_MODULE = `${CORE_ROOT}/src/lib/orders-core.module.ts`;
const CORE_SPEC = `${CORE_ROOT}/src/lib/orders-core.module.spec.ts`;

const bindSelf = (name: string) => ({
  imports: [{ name, from: `./application/${name}` }],
  call: `bind(${name}).toSelf().inSingletonScope();`,
  token: name,
});

describe('module-specs findings', () => {
  let tree: Tree;
  let findings: Finding[];

  const run = (): Finding[] => moduleSpecs(tree, buildCheckContext(tree));

  const ids = (): string[] =>
    [...new Set(findings.map((finding) => finding.id))].sort();

  const read = (path: string): string => tree.read(path, 'utf-8') ?? '';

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

  it('reports module-spec-present on the module when its spec is deleted', () => {
    tree.delete(CORE_SPEC);

    findings = run();

    expect(ids()).toEqual(['module-spec-present']);
    expect(findings).toEqual([
      expect.objectContaining({
        project: CORE,
        record: 'TD-0017',
        file: CORE_MODULE,
        message: expect.stringMatching(
          /^TD-0017: orders-core\.module\.ts .+ — /,
        ),
      }),
    ]);
    expect(findings[0].fix).toBeUndefined();
  });

  it('reports module-spec-present on the spec when it loads nothing', () => {
    tree.write(
      CORE_SPEC,
      read(CORE_SPEC).replace(/^\s*container\.load\([^)]*\);$/m, ''),
    );

    findings = run();

    expect(ids()).toEqual(['module-spec-present']);
    expect(findings).toEqual([
      expect.objectContaining({ project: CORE, file: CORE_SPEC }),
    ]);
    expect(findings[0].message).toContain('loads no module');
  });

  it('reports module-spec-present on the spec when it asserts nothing', () => {
    tree.write(CORE_SPEC, read(CORE_SPEC).replace(/^\s*expect\(.*$/gm, ''));

    findings = run();

    expect(ids()).toEqual(['module-spec-present']);
    expect(findings).toEqual([
      expect.objectContaining({ project: CORE, file: CORE_SPEC }),
    ]);
    expect(findings[0].message).toContain('asserts nothing');
  });

  it('reports module-spec-resolves-bindings for a binding the spec never resolves', () => {
    expect(addBinding(tree, CORE_MODULE, bindSelf('PlaceOrderUseCase'))).toBe(
      'added',
    );

    findings = run();

    expect(ids()).toEqual(['module-spec-resolves-bindings']);
    expect(findings).toEqual([
      expect.objectContaining({
        project: CORE,
        record: 'TD-0017',
        file: CORE_SPEC,
        message: expect.stringContaining(
          'PlaceOrderUseCase bound in orders-core.module.ts',
        ),
      }),
    ]);
  });

  it('reports module-spec-resolves-bindings once per unresolved token', () => {
    addBinding(tree, CORE_MODULE, bindSelf('PlaceOrderUseCase'));
    addBinding(tree, CORE_MODULE, bindSelf('CancelOrderUseCase'));

    findings = run();

    expect(ids()).toEqual(['module-spec-resolves-bindings']);
    expect(findings.map((finding) => finding.message)).toEqual([
      expect.stringContaining('container.get(PlaceOrderUseCase)'),
      expect.stringContaining('container.get(CancelOrderUseCase)'),
    ]);
  });

  it('reports module-library-without-pass-with-no-tests for the core config', () => {
    applyPassWithNoTests(tree, CORE_ROOT);

    findings = run();

    expect(ids()).toEqual(['module-library-without-pass-with-no-tests']);
    expect(findings).toEqual([
      expect.objectContaining({
        project: CORE,
        record: 'TD-0017',
        file: testConfigFile(tree, CORE_ROOT),
      }),
    ]);
  });

  it('reports nothing for a module without a spec in a library with no test target', () => {
    const config = testConfigFile(tree, CORE_ROOT);
    expect(config).toBeDefined();
    tree.delete(CORE_SPEC);
    tree.delete(config ?? '');

    findings = run();

    expect(findings).toEqual([]);
  });

  it('reports module-spec-resolves-bindings on a module whose bindings cannot be read', () => {
    tree.write(
      CORE_MODULE,
      [
        "import { ContainerModule } from 'inversify';",
        "import { PlaceOrderUseCase } from './application/PlaceOrderUseCase';",
        '',
        'export const ordersCoreModule = new ContainerModule((options) =>',
        '  options.bind(PlaceOrderUseCase).toSelf(),',
        ');',
        '',
      ].join('\n'),
    );

    findings = run();

    expect(findings).toEqual([
      expect.objectContaining({
        id: 'module-spec-resolves-bindings',
        project: CORE,
        record: 'TD-0017',
        file: CORE_MODULE,
        message: expect.stringContaining(
          'the bindings of orders-core.module.ts cannot be read',
        ),
      }),
    ]);
  });

  it('reports module-spec-present when only project.json declares the test target', () => {
    const config = testConfigFile(tree, CORE_ROOT);
    expect(config).toBeDefined();
    tree.delete(CORE_SPEC);
    tree.delete(config ?? '');
    const project = readProjectConfiguration(tree, CORE);
    updateProjectConfiguration(tree, CORE, {
      ...project,
      targets: {
        ...project.targets,
        test: { executor: 'nx:run-commands', options: { command: 'jest' } },
      },
    });

    findings = run();

    expect(findings).toEqual([
      expect.objectContaining({
        id: 'module-spec-present',
        project: CORE,
        file: CORE_MODULE,
      }),
    ]);
  });

  it('attributes a module of a nested project to that project alone', () => {
    const nestedRoot = `${CORE_ROOT}/nested`;
    const nestedModule = `${nestedRoot}/src/nested.module.ts`;
    addProjectConfiguration(tree, '@proj/orders-nested', {
      root: nestedRoot,
      projectType: 'library',
      targets: {
        test: { executor: 'nx:run-commands', options: { command: 'jest' } },
      },
    });
    tree.write(
      nestedModule,
      "import { ContainerModule } from 'inversify';\n\nexport const nestedModule = new ContainerModule(() => {});\n",
    );

    findings = run();

    expect(findings).toEqual([
      expect.objectContaining({
        id: 'module-spec-present',
        project: '@proj/orders-nested',
        file: nestedModule,
      }),
    ]);
  });

  it('treats a project without projectType under libs/ as a library', () => {
    const legacyModule = 'libs/legacy/src/legacy.module.ts';
    addProjectConfiguration(tree, '@proj/legacy', {
      root: 'libs/legacy',
      targets: {
        test: { executor: 'nx:run-commands', options: { command: 'jest' } },
      },
    });
    tree.write(
      legacyModule,
      "import { ContainerModule } from 'inversify';\n\nexport const legacyModule = new ContainerModule(() => {});\n",
    );

    findings = run();

    expect(findings).toEqual([
      expect.objectContaining({
        id: 'module-spec-present',
        project: '@proj/legacy',
        file: legacyModule,
      }),
    ]);
  });
});
