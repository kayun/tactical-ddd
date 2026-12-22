import { type Tree, addProjectConfiguration, updateJson } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';

import {
  resolveContext,
  resolveSharedKernel,
  SHARED_KERNEL_COMMAND,
} from './resolve-context';

function addLibrary(
  tree: Tree,
  name: string,
  root: string,
  tags: string[],
): void {
  addProjectConfiguration(tree, name, {
    root,
    sourceRoot: `${root}/src`,
    projectType: 'library',
    targets: {},
    tags,
  });
}

describe('resolveContext', () => {
  let tree: Tree;
  let warn: jest.SpyInstance;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('finds the core by its tags at a non-standard path', () => {
    addLibrary(tree, 'sales-logic', 'packages/sales-domain/logic', [
      'domain:sales',
      'type:core',
    ]);
    tree.write(
      'packages/sales-domain/logic/src/lib/sales-core.module.ts',
      'export {};\n',
    );

    const context = resolveContext(tree, 'sales');

    expect(context.name).toBe('sales');
    expect(context.directory).toBe('packages/sales-domain');
    expect(context.core).toEqual({
      project: 'sales-logic',
      layer: 'core',
      root: 'packages/sales-domain/logic',
      sourceRoot: 'packages/sales-domain/logic/src',
      barrel: 'packages/sales-domain/logic/src/index.ts',
      importPath: 'sales-logic',
      modulePath: 'packages/sales-domain/logic/src/lib/sales-core.module.ts',
    });
    expect(context.contracts).toBeUndefined();
    expect(context.ports).toBeUndefined();
    expect(context.ui).toEqual([]);
    expect(context.features).toEqual([]);
    expect(context.infrastructure).toEqual({});
  });

  it('reads the import path from package.json, then the tsconfig alias, then the project name', () => {
    addLibrary(tree, 'sales-core', 'libs/sales/core', [
      'domain:sales',
      'type:core',
    ]);
    tree.write(
      'libs/sales/core/package.json',
      JSON.stringify({ name: '@acme/sales-core' }),
    );
    addLibrary(tree, 'sales-contracts', 'libs/sales/contracts', [
      'domain:sales',
      'type:contracts',
    ]);
    updateJson(tree, 'tsconfig.base.json', (json) => {
      json.compilerOptions.paths = {
        '@acme/sales-api': ['libs/sales/contracts/src/index.ts'],
      };
      return json;
    });
    addLibrary(tree, 'sales-ports', 'libs/sales/ports', [
      'domain:sales',
      'type:ports',
    ]);

    const context = resolveContext(tree, 'sales');

    expect(context.core.importPath).toBe('@acme/sales-core');
    expect(context.contracts?.importPath).toBe('@acme/sales-api');
    expect(context.ports?.importPath).toBe('sales-ports');
    expect(context.contracts?.modulePath).toBeUndefined();
  });

  it('keys the infrastructure libraries by platform, with their module paths', () => {
    addLibrary(tree, 'sales-core', 'libs/sales/core', [
      'domain:sales',
      'type:core',
    ]);
    addLibrary(tree, 'sales-infrastructure-web', 'libs/sales/infra-web', [
      'domain:sales',
      'type:infrastructure',
      'platform:web',
    ]);
    addLibrary(tree, 'sales-infrastructure-node', 'libs/sales/infra-node', [
      'domain:sales',
      'type:infrastructure',
      'platform:node',
    ]);
    tree.write(
      'libs/sales/infra-web/src/lib/sales-infrastructure-web.module.ts',
      'export {};\n',
    );
    tree.write(
      'libs/sales/infra-node/src/lib/sales-infrastructure-node.module.ts',
      'export {};\n',
    );

    const { infrastructure } = resolveContext(tree, 'sales');

    expect(infrastructure.web).toMatchObject({
      project: 'sales-infrastructure-web',
      platform: 'web',
      modulePath:
        'libs/sales/infra-web/src/lib/sales-infrastructure-web.module.ts',
    });
    expect(infrastructure.node).toMatchObject({
      project: 'sales-infrastructure-node',
      platform: 'node',
      modulePath:
        'libs/sales/infra-node/src/lib/sales-infrastructure-node.module.ts',
    });
    expect(infrastructure.native).toBeUndefined();
  });

  it('collects ui and features with or without a platform', () => {
    addLibrary(tree, 'sales-core', 'libs/sales/core', [
      'domain:sales',
      'type:core',
    ]);
    addLibrary(tree, 'sales-features', 'libs/sales/features', [
      'domain:sales',
      'type:features',
    ]);
    addLibrary(tree, 'sales-ui-web', 'libs/sales/ui-web', [
      'domain:sales',
      'type:ui',
      'platform:web',
    ]);
    tree.write(
      'libs/sales/features/src/lib/sales-features.module.ts',
      'export {};\n',
    );

    const context = resolveContext(tree, 'sales');

    expect(context.features).toHaveLength(1);
    expect(context.features[0].modulePath).toBe(
      'libs/sales/features/src/lib/sales-features.module.ts',
    );
    expect(context.features[0].platform).toBeUndefined();
    expect(context.ui).toHaveLength(1);
    expect(context.ui[0].platform).toBe('web');
    expect(context.ui[0].modulePath).toBeUndefined();
  });

  it('throws an error naming the domain command for an unknown context', () => {
    expect(() => resolveContext(tree, 'billing')).toThrow(
      'No library is tagged "domain:billing". Create the context with: ' +
        'nx g @tactical-ddd/nx:domain billing --directory=libs/billing',
    );
  });

  it('throws an error naming the domain command for a context without core', () => {
    addLibrary(tree, 'billing-contracts', 'packages/billing/contracts', [
      'domain:billing',
      'type:contracts',
    ]);

    expect(() => resolveContext(tree, 'billing')).toThrow(
      'Context "billing" has no core library (no project tagged ' +
        '"domain:billing" and "type:core"). Create it with: ' +
        'nx g @tactical-ddd/nx:domain billing --directory=packages/billing --layers=core',
    );
  });

  it('ignores libraries of another context and libraries with no known type', () => {
    addLibrary(tree, 'sales-core', 'libs/sales/core', [
      'domain:sales',
      'type:core',
    ]);
    addLibrary(tree, 'billing-contracts', 'libs/billing/contracts', [
      'domain:billing',
      'type:contracts',
    ]);
    addLibrary(tree, 'sales-misc', 'libs/sales/misc', ['domain:sales']);
    addLibrary(tree, 'sales-testing', 'libs/sales/testing', [
      'domain:sales',
      'type:testing',
    ]);

    const context = resolveContext(tree, 'sales');

    expect(context.core.project).toBe('sales-core');
    expect(context.contracts).toBeUndefined();
    expect(context.ui).toEqual([]);
    expect(context.features).toEqual([]);
  });

  it('falls back to the only module file, and to none when there is none', () => {
    addLibrary(tree, 'sales-core', 'libs/sales/core', [
      'domain:sales',
      'type:core',
    ]);
    tree.write('libs/sales/core/src/lib/orders.module.ts', 'export {};\n');
    addLibrary(tree, 'sales-infrastructure-web', 'libs/sales/infra-web', [
      'domain:sales',
      'type:infrastructure',
      'platform:web',
    ]);
    tree.write('libs/sales/infra-web/src/lib/a.module.ts', 'export {};\n');
    tree.write('libs/sales/infra-web/src/lib/b.module.ts', 'export {};\n');
    addLibrary(tree, 'sales-infrastructure-node', 'libs/sales/infra-node', [
      'domain:sales',
      'type:infrastructure',
      'platform:node',
    ]);

    const context = resolveContext(tree, 'sales');

    expect(context.core.modulePath).toBe(
      'libs/sales/core/src/lib/orders.module.ts',
    );
    expect(context.infrastructure.web?.modulePath).toBeUndefined();
    expect(context.infrastructure.node?.modulePath).toBeUndefined();
  });

  it('keeps the first of two libraries claiming the same layer and warns', () => {
    addLibrary(tree, 'a-sales-core', 'libs/sales/core', [
      'domain:sales',
      'type:core',
    ]);
    addLibrary(tree, 'b-sales-core', 'libs/sales/core-copy', [
      'domain:sales',
      'type:core',
    ]);

    const context = resolveContext(tree, 'sales');

    expect(context.core.project).toBe('a-sales-core');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain(
      'Projects "a-sales-core" and "b-sales-core"',
    );
  });

  it('resolves tags kept in package.json nx.tags', () => {
    tree.write(
      'libs/sales/core/package.json',
      JSON.stringify({
        name: '@acme/sales-core',
        nx: { tags: ['domain:sales', 'type:core'] },
      }),
    );

    const context = resolveContext(tree, 'sales');

    expect(context.core.root).toBe('libs/sales/core');
    expect(context.core.importPath).toBe('@acme/sales-core');
  });
});

describe('resolveSharedKernel', () => {
  let tree: Tree;
  let warn: jest.SpyInstance;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('finds both shared libraries by their tags at a non-standard path', () => {
    addLibrary(tree, 'kernel-api', 'packages/kernel/api', [
      'scope:shared',
      'type:contracts',
    ]);
    tree.write(
      'packages/kernel/api/package.json',
      JSON.stringify({ name: '@acme/kernel-api' }),
    );
    addLibrary(tree, 'kernel-adapters', 'packages/kernel/adapters', [
      'scope:shared',
      'type:infrastructure',
    ]);
    updateJson(tree, 'tsconfig.base.json', (json) => {
      json.compilerOptions.paths = {
        '@acme/kernel-adapters': ['packages/kernel/adapters/src/index.ts'],
      };
      return json;
    });

    const kernel = resolveSharedKernel(tree);

    expect(kernel.contracts).toEqual({
      project: 'kernel-api',
      layer: 'contracts',
      root: 'packages/kernel/api',
      sourceRoot: 'packages/kernel/api/src',
      barrel: 'packages/kernel/api/src/index.ts',
      importPath: '@acme/kernel-api',
    });
    expect(kernel.infrastructure).toEqual({
      project: 'kernel-adapters',
      layer: 'infrastructure',
      root: 'packages/kernel/adapters',
      sourceRoot: 'packages/kernel/adapters/src',
      barrel: 'packages/kernel/adapters/src/index.ts',
      importPath: '@acme/kernel-adapters',
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('leaves contracts undefined when it is missing and still finds infrastructure', () => {
    addLibrary(tree, 'shared-infrastructure', 'libs/shared/infrastructure', [
      'scope:shared',
      'type:infrastructure',
    ]);

    const kernel = resolveSharedKernel(tree);

    expect(kernel.contracts).toBeUndefined();
    expect(kernel.infrastructure?.project).toBe('shared-infrastructure');
  });

  it('does not take a platform shared infrastructure', () => {
    addLibrary(
      tree,
      'shared-infrastructure-web',
      'libs/shared/infrastructure-web',
      ['scope:shared', 'type:infrastructure', 'platform:web'],
    );

    expect(resolveSharedKernel(tree).infrastructure).toBeUndefined();

    addLibrary(tree, 'shared-infrastructure', 'libs/shared/infrastructure', [
      'scope:shared',
      'type:infrastructure',
    ]);

    expect(resolveSharedKernel(tree).infrastructure?.project).toBe(
      'shared-infrastructure',
    );
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps the first of two shared contracts and warns', () => {
    addLibrary(tree, 'a-contracts', 'libs/a', [
      'scope:shared',
      'type:contracts',
    ]);
    addLibrary(tree, 'b-contracts', 'libs/b', [
      'scope:shared',
      'type:contracts',
    ]);

    expect(resolveSharedKernel(tree).contracts?.project).toBe('a-contracts');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('TD-0020');
  });

  it("ignores a context's contracts and names the shared-kernel command", () => {
    addLibrary(tree, 'sales-contracts', 'libs/sales/contracts', [
      'domain:sales',
      'type:contracts',
    ]);

    expect(resolveSharedKernel(tree)).toEqual({});
    expect(SHARED_KERNEL_COMMAND).toBe('nx g @tactical-ddd/nx:shared-kernel');
  });
});
