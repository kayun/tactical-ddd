import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import {
  Tree,
  readJson,
  readProjectConfiguration,
  updateJson,
  writeJson,
} from '@nx/devkit';

import { ensureTypescript } from '@nx/js/internal';

import { domainGenerator } from './domain';
import { DomainGeneratorSchema } from './schema';
import { LibraryScope, LibraryType } from '../../types';

// Prettier v3 ships as ESM behind a CJS shim whose top-level `import()` throws
// under jest's VM. The delegated `@nx/js` generator loads it eagerly via
// `ensurePackage('prettier')`. Stub it so neither `require` nor `import`
// evaluates the real shim; the no-op formatter is irrelevant to these tests.
jest.mock('prettier', () => ({
  __esModule: true,
  resolveConfig: async () => ({}),
  getFileInfo: async () => ({ ignored: false, inferredParser: 'typescript' }),
  format: async (content: string) => content,
}));

// Under the `react-native` preset the domain generator delegates ui/features to
// `@nx/react-native`'s library generator (loaded on demand via `ensurePackage`).
// Running the real generator in-memory is heavy and environment-sensitive, so
// stub it and assert on *how* the domain generator drives it — mirroring how the
// React web path is left to react-runtime.spec + the e2e suite. The stub returns
// a no-op install callback, matching the real generator's `GeneratorCallback`.
const mockReactNativeLibraryGenerator = jest.fn(
  async (_tree: Tree, _options: unknown) => () => undefined as void,
);
jest.mock('@nx/react-native', () => ({
  __esModule: true,
  reactNativeLibraryGenerator: mockReactNativeLibraryGenerator,
}));

// Same treatment for the `vue` preset, which delegates ui/features to
// `@nx/vue`'s library generator (also loaded on demand via `ensurePackage`).
const mockVueLibraryGenerator = jest.fn(
  async (_tree: Tree, _options: unknown) => () => undefined as void,
);
jest.mock('@nx/vue', () => ({
  __esModule: true,
  libraryGenerator: mockVueLibraryGenerator,
}));

// And for the `react` (web) preset: the runtime policy is unit-tested against
// `reactRuntimeDependencies` (react-runtime.spec.ts) and the real generator by
// the e2e suite; here the stub lets the features scaffolding be asserted.
const mockReactLibraryGenerator = jest.fn(
  async (): Promise<() => void> => () => undefined,
);
// The ESLint plugins `@nx/react` pins for the `flat/react` config — the
// generator reads the list from the plugin, so the stub carries one too.
const REACT_ESLINT_PLUGINS = {
  'eslint-plugin-import': '2.31.0',
  'eslint-plugin-jsx-a11y': '6.10.1',
  'eslint-plugin-react': '7.35.0',
  'eslint-plugin-react-hooks': '5.0.0',
};
// What Nx 24.1 resolves instead for a workspace on ESLint 10, which has no
// release of `eslint-plugin-import`.
const REACT_ESLINT_10_PLUGINS = {
  'eslint-plugin-import-x': '^4.17.1',
  'eslint-plugin-react-hooks': '7.1.1',
};
// A mutable module object, so a test can give the stub the resolver only
// `@nx/react` >= 24.1 exports.
const mockReactPlugin: Record<string, unknown> = {
  __esModule: true,
  libraryGenerator: mockReactLibraryGenerator,
  extraEslintDependencies: {
    dependencies: {},
    devDependencies: REACT_ESLINT_PLUGINS,
  },
};
jest.mock('@nx/react', () => mockReactPlugin);

const ESLINT_CONFIG = 'eslint.config.mjs';

const ROOT_ESLINT_WITH_RULE = `import nx from '@nx/eslint-plugin';

export default [
  {
    files: ['**/*.ts', '**/*.js'],
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        {
          enforceBuildableLibDependency: true,
          allow: ['^.*/eslint(\\\\.base)?\\\\.config\\\\.[cm]?[jt]s$'],
          depConstraints: [],
        },
      ],
    },
  },
];
`;

describe('domain generator', () => {
  let tree: Tree;

  const baseOptions: DomainGeneratorSchema = {
    name: 'orders',
    directory: 'libs/orders',
    layers: ['contracts', 'core'],
    preset: 'none',
    linter: 'eslint',
    unitTestRunner: 'jest',
    bundler: 'tsc',
    prefix: '',
  };

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    tree.write(ESLINT_CONFIG, ROOT_ESLINT_WITH_RULE);
    // Seed the shared kernel so the implicit-existence warning stays quiet
    // unless a test deliberately removes it.
    tree.write(
      'libs/shared/contracts/package.json',
      JSON.stringify({ name: 'shared-contracts' }),
    );
  });

  describe('layer scaffolding', () => {
    it('generates the requested layer libraries', async () => {
      await domainGenerator(tree, baseOptions);

      expect(tree.exists('libs/orders/contracts/package.json')).toBe(true);
      expect(tree.exists('libs/orders/core/package.json')).toBe(true);
    });

    it('does not generate unselected layers', async () => {
      await domainGenerator(tree, baseOptions);

      expect(tree.exists('libs/orders/ui/package.json')).toBe(false);
      expect(tree.exists('libs/orders/features/package.json')).toBe(false);
    });

    it('tags each layer with scope:domain, the domain tag and its type', async () => {
      await domainGenerator(tree, baseOptions);

      expect(readProjectConfiguration(tree, 'orders-contracts').tags).toEqual(
        expect.arrayContaining([
          LibraryScope.Domain,
          'domain:orders',
          LibraryType.Contracts,
        ]),
      );
      expect(readProjectConfiguration(tree, 'orders-core').tags).toEqual(
        expect.arrayContaining([
          LibraryScope.Domain,
          'domain:orders',
          LibraryType.Core,
        ]),
      );
    });

    it('tags the features layer type:features, never type:ui', async () => {
      await domainGenerator(tree, { ...baseOptions, layers: ['features'] });

      const tags = readProjectConfiguration(tree, 'orders-features').tags ?? [];

      expect(tags).toContain(LibraryType.Features);
      expect(tags).not.toContain(LibraryType.Ui);
    });

    it('applies the organization prefix to the library names', async () => {
      await domainGenerator(tree, { ...baseOptions, prefix: '@my-org' });

      expect(
        readProjectConfiguration(tree, '@my-org/orders-contracts'),
      ).toBeDefined();
    });
  });

  describe('module boundaries', () => {
    it('injects a per-domain constraint confining the domain to itself, shared and public contracts', async () => {
      await domainGenerator(tree, baseOptions);

      const config = tree.read(ESLINT_CONFIG, 'utf-8') ?? '';

      // The base config starts with empty depConstraints, so these tags can only
      // come from the per-domain constraint the generator injects.
      expect(config).toContain('domain:orders');
      expect(config).toContain('scope:shared');
      // Published-language: a domain may import other domains' public contracts.
      expect(config).toContain('type:contracts');
    });
  });

  describe('core clean architecture layering', () => {
    it('scaffolds the default domain, application and infrastructure folders', async () => {
      await domainGenerator(tree, baseOptions);

      // The empty layers are kept in version control with a `.gitkeep`; the
      // application layer instead ships the generated facade (asserted below).
      expect(tree.exists('libs/orders/core/src/lib/domain/.gitkeep')).toBe(
        true,
      );
      expect(
        tree.exists('libs/orders/core/src/lib/infrastructure/.gitkeep'),
      ).toBe(true);
      expect(tree.exists('libs/orders/core/src/lib/application')).toBe(true);
    });

    it('restricts cross-layer imports in the core library ESLint config', async () => {
      await domainGenerator(tree, baseOptions);

      const config =
        tree.read('libs/orders/core/eslint.config.mjs', 'utf-8') ?? '';

      expect(config).toContain('no-restricted-imports');
      expect(config).toContain('src/lib/domain/**/*.ts');
      expect(config).toContain('src/lib/application/**/*.ts');
      expect(config).toContain('Clean Architecture violation');
    });
  });

  /** Types the facade templates may use from the runtime kernel. */
  const KERNEL_TYPES = ['Facade', 'Query', 'Watch', 'Command', 'Outcome'];

  /** Names of the zero-argument methods a generated facade declares. */
  const methodNames = (source: string): string[] =>
    [...source.matchAll(/^\s*(\w+)\(\):/gm)].map(([, name]) => name);

  /**
   * Kernel types a generated file references without importing them. Compares
   * against the body only, so the import list itself never counts as a use.
   */
  const missingKernelImports = (source: string): string[] => {
    const importList =
      /import type \{([^}]+)\} from '@tactical-ddd\/core'/.exec(source)?.[1] ??
      '';
    const imported = importList.split(',').map((name) => name.trim());
    const body = source.replace(/import type \{[^}]+\} from '[^']+';/g, '');

    return KERNEL_TYPES.filter(
      (type) =>
        new RegExp(`\\b${type}\\b`).test(body) && !imported.includes(type),
    );
  };

  describe('facade scaffolding', () => {
    // `names('<domain>Facade').className` — e.g. orders → OrdersFacade.
    const FACADE = 'OrdersFacade';

    it('generates the facade type (with a DI token) in the contracts library', async () => {
      await domainGenerator(tree, baseOptions);

      const iface = tree.read(
        'libs/orders/contracts/src/lib/interfaces/orders-facade.interface.ts',
        'utf-8',
      );

      // A type alias, not an interface: `Facade` composes the declared groups,
      // and an interface body would be a place to add a fourth, ungrouped method.
      expect(iface).toContain(`export type ${FACADE} = Facade<{`);
      // The paired const carries a Symbol DI token for the type, typed so a
      // resolution site needs no generic (TD-0017).
      expect(iface).toContain(
        `Symbol.for('${FACADE}') as ServiceIdentifier<${FACADE}>`,
      );
      expect(iface).toContain(
        `import type { ServiceIdentifier } from 'inversify'`,
      );
    });

    it('declares the container as a dependency of the contracts library', async () => {
      // A type-only import, but `@nx/dependency-checks` counts it.
      await domainGenerator(tree, baseOptions);

      const dependencies =
        readJson(tree, 'libs/orders/contracts/package.json').dependencies ?? {};

      expect(dependencies).toHaveProperty('inversify');
    });

    it('declares one method of each kind, in its own group', async () => {
      await domainGenerator(tree, baseOptions);

      const iface =
        tree.read(
          'libs/orders/contracts/src/lib/interfaces/orders-facade.interface.ts',
          'utf-8',
        ) ?? '';

      // Each group is constrained to a return shape, so the scaffold shows the
      // kernel's vocabulary rather than leaving the kind to be inferred later.
      expect(iface).toContain('queries: {');
      expect(iface).toContain('query(): Query<unknown>;');
      expect(iface).toContain('watches: {');
      expect(iface).toContain('watch(): Watch<unknown>;');
      expect(iface).toContain('commands: {');
      expect(iface).toContain('command(): Command;');
    });

    it('imports every kernel type the facade type uses', async () => {
      // A type used but not imported makes the generated library fail to
      // compile, and no unit test of the generator would notice otherwise.
      await domainGenerator(tree, baseOptions);

      const iface =
        tree.read(
          'libs/orders/contracts/src/lib/interfaces/orders-facade.interface.ts',
          'utf-8',
        ) ?? '';

      expect(missingKernelImports(iface)).toEqual([]);
    });

    it('declares the kernel as a dependency of the contracts library', async () => {
      await domainGenerator(tree, baseOptions);

      const dependencies =
        readJson(tree, 'libs/orders/contracts/package.json').dependencies ?? {};

      expect(dependencies).toHaveProperty('@tactical-ddd/core');
    });

    it('barrel-exports the facade interface from the contracts library', async () => {
      await domainGenerator(tree, baseOptions);

      const barrel =
        tree.read('libs/orders/contracts/src/index.ts', 'utf-8') ?? '';

      expect(barrel).toContain('orders-facade.interface');
    });

    it('generates a facade implementation in the core application layer', async () => {
      await domainGenerator(tree, { ...baseOptions, prefix: '@my-org' });

      const facade = tree.read(
        'libs/orders/core/src/lib/application/orders.facade.ts',
        'utf-8',
      );

      expect(facade).toContain(
        `export class Core${FACADE} implements ${FACADE}`,
      );
      // It depends on the contract abstraction, imported by package name.
      expect(facade).toContain(`from '@my-org/orders-contracts'`);
      // Methods keep the kernel's vocabulary: a write resolves to nothing.
      expect(facade).toContain('command(): Command');
    });

    it('imports every kernel type the implementation uses', async () => {
      await domainGenerator(tree, baseOptions);

      const facade =
        tree.read(
          'libs/orders/core/src/lib/application/orders.facade.ts',
          'utf-8',
        ) ?? '';

      expect(missingKernelImports(facade)).toEqual([]);
    });

    it('implements every method the contract declares', async () => {
      // The two templates are edited by hand and drift silently: a method
      // renamed in one and not the other only surfaces when a consumer compiles
      // the generated workspace.
      await domainGenerator(tree, baseOptions);

      const iface =
        tree.read(
          'libs/orders/contracts/src/lib/interfaces/orders-facade.interface.ts',
          'utf-8',
        ) ?? '';
      const facade =
        tree.read(
          'libs/orders/core/src/lib/application/orders.facade.ts',
          'utf-8',
        ) ?? '';

      const declared = methodNames(iface);

      expect(declared.length).toBeGreaterThan(0);
      expect(methodNames(facade)).toEqual(declared);
    });

    it('declares the kernel as a dependency of the core library', async () => {
      await domainGenerator(tree, baseOptions);

      const dependencies =
        readJson(tree, 'libs/orders/core/package.json').dependencies ?? {};

      expect(dependencies).toHaveProperty('@tactical-ddd/core');
    });

    it('adds the kernel to the workspace when it manages no version yet', async () => {
      await domainGenerator(tree, baseOptions);

      const dependencies = readJson(tree, 'package.json').dependencies ?? {};

      expect(dependencies).toHaveProperty('@tactical-ddd/core');
    });

    it('leaves an existing kernel version untouched', async () => {
      updateJson(tree, 'package.json', (pkg) => {
        pkg.dependencies = {
          ...pkg.dependencies,
          '@tactical-ddd/core': '0.1.5',
        };
        return pkg;
      });

      await domainGenerator(tree, baseOptions);

      expect(
        readJson(tree, 'package.json').dependencies['@tactical-ddd/core'],
      ).toBe('0.1.5');
      // Libraries follow the workspace rather than pinning a range of their own.
      expect(
        readJson(tree, 'libs/orders/contracts/package.json').dependencies[
          '@tactical-ddd/core'
        ],
      ).toBe('0.1.5');
    });

    it('imports the contracts package by its unscoped name when no prefix is given', async () => {
      await domainGenerator(tree, baseOptions); // baseOptions has no prefix

      const facade =
        tree.read(
          'libs/orders/core/src/lib/application/orders.facade.ts',
          'utf-8',
        ) ?? '';

      expect(facade).toContain(`from 'orders-contracts'`);
      expect(facade).not.toContain('undefined');
    });

    it('declares the contracts package as a dependency of the core library', async () => {
      // The facade imports the contracts package, so it must be a declared
      // dependency or `@nx/dependency-checks` fails when the core lib is linted.
      await domainGenerator(tree, { ...baseOptions, prefix: '@my-org' });

      const dependencies =
        readJson(tree, 'libs/orders/core/package.json').dependencies ?? {};

      expect(dependencies).toHaveProperty('@my-org/orders-contracts');
    });

    it('marks the facade implementation injectable', async () => {
      await domainGenerator(tree, baseOptions);

      const facade =
        tree.read(
          'libs/orders/core/src/lib/application/orders.facade.ts',
          'utf-8',
        ) ?? '';

      expect(facade).toContain(`import { injectable } from 'inversify'`);
      expect(facade).toMatch(/@injectable\(\)\s*export class CoreOrdersFacade/);
    });
  });

  describe('jest config types', () => {
    // ts-node compiles `jest.config.cts` against the library's `tsconfig.json`;
    // TypeScript 6 (Nx 24) loads no `@types` package it does not name.
    it('names the node types in the core tsconfig.json the jest config is compiled against', async () => {
      await domainGenerator(tree, baseOptions);

      expect(
        readJson(tree, 'libs/orders/core/tsconfig.json').compilerOptions.types,
      ).toEqual(['node']);
    });

    it('names them for a framework-agnostic ui layer tested with jest too', async () => {
      await domainGenerator(tree, { ...baseOptions, layers: ['ui'] });

      expect(
        readJson(tree, 'libs/orders/ui/tsconfig.json').compilerOptions.types,
      ).toEqual(['node']);
    });

    it('leaves the tsconfig.json of a library without a jest config alone', async () => {
      await domainGenerator(tree, { ...baseOptions, unitTestRunner: 'none' });

      // contracts never gets a test runner; core gets none here.
      for (const layer of ['contracts', 'core']) {
        expect(
          readJson(tree, `libs/orders/${layer}/tsconfig.json`).compilerOptions
            ?.types,
        ).toBeUndefined();
      }
    });
  });

  describe('core test environment', () => {
    // A programmatic call of `@nx/js:library` gets no schema default, and the
    // Vitest configuration it delegates to then falls back to `jsdom`.
    it('tests core with Vitest in node — the rules of a domain need no DOM', async () => {
      await domainGenerator(tree, { ...baseOptions, unitTestRunner: 'vitest' });

      const config = [
        'vite.config.ts',
        'vite.config.mts',
        'vitest.config.ts',
        'vitest.config.mts',
      ]
        .map((file) => tree.read(`libs/orders/core/${file}`, 'utf-8'))
        .find((content) => content != null);

      expect(config).toContain("environment: 'node'");
      expect(config).not.toContain('jsdom');
    });
  });

  describe('container module (TD-0017)', () => {
    it('generates the core module binding the facade token in singleton scope', async () => {
      await domainGenerator(tree, { ...baseOptions, prefix: '@my-org' });

      const module =
        tree.read('libs/orders/core/src/lib/orders-core.module.ts', 'utf-8') ??
        '';

      expect(module).toContain(
        'export const ordersCoreModule = new ContainerModule(',
      );
      expect(module).toContain('(options: ContainerModuleLoadOptions)');
      expect(module).toContain(
        'options.bind(OrdersFacade.$).to(CoreOrdersFacade).inSingletonScope()',
      );
      expect(module).toContain(`from '@my-org/orders-contracts'`);
      expect(module).toContain(`from './application/orders.facade`);
    });

    it('generates a start hook that returns its disposer', async () => {
      await domainGenerator(tree, baseOptions);

      const module =
        tree.read('libs/orders/core/src/lib/orders-core.module.ts', 'utf-8') ??
        '';

      expect(module).toContain(
        'export const startOrders = (container: Container): (() => void) =>',
      );
      expect(module).toContain('container.get(OrdersFacade.$)');
    });

    it('barrel-exports the module and the hook, never the facade class', async () => {
      await domainGenerator(tree, baseOptions);

      const barrel = tree.read('libs/orders/core/src/index.ts', 'utf-8') ?? '';

      expect(barrel).toContain('orders-core.module');
      expect(barrel).not.toContain('orders.facade');
    });

    it('declares the container as a dependency of the core library', async () => {
      await domainGenerator(tree, baseOptions);

      const dependencies =
        readJson(tree, 'libs/orders/core/package.json').dependencies ?? {};

      expect(dependencies).toHaveProperty('inversify');
    });

    it('turns on decorator support in the core lib and spec tsconfigs', async () => {
      await domainGenerator(tree, baseOptions);

      for (const file of ['tsconfig.lib.json', 'tsconfig.spec.json']) {
        const { compilerOptions } = readJson(tree, `libs/orders/core/${file}`);

        expect(compilerOptions.experimentalDecorators).toBe(true);
        expect(compilerOptions.emitDecoratorMetadata).toBe(true);
      }
    });

    it('inherits the target from the base config rather than pinning one', async () => {
      // The raise-below-es2022 rule itself is covered by
      // decorator-compiler-options.spec.ts; here the generated lib config must
      // simply not have gained a target of its own.
      await domainGenerator(tree, baseOptions);

      expect(
        readJson(tree, 'libs/orders/core/tsconfig.lib.json').compilerOptions,
      ).not.toHaveProperty('target');
    });

    it('turns on decorator support in the swc configs when the library builds with swc', async () => {
      await domainGenerator(tree, { ...baseOptions, bundler: 'swc' });

      expect(tree.exists('libs/orders/core/.swcrc')).toBe(true);

      const { jsc } = readJson(tree, 'libs/orders/core/.swcrc');

      expect(jsc.parser.decorators).toBe(true);
      expect(jsc.transform.legacyDecorator).toBe(true);
      expect(jsc.transform.decoratorMetadata).toBe(true);
    });

    it('adds the container to the workspace when it manages no version yet', async () => {
      await domainGenerator(tree, baseOptions);

      const dependencies = readJson(tree, 'package.json').dependencies ?? {};

      expect(dependencies.inversify).toBe('^8.0.0');
    });

    it('leaves an existing container version untouched, and follows it in the libraries', async () => {
      updateJson(tree, 'package.json', (pkg) => {
        pkg.dependencies = { ...pkg.dependencies, inversify: '8.1.0' };
        return pkg;
      });

      await domainGenerator(tree, baseOptions);

      expect(readJson(tree, 'package.json').dependencies.inversify).toBe(
        '8.1.0',
      );
      expect(
        readJson(tree, 'libs/orders/core/package.json').dependencies.inversify,
      ).toBe('8.1.0');
    });

    it('lets jest compile the container through the workspace preset, once', async () => {
      await domainGenerator(tree, baseOptions);

      // `@nx/jest` wrote the preset with the first jest library; the pattern
      // lives there, so every library on the preset inherits it and the
      // library's own config stays as `@nx/jest` wrote it.
      expect(tree.read('jest.preset.js', 'utf-8')).toContain(
        "transformIgnorePatterns: ['node_modules/(?!(inversify|@inversifyjs)/)']",
      );
      expect(tree.read('libs/orders/core/jest.config.cts', 'utf-8')).toContain(
        "preset: '../../../jest.preset.js'",
      );
      expect(
        tree.read('libs/orders/core/jest.config.cts', 'utf-8'),
      ).not.toContain('transformIgnorePatterns');

      // A second domain finds the preset already naming the container.
      const once = tree.read('jest.preset.js', 'utf-8');
      await domainGenerator(tree, {
        ...baseOptions,
        name: 'billing',
        directory: 'libs/billing',
      });

      expect(tree.read('jest.preset.js', 'utf-8')).toBe(once);
    });

    it('declares the sibling contracts library through the workspace protocol, not its manifest version', async () => {
      tree.write('pnpm-lock.yaml', '');

      await domainGenerator(tree, baseOptions);

      expect(
        readJson(tree, 'libs/orders/core/package.json').dependencies[
          'orders-contracts'
        ],
      ).toBe('workspace:*');
    });

    it('declares the sibling contracts library as any version under npm, which has no workspace protocol', async () => {
      tree.write('package-lock.json', '{}');

      await domainGenerator(tree, baseOptions);

      expect(
        readJson(tree, 'libs/orders/core/package.json').dependencies[
          'orders-contracts'
        ],
      ).toBe('*');
    });

    describe('the produced tsconfig chain compiles', () => {
      // TypeScript validates option pairs when a program is created, not when
      // a config file is parsed: `moduleResolution: bundler` on top of an
      // inherited `module: commonjs` (TS5095) only surfaces there. Both
      // workspace shapes the generators meet are run through the same check.
      // TypeScript itself comes through `@nx/js`, the way the generators
      // reach it, so the plugin's manifest declares nothing extra. The
      // contracts library is in the set as well: its type-only
      // `ServiceIdentifier` import has to resolve too (TS2307 under the
      // classic resolution — a program diagnostic the e2e build catches; here
      // the resolution the generator writes for it is asserted).
      const ts = ensureTypescript();
      const configDiagnostics = (file: string): string[] => {
        const relative = (path: string) =>
          path.startsWith(`${tree.root}/`)
            ? path.slice(tree.root.length + 1)
            : path;
        const host = {
          useCaseSensitiveFileNames: true,
          fileExists: (path: string) => tree.exists(relative(path)),
          readFile: (path: string) =>
            tree.read(relative(path), 'utf-8') ?? undefined,
          readDirectory: (): string[] => [],
        };
        const absolute = `${tree.root}/${file}`;
        const read = ts.readConfigFile(absolute, host.readFile);
        const parsed = ts.parseJsonConfigFileContent(
          read.config,
          host,
          `${tree.root}/${file.slice(0, file.lastIndexOf('/'))}`,
          undefined,
          absolute,
        );
        const program = ts.createProgram({
          rootNames: [],
          options: parsed.options,
        });

        return [
          ...(read.error ? [read.error] : []),
          ...parsed.errors,
          ...program.getOptionsDiagnostics(),
        ].map(
          (d) =>
            `TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`,
        );
      };

      const CONFIGS = [
        'libs/orders/contracts/tsconfig.lib.json',
        'libs/orders/core/tsconfig.lib.json',
        'libs/orders/core/tsconfig.spec.json',
      ];

      it('in an integrated workspace (tsconfig paths, module: commonjs)', async () => {
        // The base `create-nx-workspace --no-workspaces` writes: classic `node`
        // resolution and an ES module kind the library overrides with
        // `commonjs`.
        updateJson(tree, 'tsconfig.base.json', (json) => ({
          ...json,
          compilerOptions: {
            ...json.compilerOptions,
            moduleResolution: 'node',
            module: 'esnext',
            target: 'es2015',
            lib: ['es2020', 'dom'],
          },
        }));

        await domainGenerator(tree, baseOptions);

        expect(
          readJson(tree, 'libs/orders/core/tsconfig.json').compilerOptions
            .module,
        ).toBe('commonjs');
        for (const file of CONFIGS) {
          expect(configDiagnostics(file)).toEqual([]);
          expect(readJson(tree, file).compilerOptions.moduleResolution).toBe(
            'nodenext',
          );
        }
        // Resolution only: the contracts library has no decorated class.
        expect(
          readJson(tree, 'libs/orders/contracts/tsconfig.lib.json')
            .compilerOptions,
        ).toMatchObject({ module: 'nodenext', moduleResolution: 'nodenext' });
        expect(
          readJson(tree, 'libs/orders/contracts/tsconfig.lib.json')
            .compilerOptions,
        ).not.toHaveProperty('experimentalDecorators');
      });

      it('in a TS-solution workspace (package-manager workspaces, nodenext)', async () => {
        writeJson(tree, 'tsconfig.base.json', {
          compilerOptions: {
            composite: true,
            declarationMap: true,
            emitDeclarationOnly: true,
            importHelpers: true,
            isolatedModules: true,
            lib: ['es2022'],
            module: 'nodenext',
            moduleResolution: 'nodenext',
            skipLibCheck: true,
            strict: true,
            target: 'es2022',
            customConditions: ['development'],
          },
        });
        writeJson(tree, 'tsconfig.json', {
          extends: './tsconfig.base.json',
          files: [],
          references: [],
        });
        updateJson(tree, 'package.json', (pkg) => ({
          ...pkg,
          workspaces: ['libs/*/*'],
        }));

        await domainGenerator(tree, baseOptions);

        expect(
          readJson(tree, 'libs/orders/core/tsconfig.lib.json').extends,
        ).toBe('../../../tsconfig.base.json');
        for (const file of CONFIGS) {
          expect(configDiagnostics(file)).toEqual([]);
          // The inherited resolution already reads `exports`: left alone.
          expect(readJson(tree, file).compilerOptions).not.toHaveProperty(
            'moduleResolution',
          );
        }
      });
    });

    it('changes nothing on a second run', async () => {
      await domainGenerator(tree, baseOptions);

      const files = [
        'package.json',
        'libs/orders/contracts/tsconfig.lib.json',
        'libs/orders/core/package.json',
        'libs/orders/core/tsconfig.lib.json',
        'libs/orders/core/tsconfig.spec.json',
        'libs/orders/core/jest.config.cts',
        'libs/orders/core/src/index.ts',
        'libs/orders/core/src/lib/orders-core.module.ts',
        'libs/orders/contracts/src/lib/interfaces/orders-facade.interface.ts',
        ESLINT_CONFIG,
      ];
      const before = files.map((file) => tree.read(file, 'utf-8'));

      await domainGenerator(tree, baseOptions);

      expect(files.map((file) => tree.read(file, 'utf-8'))).toEqual(before);
    });
  });

  describe('implicit shared-kernel check', () => {
    it('warns when the shared kernel is missing', async () => {
      tree.delete('libs/shared/contracts/package.json');
      const warn = jest
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);

      await domainGenerator(tree, baseOptions);

      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('libs/shared/contracts'),
      );
      warn.mockRestore();
    });

    it('does not warn about the shared kernel when it exists', async () => {
      const warn = jest
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);

      await domainGenerator(tree, baseOptions);

      expect(warn).not.toHaveBeenCalledWith(
        expect.stringContaining('Shared kernel not found'),
      );
      warn.mockRestore();
    });
  });

  describe('idempotency', () => {
    it('is safe to run multiple times without throwing', async () => {
      await domainGenerator(tree, baseOptions);

      // Resolves to the install task; assert on the value rather than invoking
      // it (which `.toThrow()` would do, spawning a real package install).
      await expect(domainGenerator(tree, baseOptions)).resolves.toEqual(
        expect.any(Function),
      );
    });
  });

  describe('react-native preset', () => {
    const rnOptions: DomainGeneratorSchema = {
      ...baseOptions,
      preset: 'react-native',
      layers: ['ui', 'features'],
    };

    beforeEach(() => {
      mockReactNativeLibraryGenerator.mockClear();
    });

    it('generates ui and features via @nx/react-native, not @nx/js', async () => {
      await domainGenerator(tree, rnOptions);

      expect(mockReactNativeLibraryGenerator).toHaveBeenCalledTimes(2);
      const roots = mockReactNativeLibraryGenerator.mock.calls.map(
        ([, opts]) => (opts as { directory: string }).directory,
      );
      expect(roots).toEqual(
        expect.arrayContaining(['libs/orders/ui', 'libs/orders/features']),
      );
    });

    it('does not fall back to the @nx/js DOM path for a react-native layer', async () => {
      await domainGenerator(tree, { ...rnOptions, layers: ['ui'] });

      // @nx/js was never used for the ui layer, so no tsconfig.lib.json exists to
      // carry a DOM lib entry (React Native renders to native views, not the DOM).
      expect(tree.exists('libs/orders/ui/tsconfig.lib.json')).toBe(false);
    });

    it('delegates with skipPackageJson, addPlugin and the layer tags', async () => {
      await domainGenerator(tree, { ...rnOptions, layers: ['ui'] });

      expect(mockReactNativeLibraryGenerator).toHaveBeenCalledWith(
        tree,
        expect.objectContaining({
          directory: 'libs/orders/ui',
          addPlugin: true,
          skipPackageJson: true,
          linter: 'eslint',
          tags: expect.stringContaining(LibraryType.Ui),
        }),
      );
    });

    it('passes jest straight through as the test runner', async () => {
      await domainGenerator(tree, {
        ...rnOptions,
        layers: ['ui'],
        unitTestRunner: 'jest',
      });

      expect(mockReactNativeLibraryGenerator).toHaveBeenCalledWith(
        tree,
        expect.objectContaining({ unitTestRunner: 'jest' }),
      );
    });

    it('coerces a non-jest runner to none — RN supports only jest/none', async () => {
      await domainGenerator(tree, {
        ...rnOptions,
        layers: ['ui'],
        unitTestRunner: 'vitest',
      });

      expect(mockReactNativeLibraryGenerator).toHaveBeenCalledWith(
        tree,
        expect.objectContaining({ unitTestRunner: 'none' }),
      );
    });

    it('adds the react and react-native runtime, never react-dom', async () => {
      await domainGenerator(tree, { ...rnOptions, layers: ['ui'] });

      const deps = readJson(tree, 'package.json').dependencies ?? {};
      expect(deps).toHaveProperty('react');
      expect(deps).toHaveProperty('react-native');
      expect(deps).not.toHaveProperty('react-dom');
    });

    it('scaffolds the features module and the facade hook over @tactical-ddd/react', async () => {
      await domainGenerator(tree, { ...rnOptions, layers: ['features'] });

      const module =
        tree.read(
          'libs/orders/features/src/lib/orders-features.module.ts',
          'utf-8',
        ) ?? '';
      const hook =
        tree.read(
          'libs/orders/features/src/lib/hooks/use-orders-facade.ts',
          'utf-8',
        ) ?? '';
      const barrel =
        tree.read('libs/orders/features/src/index.ts', 'utf-8') ?? '';

      expect(module).toContain(
        'export const ordersFeaturesModule = new ContainerModule(',
      );
      expect(hook).toContain(
        `import { useInjection } from '@tactical-ddd/react'`,
      );
      expect(hook).toContain(
        'export const useOrdersFacade = (): OrdersFacade =>',
      );
      expect(hook).toContain('useInjection(OrdersFacade.$)');
      expect(barrel).toContain('orders-features.module');
      expect(barrel).toContain('hooks/use-orders-facade');
    });

    it('adds the React bindings to the workspace when absent, and the container', async () => {
      await domainGenerator(tree, { ...rnOptions, layers: ['features'] });

      const deps = readJson(tree, 'package.json').dependencies ?? {};

      expect(deps).toHaveProperty('@tactical-ddd/react');
      expect(deps).toHaveProperty('inversify');
    });

    it('declares the ESLint plugins the flat/react lint config loads', async () => {
      // The delegated generator is told to skip package.json (the runtime
      // policy), which skips these too — and `flat/react` requires them the
      // moment ESLint reads the library's config.
      await domainGenerator(tree, { ...rnOptions, layers: ['ui'] });

      expect(readJson(tree, 'package.json').devDependencies).toEqual(
        expect.objectContaining(REACT_ESLINT_PLUGINS),
      );
    });

    it('keeps the version of a lint plugin the workspace already manages', async () => {
      updateJson(tree, 'package.json', (json) => {
        json.devDependencies = {
          ...json.devDependencies,
          'eslint-plugin-react': '7.37.5',
        };
        return json;
      });

      await domainGenerator(tree, { ...rnOptions, layers: ['ui'] });

      const devDependencies = readJson(tree, 'package.json').devDependencies;
      expect(devDependencies['eslint-plugin-react']).toBe('7.37.5');
      expect(devDependencies['eslint-plugin-import']).toBe(
        REACT_ESLINT_PLUGINS['eslint-plugin-import'],
      );
    });

    describe('on an Nx that resolves the plugins for the ESLint major (>= 24.1)', () => {
      const getExtraEslintDependencies = jest.fn(() => ({
        dependencies: {},
        devDependencies: REACT_ESLINT_10_PLUGINS,
      }));

      beforeEach(() => {
        getExtraEslintDependencies.mockClear();
        mockReactPlugin.getExtraEslintDependencies = getExtraEslintDependencies;
      });

      afterEach(() => {
        delete mockReactPlugin.getExtraEslintDependencies;
      });

      it('declares the set resolved against the tree, not the static ESLint 9 list', async () => {
        // The static list names `eslint-plugin-import`, whose peer range stops
        // at ESLint 9 — an ERESOLVE in the ESLint 10 workspace Nx 24.1 creates.
        await domainGenerator(tree, { ...rnOptions, layers: ['ui'] });

        const devDependencies = readJson(tree, 'package.json').devDependencies;
        expect(getExtraEslintDependencies).toHaveBeenCalledWith(tree);
        expect(devDependencies).toEqual(
          expect.objectContaining(REACT_ESLINT_10_PLUGINS),
        );
        expect(devDependencies).not.toHaveProperty('eslint-plugin-import');
      });
    });

    it('declares no lint plugins when the workspace does not lint with ESLint', async () => {
      await domainGenerator(tree, {
        ...rnOptions,
        layers: ['ui'],
        linter: 'none',
      });

      expect(
        readJson(tree, 'package.json').devDependencies ?? {},
      ).not.toHaveProperty('eslint-plugin-import');
    });

    it('defers to a react-native runtime the workspace already manages', async () => {
      updateJson(tree, 'package.json', (json) => {
        json.dependencies = {
          ...json.dependencies,
          'react-native': '0.84.0',
        };
        return json;
      });

      await domainGenerator(tree, { ...rnOptions, layers: ['ui'] });

      const deps = readJson(tree, 'package.json').dependencies ?? {};
      // The existing pin is left untouched and the missing half is not added on
      // top of it — we defer entirely to what the workspace already manages.
      expect(deps['react-native']).toBe('0.84.0');
      expect(deps).not.toHaveProperty('react');
    });
  });

  describe('vue preset', () => {
    const vueOptions: DomainGeneratorSchema = {
      ...baseOptions,
      preset: 'vue',
      unitTestRunner: 'vitest',
      layers: ['ui', 'features'],
    };

    beforeEach(() => {
      mockVueLibraryGenerator.mockClear();
    });

    it('generates ui and features via @nx/vue, not @nx/js', async () => {
      await domainGenerator(tree, vueOptions);

      expect(mockVueLibraryGenerator).toHaveBeenCalledTimes(2);
      const roots = mockVueLibraryGenerator.mock.calls.map(
        ([, opts]) => (opts as { directory: string }).directory,
      );
      expect(roots).toEqual(
        expect.arrayContaining(['libs/orders/ui', 'libs/orders/features']),
      );
    });

    it('does not fall back to the @nx/js DOM path for a vue layer', async () => {
      await domainGenerator(tree, { ...vueOptions, layers: ['ui'] });

      // @nx/js was never used for the ui layer, so there is no tsconfig.lib.json
      // to carry a DOM lib entry — `@nx/vue` writes the library's own config.
      expect(tree.exists('libs/orders/ui/tsconfig.lib.json')).toBe(false);
    });

    it('delegates with addPlugin and the layer tags', async () => {
      await domainGenerator(tree, { ...vueOptions, layers: ['ui'] });

      expect(mockVueLibraryGenerator).toHaveBeenCalledWith(
        tree,
        expect.objectContaining({
          directory: 'libs/orders/ui',
          addPlugin: true,
          linter: 'eslint',
          tags: expect.stringContaining(LibraryType.Ui),
        }),
      );
    });

    it('does not skip the package.json — the Vue tooling is gated behind it', async () => {
      await domainGenerator(tree, { ...vueOptions, layers: ['ui'] });

      // Unlike the React paths: `skipPackageJson` would also drop
      // `@vitejs/plugin-vue`, `vue-tsc` and `@vue/test-utils`, without which the
      // generated library cannot build or run its tests. `@nx/vue` declares `vue`
      // itself keeping any existing version, so there is no skew to guard against.
      expect(mockVueLibraryGenerator).toHaveBeenCalledWith(
        tree,
        expect.not.objectContaining({ skipPackageJson: true }),
      );
    });

    it('passes vitest straight through as the test runner', async () => {
      await domainGenerator(tree, { ...vueOptions, layers: ['ui'] });

      expect(mockVueLibraryGenerator).toHaveBeenCalledWith(
        tree,
        expect.objectContaining({ unitTestRunner: 'vitest' }),
      );
    });

    it('coerces a non-vitest runner to none — Vue supports only vitest/none', async () => {
      await domainGenerator(tree, {
        ...vueOptions,
        layers: ['ui'],
        unitTestRunner: 'jest',
      });

      expect(mockVueLibraryGenerator).toHaveBeenCalledWith(
        tree,
        expect.objectContaining({ unitTestRunner: 'none' }),
      );
    });

    it('coerces a bundler @nx/vue does not support to none', async () => {
      // `tsc` is the Tactical DDD standard for the framework-agnostic layers, but
      // `@nx/vue:library` accepts only vite/none.
      await domainGenerator(tree, {
        ...vueOptions,
        layers: ['ui'],
        bundler: 'tsc',
      });

      expect(mockVueLibraryGenerator).toHaveBeenCalledWith(
        tree,
        expect.objectContaining({ bundler: 'none' }),
      );
    });

    it('passes vite through as the bundler', async () => {
      await domainGenerator(tree, {
        ...vueOptions,
        layers: ['ui'],
        bundler: 'vite',
      });

      expect(mockVueLibraryGenerator).toHaveBeenCalledWith(
        tree,
        expect.objectContaining({ bundler: 'vite' }),
      );
    });

    it('scaffolds the features module and the facade composable over @tactical-ddd/vue', async () => {
      await domainGenerator(tree, { ...vueOptions, layers: ['features'] });

      const module =
        tree.read(
          'libs/orders/features/src/lib/orders-features.module.ts',
          'utf-8',
        ) ?? '';
      const composable =
        tree.read(
          'libs/orders/features/src/lib/composables/use-orders-facade.ts',
          'utf-8',
        ) ?? '';
      const barrel =
        tree.read('libs/orders/features/src/index.ts', 'utf-8') ?? '';

      expect(module).toContain(
        'export const ordersFeaturesModule = new ContainerModule(',
      );
      expect(composable).toContain(
        `import { useInjection } from '@tactical-ddd/vue'`,
      );
      expect(composable).toContain('useInjection(OrdersFacade.$)');
      expect(barrel).toContain('composables/use-orders-facade');
      // No React hook under the Vue preset.
      expect(tree.exists('libs/orders/features/src/lib/hooks')).toBe(false);
    });

    it('leaves a bindings version the workspace already manages untouched', async () => {
      updateJson(tree, 'package.json', (json) => {
        json.dependencies = {
          ...json.dependencies,
          '@tactical-ddd/vue': '0.2.0',
        };
        return json;
      });

      await domainGenerator(tree, { ...vueOptions, layers: ['features'] });

      expect(
        readJson(tree, 'package.json').dependencies['@tactical-ddd/vue'],
      ).toBe('0.2.0');
    });

    it('leaves the Vue runtime to @nx/vue rather than adding it centrally', async () => {
      await domainGenerator(tree, { ...vueOptions, layers: ['ui'] });

      // The delegated generator (stubbed here) is what declares `vue`, so the
      // domain generator must not add a second, possibly different range.
      const deps = readJson(tree, 'package.json').dependencies ?? {};
      expect(deps).not.toHaveProperty('vue');
    });
  });

  describe('lit preset', () => {
    const litOptions: DomainGeneratorSchema = {
      ...baseOptions,
      preset: 'lit',
      unitTestRunner: 'vitest',
      layers: ['ui', 'features'],
    };

    const lib = (root: string, file: string): string[] =>
      readJson(tree, `${root}/${file}`).compilerOptions?.lib ?? [];

    beforeEach(() => {
      mockVueLibraryGenerator.mockClear();
      mockReactLibraryGenerator.mockClear();
    });

    it('generates ui and features with @nx/js — Nx has no Lit plugin to delegate to', async () => {
      await domainGenerator(tree, litOptions);

      expect(mockVueLibraryGenerator).not.toHaveBeenCalled();
      expect(mockReactLibraryGenerator).not.toHaveBeenCalled();
      expect(readProjectConfiguration(tree, 'orders-ui').tags).toEqual(
        expect.arrayContaining([
          LibraryScope.Domain,
          'domain:orders',
          LibraryType.Ui,
        ]),
      );
      expect(readProjectConfiguration(tree, 'orders-features').tags).toEqual(
        expect.arrayContaining([
          LibraryScope.Domain,
          'domain:orders',
          LibraryType.Features,
        ]),
      );
    });

    it('gives the lib and the spec tsconfig the DOM lib — a spec defines elements too', async () => {
      await domainGenerator(tree, { ...litOptions, layers: ['ui'] });

      expect(lib('libs/orders/ui', 'tsconfig.lib.json')).toContain('DOM');
      expect(lib('libs/orders/ui', 'tsconfig.spec.json')).toContain('DOM');
    });

    it('tests with Vitest in jsdom', async () => {
      await domainGenerator(tree, { ...litOptions, layers: ['ui'] });

      const config = [
        'vite.config.ts',
        'vite.config.mts',
        'vitest.config.ts',
        'vitest.config.mts',
      ]
        .map((file) => tree.read(`libs/orders/ui/${file}`, 'utf-8'))
        .find((content) => content != null);

      expect(config).toContain("environment: 'jsdom'");
    });

    it('coerces a non-vitest runner to none — lit ships ES modules only, which jest does not load', async () => {
      await domainGenerator(tree, {
        ...litOptions,
        layers: ['ui'],
        unitTestRunner: 'jest',
      });

      expect(
        tree
          .children('libs/orders/ui')
          .filter((file) => /^jest\.config\./.test(file)),
      ).toEqual([]);
      expect(tree.exists('libs/orders/ui/tsconfig.spec.json')).toBe(false);
      // The DOM lib is still there for the library itself.
      expect(lib('libs/orders/ui', 'tsconfig.lib.json')).toContain('DOM');
    });

    it('scaffolds the features module and the facade controller over @tactical-ddd/lit', async () => {
      await domainGenerator(tree, { ...litOptions, layers: ['features'] });

      const module =
        tree.read(
          'libs/orders/features/src/lib/orders-features.module.ts',
          'utf-8',
        ) ?? '';
      const controller =
        tree.read(
          'libs/orders/features/src/lib/controllers/orders-facade.controller.ts',
          'utf-8',
        ) ?? '';
      const barrel =
        tree.read('libs/orders/features/src/index.ts', 'utf-8') ?? '';

      expect(module).toContain(
        'export const ordersFeaturesModule = new ContainerModule(',
      );
      expect(controller).toContain(
        `import { InjectionController, type InjectionHost } from '@tactical-ddd/lit'`,
      );
      expect(controller).toContain(
        'export class OrdersFacadeController extends InjectionController<OrdersFacade>',
      );
      expect(controller).toContain('super(host, OrdersFacade.$)');
      expect(barrel).toContain('orders-features.module');
      expect(barrel).toContain('controllers/orders-facade.controller');
      // Neither a React hook nor a Vue composable under the Lit preset, and no
      // `use*` function: Lit composes with controllers (ADR-0002).
      expect(tree.exists('libs/orders/features/src/lib/hooks')).toBe(false);
      expect(tree.exists('libs/orders/features/src/lib/composables')).toBe(
        false,
      );
      expect(controller).not.toMatch(/export (const|function) use/);
    });

    it('removes the sample @nx/js writes, which the replaced barrel no longer exports', async () => {
      await domainGenerator(tree, { ...litOptions, layers: ['features'] });

      expect(
        tree.exists('libs/orders/features/src/lib/orders-features.ts'),
      ).toBe(false);
      expect(
        tree.exists('libs/orders/features/src/lib/orders-features.spec.ts'),
      ).toBe(false);
    });

    it('adds the Lit runtime, the bindings and the container to the workspace', async () => {
      await domainGenerator(tree, { ...litOptions, layers: ['features'] });

      expect(readJson(tree, 'package.json').dependencies).toEqual(
        expect.objectContaining({
          lit: expect.any(String),
          '@lit/context': expect.any(String),
          '@tactical-ddd/lit': expect.any(String),
          inversify: expect.any(String),
        }),
      );
    });

    it('adds the Lit runtime for a ui layer alone, without the bindings it does not use', async () => {
      await domainGenerator(tree, { ...litOptions, layers: ['ui'] });

      const deps = readJson(tree, 'package.json').dependencies ?? {};

      expect(deps).toHaveProperty('lit');
      expect(deps).not.toHaveProperty('@tactical-ddd/lit');
    });

    it('leaves the versions the workspace already manages untouched', async () => {
      updateJson(tree, 'package.json', (json) => {
        json.dependencies = {
          ...json.dependencies,
          lit: '3.1.0',
          '@tactical-ddd/lit': '0.2.0',
        };
        return json;
      });

      await domainGenerator(tree, { ...litOptions, layers: ['features'] });

      const deps = readJson(tree, 'package.json').dependencies;

      expect(deps['lit']).toBe('3.1.0');
      expect(deps['@tactical-ddd/lit']).toBe('0.2.0');
    });

    it('changes nothing on a second run', async () => {
      await domainGenerator(tree, litOptions);

      const snapshot = () =>
        ['libs/orders/ui', 'libs/orders/features'].flatMap((root) =>
          ['tsconfig.lib.json', 'tsconfig.spec.json', 'src/index.ts'].map(
            (file) => tree.read(`${root}/${file}`, 'utf-8'),
          ),
        );
      const before = snapshot();

      await domainGenerator(tree, litOptions);

      expect(snapshot()).toEqual(before);
    });
  });

  describe('react preset', () => {
    const reactOptions: DomainGeneratorSchema = {
      ...baseOptions,
      preset: 'react',
      layers: ['contracts', 'features'],
    };

    beforeEach(() => {
      mockReactLibraryGenerator.mockClear();
    });

    it('generates features via @nx/react with skipPackageJson and the layer tags', async () => {
      await domainGenerator(tree, reactOptions);

      expect(mockReactLibraryGenerator).toHaveBeenCalledWith(
        tree,
        expect.objectContaining({
          directory: 'libs/orders/features',
          addPlugin: true,
          skipPackageJson: true,
          tags: expect.stringContaining(LibraryType.Features),
        }),
      );
    });

    it('declares the ESLint plugins the flat/react lint config loads', async () => {
      await domainGenerator(tree, reactOptions);

      expect(readJson(tree, 'package.json').devDependencies).toEqual(
        expect.objectContaining(REACT_ESLINT_PLUGINS),
      );
    });

    it('scaffolds the same features module and hook as React Native', async () => {
      await domainGenerator(tree, reactOptions);

      expect(
        tree.exists('libs/orders/features/src/lib/orders-features.module.ts'),
      ).toBe(true);
      expect(
        tree.exists('libs/orders/features/src/lib/hooks/use-orders-facade.ts'),
      ).toBe(true);
    });

    it('declares the contracts package, the container and the bindings in the features manifest', async () => {
      // The stubbed framework generator writes no manifest; have it write the
      // one the real generator produces in a package-manager-workspaces setup.
      mockReactLibraryGenerator.mockImplementationOnce(async (t: Tree) => {
        t.write(
          'libs/orders/features/package.json',
          JSON.stringify({ name: 'orders-features', version: '0.0.1' }),
        );
        return () => undefined as void;
      });

      tree.write('pnpm-lock.yaml', '');

      await domainGenerator(tree, reactOptions);

      const dependencies =
        readJson(tree, 'libs/orders/features/package.json').dependencies ?? {};

      // The sibling library through the workspace protocol; the external
      // packages at a version.
      expect(dependencies['orders-contracts']).toBe('workspace:*');
      expect(dependencies).toHaveProperty('inversify');
      expect(dependencies).toHaveProperty('@tactical-ddd/react');
    });

    it('declares the babel preset the container transform names in the workspace', async () => {
      // The stubbed framework generator writes no jest config; have it write
      // the babel-jest one `@nx/react` produces. The transform entry the
      // generator adds for the container names `@babel/preset-env`, which a
      // React workspace does not declare on its own.
      mockReactLibraryGenerator.mockImplementationOnce(async (t: Tree) => {
        t.write(
          'libs/orders/features/jest.config.ts',
          [
            'export default {',
            "  displayName: 'orders-features',",
            "  preset: '../../../jest.preset.js',",
            '  transform: {',
            "    '^.+\\\\.[tj]sx?$': ['babel-jest', { presets: ['@nx/react/babel'] }],",
            '  },',
            '};',
            '',
          ].join('\n'),
        );
        return () => undefined as void;
      });

      await domainGenerator(tree, reactOptions);

      expect(
        tree.read('libs/orders/features/jest.config.ts', 'utf-8'),
      ).toContain("'@babel/preset-env'");
      expect(
        readJson(tree, 'package.json').devDependencies['@babel/preset-env'],
      ).toBe('^7.23.2');
    });

    it('declares no React lint plugins under the framework-agnostic preset', async () => {
      await domainGenerator(tree, {
        ...baseOptions,
        preset: 'none',
        layers: ['ui', 'features'],
      });

      expect(
        readJson(tree, 'package.json').devDependencies ?? {},
      ).not.toHaveProperty('eslint-plugin-import');
    });

    it('writes no features scaffolding under the framework-agnostic preset', async () => {
      await domainGenerator(tree, {
        ...baseOptions,
        preset: 'none',
        layers: ['features'],
      });

      expect(
        tree.exists('libs/orders/features/src/lib/orders-features.module.ts'),
      ).toBe(false);
      expect(
        readJson(tree, 'package.json').dependencies ?? {},
      ).not.toHaveProperty('@tactical-ddd/react');
    });
  });

  // The React (web) runtime policy is unit-tested directly against
  // `reactRuntimeDependencies` (see react-runtime.spec.ts) and the end-to-end
  // wiring (skipPackageJson + the deferral) is covered by the e2e suite.
});
