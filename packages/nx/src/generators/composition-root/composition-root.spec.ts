import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import {
  addProjectConfiguration,
  readJson,
  Tree,
  updateJson,
  writeJson,
} from '@nx/devkit';

import { compositionRootGenerator } from './composition-root';
import { domainGenerator } from '../domain/domain';
import { DomainGeneratorSchema } from '../domain/schema';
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

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    tree.write(
      'libs/shared/contracts/package.json',
      JSON.stringify({ name: '@proj/shared-contracts' }),
    );
    addProjectConfiguration(tree, APP, {
      root: 'apps/web',
      sourceRoot: 'apps/web/src',
      projectType: 'application',
    });
    log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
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
        /^import \{ Container \} from 'inversify';\nimport \{ billingCoreModule, startBilling \} from '@proj\/billing-core';\nimport \{ ordersCoreModule, startOrders \} from '@proj\/orders-core';\nimport \{ ordersFeaturesModule \} from '@proj\/orders-features';\n\nexport type AppContainer/,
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

    it('returns an idempotent dispose that runs the disposers in reverse', () => {
      const content = read();

      expect(content).toContain('dispose: () => {');
      expect(content).toContain('if (disposed) {');
      expect(content).toContain(
        '[...disposers].reverse().forEach((dispose) => dispose())',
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
