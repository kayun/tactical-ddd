import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import {
  addProjectConfiguration,
  getProjects,
  readJson,
  removeProjectConfiguration,
  Tree,
  updateJson,
  writeJson,
} from '@nx/devkit';

import {
  compositionRootGenerator,
  discoverDomains,
  facadesToResolve,
} from './composition-root';
import { CORE_PACKAGE, coreVersion } from '../../utils/core-runtime';
import {
  CONTAINER_TRANSFORM_IGNORE_PATTERN,
  KERNEL_TRANSFORM_IGNORE_PATTERN,
} from '../../utils/jest-container-transform';
import { APP_DEP_CONSTRAINT } from '../init/module-boundaries';
import { depConstraintsOf } from '../../utils/dep-constraints.testing';
import { domainGenerator } from '../domain/domain';
import { sharedKernelGenerator } from '../shared-kernel/shared-kernel';
import { DomainGeneratorSchema } from '../domain/schema';
import { lintConfigHasOverride } from '@nx/eslint/internal';
import { hasTacticalPlugin } from '../../utils/eslint-lint-rules';
import {
  PLUGIN_NAMESPACE,
  PLUGIN_PACKAGE,
  ruleKeysFor,
} from '../../utils/lint-rules';
import * as publicApi from '../../index';

// See domain.spec.ts: prettier's ESM shim does not load under jest's VM, and the
// delegated `@nx/js` generator loads it eagerly.
jest.mock('prettier', () => ({
  __esModule: true,
  resolveConfig: async () => ({}),
  getFileInfo: async () => ({ ignored: false, inferredParser: 'typescript' }),
  format: async (content: string) => content,
}));

// The React library generator is stubbed (see domain.spec.ts); the stub only
// registers the project with its tags and manifest, which is all discovery
// reads.
const mockReactLibraryGenerator = jest.fn(async (t: Tree, options: unknown) => {
  const { name, directory, tags } = options as {
    name: string;
    directory: string;
    tags: string;
  };
  addProjectConfiguration(t, name, {
    root: directory,
    sourceRoot: `${directory}/src`,
    projectType: 'library',
    tags: tags.split(','),
  });
  writeJson(t, `${directory}/package.json`, { name, version: '0.0.1' });
  return () => undefined as void;
});
jest.mock('@nx/react', () => ({
  __esModule: true,
  libraryGenerator: mockReactLibraryGenerator,
}));

const APP = 'web';
const ROOT_FILE = 'apps/web/src/composition-root.ts';
const SHARED_CONTRACTS_MANIFEST = 'libs/shared/contracts/package.json';
const INTERCEPTOR_BINDING =
  '//    container.bind(HttpInterceptor.$).to(<X>Interceptor).inSingletonScope();';

describe('composition-root generator', () => {
  let tree: Tree;
  let log: jest.SpyInstance;
  let warn: jest.SpyInstance;

  const domain = (name: string, layers: string[] = ['contracts', 'core']) =>
    domainGenerator(tree, {
      name,
      directory: `libs/${name}`,
      layers,
      preset: layers.includes('features') ? 'react' : 'none',
      linter: 'none',
      unitTestRunner: 'none',
      bundler: 'tsc',
      prefix: '@proj',
    } satisfies DomainGeneratorSchema);

  const read = () => tree.read(ROOT_FILE, 'utf-8') ?? '';

  /** The import path of the shared contracts library the kernel generated. */
  const sharedContracts = (): string =>
    readJson<{ name: string }>(tree, SHARED_CONTRACTS_MANIFEST).name;

  /** Unregisters the shared contracts project, whatever the kernel named it. */
  const removeSharedContracts = (): void => {
    for (const [name, project] of getProjects(tree)) {
      if (project.root === 'libs/shared/contracts') {
        removeProjectConfiguration(tree, name);
      }
    }
  };

  beforeEach(async () => {
    tree = createTreeWithEmptyWorkspace();
    log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    // The workspace a composition root is generated into has the shared
    // kernel (CLAUDE §7): the bus token lives in its contracts (TD-0022).
    await sharedKernelGenerator(tree, {
      directory: 'libs/shared',
      prefix: '@proj',
      linter: 'none',
      unitTestRunner: 'none',
      bundler: 'tsc',
    });
    addProjectConfiguration(tree, APP, {
      root: 'apps/web',
      sourceRoot: 'apps/web/src',
      projectType: 'application',
    });
    log.mockClear();
    warn.mockClear();
  });

  afterEach(() => {
    log.mockRestore();
    warn.mockRestore();
  });

  describe('the generated root', () => {
    beforeEach(async () => {
      await domain('orders', ['contracts', 'core', 'features']);
      await domain('billing');
      await compositionRootGenerator(tree, { project: APP });
    });

    it('writes initAppContainer into the application source root', () => {
      expect(tree.exists(ROOT_FILE)).toBe(true);
      expect(read()).toContain(
        'export const initAppContainer = (): AppContainer =>',
      );
      expect(read()).toContain(`import { Container } from 'inversify'`);
      expect(read()).toContain('const container = new Container()');
    });

    it('lays the imports out as a formatter would, before formatFiles runs', () => {
      // prettier is stubbed to the identity here, so this is the template's
      // own output: one import per line, no blank line inside the block.
      expect(read()).toMatch(
        /^import \{ Container \} from 'inversify';\nimport \{ DomainEventBus, type DomainEvent \} from '@tactical-ddd\/core';\nimport \{ EventBus, HttpTransport \} from '[^']+';\nimport \{\n {2}FetchHttpTransport,\n {2}FetchHttpTransportConfigPort,\n\} from '@proj\/shared-infrastructure';\nimport \{ billingCoreModule, startBilling \} from '@proj\/billing-core';\nimport \{ ordersCoreModule, startOrders \} from '@proj\/orders-core';\nimport \{ ordersFeaturesModule \} from '@proj\/orders-features';\n\n\/\*\*/,
      );
    });

    it('imports every core module and start hook by package name', () => {
      expect(read()).toContain(
        `import { billingCoreModule, startBilling } from '@proj/billing-core'`,
      );
      expect(read()).toContain(
        `import { ordersCoreModule, startOrders } from '@proj/orders-core'`,
      );
    });

    it('imports the features module of a domain that has one', () => {
      expect(read()).toContain(
        `import { ordersFeaturesModule } from '@proj/orders-features'`,
      );
    });

    it('loads every module and calls every start hook', () => {
      const content = read();

      expect(content).toMatch(
        /container\.load\(\s*billingCoreModule,\s*ordersCoreModule,\s*ordersFeaturesModule,?\s*\)/,
      );
      expect(content).toContain('startBilling(container)');
      expect(content).toContain('startOrders(container)');
    });

    it('loads every core module, by context name, before any features module (TD-0027)', async () => {
      tree.delete(ROOT_FILE);
      await domain('zeta');

      await compositionRootGenerator(tree, { project: APP });

      expect(read()).toMatch(
        /container\.load\(\s*billingCoreModule,\s*ordersCoreModule,\s*zetaCoreModule,\s*ordersFeaturesModule,?\s*\)/,
      );
    });

    it('returns an idempotent dispose that runs the disposers in reverse', () => {
      const content = read();

      expect(content).toContain('dispose: () => {');
      expect(content).toContain('if (disposed) {');
      expect(content).toContain(
        '[...disposers].reverse().forEach((dispose) => dispose())',
      );
    });

    it('binds the fetch transport and its config port before the modules load (TD-0026)', () => {
      const content = read();
      const binding =
        'container.bind(HttpTransport.$).to(FetchHttpTransport).inSingletonScope();';

      expect(content).toContain(`\n  ${binding}`);
      expect(content).toContain(
        '\n  container.bind(FetchHttpTransportConfigPort.$).toConstantValue({',
      );
      expect(content).toContain("baseUrl: 'https://api.example.com/',");
      expect(content).not.toContain(`//    ${binding}`);
      expect(content.indexOf(binding)).toBeLessThan(
        content.indexOf('container.load('),
      );
      expect(content.indexOf('container.bind(EventBus.$)')).toBeLessThan(
        content.indexOf(binding),
      );
      expect(content).not.toContain('HttpClient');
    });

    it("logs that the baseUrl is the application's to set", () => {
      expect(log).toHaveBeenCalledWith(
        expect.stringContaining('set the baseUrl'),
      );
    });

    it('names HttpInterceptor.$ bindings: shared ones by the root, domain ones by their core module (TD-0027)', () => {
      const content = read();
      const interceptorLines = content
        .split('\n')
        .filter((line) => line.includes('HttpInterceptor'));

      expect(content).toContain(INTERCEPTOR_BINDING);
      expect(content).toContain('`<domain>CoreModule`, never by a start hook');
      expect(content).toContain('the modules load below');
      expect(interceptorLines.length).toBeGreaterThan(0);
      interceptorLines.forEach((line) =>
        expect(line.trimStart().startsWith('//')).toBe(true),
      );
      expect(content.indexOf(INTERCEPTOR_BINDING)).toBeLessThan(
        content.indexOf('container.load('),
      );
    });

    it('declares the container and the loaded packages in the app manifest when it has one', async () => {
      // The seeded app has no manifest (integrated workspace); give it one and
      // regenerate into a fresh application to see the declarations. The
      // sibling libraries are linked, not published: a pnpm workspace gets the
      // workspace protocol, never the libraries' manifest version.
      tree.write('pnpm-lock.yaml', '');
      addProjectConfiguration(tree, 'admin', {
        root: 'apps/admin',
        sourceRoot: 'apps/admin/src',
        projectType: 'application',
      });
      writeJson(tree, 'apps/admin/package.json', { name: 'admin' });

      await compositionRootGenerator(tree, { project: 'admin' });

      const dependencies =
        readJson(tree, 'apps/admin/package.json').dependencies ?? {};

      expect(dependencies.inversify).toBe('^8.0.0');
      expect(dependencies['@proj/orders-core']).toBe('workspace:*');
      expect(dependencies['@proj/orders-features']).toBe('workspace:*');
      expect(dependencies['@proj/billing-core']).toBe('workspace:*');
      // The bus lines import the kernel and the shared contracts (TD-0022).
      expect(dependencies[CORE_PACKAGE]).toBe(coreVersion(tree));
      expect(dependencies[sharedContracts()]).toBe('workspace:*');
      expect(dependencies[sharedContracts()]).not.toBe(
        readJson<{ version?: string }>(tree, SHARED_CONTRACTS_MANIFEST).version,
      );
    });

    it('declares the loaded packages as any version under npm, which has no workspace protocol', async () => {
      tree.write('package-lock.json', '{}');
      addProjectConfiguration(tree, 'admin', {
        root: 'apps/admin',
        sourceRoot: 'apps/admin/src',
        projectType: 'application',
      });
      writeJson(tree, 'apps/admin/package.json', { name: 'admin' });

      await compositionRootGenerator(tree, { project: 'admin' });

      const dependencies =
        readJson(tree, 'apps/admin/package.json').dependencies ?? {};

      expect(dependencies['@proj/orders-core']).toBe('*');
      expect(dependencies['@proj/billing-core']).toBe('*');
      expect(dependencies[CORE_PACKAGE]).toBe(coreVersion(tree));
      expect(dependencies[sharedContracts()]).toBe('*');
      expect(dependencies[sharedContracts()]).not.toBe(
        readJson<{ version?: string }>(tree, SHARED_CONTRACTS_MANIFEST).version,
      );
    });
  });

  describe('the event bus (TD-0022)', () => {
    const BINDING = 'container.bind(EventBus.$).toConstantValue(bus);';

    beforeEach(async () => {
      await domain('orders');
    });

    describe('with the shared contracts library', () => {
      beforeEach(async () => {
        await compositionRootGenerator(tree, { project: APP });
      });

      it('declares the union of delivered facts, empty until a first bus.on(', () => {
        expect(read()).toContain('export type AppEvent = never;');
      });

      it('creates exactly one bus over AppEvent', () => {
        expect(read().match(/new DomainEventBus<AppEvent>\(/g)).toHaveLength(1);
        expect(read().match(/new DomainEventBus\b/g)).toHaveLength(1);
      });

      it('reports a failed handler with the event type and the error', () => {
        const onError = /onError: \(([^)]*)\) => \{([^}]*)\}/.exec(read());

        expect(onError).not.toBeNull();
        // The kernel calls onError(error, event).
        expect(onError?.[1]).toMatch(/^error: unknown, event: DomainEvent$/);
        expect(onError?.[2]).toContain('eventType: event.type');
        expect(onError?.[2]).toContain('error');
      });

      it('binds the bus once, without a cast, before any module loads', () => {
        const content = read();

        expect(content.split(BINDING)).toHaveLength(2);
        expect(content.match(/bind\(EventBus\.\$\)/g)).toHaveLength(1);
        expect(content.indexOf(BINDING)).toBeGreaterThan(-1);
        expect(content.indexOf(BINDING)).toBeLessThan(
          content.indexOf('container.load('),
        );
        expect(content).not.toContain('as EventBus');
      });

      it('imports the token from the shared contracts library and the bus from the kernel', () => {
        expect(read()).toContain(
          `import { EventBus, HttpTransport } from '${sharedContracts()}';`,
        );
        expect(read()).toContain(
          `import { DomainEventBus, type DomainEvent } from '@tactical-ddd/core';`,
        );
      });

      it('does not warn about the shared contracts library', () => {
        expect(warn).not.toHaveBeenCalledWith(
          expect.stringContaining('libs/shared/contracts'),
        );
      });

      it('leaves the generated root byte-identical on a second run, with no bus hint', async () => {
        const first = read();
        warn.mockClear();

        await compositionRootGenerator(tree, { project: APP });

        expect(read()).toBe(first);
        expect(warn).not.toHaveBeenCalledWith(
          expect.stringContaining('Bind the event bus by hand'),
        );
      });
    });

    it('follows a shared contracts library that is not under libs/shared/contracts', async () => {
      removeSharedContracts();
      addProjectConfiguration(tree, 'kernel-contracts', {
        root: 'libs/kernel/contracts',
        sourceRoot: 'libs/kernel/contracts/src',
        projectType: 'library',
        tags: ['scope:shared', 'type:contracts'],
      });
      writeJson(tree, 'libs/kernel/contracts/package.json', {
        name: '@acme/kernel-contracts',
      });

      await compositionRootGenerator(tree, { project: APP });

      expect(read()).toContain(
        `import { EventBus, HttpTransport } from '@acme/kernel-contracts';`,
      );
    });

    it('prefers libs/shared/contracts over another shared contracts library', async () => {
      // `libs/a/contracts` sorts first by root; the standard root still wins.
      addProjectConfiguration(tree, 'a-contracts', {
        root: 'libs/a/contracts',
        sourceRoot: 'libs/a/contracts/src',
        projectType: 'library',
        tags: ['scope:shared', 'type:contracts'],
      });
      writeJson(tree, 'libs/a/contracts/package.json', {
        name: '@acme/a-contracts',
      });

      await compositionRootGenerator(tree, { project: APP });

      expect(read()).toContain(
        `import { EventBus, HttpTransport } from '${sharedContracts()}';`,
      );
      expect(read()).not.toContain('@acme/a-contracts');
    });

    it('takes the first by root among non-standard shared contracts libraries', async () => {
      removeSharedContracts();
      // Registered in reverse order, so the choice does not follow insertion.
      for (const dir of ['libs/kernel/contracts', 'libs/base/contracts']) {
        const name = dir.split('/')[1];
        addProjectConfiguration(tree, `${name}-contracts`, {
          root: dir,
          sourceRoot: `${dir}/src`,
          projectType: 'library',
          tags: ['scope:shared', 'type:contracts'],
        });
        writeJson(tree, `${dir}/package.json`, {
          name: `@acme/${name}-contracts`,
        });
      }

      await compositionRootGenerator(tree, { project: APP });

      expect(read()).toContain(
        `import { EventBus, HttpTransport } from '@acme/base-contracts';`,
      );
      expect(read()).not.toContain('@acme/kernel-contracts');
    });

    it('declares neither the kernel nor a contracts library in the app manifest without one', async () => {
      removeSharedContracts();
      tree.write('pnpm-lock.yaml', '');
      addProjectConfiguration(tree, 'admin', {
        root: 'apps/admin',
        sourceRoot: 'apps/admin/src',
        projectType: 'application',
      });
      writeJson(tree, 'apps/admin/package.json', { name: 'admin' });

      await compositionRootGenerator(tree, { project: 'admin' });

      const dependencies =
        readJson(tree, 'apps/admin/package.json').dependencies ?? {};

      expect(dependencies[CORE_PACKAGE]).toBeUndefined();
      expect(dependencies['@proj/orders-core']).toBe('workspace:*');
    });

    describe('without the shared contracts library', () => {
      beforeEach(async () => {
        removeSharedContracts();
        await compositionRootGenerator(tree, { project: APP });
      });

      it('warns that libs/shared/contracts is missing (CLAUDE §7.3)', () => {
        expect(warn).toHaveBeenCalledWith(
          expect.stringContaining('libs/shared/contracts'),
        );
      });

      it('writes the bus commented out, so the root still compiles', () => {
        const content = read();
        const live = content
          .split('\n')
          .filter((line) => !line.trimStart().startsWith('//'))
          .join('\n');

        expect(content).toContain(
          '// const bus = new DomainEventBus<AppEvent>(',
        );
        expect(content).toContain(`// ${BINDING}`);
        expect(content).toContain('export type AppEvent = never;');
        expect(live).not.toContain('DomainEventBus');
        expect(live).not.toContain('EventBus.$');
        expect(live).not.toContain('import { EventBus }');
      });

      it('still names the HttpInterceptor.$ binding in a comment (TD-0027)', () => {
        expect(read()).toContain(INTERCEPTOR_BINDING);
      });
    });

    describe('an existing root', () => {
      it('is left byte-identical, with a hint to bind the bus when it has none', async () => {
        const mine = 'export const initAppContainer = () => 1; // mine\n';
        tree.write(ROOT_FILE, mine);

        await compositionRootGenerator(tree, { project: APP });

        expect(read()).toBe(mine);
        expect(warn).toHaveBeenCalledWith(
          expect.stringContaining('container.bind(EventBus.$)'),
        );
      });

      it('gets no bus hint when it binds EventBus.$ already', async () => {
        const mine =
          'container.bind(EventBus.$).toConstantValue(bus); ordersCoreModule;\n';
        tree.write(ROOT_FILE, mine);

        await compositionRootGenerator(tree, { project: APP });

        expect(read()).toBe(mine);
        expect(warn).toHaveBeenCalledWith(
          expect.stringContaining('already exists and was left untouched'),
        );
        expect(warn).not.toHaveBeenCalledWith(
          expect.stringContaining('Bind the event bus by hand'),
        );
      });
    });
  });

  it('is part of the public API of the plugin', () => {
    expect(publicApi.compositionRootGenerator).toBe(compositionRootGenerator);
  });

  describe('workspace dependencies', () => {
    it('adds the container when the workspace manages no version yet', async () => {
      await compositionRootGenerator(tree, { project: APP });

      expect(readJson(tree, 'package.json').dependencies.inversify).toBe(
        '^8.0.0',
      );
    });

    it('leaves an existing container version untouched', async () => {
      updateJson(tree, 'package.json', (pkg) => {
        pkg.dependencies = { ...pkg.dependencies, inversify: '8.1.0' };
        return pkg;
      });

      await compositionRootGenerator(tree, { project: APP });

      expect(readJson(tree, 'package.json').dependencies.inversify).toBe(
        '8.1.0',
      );
    });
  });

  describe('the HTTP transport binding (TD-0026)', () => {
    const BINDING =
      'container.bind(HttpTransport.$).to(FetchHttpTransport).inSingletonScope();';
    const ADAPTER =
      'libs/shared/infrastructure/src/lib/fetch-http-transport.adapter.ts';
    const INFRASTRUCTURE_MANIFEST = 'libs/shared/infrastructure/package.json';

    const sharedInfrastructure = (): string =>
      readJson<{ name: string }>(tree, INFRASTRUCTURE_MANIFEST).name;

    beforeEach(async () => {
      await domain('orders');
    });

    it('declares the shared infrastructure package in the app manifest', async () => {
      tree.write('pnpm-lock.yaml', '');
      addProjectConfiguration(tree, 'admin', {
        root: 'apps/admin',
        sourceRoot: 'apps/admin/src',
        projectType: 'application',
      });
      writeJson(tree, 'apps/admin/package.json', { name: 'admin' });

      await compositionRootGenerator(tree, { project: 'admin' });

      expect(
        readJson(tree, 'apps/admin/package.json').dependencies[
          sharedInfrastructure()
        ],
      ).toBe('workspace:*');
      expect(
        tree.read('apps/admin/src/composition-root.ts', 'utf-8'),
      ).toContain(`} from '${sharedInfrastructure()}';`);
    });

    it('keeps the bindings as comments when shared/infrastructure has no FetchHttpTransport', async () => {
      tree.delete(ADAPTER);
      tree.write('pnpm-lock.yaml', '');
      writeJson(tree, 'apps/web/package.json', { name: 'web' });

      await compositionRootGenerator(tree, { project: APP });

      expect(read()).toContain(`//    ${BINDING}`);
      expect(read()).not.toContain(`\n  ${BINDING}`);
      expect(read()).toContain(
        `import { EventBus } from '${sharedContracts()}';`,
      );
      expect(read()).not.toContain('FetchHttpTransport,');
      expect(
        readJson(tree, 'apps/web/package.json').dependencies,
      ).not.toHaveProperty(sharedInfrastructure());
    });

    it('keeps the bindings as comments when the barrel does not export the adapter', async () => {
      tree.write('libs/shared/infrastructure/src/index.ts', 'export {};\n');

      await compositionRootGenerator(tree, { project: APP });

      expect(read()).toContain(`//    ${BINDING}`);
    });

    it('keeps the bindings as comments without the shared contracts library', async () => {
      removeSharedContracts();

      await compositionRootGenerator(tree, { project: APP });

      expect(read()).toContain(`//    ${BINDING}`);
      expect(read()).not.toContain('FetchHttpTransport,');
    });

    it('ignores a platform variant of the shared infrastructure', async () => {
      tree.delete(ADAPTER);
      addProjectConfiguration(tree, 'shared-infrastructure-web', {
        root: 'libs/shared/infrastructure-web',
        sourceRoot: 'libs/shared/infrastructure-web/src',
        projectType: 'library',
        tags: ['scope:shared', 'type:infrastructure', 'platform:web'],
      });
      tree.write(
        'libs/shared/infrastructure-web/src/lib/fetch-http-transport.adapter.ts',
        '',
      );
      tree.write(
        'libs/shared/infrastructure-web/src/index.ts',
        "export * from './lib/fetch-http-transport.adapter';\n",
      );

      await compositionRootGenerator(tree, { project: APP });

      expect(read()).toContain(`//    ${BINDING}`);
    });
  });

  describe('the kernel in the manifests (TD-0022)', () => {
    const ADMIN_MANIFEST = 'apps/admin/package.json';

    /** An application with its own manifest (package-manager workspace). */
    const addAdmin = (
      manifest: Record<string, unknown> = { name: 'admin' },
    ) => {
      addProjectConfiguration(tree, 'admin', {
        root: 'apps/admin',
        sourceRoot: 'apps/admin/src',
        projectType: 'application',
      });
      writeJson(tree, ADMIN_MANIFEST, manifest);
    };

    /** Removes the kernel from the workspace manifest. */
    const removeWorkspaceKernel = (): void => {
      updateJson(tree, 'package.json', (pkg) => {
        delete pkg.dependencies?.[CORE_PACKAGE];
        delete pkg.devDependencies?.[CORE_PACKAGE];
        return pkg;
      });
    };

    const adminDependencies = (): Record<string, string> =>
      readJson(tree, ADMIN_MANIFEST).dependencies ?? {};

    beforeEach(async () => {
      await domain('orders');
    });

    it('keeps a pinned kernel in the workspace and the app manifest', async () => {
      updateJson(tree, 'package.json', (pkg) => {
        pkg.dependencies = { ...pkg.dependencies, [CORE_PACKAGE]: '0.5.1' };
        return pkg;
      });
      addAdmin();

      await compositionRootGenerator(tree, { project: 'admin' });

      expect(adminDependencies()[CORE_PACKAGE]).toBe('0.5.1');
      expect(readJson(tree, 'package.json').dependencies[CORE_PACKAGE]).toBe(
        '0.5.1',
      );
    });

    it('adds an absent kernel to the workspace', async () => {
      removeWorkspaceKernel();
      const expected = coreVersion(tree);

      await compositionRootGenerator(tree, { project: APP });

      expect(readJson(tree, 'package.json').dependencies[CORE_PACKAGE]).toBe(
        expected,
      );
    });

    it('adds no kernel and declares no contracts without a shared contracts library', async () => {
      const contracts = sharedContracts();
      removeSharedContracts();
      removeWorkspaceKernel();
      addAdmin();

      await expect(
        compositionRootGenerator(tree, { project: 'admin' }),
      ).resolves.toBeDefined();

      const root = readJson(tree, 'package.json');
      expect(root.dependencies?.[CORE_PACKAGE]).toBeUndefined();
      expect(root.devDependencies?.[CORE_PACKAGE]).toBeUndefined();
      expect(adminDependencies()[CORE_PACKAGE]).toBeUndefined();
      expect(adminDependencies()[contracts]).toBeUndefined();
    });

    it('declares nothing in the app manifest when the root already exists (TD-0017)', async () => {
      const mine = '// mine\n';
      addAdmin();
      tree.write('apps/admin/src/composition-root.ts', mine);

      await compositionRootGenerator(tree, { project: 'admin' });

      expect(tree.read('apps/admin/src/composition-root.ts', 'utf-8')).toBe(
        mine,
      );
      expect(readJson(tree, ADMIN_MANIFEST)).toEqual({ name: 'admin' });
    });

    it('updates the app manifest idempotently on a second run', async () => {
      tree.write('pnpm-lock.yaml', '');
      addAdmin({ name: 'admin', dependencies: { lodash: '^4.17.21' } });

      await compositionRootGenerator(tree, { project: 'admin' });
      const first = readJson(tree, ADMIN_MANIFEST);
      await compositionRootGenerator(tree, { project: 'admin' });

      expect(readJson(tree, ADMIN_MANIFEST)).toEqual(first);
      expect(first.dependencies.lodash).toBe('^4.17.21');
      expect(first.dependencies[sharedContracts()]).toBe('workspace:*');
    });
  });

  describe('without domains', () => {
    it('still writes a root with an empty load and no start hooks', async () => {
      await compositionRootGenerator(tree, { project: APP });

      expect(read()).toContain('const container = new Container()');
      expect(read()).not.toContain('container.load(\n');
      expect(read()).toContain('const disposers: Array<() => void> = []');
    });
  });

  describe('discovery', () => {
    it('skips a tagged library whose barrel exports no module', async () => {
      await domain('orders');
      // A core library generated by hand, or before TD-0017: tagged, but its
      // barrel exports the facade class instead of a module.
      addProjectConfiguration(tree, 'legacy-core', {
        root: 'libs/legacy/core',
        sourceRoot: 'libs/legacy/core/src',
        projectType: 'library',
        tags: ['scope:domain', 'domain:legacy', 'type:core'],
      });
      tree.write(
        'libs/legacy/core/src/index.ts',
        "export * from './lib/application/legacy.facade';\n",
      );

      await compositionRootGenerator(tree, { project: APP });

      expect(read()).toContain('ordersCoreModule');
      expect(read()).not.toContain('legacy');
    });

    it('imports a library without a manifest by its tsconfig path alias', async () => {
      // An integrated workspace: `@nx/js` registers `@<npmScope>/<name>` in
      // the root tsconfig `paths`, and that alias — not the project name —
      // is what resolves.
      addProjectConfiguration(tree, 'catalog-core', {
        root: 'libs/catalog/core',
        sourceRoot: 'libs/catalog/core/src',
        projectType: 'library',
        tags: ['scope:domain', 'domain:catalog', 'type:core'],
      });
      tree.write(
        'libs/catalog/core/src/index.ts',
        "export * from './lib/catalog-core.module';\n",
      );
      updateJson(tree, 'tsconfig.base.json', (json) => {
        json.compilerOptions ??= {};
        json.compilerOptions.paths = {
          ...json.compilerOptions.paths,
          '@acme/catalog-core': ['libs/catalog/core/src/index.ts'],
          '@acme/catalog-contracts': ['libs/catalog/contracts/src/index.ts'],
        };
        return json;
      });

      await compositionRootGenerator(tree, { project: APP });

      expect(read()).toContain(
        `import { catalogCoreModule, startCatalog } from '@acme/catalog-core'`,
      );
      expect(read()).not.toContain("from 'catalog-core'");
    });

    it('falls back to the project name as the import path without a manifest or an alias', async () => {
      addProjectConfiguration(tree, '@proj/catalog-core', {
        root: 'libs/catalog/core',
        sourceRoot: 'libs/catalog/core/src',
        projectType: 'library',
        tags: ['scope:domain', 'domain:catalog', 'type:core'],
      });
      tree.write(
        'libs/catalog/core/src/index.ts',
        "export * from './lib/catalog-core.module';\n",
      );

      await compositionRootGenerator(tree, { project: APP });

      expect(read()).toContain(
        `import { catalogCoreModule, startCatalog } from '@proj/catalog-core'`,
      );
    });
  });

  describe('discovery of the facade tokens (TD-0003)', () => {
    it('records the contracts library of a domain and the name of its facade token', async () => {
      await domain('orders');
      await domain('order-items');

      expect(discoverDomains(tree, getProjects(tree))).toEqual([
        expect.objectContaining({
          name: 'order-items',
          facade: 'OrderItemsFacade',
          contractsPackage: '@proj/order-items-contracts',
        }),
        expect.objectContaining({
          name: 'orders',
          facade: 'OrdersFacade',
          contractsPackage: '@proj/orders-contracts',
        }),
      ]);
    });

    it('imports a contracts library without a manifest by its tsconfig path alias', () => {
      for (const layer of ['contracts', 'core']) {
        addProjectConfiguration(tree, `catalog-${layer}`, {
          root: `libs/catalog/${layer}`,
          sourceRoot: `libs/catalog/${layer}/src`,
          projectType: 'library',
          tags: ['scope:domain', 'domain:catalog', `type:${layer}`],
        });
      }
      tree.write(
        'libs/catalog/contracts/src/index.ts',
        "export * from './lib/interfaces/catalog-facade.interface';\n",
      );
      tree.write(
        'libs/catalog/core/src/index.ts',
        "export * from './lib/catalog-core.module';\n",
      );
      updateJson(tree, 'tsconfig.base.json', (json) => {
        json.compilerOptions ??= {};
        json.compilerOptions.paths = {
          ...json.compilerOptions.paths,
          '@acme/catalog-contracts': ['libs/catalog/contracts/src/index.ts'],
        };
        return json;
      });

      expect(
        facadesToResolve(discoverDomains(tree, getProjects(tree))),
      ).toEqual([
        {
          facade: 'CatalogFacade',
          contractsPackage: '@acme/catalog-contracts',
        },
      ]);
    });

    it('skips a contracts library whose barrel exports no facade interface', async () => {
      await domain('orders');
      tree.write('libs/orders/contracts/src/index.ts', 'export {};\n');

      const [orders] = discoverDomains(tree, getProjects(tree));

      expect(orders.corePackage).toBe('@proj/orders-core');
      expect(orders.contractsPackage).toBeUndefined();
      expect(facadesToResolve([orders])).toEqual([]);
    });

    it('still drops a domain that has a contracts library only', async () => {
      await domain('orders', ['contracts']);

      expect(discoverDomains(tree, getProjects(tree))).toEqual([]);
    });

    it('resolves no facade of a domain loaded for its features module only', () => {
      expect(
        facadesToResolve([
          {
            name: 'catalog',
            coreModule: 'catalogCoreModule',
            startHook: 'startCatalog',
            featuresModule: 'catalogFeaturesModule',
            featuresPackage: '@proj/catalog-features',
            contractsPackage: '@proj/catalog-contracts',
            facade: 'CatalogFacade',
          },
        ]),
      ).toEqual([]);
    });
  });

  describe('the root spec (TD-0003)', () => {
    const SPEC_FILE = 'apps/web/src/composition-root.spec.ts';
    const JEST_CONFIG_FILE = 'apps/web/jest.config.ts';
    /** What `@nx/jest` writes for the workspace preset. */
    const JEST_PRESET = `const nxPreset = require('@nx/jest/preset').default;

module.exports = { ...nxPreset };
`;
    /** What `@nx/jest` writes for an application on that preset. */
    const JEST_CONFIG = `export default {
  displayName: 'web',
  preset: '../../jest.preset.js',
  testEnvironment: 'node',
  transform: {
    '^.+\\\\.[tj]s$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.spec.json' }],
  },
  moduleFileExtensions: ['ts', 'js', 'html'],
  coverageDirectory: '../../coverage/apps/web',
};
`;
    const VITEST_CONFIG = `import { defineConfig } from 'vite';

export default defineConfig({
  test: { environment: 'node' },
});
`;

    const spec = (): string => tree.read(SPEC_FILE, 'utf-8') ?? '';
    const jestConfig = (): string => tree.read(JEST_CONFIG_FILE, 'utf-8') ?? '';
    /** The info lines that speak about the spec. */
    const specLines = (): string[] =>
      log.mock.calls
        .map((call) => String(call[0]))
        .filter((line) => line.includes('composition-root.spec.ts'));
    const asJestApp = (): void => {
      tree.write('jest.preset.js', JEST_PRESET);
      tree.write(JEST_CONFIG_FILE, JEST_CONFIG);
    };
    const asVitestApp = (config = VITEST_CONFIG): void =>
      tree.write('apps/web/vite.config.ts', config);

    beforeEach(async () => {
      await domain('orders', ['contracts', 'core', 'features']);
      await domain('billing');
      log.mockClear();
    });

    describe('in a jest application', () => {
      beforeEach(async () => {
        asJestApp();
        await compositionRootGenerator(tree, { project: APP });
      });

      it('is written beside the root, as the template lays it out', () => {
        // prettier is stubbed to the identity, so this is the template's own
        // output.
        expect(spec())
          .toBe(`import { BillingFacade } from '@proj/billing-contracts';
import { OrdersFacade } from '@proj/orders-contracts';

import { initAppContainer } from './composition-root';

/**
 * Builds the application's one container the way start-up does and resolves
 * every facade the root loads (TD-0003, TD-0017). A binding the root forgot,
 * or two domains whose facades inject each other, fails here rather than on
 * the first screen that needs the facade.
 */
describe('composition root', () => {
  it('resolves every facade it loads and disposes', () => {
    const app = initAppContainer();

    try {
      expect(app.container.get(BillingFacade.$)).toBeDefined();
      expect(app.container.get(OrdersFacade.$)).toBeDefined();
    } finally {
      app.dispose();
    }
  });
});
`);
      });

      it('uses the globals of jest: no runner is imported', () => {
        expect(spec()).not.toContain('vitest');
        expect(spec()).not.toContain('@jest/globals');
      });

      it('imports nothing but the root and the contracts of the domains it loads', () => {
        const imported = [...spec().matchAll(/from '([^']+)'/g)].map(
          (match) => match[1],
        );

        expect(imported).toEqual([
          '@proj/billing-contracts',
          '@proj/orders-contracts',
          './composition-root',
        ]);
      });

      it('says nothing about a spec it wrote', () => {
        expect(specLines()).toEqual([]);
      });

      it('lets the container and the kernel through the transform of the application', () => {
        expect(jestConfig()).toContain(
          `transformIgnorePatterns: ['${KERNEL_TRANSFORM_IGNORE_PATTERN}'],`,
        );
        expect(jestConfig()).toContain(CORE_PACKAGE);
        // The workspace preset keeps naming the container only.
        expect(tree.read('jest.preset.js', 'utf-8')).toContain(
          `transformIgnorePatterns: ['${CONTAINER_TRANSFORM_IGNORE_PATTERN}'],`,
        );
        expect(tree.read('jest.preset.js', 'utf-8')).not.toContain(
          CORE_PACKAGE,
        );
      });

      it('leaves the spec, the jest config and the preset byte-identical on a second run', async () => {
        const before = [spec(), jestConfig(), tree.read('jest.preset.js')];
        log.mockClear();

        await compositionRootGenerator(tree, { project: APP });

        expect([spec(), jestConfig(), tree.read('jest.preset.js')]).toEqual(
          before,
        );
        // The root exists now, so the spec step is not reached at all.
        expect(specLines()).toEqual([]);
      });
    });

    // Regression: a `jest.config.mjs` application got the spec, but the
    // transform helper did not know the name and wrote nothing, silently.
    it.each(['cts', 'ts', 'cjs', 'js', 'mjs'])(
      'lets the kernel through a jest.config.%s, the config the spec was written for',
      async (extension) => {
        const file = `apps/web/jest.config.${extension}`;
        tree.write('jest.preset.js', JEST_PRESET);
        tree.write(file, JEST_CONFIG);

        await compositionRootGenerator(tree, { project: APP });

        expect(tree.exists(SPEC_FILE)).toBe(true);
        expect(tree.read(file, 'utf-8')).toContain(
          `transformIgnorePatterns: ['${KERNEL_TRANSFORM_IGNORE_PATTERN}'],`,
        );
      },
    );

    it('does not name the kernel in the jest config of a root without a live bus', async () => {
      removeSharedContracts();
      asJestApp();

      await compositionRootGenerator(tree, { project: APP });

      expect(tree.exists(SPEC_FILE)).toBe(true);
      // The root's kernel import is commented out (TD-0022): the preset's
      // container entry is all its spec needs.
      expect(jestConfig()).toBe(JEST_CONFIG);
      expect(tree.read('jest.preset.js', 'utf-8')).toContain(
        CONTAINER_TRANSFORM_IGNORE_PATTERN,
      );
    });

    describe('in a vitest application', () => {
      it('imports the runner API it uses', async () => {
        asVitestApp();

        await compositionRootGenerator(tree, { project: APP });

        expect(spec()).toMatch(
          /^import \{ describe, expect, it \} from 'vitest';\n\nimport \{ BillingFacade \} from '@proj\/billing-contracts';\nimport \{ OrdersFacade \} from '@proj\/orders-contracts';\n\nimport \{ initAppContainer \} from '.\/composition-root';\n\n\/\*\*/,
        );
        expect(spec()).toContain(
          'expect(app.container.get(OrdersFacade.$)).toBeDefined();',
        );
        expect(spec()).toContain('app.dispose();');
        expect(specLines()).toEqual([]);
      });

      it('imports no runner API when the configuration makes it global', async () => {
        asVitestApp(
          VITEST_CONFIG.replace(
            "environment: 'node'",
            "globals: true, environment: 'node'",
          ),
        );

        await compositionRootGenerator(tree, { project: APP });

        expect(tree.exists(SPEC_FILE)).toBe(true);
        expect(spec()).not.toContain('vitest');
        expect(spec()).toContain(
          `import { initAppContainer } from './composition-root';`,
        );
      });

      it('is written for a vitest.config.* of its own', async () => {
        tree.write('apps/web/vitest.config.mts', 'export default {};\n');

        await compositionRootGenerator(tree, { project: APP });

        expect(spec()).toContain(
          `import { describe, expect, it } from 'vitest';`,
        );
      });

      it('touches no jest file', async () => {
        asVitestApp();
        tree.write('jest.preset.js', JEST_PRESET);

        await compositionRootGenerator(tree, { project: APP });

        expect(tree.read('jest.preset.js', 'utf-8')).toBe(JEST_PRESET);
      });
    });

    it('is not written without a test configuration, and one line says why', async () => {
      // A Vite config without a `test` block is a bundler config, not a runner.
      tree.write('apps/web/vite.config.ts', 'export default {};\n');

      await compositionRootGenerator(tree, { project: APP });

      expect(tree.exists(SPEC_FILE)).toBe(false);
      expect(specLines()).toHaveLength(1);
      expect(specLines()[0]).toContain(
        `web has no jest or vitest configuration: ${SPEC_FILE} was not written.`,
      );
    });

    it('leaves an existing spec byte-identical, and one line says so', async () => {
      const own = "it.todo('the application wrote this');\n";
      asJestApp();
      tree.write(SPEC_FILE, own);

      await compositionRootGenerator(tree, { project: APP });

      expect(tree.exists(ROOT_FILE)).toBe(true);
      expect(spec()).toBe(own);
      expect(specLines()).toHaveLength(1);
      expect(specLines()[0]).toContain(
        `${SPEC_FILE} already exists and was left untouched.`,
      );
      // What comes with the written spec does not come without it.
      expect(jestConfig()).toBe(JEST_CONFIG);
    });

    it('is not written beside a root that already exists', async () => {
      const own = '// the application wired this by hand\n';
      asJestApp();
      tree.write(ROOT_FILE, own);

      await compositionRootGenerator(tree, { project: APP });

      expect(read()).toBe(own);
      expect(tree.exists(SPEC_FILE)).toBe(false);
      expect(specLines()).toEqual([]);
      expect(jestConfig()).toBe(JEST_CONFIG);
    });

    it('is written beside the root of an application whose sourceRoot is its root', async () => {
      updateJson(tree, 'apps/web/project.json', (project) => ({
        ...project,
        sourceRoot: 'apps/web',
      }));
      asVitestApp();

      await compositionRootGenerator(tree, { project: APP });

      expect(tree.exists('apps/web/composition-root.ts')).toBe(true);
      expect(tree.exists('apps/web/composition-root.spec.ts')).toBe(true);
      expect(tree.exists(SPEC_FILE)).toBe(false);
    });

    it('names the emitted file in an application whose files are ES modules', async () => {
      writeJson(tree, 'apps/web/package.json', { name: 'web', type: 'module' });
      asVitestApp();

      await compositionRootGenerator(tree, { project: APP });

      expect(spec()).toContain(
        `import { initAppContainer } from './composition-root.js';`,
      );
    });

    it('resolves no facade of a domain the root loads for its features module only', async () => {
      // Hand-registered: `features` exports its module, `core` exports none.
      addProjectConfiguration(tree, '@proj/catalog-features', {
        root: 'libs/catalog/features',
        sourceRoot: 'libs/catalog/features/src',
        projectType: 'library',
        tags: ['scope:domain', 'domain:catalog', 'type:features'],
      });
      tree.write(
        'libs/catalog/features/src/index.ts',
        "export * from './lib/catalog-features.module';\n",
      );
      addProjectConfiguration(tree, '@proj/catalog-contracts', {
        root: 'libs/catalog/contracts',
        sourceRoot: 'libs/catalog/contracts/src',
        projectType: 'library',
        tags: ['scope:domain', 'domain:catalog', 'type:contracts'],
      });
      tree.write(
        'libs/catalog/contracts/src/index.ts',
        "export * from './lib/interfaces/catalog-facade.interface';\n",
      );
      writeJson(tree, 'apps/web/package.json', { name: 'web' });
      asVitestApp();

      await compositionRootGenerator(tree, { project: APP });

      expect(read()).toContain('catalogFeaturesModule');
      expect(spec()).not.toContain('CatalogFacade');
      expect(
        readJson(tree, 'apps/web/package.json').dependencies,
      ).not.toHaveProperty('@proj/catalog-contracts');
    });

    it('still builds the container and disposes in a workspace without domains', async () => {
      for (const [name, project] of getProjects(tree)) {
        if ((project.tags ?? []).some((tag) => tag.startsWith('domain:'))) {
          removeProjectConfiguration(tree, name);
        }
      }
      asVitestApp();

      await compositionRootGenerator(tree, { project: APP });

      expect(spec()).toContain(
        `it('builds the container and disposes', () => {`,
      );
      expect(spec()).toContain('const app = initAppContainer();');
      expect(spec()).toContain('app.dispose();');
      expect(spec()).not.toContain('Facade');
    });

    describe('the application manifest', () => {
      const dependencies = (): Record<string, string> =>
        readJson(tree, 'apps/web/package.json').dependencies ?? {};

      beforeEach(() => {
        tree.write('pnpm-lock.yaml', '');
        writeJson(tree, 'apps/web/package.json', { name: 'web' });
      });

      it('declares the contracts packages the spec imports through the workspace protocol', async () => {
        asVitestApp();

        await compositionRootGenerator(tree, { project: APP });

        expect(dependencies()['@proj/orders-contracts']).toBe('workspace:*');
        expect(dependencies()['@proj/billing-contracts']).toBe('workspace:*');
        // What the root imports is declared as before.
        expect(dependencies()['@proj/orders-core']).toBe('workspace:*');
        expect(dependencies().inversify).toBe('^8.0.0');
      });

      it('declares the runner nowhere and writes no ignoredDependencies', async () => {
        asVitestApp();

        await compositionRootGenerator(tree, { project: APP });

        const manifest = tree.read('apps/web/package.json', 'utf-8') ?? '';

        expect(manifest).not.toContain('vitest');
        expect(manifest).not.toContain('ignoredDependencies');
      });

      it('declares no contracts package when the spec is not written', async () => {
        await compositionRootGenerator(tree, { project: APP });

        expect(tree.exists(SPEC_FILE)).toBe(false);
        expect(dependencies()).not.toHaveProperty('@proj/orders-contracts');
        expect(dependencies()).not.toHaveProperty('@proj/billing-contracts');
      });

      it('is left unchanged by a second run', async () => {
        asVitestApp();
        await compositionRootGenerator(tree, { project: APP });
        const before = tree.read('apps/web/package.json', 'utf-8');
        const written = spec();

        await compositionRootGenerator(tree, { project: APP });

        expect(tree.read('apps/web/package.json', 'utf-8')).toBe(before);
        expect(spec()).toBe(written);
      });

      it('is not created for an application that has none', async () => {
        tree.delete('apps/web/package.json');
        asVitestApp();

        await compositionRootGenerator(tree, { project: APP });

        expect(tree.exists(SPEC_FILE)).toBe(true);
        expect(tree.exists('apps/web/package.json')).toBe(false);
      });
    });
  });

  describe('features by platform (TD-0020, TD-0021)', () => {
    const logged = (): string =>
      log.mock.calls.map((call) => String(call[0])).join('\n');
    const warned = (): string =>
      warn.mock.calls.map((call) => String(call[0])).join('\n');

    /** A hand-registered `features` library that exports its module. */
    const features = (
      context: string,
      folder: string,
      platform?: 'node' | 'web' | 'native',
    ): void => {
      const root = `libs/${context}/${folder}`;
      addProjectConfiguration(tree, `@proj/${context}-${folder}`, {
        root,
        sourceRoot: `${root}/src`,
        projectType: 'library',
        tags: [
          'scope:domain',
          `domain:${context}`,
          'type:features',
          ...(platform ? [`platform:${platform}`] : []),
        ],
      });
      tree.write(
        `${root}/src/index.ts`,
        `export * from './lib/${context}-features.module';\n`,
      );
    };

    const asNodeApp = (): void =>
      updateJson(tree, 'apps/web/project.json', (project) => ({
        ...project,
        targets: { serve: { executor: '@nx/js:node', options: {} } },
      }));
    const asNativeApp = (): void =>
      tree.write('apps/web/metro.config.js', 'module.exports = {};\n');
    const asWebApp = (): void =>
      tree.write('apps/web/vite.config.ts', 'export default {};\n');

    it('does not load a web features library into a Node application', async () => {
      await domain('orders', ['contracts', 'core', 'features']);
      writeJson(tree, 'apps/web/package.json', { name: 'web' });
      asNodeApp();
      log.mockClear();

      await compositionRootGenerator(tree, { project: APP });

      expect(read()).toContain('ordersCoreModule');
      expect(read()).toContain('startOrders(container)');
      expect(read()).not.toContain('ordersFeaturesModule');
      expect(read()).not.toContain('orders-features');
      expect(
        readJson(tree, 'apps/web/package.json').dependencies,
      ).not.toHaveProperty('@proj/orders-features');
      expect(logged()).toContain(
        'Not loaded into a platform:node application: @proj/orders-features (platform:web) (TD-0021).',
      );
    });

    it('loads a web features library into a browser application', async () => {
      await domain('orders', ['contracts', 'core', 'features']);
      asWebApp();

      await compositionRootGenerator(tree, { project: APP });

      expect(read()).toContain(
        `import { ordersFeaturesModule } from '@proj/orders-features'`,
      );
    });

    it.each([
      ['native', asNativeApp, '@proj/orders-features-native'],
      ['web', asWebApp, '@proj/orders-features-web'],
    ] as const)(
      'picks the features library of a %s application among several, whatever their order',
      async (_platform, asApp, expected) => {
        await domain('orders');
        // The registration order is the same in both cases, so "the last one
        // read wins" would satisfy only one of them.
        features('orders', 'features-web', 'web');
        features('orders', 'features-native', 'native');
        asApp();

        await compositionRootGenerator(tree, { project: APP });

        expect(read()).toContain(
          `import { ordersFeaturesModule } from '${expected}'`,
        );
        expect(read().match(/ordersFeaturesModule } from/g)).toHaveLength(1);
        expect(read().match(/ordersFeaturesModule,/g)).toHaveLength(1);
      },
    );

    it('prefers the library tagged with the application platform over a platform-free one', async () => {
      await domain('orders');
      features('orders', 'features');
      features('orders', 'features-native', 'native');
      asNativeApp();

      await compositionRootGenerator(tree, { project: APP });

      expect(read()).toContain(
        `import { ordersFeaturesModule } from '@proj/orders-features-native'`,
      );
    });

    it('loads a platform-free features library into any application', async () => {
      await domain('orders');
      features('orders', 'features');
      asNodeApp();

      await compositionRootGenerator(tree, { project: APP });

      expect(read()).toContain(
        `import { ordersFeaturesModule } from '@proj/orders-features'`,
      );
    });

    it('follows a platform tag the application already carries', async () => {
      await domain('orders', ['contracts', 'core', 'features']);
      updateJson(tree, 'apps/web/project.json', (project) => ({
        ...project,
        tags: ['platform:node'],
      }));

      await compositionRootGenerator(tree, { project: APP });

      expect(read()).not.toContain('ordersFeaturesModule');
    });

    it('leaves out a context whose only module is for another platform', async () => {
      features('catalog', 'features-native', 'native');
      asWebApp();

      await compositionRootGenerator(tree, { project: APP });

      expect(read()).not.toContain('catalog');
    });

    it('loads the only features library when nothing classifies the application', async () => {
      await domain('orders', ['contracts', 'core', 'features']);

      await compositionRootGenerator(tree, { project: APP });

      expect(read()).toContain('ordersFeaturesModule');
    });

    it('loads none of several features libraries when nothing classifies the application, and says so', async () => {
      await domain('orders');
      features('orders', 'features-web', 'web');
      features('orders', 'features-native', 'native');
      warn.mockClear();

      await compositionRootGenerator(tree, { project: APP });

      expect(read()).toContain('ordersCoreModule');
      expect(read()).not.toContain('ordersFeaturesModule');
      expect(warned()).toContain(
        'orders has several features libraries — @proj/orders-features-native (platform:native), @proj/orders-features-web (platform:web) — and the application carries no platform tag: none was loaded.',
      );
    });

    it('names a module of the right platform as missing from an existing root', async () => {
      await domain('orders', ['contracts', 'core', 'features']);
      asNodeApp();
      tree.write(ROOT_FILE, '// the application wiring\n');
      warn.mockClear();

      await compositionRootGenerator(tree, { project: APP });

      expect(warned()).toContain('ordersCoreModule');
      expect(warned()).not.toContain('ordersFeaturesModule');
    });
  });

  describe('an application whose sourceRoot is its root', () => {
    // `@nx/next:application` and `@nx/remix:application` register
    // `sourceRoot === root`; the file must land where the existence check looks.
    const FLAT_ROOT_FILE = 'apps/site/composition-root.ts';

    beforeEach(() => {
      addProjectConfiguration(tree, 'site', {
        root: 'apps/site',
        sourceRoot: 'apps/site',
        projectType: 'application',
      });
    });

    it('writes the root next to the sources, not under src/', async () => {
      await domain('orders');

      await compositionRootGenerator(tree, { project: 'site' });

      expect(tree.exists(FLAT_ROOT_FILE)).toBe(true);
      expect(tree.exists('apps/site/src/composition-root.ts')).toBe(false);
      expect(tree.read(FLAT_ROOT_FILE, 'utf-8')).toContain('ordersCoreModule');
    });

    it('leaves a hand-edited root untouched on a second run', async () => {
      await domain('orders');
      await compositionRootGenerator(tree, { project: 'site' });
      tree.write(
        FLAT_ROOT_FILE,
        'export const initAppContainer = () => ordersCoreModule; // mine\n',
      );
      await domain('billing');

      await compositionRootGenerator(tree, { project: 'site' });

      expect(tree.read(FLAT_ROOT_FILE, 'utf-8')).toContain('// mine');
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('billingCoreModule'),
      );
    });
  });

  describe('the application tsconfigs (TD-0017)', () => {
    const APP_TSCONFIG = 'apps/web/tsconfig.app.json';

    it('lets an app that inherits commonjs and the node resolution find inversify', async () => {
      // An Nx 22 Node application: `module: commonjs` in its own config,
      // `moduleResolution: node` from the base, which cannot read `exports`.
      updateJson(tree, 'tsconfig.base.json', (json) => {
        json.compilerOptions = {
          ...json.compilerOptions,
          moduleResolution: 'node',
        };
        return json;
      });
      writeJson(tree, 'apps/web/tsconfig.json', {
        extends: '../../tsconfig.base.json',
      });
      writeJson(tree, APP_TSCONFIG, {
        extends: './tsconfig.json',
        compilerOptions: { module: 'commonjs', types: ['node'] },
      });
      await domain('orders');

      await compositionRootGenerator(tree, { project: APP });

      expect(readJson(tree, APP_TSCONFIG).compilerOptions).toEqual(
        expect.objectContaining({
          module: 'nodenext',
          moduleResolution: 'nodenext',
          experimentalDecorators: true,
          emitDecoratorMetadata: true,
          types: ['node'],
        }),
      );
    });

    it('leaves the tsconfigs of an app whose root already exists alone', async () => {
      writeJson(tree, APP_TSCONFIG, {
        compilerOptions: { module: 'commonjs' },
      });
      tree.write(ROOT_FILE, 'export const initAppContainer = () => 1;\n');

      await compositionRootGenerator(tree, { project: APP });

      expect(readJson(tree, APP_TSCONFIG)).toEqual({
        compilerOptions: { module: 'commonjs' },
      });
    });
  });

  describe('an existing root', () => {
    it('is left untouched, with a warning naming the modules it does not load', async () => {
      await domain('orders');
      await domain('billing');
      tree.write(
        ROOT_FILE,
        'export const initAppContainer = () => 1; // mine\n',
      );
      // Pretend the hand-written root already loads billing.
      tree.write(
        ROOT_FILE,
        'export const initAppContainer = () => billingCoreModule; // mine\n',
      );

      await compositionRootGenerator(tree, { project: APP });

      expect(read()).toContain('// mine');
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('ordersCoreModule'),
      );
      expect(warn).not.toHaveBeenCalledWith(
        expect.stringContaining('billingCoreModule'),
      );
    });
  });

  describe('mounting snippet', () => {
    it('shows DIProvider for the React presets', async () => {
      await compositionRootGenerator(tree, {
        project: APP,
        preset: 'react-native',
      });

      expect(log).toHaveBeenCalledWith(expect.stringContaining('DIProvider'));
    });

    it('shows the plugin for Vue', async () => {
      await compositionRootGenerator(tree, { project: APP, preset: 'vue' });

      expect(log).toHaveBeenCalledWith(
        expect.stringContaining('use(diPlugin, { container: app.container })'),
      );
    });

    it('shows provideContainer, ahead of the root element, for Lit', async () => {
      await compositionRootGenerator(tree, { project: APP, preset: 'lit' });

      expect(log).toHaveBeenCalledWith(
        expect.stringContaining(
          'provideContainer(document.body, app.container)',
        ),
      );
      expect(log).toHaveBeenCalledWith(
        expect.stringContaining("await import('./app-root')"),
      );
    });
  });

  describe('tags and boundaries (TD-0018)', () => {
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

    // The AST helpers write the rule options as JSON, so either quote may appear.
    const entry = (tag: string): RegExp =>
      new RegExp(`["']?sourceTag["']?: ["']${tag}["']`, 'g');

    const tagsOf = (file = 'apps/web/project.json'): string[] =>
      readJson<{ tags?: string[] }>(tree, file).tags ?? [];

    it('tags the application type:app once, however often it runs', async () => {
      await compositionRootGenerator(tree, { project: APP });
      await compositionRootGenerator(tree, { project: APP });

      expect(tagsOf().filter((tag) => tag === 'type:app')).toHaveLength(1);
    });

    it('writes into package.json nx.tags when the app keeps its tags there', async () => {
      updateJson(tree, 'package.json', (pkg) => ({
        ...pkg,
        workspaces: ['apps/*'],
      }));
      writeJson(tree, 'apps/api/package.json', {
        name: 'api',
        nx: { projectType: 'application', tags: ['scope:x'] },
      });

      await compositionRootGenerator(tree, { project: 'api' });

      const manifest = readJson<{ nx: { tags: string[] } }>(
        tree,
        'apps/api/package.json',
      );
      expect(manifest.nx.tags[0]).toBe('scope:x');
      expect(manifest.nx.tags).toContain('type:app');
      expect(tree.exists('apps/api/project.json')).toBe(false);
    });

    it('takes a TS-solution application without a projectType for an application (its tsconfig.app.json)', async () => {
      updateJson(tree, 'package.json', (pkg) => ({
        ...pkg,
        workspaces: ['apps/*'],
      }));
      writeJson(tree, 'apps/api/package.json', {
        name: 'api',
        nx: { tags: ['scope:x'] },
      });
      writeJson(tree, 'apps/api/tsconfig.app.json', { compilerOptions: {} });

      await compositionRootGenerator(tree, { project: 'api' });

      expect(tree.exists('apps/api/src/composition-root.ts')).toBe(true);
    });

    it('still rejects a TS-solution library without a projectType (its tsconfig.lib.json)', async () => {
      updateJson(tree, 'package.json', (pkg) => ({
        ...pkg,
        workspaces: ['libs/*'],
      }));
      writeJson(tree, 'libs/util/package.json', { name: 'util', nx: {} });
      writeJson(tree, 'libs/util/tsconfig.lib.json', { compilerOptions: {} });

      await expect(
        compositionRootGenerator(tree, { project: 'util' }),
      ).rejects.toThrow('is a library, not an application');
    });

    it('writes the type:app constraint and the platform entries into the ESLint config', async () => {
      tree.write('eslint.config.mjs', 'export default [];\n');

      await compositionRootGenerator(tree, { project: APP });

      const config = tree.read('eslint.config.mjs', 'utf-8') ?? '';
      expect(config).toMatch(entry('type:app'));
      for (const tag of APP_DEP_CONSTRAINT.onlyDependOnLibsWithTags ?? []) {
        expect(config).toMatch(new RegExp(`["']${tag}["']`));
      }
      // The application binds config ports, so its list names them (TD-0024).
      const appList = depConstraintsOf(config, 'type:app')[0]
        ?.onlyDependOnLibsWithTags;
      expect(appList).toBeDefined();
      expect(appList).toContain('type:ports');
      expect(config).toMatch(entry('platform:web'));
      expect(config).toMatch(entry('platform:native'));
      expect(config).toMatch(entry('platform:node'));
      expect(config).toContain('notDependOnLibsWithTags');
    });

    it('keeps the keys a workspace added to a platform entry', async () => {
      tree.write(
        'eslint.config.mjs',
        `export default [
  {
    files: ['**/*.ts'],
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        {
          depConstraints: [
            {
              sourceTag: 'platform:web',
              notDependOnLibsWithTags: ['platform:node'],
              bannedExternalImports: ['fs'],
            },
          ],
        },
      ],
    },
  },
];
`,
      );

      await compositionRootGenerator(tree, { project: APP });

      const config = tree.read('eslint.config.mjs', 'utf-8') ?? '';
      expect(config).toContain('bannedExternalImports');
      expect(config).toMatch(entry('type:app'));
      expect(config.match(entry('platform:web'))).toHaveLength(1);
    });

    it('warns once and writes no ESLint config when the workspace has none', async () => {
      await compositionRootGenerator(tree, { project: APP });

      const eslintWarnings = warn.mock.calls
        .map((call) => String(call[0]))
        .filter((message) =>
          message.includes('No supported ESLint config found'),
        );
      expect(eslintWarnings).toHaveLength(1);
      expect(
        tree.children('').filter((file) => file.startsWith('eslint.config')),
      ).toEqual([]);
      expect(tagsOf()).toContain('type:app');
    });

    it('changes nothing on a second run', async () => {
      tree.write('eslint.config.mjs', 'export default [];\n');
      tree.write('apps/web/vite.config.ts', 'export default {};\n');

      await compositionRootGenerator(tree, { project: APP });
      const project = tree.read('apps/web/project.json', 'utf-8');
      const config = tree.read('eslint.config.mjs', 'utf-8');

      await compositionRootGenerator(tree, { project: APP });

      expect(tree.read('apps/web/project.json', 'utf-8')).toBe(project);
      expect(tree.read('eslint.config.mjs', 'utf-8')).toBe(config);
    });
  });

  describe('platform tag (TD-0021)', () => {
    const tags = (): string[] =>
      readJson<{ tags?: string[] }>(tree, 'apps/web/project.json').tags ?? [];
    const warned = (): string =>
      warn.mock.calls.map((call) => String(call[0])).join('\n');

    it('tags a React Native app platform:native', async () => {
      tree.write('apps/web/metro.config.js', 'module.exports = {};\n');

      await compositionRootGenerator(tree, { project: APP });

      expect(tags()).toEqual(['type:app', 'platform:native']);
    });

    it('tags a browser app platform:web', async () => {
      tree.write('apps/web/vite.config.ts', 'export default {};\n');

      await compositionRootGenerator(tree, { project: APP });

      expect(tags()).toEqual(['type:app', 'platform:web']);
    });

    it('tags a Node app platform:node', async () => {
      updateJson(tree, 'apps/web/project.json', (project) => ({
        ...project,
        targets: { serve: { executor: '@nx/js:node', options: {} } },
      }));

      await compositionRootGenerator(tree, { project: APP });

      expect(tags()).toEqual(['type:app', 'platform:node']);
    });

    it('falls back to the preset when the configuration shows no sign', async () => {
      await compositionRootGenerator(tree, { project: APP, preset: 'react' });

      expect(tags()).toEqual(['type:app', 'platform:web']);
    });

    it('adds no platform tag to an app it cannot classify, and says which to add', async () => {
      await compositionRootGenerator(tree, { project: APP });

      expect(tags()).toEqual(['type:app']);
      expect(warned()).toContain('platform:node');
      expect(warned()).toContain('platform:web');
      expect(warned()).toContain('platform:native');
    });

    it('keeps an existing platform tag and only reports a disagreeing configuration', async () => {
      updateJson(tree, 'apps/web/project.json', (project) => ({
        ...project,
        tags: ['platform:web'],
      }));
      tree.write('apps/web/metro.config.js', 'module.exports = {};\n');

      await compositionRootGenerator(tree, { project: APP });

      expect(tags()).toEqual(['platform:web', 'type:app']);
      expect(warned()).toContain('keeps platform:web');
      expect(warned()).toContain('platform:native');
    });
  });

  describe('node:* block (TD-0021)', () => {
    const originalFlatConfig = process.env.ESLINT_USE_FLAT_CONFIG;
    const APP_CONFIG = 'apps/web/eslint.config.mjs';
    const APP_CONFIG_TEXT = `import baseConfig from '../../eslint.config.mjs';

export default [...baseConfig];
`;
    // The AST helpers write the rule options as JSON, so either quote may appear.
    const NODE_GROUP = /["']?group["']?: \[\s*["']node:\*["']\s*\]/g;

    const appConfig = (): string => tree.read(APP_CONFIG, 'utf-8') ?? '';
    const logged = (): string =>
      log.mock.calls.map((call) => String(call[0])).join('\n');

    beforeEach(() => {
      process.env.ESLINT_USE_FLAT_CONFIG = 'true';
      tree.write('eslint.config.mjs', 'export default [];\n');
      tree.write(APP_CONFIG, APP_CONFIG_TEXT);
    });

    afterEach(() => {
      if (originalFlatConfig === undefined) {
        delete process.env.ESLINT_USE_FLAT_CONFIG;
      } else {
        process.env.ESLINT_USE_FLAT_CONFIG = originalFlatConfig;
      }
    });

    it('adds the block to the config of a browser app', async () => {
      tree.write('apps/web/vite.config.ts', 'export default {};\n');

      await compositionRootGenerator(tree, { project: APP });

      expect(appConfig().match(NODE_GROUP)).toHaveLength(1);
      expect(appConfig()).toContain('(TD-0021)');
    });

    it('adds the block to the config of a React Native app', async () => {
      tree.write('apps/web/metro.config.js', 'module.exports = {};\n');

      await compositionRootGenerator(tree, { project: APP });

      expect(appConfig().match(NODE_GROUP)).toHaveLength(1);
      expect(appConfig()).toContain('(TD-0021)');
    });

    it('adds the block to an app already tagged platform:web', async () => {
      updateJson(tree, 'apps/web/project.json', (project) => ({
        ...project,
        tags: ['platform:web'],
      }));

      await compositionRootGenerator(tree, { project: APP });

      expect(appConfig().match(NODE_GROUP)).toHaveLength(1);
    });

    it('adds no node:* block to the config of a Node app', async () => {
      updateJson(tree, 'apps/web/project.json', (project) => ({
        ...project,
        targets: { serve: { executor: '@nx/js:node', options: {} } },
      }));

      await compositionRootGenerator(tree, { project: APP });

      expect(appConfig().match(NODE_GROUP)).toBeNull();
    });

    it('adds no node:* block to the config of an unclassified app', async () => {
      await compositionRootGenerator(tree, { project: APP });

      expect(appConfig().match(NODE_GROUP)).toBeNull();
    });

    it('creates no config for a web app without one, and says so', async () => {
      tree.delete(APP_CONFIG);
      tree.write('apps/web/vite.config.ts', 'export default {};\n');

      await compositionRootGenerator(tree, { project: APP });

      expect(
        tree.children('apps/web').filter((f) => f.startsWith('eslint.config')),
      ).toEqual([]);
      expect(logged()).toContain(
        'web has no ESLint config: the TD-0021 node:* block was not added.',
      );
    });

    it('changes nothing on a second run', async () => {
      tree.write('apps/web/vite.config.ts', 'export default {};\n');

      await compositionRootGenerator(tree, { project: APP });
      const config = appConfig();

      await compositionRootGenerator(tree, { project: APP });

      expect(appConfig()).toBe(config);
      expect(appConfig().match(NODE_GROUP)).toHaveLength(1);
    });
  });

  describe('lint rule keys (TD-0028)', () => {
    const originalFlatConfig = process.env.ESLINT_USE_FLAT_CONFIG;
    const APP_CONFIG = 'apps/web/eslint.config.mjs';
    const APP_CONFIG_TEXT = `import baseConfig from '../../eslint.config.mjs';

export default [...baseConfig];
`;

    /** The `@tactical-ddd/*` rules of each block of the app's config that has any. */
    const tacticalBlocks = (): Array<Record<string, unknown>> => {
      const blocks: Array<Record<string, unknown>> = [];
      lintConfigHasOverride(tree, 'apps/web', (override) => {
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

    const applicationKeys = (): Record<string, unknown> =>
      Object.fromEntries(
        ruleKeysFor('application').map((key) => [key, 'error']),
      );

    const devDependencies = (): Record<string, string> =>
      readJson<{ devDependencies?: Record<string, string> }>(
        tree,
        'package.json',
      ).devDependencies ?? {};

    const logged = (): string =>
      log.mock.calls.map((call) => String(call[0])).join('\n');

    const ROOT_NO_CONFIG_WARNING = `No supported ESLint config in the workspace root — the ${PLUGIN_PACKAGE} plugin was not added`;

    beforeEach(() => {
      process.env.ESLINT_USE_FLAT_CONFIG = 'true';
      tree.write('eslint.config.mjs', 'export default [];\n');
      tree.write(APP_CONFIG, APP_CONFIG_TEXT);
    });

    afterEach(() => {
      if (originalFlatConfig === undefined) {
        delete process.env.ESLINT_USE_FLAT_CONFIG;
      } else {
        process.env.ESLINT_USE_FLAT_CONFIG = originalFlatConfig;
      }
    });

    it("gives the app config one block of the application keys as 'error'", async () => {
      await compositionRootGenerator(tree, { project: APP });

      expect(tacticalBlocks()).toEqual([applicationKeys()]);
    });

    it('declares the plugin in the root devDependencies', async () => {
      await compositionRootGenerator(tree, { project: APP });

      expect(devDependencies()[PLUGIN_PACKAGE]).toEqual(expect.any(String));
    });

    it('keeps a range the workspace already declares', async () => {
      updateJson(tree, 'package.json', (pkg) => ({
        ...pkg,
        devDependencies: { ...pkg.devDependencies, [PLUGIN_PACKAGE]: '1.2.3' },
      }));

      await compositionRootGenerator(tree, { project: APP });

      expect(devDependencies()[PLUGIN_PACKAGE]).toBe('1.2.3');
    });

    it("keeps a key the app set to 'off' and says so", async () => {
      const [off] = ruleKeysFor('application');
      tree.write(
        APP_CONFIG,
        `import baseConfig from '../../eslint.config.mjs';

export default [
  ...baseConfig,
  { files: ['**/*.ts'], rules: { '${off}': 'off' } },
];
`,
      );

      await compositionRootGenerator(tree, { project: APP });

      const blocks = tacticalBlocks();
      expect(blocks).toContainEqual({ [off]: 'off' });
      expect(
        blocks.flatMap((rules) => Object.keys(rules)).filter((k) => k === off),
      ).toHaveLength(1);
      expect(Object.assign({}, ...blocks)).toEqual({
        ...applicationKeys(),
        [off]: 'off',
      });
      expect(logged()).toContain(`kept ${off} as written (TD-0028)`);
    });

    it('registers the plugin in a root config without it', async () => {
      expect(hasTacticalPlugin(tree)).toBe(false);

      await compositionRootGenerator(tree, { project: APP });

      expect(hasTacticalPlugin(tree)).toBe(true);
      expect(tree.read('eslint.config.mjs', 'utf-8')).toMatch(
        new RegExp(`["']${PLUGIN_PACKAGE}["']`),
      );
    });

    it('adds no key and registers nothing for an app without a config, and says so', async () => {
      tree.delete(APP_CONFIG);

      await compositionRootGenerator(tree, { project: APP });

      expect(
        tree.children('apps/web').filter((f) => f.startsWith('eslint.config')),
      ).toEqual([]);
      expect(hasTacticalPlugin(tree)).toBe(false);
      expect(devDependencies()).not.toHaveProperty([PLUGIN_PACKAGE]);
      expect(logged()).toContain(
        'web has no ESLint config: the TD-0028 keys were not added.',
      );
    });

    it('still writes the app keys and warns once when the workspace root has no config', async () => {
      tree.delete('eslint.config.mjs');

      await compositionRootGenerator(tree, { project: APP });

      expect(tacticalBlocks()).toEqual([applicationKeys()]);
      expect(hasTacticalPlugin(tree)).toBe(false);
      expect(
        warn.mock.calls
          .map((call) => String(call[0]))
          .filter((message) => message.includes(ROOT_NO_CONFIG_WARNING)),
      ).toHaveLength(1);
    });

    it('changes no config and no manifest on a second run', async () => {
      const files = ['eslint.config.mjs', APP_CONFIG, 'package.json'];
      await compositionRootGenerator(tree, { project: APP });
      const first = files.map((file) => tree.read(file, 'utf-8'));

      await compositionRootGenerator(tree, { project: APP });

      expect(files.map((file) => tree.read(file, 'utf-8'))).toEqual(first);
    });
  });

  describe('validation', () => {
    it('rejects a project that does not exist', async () => {
      await expect(
        compositionRootGenerator(tree, { project: 'missing' }),
      ).rejects.toThrow('Project "missing" does not exist');
    });

    it('rejects a library project', async () => {
      await domain('orders');

      await expect(
        compositionRootGenerator(tree, { project: '@proj/orders-core' }),
      ).rejects.toThrow('not an application');
    });
  });
});
