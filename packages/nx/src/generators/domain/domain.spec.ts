import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import {
  Tree,
  addProjectConfiguration,
  readJson,
  readJsonFile,
  readProjectConfiguration,
  updateJson,
  writeJson,
} from '@nx/devkit';
import { join } from 'path';

import {
  lintConfigHasOverride,
  updateOverrideInLintConfig,
} from '@nx/eslint/internal';
import { libraryGenerator as jsLibraryGenerator } from '@nx/js';
import { ensureTypescript } from '@nx/js/internal';

import { domainGenerator } from './domain';
import { DomainGeneratorSchema } from './schema';
import { LibraryPlatform, LibraryScope, LibraryType } from '../../types';
import {
  DEP_CONSTRAINTS,
  PLATFORM_DEP_CONSTRAINTS,
  PORTS_DEP_CONSTRAINT,
} from '../init/module-boundaries';
import type { DepConstraint } from '../../utils/eslint-module-boundaries';
import { filesWithoutRole, hasFileRole } from '../../utils/file-roles.testing';
import { appTestRunner } from '../../utils/app-test-runner';
import { GUIDE_END, GUIDE_START } from '../agents-context-sync/guide-stamp';
import { hasTacticalPlugin } from '../../utils/eslint-lint-rules';
import {
  PLUGIN_NAMESPACE,
  PLUGIN_PACKAGE,
  ruleKeysFor,
  type LintLayer,
} from '../../utils/lint-rules';

/** The options the stubbed framework library generators read. */
interface StubLibraryOptions {
  name: string;
  directory: string;
  tags: string;
  linter: string;
}

/**
 * What a framework library generator leaves behind that the domain generator
 * reads: the project (with its tags) and, under ESLint, a flat config that
 * spreads the root one.
 */
const writeStubLibrary = (tree: Tree, opts: StubLibraryOptions): void => {
  addProjectConfiguration(tree, opts.name, {
    root: opts.directory,
    tags: opts.tags.split(','),
  });
  if (opts.linter === 'eslint') {
    tree.write(
      `${opts.directory}/eslint.config.mjs`,
      "import baseConfig from '../../../eslint.config.mjs';\n\nexport default [...baseConfig];\n",
    );
  }
};

const stubLibraryGenerator = async (
  tree: Tree,
  opts: StubLibraryOptions,
): Promise<() => void> => {
  writeStubLibrary(tree, opts);
  return () => undefined;
};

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
const mockReactNativeLibraryGenerator = jest.fn<
  Promise<() => void>,
  [Tree, StubLibraryOptions]
>(stubLibraryGenerator);
jest.mock('@nx/react-native', () => ({
  __esModule: true,
  reactNativeLibraryGenerator: mockReactNativeLibraryGenerator,
}));

// Same treatment for the `vue` preset, which delegates ui/features to
// `@nx/vue`'s library generator (also loaded on demand via `ensurePackage`).
const mockVueLibraryGenerator = jest.fn<
  Promise<() => void>,
  [Tree, StubLibraryOptions]
>(stubLibraryGenerator);
jest.mock('@nx/vue', () => ({
  __esModule: true,
  libraryGenerator: mockVueLibraryGenerator,
}));

// And for the `react` (web) preset: the runtime policy is unit-tested against
// `reactRuntimeDependencies` (react-runtime.spec.ts) and the real generator by
// the e2e suite; here the stub lets the features scaffolding be asserted.
const mockReactLibraryGenerator = jest.fn<
  Promise<() => void>,
  [Tree, StubLibraryOptions]
>(stubLibraryGenerator);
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

// `@nx/js` is the one library generator these specs run for real. It sits
// behind a passthrough so a single call can be replaced — the only way to get
// a library that was asked to be linted and has no ESLint config. The factory
// names no outer binding: `domain.ts` imports `@nx/js` eagerly, before any
// `const` of this file is initialised.
jest.mock('@nx/js', () => {
  const actual = jest.requireActual<typeof import('@nx/js')>('@nx/js');
  return {
    ...actual,
    libraryGenerator: jest.fn(actual.libraryGenerator),
  };
});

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

  const platformTags = (project: string): string[] =>
    (readProjectConfiguration(tree, project).tags ?? []).filter((tag) =>
      tag.startsWith('platform:'),
    );

  const sortedTags = (project: string): string[] =>
    [...(readProjectConfiguration(tree, project).tags ?? [])].sort();

  /** Every file under `root`, by path, with its content. */
  const filesUnder = (root: string): Record<string, string> => {
    const files: Record<string, string> = {};
    const walk = (dir: string): void => {
      for (const child of tree.children(dir)) {
        const path = `${dir}/${child}`;
        if (tree.isFile(path)) {
          files[path] = tree.read(path, 'utf-8') ?? '';
        } else {
          walk(path);
        }
      }
    };
    walk(root);
    return files;
  };

  const rootDepConstraints = (): DepConstraint[] => {
    const found: DepConstraint[] = [];
    lintConfigHasOverride(tree, '', (override) => {
      const rule = override.rules?.['@nx/enforce-module-boundaries'];
      if (Array.isArray(rule)) {
        const options: unknown = rule[1];
        if (
          typeof options === 'object' &&
          options !== null &&
          'depConstraints' in options &&
          Array.isArray(options.depConstraints)
        ) {
          found.push(...(options.depConstraints as DepConstraint[]));
        }
      }
      return false;
    });
    return found;
  };

  const hasNodeBuiltinsBlock = (root: string): boolean =>
    lintConfigHasOverride(tree, root, (override) => {
      const rule = override.rules?.['no-restricted-imports'];
      return (
        Array.isArray(rule) &&
        JSON.stringify(rule[1] ?? null).includes('"group":["node:*"]')
      );
    });

  beforeEach(() => {
    // The stubbed framework generators write the project they stand for, so
    // its tags and ESLint config can be asserted; a test may still override
    // one call with `mockImplementationOnce`.
    mockReactLibraryGenerator.mockImplementation(stubLibraryGenerator);
    mockReactNativeLibraryGenerator.mockImplementation(stubLibraryGenerator);
    mockVueLibraryGenerator.mockImplementation(stubLibraryGenerator);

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

    it('brings contracts along when core is written without it, since the facade is declared there (TD-0002, TD-0007)', async () => {
      await domainGenerator(tree, { ...baseOptions, layers: ['core'] });

      expect(
        tree.exists(
          'libs/orders/contracts/src/lib/interfaces/orders-facade.interface.ts',
        ),
      ).toBe(true);
      expect(readProjectConfiguration(tree, 'orders-contracts').tags).toEqual(
        expect.arrayContaining([LibraryType.Contracts, 'domain:orders']),
      );
    });

    it('writes no contracts for a ui-only run, which imports no facade', async () => {
      await domainGenerator(tree, { ...baseOptions, layers: ['ui'] });

      expect(tree.exists('libs/orders/contracts')).toBe(false);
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
  /** Members of a facade: methods `name():`, `readonly name$:` and `get name$():`. */
  const methodNames = (source: string): string[] =>
    [
      ...source.matchAll(
        /^\s*(?:readonly\s+|get\s+)?(?:(\w+)\(\)|(\w+\$)(?:\(\))?):/gm,
      ),
    ].map(([, method, property]) => method ?? property);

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
      // resolution site needs no generic; its key is scoped by the context
      // that owns it (TD-0017).
      expect(iface).toContain(
        `Symbol.for('orders/${FACADE}') as ServiceToken<${FACADE}>`,
      );
      // The token's type comes from the kernel, in the one type import of
      // it: contracts import nothing from the container (TD-0017).
      expect(iface).toMatch(
        /import type \{[^}]*\bServiceToken\b[^}]*\} from '@tactical-ddd\/core'/,
      );
      expect(iface).not.toContain(`from 'inversify'`);
    });

    it('declares the kernel, not the container, in the contracts library', async () => {
      // A type-only import, but `@nx/dependency-checks` counts it.
      await domainGenerator(tree, baseOptions);

      const dependencies =
        readJson(tree, 'libs/orders/contracts/package.json').dependencies ?? {};

      expect(dependencies).toHaveProperty('@tactical-ddd/core');
      expect(dependencies).not.toHaveProperty('inversify');
    });

    it('keeps an inversify declaration an earlier release left in contracts (TD-0017)', async () => {
      await domainGenerator(tree, baseOptions);
      updateJson(tree, 'libs/orders/contracts/package.json', (pkg) => {
        pkg.dependencies = { ...pkg.dependencies, inversify: '^8.0.0' };
        return pkg;
      });

      await domainGenerator(tree, baseOptions);

      expect(
        readJson(tree, 'libs/orders/contracts/package.json').dependencies
          .inversify,
      ).toBe('^8.0.0');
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
      // A watch with nothing to select is a `$` property (TD-0008).
      expect(iface).toContain('readonly state$: Watch<unknown>;');
      expect(iface).not.toMatch(/\bwatch\(\): Watch/);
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

    it('gives the libraries no build target when no bundler is passed (ADR-0037)', async () => {
      const { bundler: _omitted, ...withoutBundler } = baseOptions;
      await domainGenerator(tree, withoutBundler);

      for (const project of ['orders-contracts', 'orders-core']) {
        expect(
          readProjectConfiguration(tree, project).targets ?? {},
        ).not.toHaveProperty('build');
      }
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

    it('lets jest compile the container through the workspace preset, once, and the kernel for core', async () => {
      await domainGenerator(tree, baseOptions);

      // `@nx/jest` wrote the preset with the first jest library; the
      // container's pattern lives there, so every library on the preset
      // inherits it.
      expect(tree.read('jest.preset.js', 'utf-8')).toContain(
        "transformIgnorePatterns: ['node_modules/(?!(inversify|@inversifyjs)/)']",
      );
      expect(tree.read('jest.preset.js', 'utf-8')).not.toContain(
        '@tactical-ddd/core',
      );
      // `core` loads the kernel as a value (an entity, a resolver), and the
      // kernel ships ESM only: its own config lets both through (ADR-0008).
      const coreConfig = tree.read('libs/orders/core/jest.config.cts', 'utf-8');
      expect(coreConfig).toContain("preset: '../../../jest.preset.js'");
      expect(coreConfig).toContain(
        "transformIgnorePatterns: ['node_modules/(?!(inversify|@inversifyjs|@tactical-ddd/core)/)']",
      );
      // `contracts` imports the kernel's types only.
      expect(
        tree.read('libs/orders/contracts/jest.config.cts', 'utf-8') ?? '',
      ).not.toContain('@tactical-ddd/core');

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
      // `ServiceToken` import has to resolve too (TS2307 under the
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

  describe('file roles (TD-0023)', () => {
    // Every file the generator writes under `libs/**/src` carries a role
    // suffix, or is `index.ts`, a `use-*.ts` hook/composable or `.gitkeep`.
    it.each<[string, Partial<DomainGeneratorSchema>]>([
      ['none', { layers: ['contracts', 'core'] }],
      ['none + ports', { layers: ['ports'] }],
      [
        'none + node infrastructure',
        { platform: 'node', layers: ['contracts', 'core', 'infrastructure'] },
      ],
      ['react', { preset: 'react', layers: ['contracts', 'core', 'features'] }],
      [
        'react + web ui/features',
        { preset: 'react', platform: 'web', layers: ['ui', 'features'] },
      ],
      [
        'react-native',
        { preset: 'react-native', layers: ['contracts', 'core', 'features'] },
      ],
      [
        'react-native + infrastructure',
        { preset: 'react-native', layers: ['contracts', 'infrastructure'] },
      ],
      [
        'vue',
        {
          preset: 'vue',
          unitTestRunner: 'vitest',
          layers: ['contracts', 'core', 'features'],
        },
      ],
      [
        'lit',
        {
          preset: 'lit',
          unitTestRunner: 'vitest',
          layers: ['contracts', 'core', 'features'],
        },
      ],
    ])(
      'names every written source file by its role (%s)',
      async (_, options) => {
        await domainGenerator(tree, { ...baseOptions, ...options });

        expect(filesWithoutRole(tree)).toEqual([]);
      },
    );

    it('names every source file by its role with library guides at the library roots', async () => {
      tree.write(
        'AGENTS.md',
        `# Guide\n\n${GUIDE_START} -->\nGenerated rules.\n${GUIDE_END}\n`,
      );

      await domainGenerator(tree, {
        ...baseOptions,
        platform: 'node',
        layers: ['contracts', 'core', 'ports', 'infrastructure'],
      });

      expect(filesWithoutRole(tree)).toEqual([]);
      for (const layer of [
        'contracts',
        'core',
        'ports',
        'infrastructure-node',
      ]) {
        expect(tree.exists(`libs/orders/${layer}/AGENTS.md`)).toBe(true);
      }
    });

    // Open decision (M3/t6): the `@nx/js:library` sample the generator leaves
    // in `ui` (`none`, `lit`) is not a template file and carries no role; `ui`
    // is outside TD-0023's scope, so deleting it changes the generated output
    // and needs a record. Until then the offenders are pinned so the gap
    // cannot grow silently. `features` is in scope and leaves none.
    it.each<[string, Partial<DomainGeneratorSchema>, string[]]>([
      [
        'none',
        { layers: ['ui', 'features'] },
        ['libs/orders/ui/src/lib/orders-ui.ts'],
      ],
      [
        'lit',
        {
          preset: 'lit',
          unitTestRunner: 'vitest',
          layers: ['ui', 'features'],
        },
        ['libs/orders/ui/src/lib/orders-ui.ts'],
      ],
    ])(
      'leaves only the @nx/js library sample without a role (%s ui/features)',
      async (_, options, offenders) => {
        await domainGenerator(tree, { ...baseOptions, ...options });

        expect(filesWithoutRole(tree)).toEqual(offenders);
      },
    );
  });

  describe('library guides (ADR-0033)', () => {
    /** A root guide holding the generated section, as `init` leaves it. */
    const seedRootGuide = (name: 'AGENTS.md' | 'CLAUDE.md'): void => {
      tree.write(
        name,
        `# Guide\n\n${GUIDE_START} -->\nGenerated rules.\n${GUIDE_END}\n`,
      );
    };

    const guideOptions: DomainGeneratorSchema = {
      ...baseOptions,
      platform: 'node',
      layers: ['contracts', 'core', 'ports', 'infrastructure'],
    };

    const LIBRARY_LAYERS: ReadonlyArray<[string, string]> = [
      ['libs/orders/contracts', 'contracts'],
      ['libs/orders/core', 'core'],
      ['libs/orders/ports', 'ports'],
      ['libs/orders/infrastructure-node', 'infrastructure-platform'],
    ];

    /** Every `AGENTS.md`/`CLAUDE.md` under `libs/`, by path, with its content. */
    const libraryGuides = (): Record<string, string> =>
      Object.fromEntries(
        Object.entries(filesUnder('libs')).filter(([path]) =>
          /\/(AGENTS|CLAUDE)\.md$/.test(path),
        ),
      );

    it.each<'AGENTS.md' | 'CLAUDE.md'>(['AGENTS.md', 'CLAUDE.md'])(
      'writes each created library its layer section, named like the root %s',
      async (name) => {
        seedRootGuide(name);

        await domainGenerator(tree, guideOptions);

        for (const [root, layer] of LIBRARY_LAYERS) {
          const guide = tree.read(`${root}/${name}`, 'utf-8') ?? '';
          expect(guide.startsWith(GUIDE_START)).toBe(true);
          expect(guide.split('\n', 1)[0]).toContain(`layer=${layer}`);
          expect(guide).toContain('`domain:orders`');
          expect(guide).toContain(`\`../../../${name}\``);
        }
        expect(Object.keys(libraryGuides()).sort()).toEqual(
          LIBRARY_LAYERS.map(([root]) => `${root}/${name}`).sort(),
        );
      },
    );

    it('writes no library guide and logs no error without agent context', async () => {
      const error = jest
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);

      await domainGenerator(tree, guideOptions);

      expect(libraryGuides()).toEqual({});
      expect(error).not.toHaveBeenCalled();
      error.mockRestore();
    });

    it('writes no library guide when the root guide has no generated section', async () => {
      tree.write('AGENTS.md', '# Our guide\n\nTeam rules.\n');

      await domainGenerator(tree, guideOptions);

      expect(libraryGuides()).toEqual({});
    });

    it('keeps the team text of a guide the library already had', async () => {
      seedRootGuide('AGENTS.md');
      const team = '# Team notes\n\nKeep me.\n';
      tree.write('libs/orders/contracts/AGENTS.md', team);

      await domainGenerator(tree, guideOptions);

      const guide = tree.read('libs/orders/contracts/AGENTS.md', 'utf-8') ?? '';
      expect(guide.startsWith(`${team.trimEnd()}\n\n${GUIDE_START}`)).toBe(
        true,
      );
      expect(guide.split(GUIDE_START)[1]).toContain('layer=contracts');
    });

    it('changes no library guide on a second run', async () => {
      seedRootGuide('AGENTS.md');
      await domainGenerator(tree, guideOptions);
      const first = libraryGuides();

      await domainGenerator(tree, guideOptions);

      expect(libraryGuides()).toEqual(first);
    });

    it('writes only the guide of a library a later run adds and leaves an edited one alone', async () => {
      seedRootGuide('AGENTS.md');
      await domainGenerator(tree, guideOptions);
      const corePath = 'libs/orders/core/AGENTS.md';
      const edited = `# Orders core\n\nOur notes.\n\n${tree.read(corePath, 'utf-8') ?? ''}\n## More\n`;
      tree.write(corePath, edited);
      const before = libraryGuides();

      await domainGenerator(tree, {
        ...baseOptions,
        preset: 'react',
        layers: ['ui'],
      });

      const after = libraryGuides();
      expect(after[corePath]).toBe(edited);
      expect(Object.keys(after).sort()).toEqual(
        [...Object.keys(before), 'libs/orders/ui/AGENTS.md'].sort(),
      );
      for (const path of Object.keys(before)) {
        expect(after[path]).toBe(before[path]);
      }
      expect(
        (after['libs/orders/ui/AGENTS.md'] ?? '').split('\n', 1)[0],
      ).toContain('layer=ui');
    });
  });

  describe('facade interface lifecycle (TD-0017)', () => {
    const facadeInterface =
      'libs/orders/contracts/src/lib/interfaces/orders-facade.interface.ts';

    it.each(['none', 'react', 'react-native', 'vue', 'lit'] as const)(
      'declares no initialize/start/stop/shutdown/dispose (%s)',
      async (preset) => {
        await domainGenerator(tree, {
          ...baseOptions,
          preset,
          layers: ['contracts', 'core'],
        });

        expect(tree.exists(facadeInterface)).toBe(true);
        expect(tree.read(facadeInterface, 'utf-8')).not.toMatch(
          /\b(initialize|start|stop|shutdown|dispose)\s*[(:<?]/,
        );
      },
    );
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

    it('extends the react-native jest list of features with the container, the kernel and the bindings', async () => {
      mockReactNativeLibraryGenerator.mockImplementation(
        async (t: Tree, opts: StubLibraryOptions) => {
          const root = (opts as { directory: string }).directory;
          t.write(
            `${root}/jest.config.cts`,
            [
              'module.exports = {',
              "  preset: 'react-native',",
              '  transform: {',
              "    '^.+[.](js|ts|tsx)$': ['babel-jest', { configFile: __dirname + '/.babelrc.js' }],",
              '  },',
              '  transformIgnorePatterns: [',
              "    'node_modules/(?!(.pnpm/.+/node_modules/)?(react-native|@react-native(-community)?)/)',",
              '  ],',
              '};',
            ].join('\n'),
          );
          return () => undefined as void;
        },
      );

      try {
        await domainGenerator(tree, rnOptions);
      } finally {
        mockReactNativeLibraryGenerator.mockImplementation(
          stubLibraryGenerator,
        );
      }

      const features =
        tree.read('libs/orders/features/jest.config.cts', 'utf-8') ?? '';
      expect(features).toContain(
        "'node_modules/(?!(.pnpm/.+/node_modules/)?(react-native|@react-native(-community)?|inversify|@inversifyjs|@tactical-ddd/core|@tactical-ddd/react)/)',",
      );
      expect(features).toContain("'@babel/preset-env'");
    });

    it('moves the sample @nx/react-native writes into the scope folder out of it, barrel included', async () => {
      // @nx/react-native names the sample after the full project name.
      mockReactNativeLibraryGenerator.mockImplementation(
        async (t: Tree, opts: StubLibraryOptions) => {
          const { directory: root, name } = opts as {
            directory: string;
            name: string;
          };
          t.write(`${root}/src/lib/${name}.tsx`, 'export default 1;\n');
          t.write(
            `${root}/src/lib/${name}.spec.tsx`,
            "import X from './orders-ui';\n",
          );
          t.write(`${root}/src/index.ts`, `export * from './lib/${name}';\n`);
          return () => undefined as void;
        },
      );

      try {
        await domainGenerator(tree, {
          ...rnOptions,
          layers: ['ui'],
          prefix: '@org',
        });
      } finally {
        mockReactNativeLibraryGenerator.mockImplementation(
          stubLibraryGenerator,
        );
      }

      expect(tree.exists('libs/orders/ui/src/lib/orders-ui.tsx')).toBe(true);
      expect(tree.exists('libs/orders/ui/src/lib/orders-ui.spec.tsx')).toBe(
        true,
      );
      expect(tree.exists('libs/orders/ui/src/lib/@org/orders-ui.tsx')).toBe(
        false,
      );
      expect(tree.read('libs/orders/ui/src/index.ts', 'utf-8')).toContain(
        "export * from './lib/orders-ui';",
      );
    });

    it('declares @types/react, which skipPackageJson leaves out, at the major of react', async () => {
      await domainGenerator(tree, rnOptions);

      const pkg = readJson(tree, 'package.json');
      expect(pkg.devDependencies['@types/react']).toBe('^19.0.0');
    });

    it('keeps an @types/react the workspace already declares', async () => {
      updateJson(tree, 'package.json', (pkg) => ({
        ...pkg,
        devDependencies: { ...pkg.devDependencies, '@types/react': '18.3.1' },
      }));

      await domainGenerator(tree, rnOptions);

      expect(
        readJson(tree, 'package.json').devDependencies['@types/react'],
      ).toBe('18.3.1');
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

    it('declares jest-environment-jsdom at the workspace jest range', async () => {
      const packageJson = readJson(tree, 'package.json');
      tree.write(
        'package.json',
        JSON.stringify({
          ...packageJson,
          devDependencies: { ...packageJson.devDependencies, jest: '^30.0.2' },
        }),
      );

      await domainGenerator(tree, { ...reactOptions, unitTestRunner: 'jest' });

      expect(
        readJson(tree, 'package.json').devDependencies[
          'jest-environment-jsdom'
        ],
      ).toBe('^30.0.2');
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

    it('lets the bindings and the kernel through jest in a features library', async () => {
      // `useInjection` from `@tactical-ddd/react` is called as a value by the
      // generated hook, and the bindings load the kernel: both ship ESM only.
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
      ).toContain(
        "transformIgnorePatterns: ['node_modules/(?!(inversify|@inversifyjs|@tactical-ddd/core|@tactical-ddd/react)/)']",
      );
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

    it.each([
      ['web', true],
      ['node', false],
      ['native', false],
      [undefined, false],
    ] as const)(
      'under the framework-agnostic preset with --platform=%s, compiles ui against the DOM lib: %s',
      async (platform, dom) => {
        await domainGenerator(tree, {
          ...baseOptions,
          preset: 'none',
          layers: ['ui'],
          ...(platform ? { platform } : {}),
        });

        const root = platform ? `libs/orders/ui-${platform}` : 'libs/orders/ui';
        const lib: string[] =
          readJson(tree, `${root}/tsconfig.lib.json`).compilerOptions?.lib ??
          [];
        expect(lib.map((entry) => entry.toLowerCase()).includes('dom')).toBe(
          dom,
        );
      },
    );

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

    it('removes the @nx/js sample from features under the framework-agnostic preset (TD-0023)', async () => {
      await domainGenerator(tree, {
        ...baseOptions,
        preset: 'none',
        layers: ['features'],
      });

      expect(
        tree.exists('libs/orders/features/src/lib/orders-features.ts'),
      ).toBe(false);
      expect(
        tree.exists('libs/orders/features/src/lib/orders-features.spec.ts'),
      ).toBe(false);
      expect(tree.read('libs/orders/features/src/index.ts', 'utf-8')).toBe('');
      expect(filesWithoutRole(tree)).toEqual([]);
    });
  });

  describe('lint rule keys (TD-0028)', () => {
    /** The `@tactical-ddd/*` rules of each block of `root`'s config that has any. */
    const tacticalBlocks = (root: string): Array<Record<string, unknown>> => {
      const blocks: Array<Record<string, unknown>> = [];
      lintConfigHasOverride(tree, root, (override) => {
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

    /** One block holding exactly the keys of `layer`, each `'error'`. */
    const layerBlock = (layer: LintLayer): Array<Record<string, unknown>> => [
      Object.fromEntries(ruleKeysFor(layer).map((key) => [key, 'error'])),
    ];

    const devDependencies = (): Record<string, string> =>
      readJson<{ devDependencies?: Record<string, string> }>(
        tree,
        'package.json',
      ).devDependencies ?? {};

    it.each<
      [string, Partial<DomainGeneratorSchema>, Array<[string, LintLayer]>]
    >([
      [
        'the default layers',
        {},
        [
          ['libs/orders/contracts', 'contracts'],
          ['libs/orders/core', 'core'],
        ],
      ],
      [
        'the ports layer',
        { layers: ['ports'] },
        [['libs/orders/ports', 'ports']],
      ],
      [
        'a react ui/features run',
        { preset: 'react', layers: ['ui', 'features'] },
        [
          ['libs/orders/ui', 'ui'],
          ['libs/orders/features', 'features'],
        ],
      ],
      [
        'a node infrastructure run',
        { platform: 'node', layers: ['infrastructure'] },
        [
          ['libs/orders/ports', 'ports'],
          ['libs/orders/infrastructure-node', 'infrastructure'],
        ],
      ],
    ])(
      "gives each library of %s one block of its layer's keys as 'error'",
      async (_, overrides, libraries) => {
        await domainGenerator(tree, { ...baseOptions, ...overrides });

        for (const [root, layer] of libraries) {
          expect(tacticalBlocks(root)).toEqual(layerBlock(layer));
        }
      },
    );

    it('declares the plugin in the root devDependencies', async () => {
      await domainGenerator(tree, baseOptions);

      expect(devDependencies()[PLUGIN_PACKAGE]).toEqual(expect.any(String));
    });

    it('keeps a range the workspace already declares', async () => {
      updateJson(tree, 'package.json', (pkg) => ({
        ...pkg,
        devDependencies: { ...pkg.devDependencies, [PLUGIN_PACKAGE]: '1.2.3' },
      }));

      await domainGenerator(tree, baseOptions);

      expect(devDependencies()[PLUGIN_PACKAGE]).toBe('1.2.3');
    });

    it('registers the plugin in a root config without it', async () => {
      expect(hasTacticalPlugin(tree)).toBe(false);

      await domainGenerator(tree, baseOptions);

      expect(hasTacticalPlugin(tree)).toBe(true);
      expect(tree.read(ESLINT_CONFIG, 'utf-8')).toMatch(
        new RegExp(`["']${PLUGIN_PACKAGE}["']`),
      );
    });

    it('declares and registers nothing under linter none', async () => {
      await domainGenerator(tree, { ...baseOptions, linter: 'none' });

      expect(devDependencies()).not.toHaveProperty([PLUGIN_PACKAGE]);
      expect(hasTacticalPlugin(tree)).toBe(false);
      expect(tree.read(ESLINT_CONFIG, 'utf-8')).not.toContain(PLUGIN_PACKAGE);
    });

    it("keeps a key the workspace set to 'off' and adds the new library's keys once", async () => {
      const contractsRoot = 'libs/orders/contracts';
      const [off] = ruleKeysFor('contracts');
      await domainGenerator(tree, { ...baseOptions, layers: ['contracts'] });
      updateOverrideInLintConfig(
        tree,
        contractsRoot,
        (override) => off in (override.rules ?? {}),
        (override) => ({
          ...override,
          rules: { ...override.rules, [off]: 'off' },
        }),
      );

      await domainGenerator(tree, baseOptions);

      expect(tacticalBlocks(contractsRoot)).toEqual([
        { ...layerBlock('contracts')[0], [off]: 'off' },
      ]);
      expect(tacticalBlocks('libs/orders/core')).toEqual(layerBlock('core'));
    });

    describe('reports what it could not do', () => {
      const uiOptions: DomainGeneratorSchema = {
        ...baseOptions,
        preset: 'react',
        linter: 'eslint',
        layers: ['ui'],
      };

      // Without a root config `@nx/eslint` falls back to the legacy format;
      // the stubbed libraries are flat, as in a workspace on ESLint 9.
      const originalFlatConfig = process.env.ESLINT_USE_FLAT_CONFIG;
      let warn: jest.SpyInstance;

      beforeEach(() => {
        process.env.ESLINT_USE_FLAT_CONFIG = 'true';
        warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      });

      afterEach(() => {
        warn.mockRestore();
        if (originalFlatConfig === undefined) {
          delete process.env.ESLINT_USE_FLAT_CONFIG;
        } else {
          process.env.ESLINT_USE_FLAT_CONFIG = originalFlatConfig;
        }
      });

      const warnings = (fragment: string): string[] =>
        warn.mock.calls
          .map((call) => String(call[0]))
          .filter((message) => message.includes(fragment));

      it('still writes the library keys and warns once when the workspace root has no config', async () => {
        tree.delete(ESLINT_CONFIG);

        await domainGenerator(tree, uiOptions);

        expect(tacticalBlocks('libs/orders/ui')).toEqual(layerBlock('ui'));
        expect(hasTacticalPlugin(tree)).toBe(false);
        expect(
          warnings(
            `No supported ESLint config in the workspace root — the ${PLUGIN_PACKAGE} plugin was not added`,
          ),
        ).toHaveLength(1);
      });

      it('warns once, naming the keys, for a linted library without a config', async () => {
        mockReactLibraryGenerator.mockImplementationOnce(async (t, opts) => {
          writeStubLibrary(t, { ...opts, linter: 'none' });
          return () => undefined;
        });

        await domainGenerator(tree, uiOptions);

        expect(
          warnings('No supported ESLint config in libs/orders/ui'),
        ).toEqual([
          expect.stringContaining(
            `No supported ESLint config in libs/orders/ui — ${ruleKeysFor('ui').join(', ')} was not added. Add it by hand.`,
          ),
        ]);
        expect(hasTacticalPlugin(tree)).toBe(false);
        expect(devDependencies()).not.toHaveProperty([PLUGIN_PACKAGE]);
      });

      it('does not warn about the keys under linter none', async () => {
        await domainGenerator(tree, { ...uiOptions, linter: 'none' });

        expect(warnings('No supported ESLint config in')).toEqual([]);
      });
    });

    it('changes no config and no manifest on a second run', async () => {
      const files = [
        ESLINT_CONFIG,
        'package.json',
        `libs/orders/contracts/${ESLINT_CONFIG}`,
        `libs/orders/core/${ESLINT_CONFIG}`,
      ];
      await domainGenerator(tree, baseOptions);
      const first = files.map((file) => tree.read(file, 'utf-8'));

      await domainGenerator(tree, baseOptions);

      expect(files.map((file) => tree.read(file, 'utf-8'))).toEqual(first);
    });
  });

  describe('name validation', () => {
    it.each(["or'ders", 'orders\\x', '../x', 'Orders', 'a b'])(
      'rejects the name %p and writes nothing',
      async (name) => {
        const before = tree.listChanges().map((change) => change.path);

        await expect(
          domainGenerator(tree, { ...baseOptions, name }),
        ).rejects.toThrow('is not a valid domain name');

        expect(tree.listChanges().map((change) => change.path)).toEqual(before);
      },
    );
  });

  describe('platform validation (TD-0020)', () => {
    it.each([
      ['lit', 'native'],
      ['react', 'node'],
      ['react-native', 'web'],
      ['vue', 'native'],
    ] as const)(
      'rejects --preset=%s with --platform=%s, naming TD-0020',
      async (preset, platform) => {
        await expect(
          domainGenerator(tree, {
            ...baseOptions,
            preset,
            platform,
            layers: ['ui'],
          }),
        ).rejects.toThrow(/contradicts --preset=.*\(TD-0020\)/);

        expect(tree.children('libs/orders')).toEqual([]);
      },
    );

    it('rejects infrastructure with no effective platform, naming TD-0020', async () => {
      await expect(
        domainGenerator(tree, {
          ...baseOptions,
          preset: 'none',
          layers: ['contracts', 'infrastructure'],
        }),
      ).rejects.toThrow(/infrastructure layer needs a platform.*TD-0020/);

      expect(tree.children('libs/orders')).toEqual([]);
    });

    it('lets a matching --platform pass validation and writes the suffixed library', async () => {
      await domainGenerator(tree, {
        ...baseOptions,
        preset: 'react',
        platform: 'web',
        layers: ['ui'],
      });

      expect(tree.children('libs/orders')).toEqual(['ui-web']);
    });

    it('lets infrastructure-node through under a react-native preset: the preset decides only ui and features', async () => {
      await domainGenerator(tree, {
        ...baseOptions,
        preset: 'react-native',
        platform: 'node',
        layers: ['infrastructure'],
      });

      expect(tree.children('libs/orders').sort()).toEqual([
        'infrastructure-node',
        'ports',
      ]);
    });

    it('still rejects a contradicting --platform when the run also writes features', async () => {
      await expect(
        domainGenerator(tree, {
          ...baseOptions,
          preset: 'react-native',
          platform: 'node',
          layers: ['features', 'infrastructure'],
        }),
      ).rejects.toThrow(/contradicts --preset=react-native.*\(TD-0020\)/);
    });

    it('lets infrastructure with a platform pass validation and writes infrastructure-node', async () => {
      await domainGenerator(tree, {
        ...baseOptions,
        platform: 'node',
        layers: ['infrastructure'],
      });

      expect(tree.children('libs/orders').sort()).toEqual([
        'infrastructure-node',
        'ports',
      ]);
    });

    it('takes the platform of infrastructure from the preset', async () => {
      await domainGenerator(tree, {
        ...baseOptions,
        preset: 'react-native',
        layers: ['infrastructure'],
      });

      expect(tree.children('libs/orders').sort()).toEqual([
        'infrastructure-native',
        'ports',
      ]);
      expect(platformTags('orders-infrastructure-native')).toEqual([
        LibraryPlatform.Native,
      ]);
    });

    it("treats --platform=preset (the prompt's preset choice) like an omitted --platform", async () => {
      await domainGenerator(tree, {
        ...baseOptions,
        preset: 'react',
        platform: 'preset',
        layers: ['ui', 'features'],
      });

      expect(platformTags('orders-ui')).toEqual([LibraryPlatform.Web]);
      expect(platformTags('orders-features')).toEqual([LibraryPlatform.Web]);
      expect(hasNodeBuiltinsBlock('libs/orders/ui')).toBe(true);
    });

    it('rejects infrastructure under --platform=preset with the framework-agnostic preset', async () => {
      await expect(
        domainGenerator(tree, {
          ...baseOptions,
          preset: 'none',
          platform: 'preset',
          layers: ['infrastructure'],
        }),
      ).rejects.toThrow(/infrastructure layer needs a platform.*TD-0020/);
    });

    it('accepts --platform with contracts and core only and tags neither', async () => {
      await domainGenerator(tree, {
        ...baseOptions,
        platform: 'node',
        layers: ['contracts', 'core'],
      });

      for (const project of ['orders-contracts', 'orders-core']) {
        expect(platformTags(project)).toEqual([]);
      }
    });
  });

  describe('preset platform tag (TD-0020, TD-0021)', () => {
    const allLayers = ['contracts', 'core', 'ui', 'features'];

    it.each([
      ['react', LibraryPlatform.Web],
      ['vue', LibraryPlatform.Web],
      ['lit', LibraryPlatform.Web],
      ['react-native', LibraryPlatform.Native],
    ] as const)(
      'tags the unsuffixed ui and features of --preset=%s with %s',
      async (preset, platform) => {
        await domainGenerator(tree, {
          ...baseOptions,
          preset,
          layers: allLayers,
        });

        expect(platformTags('orders-ui')).toEqual([platform]);
        expect(platformTags('orders-features')).toEqual([platform]);
        expect(platformTags('orders-contracts')).toEqual([]);
        expect(platformTags('orders-core')).toEqual([]);
      },
    );

    it('writes no platform tag under the framework-agnostic preset', async () => {
      await domainGenerator(tree, {
        ...baseOptions,
        preset: 'none',
        layers: allLayers,
      });

      for (const project of [
        'orders-contracts',
        'orders-core',
        'orders-ui',
        'orders-features',
      ]) {
        expect(platformTags(project)).toEqual([]);
      }
    });
  });

  describe('platform constraints (TD-0021)', () => {
    it('adds the three platform constraints to the root config after a react run', async () => {
      await domainGenerator(tree, {
        ...baseOptions,
        preset: 'react',
        layers: ['ui'],
      });

      const constraints = rootDepConstraints();
      for (const entry of PLATFORM_DEP_CONSTRAINTS) {
        expect(constraints).toContainEqual(entry);
      }
    });

    it('adds no platform constraint under the framework-agnostic preset', async () => {
      await domainGenerator(tree, {
        ...baseOptions,
        preset: 'none',
        layers: ['ui', 'features'],
      });

      expect(
        rootDepConstraints().filter((entry) =>
          entry.sourceTag.startsWith('platform:'),
        ),
      ).toEqual([]);
    });

    it('extends a workspace platform:web entry, keeping its keys, and adds the missing ones', async () => {
      const workspaceWeb = {
        sourceTag: 'platform:web',
        notDependOnLibsWithTags: ['platform:node'],
        bannedExternalImports: ['react-native'],
      };
      tree.write(
        ESLINT_CONFIG,
        ROOT_ESLINT_WITH_RULE.replace(
          'depConstraints: []',
          `depConstraints: [${JSON.stringify(workspaceWeb)}]`,
        ),
      );

      await domainGenerator(tree, {
        ...baseOptions,
        preset: 'react',
        layers: ['ui'],
      });

      const constraints = rootDepConstraints();
      expect(
        constraints.filter((entry) => entry.sourceTag === 'platform:web'),
      ).toEqual([
        {
          ...workspaceWeb,
          notDependOnLibsWithTags: ['platform:node', 'platform:native'],
        },
      ]);
      for (const entry of PLATFORM_DEP_CONSTRAINTS.filter(
        (constraint) => constraint.sourceTag !== 'platform:web',
      )) {
        expect(constraints).toContainEqual(entry);
      }
    });
  });

  describe('node:* block (TD-0021)', () => {
    it.each(['react', 'vue', 'lit', 'react-native'] as const)(
      'writes the node:* block into the ui and features configs of --preset=%s',
      async (preset) => {
        await domainGenerator(tree, {
          ...baseOptions,
          preset,
          layers: ['ui', 'features'],
        });

        expect(hasNodeBuiltinsBlock('libs/orders/ui')).toBe(true);
        expect(hasNodeBuiltinsBlock('libs/orders/features')).toBe(true);
      },
    );

    it('writes no node:* block under the framework-agnostic preset', async () => {
      await domainGenerator(tree, {
        ...baseOptions,
        preset: 'none',
        layers: ['ui', 'features'],
      });

      expect(hasNodeBuiltinsBlock('libs/orders/ui')).toBe(false);
      expect(hasNodeBuiltinsBlock('libs/orders/features')).toBe(false);
    });
  });

  describe('missing library ESLint config (TD-0021)', () => {
    const writeProjectOnly = async (
      t: Tree,
      opts: StubLibraryOptions,
    ): Promise<() => void> => {
      writeStubLibrary(t, { ...opts, linter: 'none' });
      return () => undefined;
    };

    it('warns that the node:* block was not added when the ui library has no ESLint config', async () => {
      mockReactLibraryGenerator.mockImplementationOnce(writeProjectOnly);
      const warn = jest
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);

      await domainGenerator(tree, {
        ...baseOptions,
        preset: 'react',
        linter: 'eslint',
        layers: ['ui'],
      });

      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('No ESLint config found in libs/orders/ui'),
      );
      warn.mockRestore();
    });

    it('does not warn about the node:* block under linter none', async () => {
      const warn = jest
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);

      await domainGenerator(tree, {
        ...baseOptions,
        preset: 'react',
        linter: 'none',
        layers: ['ui'],
      });

      expect(warn).not.toHaveBeenCalledWith(
        expect.stringContaining('No ESLint config found'),
      );
      warn.mockRestore();
    });
  });

  describe('node:* block in platform-free libraries (TD-0021)', () => {
    const contractsRoot = 'libs/orders/contracts';
    const coreRoot = 'libs/orders/core';
    const NODE_MESSAGE =
      'Node built-in: not available in a browser or React Native bundle (TD-0021).';

    let warn: jest.SpyInstance;

    beforeEach(() => {
      warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    afterEach(() => {
      warn.mockRestore();
    });

    const missingBlockWarnings = (): string[] =>
      warn.mock.calls
        .map(([message]) => String(message))
        .filter((message) =>
          message.includes('the TD-0021 block rejecting node:*'),
        );

    /**
     * The `no-restricted-imports` options of the core block whose `files`
     * name `glob`, serialised; `undefined` when no block names it.
     */
    const restrictedImportsFor = (glob: string): string | undefined => {
      let options: string | undefined;
      lintConfigHasOverride(tree, coreRoot, (override) => {
        const files = [override.files ?? []].flat();
        const rule = override.rules?.['no-restricted-imports'];
        if (files.includes(glob) && Array.isArray(rule)) {
          options = JSON.stringify(rule[1] ?? null);
        }
        return false;
      });
      return options;
    };

    it('writes the block into the contracts and core libraries of a default run', async () => {
      await domainGenerator(tree, baseOptions);

      expect(hasNodeBuiltinsBlock(contractsRoot)).toBe(true);
      expect(hasNodeBuiltinsBlock(coreRoot)).toBe(true);
      for (const root of [contractsRoot, coreRoot]) {
        expect(tree.read(`${root}/${ESLINT_CONFIG}`, 'utf-8')).toContain(
          NODE_MESSAGE,
        );
      }
      expect(missingBlockWarnings()).toEqual([]);
    });

    it.each(['src/lib/domain/**/*.ts', 'src/lib/application/**/*.ts'])(
      'joins node:* to the core layering block of %s and keeps its own patterns (TD-0004)',
      async (glob) => {
        await domainGenerator(tree, baseOptions);

        const options = restrictedImportsFor(glob);

        expect(options).toContain('"group":["node:*"]');
        expect(options).toContain('Clean Architecture violation');
      },
    );

    it('gives contracts and core the block next to an infrastructure-node library that has none', async () => {
      await domainGenerator(tree, {
        ...baseOptions,
        platform: 'node',
        layers: ['contracts', 'core', 'infrastructure'],
      });

      expect(hasNodeBuiltinsBlock('libs/orders/infrastructure-node')).toBe(
        false,
      );
      expect(hasNodeBuiltinsBlock(contractsRoot)).toBe(true);
      expect(hasNodeBuiltinsBlock(coreRoot)).toBe(true);
    });

    it('adds no platform tag to contracts or core', async () => {
      await domainGenerator(tree, baseOptions);

      expect(platformTags('orders-contracts')).toEqual([]);
      expect(platformTags('orders-core')).toEqual([]);
    });

    it('changes neither config on a second run', async () => {
      const configs = [contractsRoot, coreRoot].map(
        (root) => `${root}/${ESLINT_CONFIG}`,
      );

      await domainGenerator(tree, baseOptions);
      const first = configs.map((file) => tree.read(file, 'utf-8') ?? '');
      await domainGenerator(tree, baseOptions);

      expect(configs.map((file) => tree.read(file, 'utf-8'))).toEqual(first);
      // The contracts config holds the block and nothing else that names it.
      expect(first[0].split('node:*')).toHaveLength(2);
      // The core config: the block and the two layering blocks.
      expect(first[1].split('node:*')).toHaveLength(4);
    });

    it('leaves the config of a contracts library that already exists as it was', async () => {
      // A library from before the amendment: its own config, no block.
      writeStubLibrary(tree, {
        name: 'orders-contracts',
        directory: contractsRoot,
        tags: `${LibraryScope.Domain},domain:orders,${LibraryType.Contracts}`,
        linter: 'eslint',
      });
      const own = tree.read(`${contractsRoot}/${ESLINT_CONFIG}`, 'utf-8');

      await domainGenerator(tree, baseOptions);

      expect(tree.read(`${contractsRoot}/${ESLINT_CONFIG}`, 'utf-8')).toBe(own);
      expect(hasNodeBuiltinsBlock(contractsRoot)).toBe(false);
      // The core library the run did create carries it.
      expect(hasNodeBuiltinsBlock(coreRoot)).toBe(true);
      expect(missingBlockWarnings()).toEqual([]);
    });

    describe('a library left without an ESLint config', () => {
      const actual = jest.requireActual<typeof import('@nx/js')>('@nx/js');
      const withoutLinter: typeof actual.libraryGenerator = (host, schema) =>
        actual.libraryGenerator(host, { ...schema, linter: 'none' });

      it('warns once, naming the contracts library', async () => {
        // The first `@nx/js` call of a default run is the contracts library.
        jest.mocked(jsLibraryGenerator).mockImplementationOnce(withoutLinter);

        await domainGenerator(tree, { ...baseOptions, linter: 'eslint' });

        expect(tree.exists(`${contractsRoot}/${ESLINT_CONFIG}`)).toBe(false);
        expect(missingBlockWarnings()).toEqual([
          expect.stringContaining(
            `No ESLint config found in ${contractsRoot}:`,
          ),
        ]);
        expect(hasNodeBuiltinsBlock(coreRoot)).toBe(true);
      });

      it('warns once, naming the core library', async () => {
        // The second `@nx/js` call of a default run is the core library.
        jest
          .mocked(jsLibraryGenerator)
          .mockImplementationOnce(actual.libraryGenerator)
          .mockImplementationOnce(withoutLinter);

        await domainGenerator(tree, { ...baseOptions, linter: 'eslint' });

        expect(missingBlockWarnings()).toEqual([
          expect.stringContaining(`No ESLint config found in ${coreRoot}:`),
        ]);
        expect(hasNodeBuiltinsBlock(contractsRoot)).toBe(true);
      });

      it('does not warn under linter none', async () => {
        await domainGenerator(tree, { ...baseOptions, linter: 'none' });

        expect(tree.exists(`${contractsRoot}/${ESLINT_CONFIG}`)).toBe(false);
        expect(tree.exists(`${coreRoot}/${ESLINT_CONFIG}`)).toBe(false);
        expect(missingBlockWarnings()).toEqual([]);
      });
    });
  });

  describe('platform idempotency (TD-0020, TD-0021)', () => {
    it('changes nothing on a second react run', async () => {
      const options: DomainGeneratorSchema = {
        ...baseOptions,
        preset: 'react',
        layers: ['contracts', 'core', 'ui', 'features'],
      };
      const configs = [
        ESLINT_CONFIG,
        `libs/orders/ui/${ESLINT_CONFIG}`,
        `libs/orders/features/${ESLINT_CONFIG}`,
      ];

      await domainGenerator(tree, options);
      const first = configs.map((file) => tree.read(file, 'utf-8'));
      await domainGenerator(tree, options);

      expect(configs.map((file) => tree.read(file, 'utf-8'))).toEqual(first);
      for (const { sourceTag } of PLATFORM_DEP_CONSTRAINTS) {
        expect(
          rootDepConstraints().filter((entry) => entry.sourceTag === sourceTag),
        ).toHaveLength(1);
      }
      for (const file of configs.slice(1)) {
        expect((tree.read(file, 'utf-8') ?? '').split('node:*')).toHaveLength(
          2,
        );
      }
      expect(platformTags('orders-ui')).toEqual([LibraryPlatform.Web]);
    });
  });

  describe('suffixed platform libraries (TD-0020)', () => {
    const suffixedTags = (layer: 'ui' | 'features', platform: string) =>
      [
        LibraryScope.Domain,
        'domain:orders',
        layer === 'ui' ? LibraryType.Ui : LibraryType.Features,
        platform,
      ].sort();

    const nativeOptions: DomainGeneratorSchema = {
      ...baseOptions,
      preset: 'react-native',
      platform: 'native',
      layers: ['features', 'ui'],
    };

    let warn: jest.SpyInstance;

    beforeEach(() => {
      mockReactNativeLibraryGenerator.mockClear();
      mockReactLibraryGenerator.mockClear();
      warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    afterEach(() => {
      warn.mockRestore();
    });

    const td0020Warnings = (): unknown[] =>
      warn.mock.calls
        .map(([message]) => message)
        .filter(
          (message) =>
            typeof message === 'string' && message.includes('TD-0020'),
        );

    describe('names, roots and tags', () => {
      it('writes features-native and ui-native, never the unsuffixed libraries', async () => {
        await domainGenerator(tree, nativeOptions);

        expect(tree.exists('libs/orders/features-native/project.json')).toBe(
          true,
        );
        expect(tree.exists('libs/orders/ui-native/project.json')).toBe(true);
        expect(tree.exists('libs/orders/features')).toBe(false);
        expect(tree.exists('libs/orders/ui')).toBe(false);
        expect(mockReactNativeLibraryGenerator).toHaveBeenCalledWith(
          tree,
          expect.objectContaining({
            name: 'orders-features-native',
            directory: 'libs/orders/features-native',
          }),
        );
        expect(mockReactNativeLibraryGenerator).toHaveBeenCalledWith(
          tree,
          expect.objectContaining({
            name: 'orders-ui-native',
            directory: 'libs/orders/ui-native',
          }),
        );
      });

      it('tags each suffixed library with exactly the four TD-0020 tags', async () => {
        await domainGenerator(tree, {
          ...nativeOptions,
          layers: ['contracts', 'core', 'features', 'ui'],
        });

        expect(sortedTags('orders-features-native')).toEqual(
          suffixedTags('features', LibraryPlatform.Native),
        );
        expect(sortedTags('orders-ui-native')).toEqual(
          suffixedTags('ui', LibraryPlatform.Native),
        );
        expect(platformTags('orders-contracts')).toEqual([]);
        expect(platformTags('orders-core')).toEqual([]);
      });

      it('applies the organization prefix to the suffixed project name', async () => {
        await domainGenerator(tree, { ...nativeOptions, prefix: '@acme' });

        expect(
          readProjectConfiguration(tree, '@acme/orders-features-native').root,
        ).toBe('libs/orders/features-native');
        expect(
          readProjectConfiguration(tree, '@acme/orders-ui-native').root,
        ).toBe('libs/orders/ui-native');
      });

      it('writes ui-web through @nx/js under the framework-agnostic preset', async () => {
        await domainGenerator(tree, {
          ...baseOptions,
          preset: 'none',
          platform: 'web',
          layers: ['ui'],
        });

        expect(sortedTags('orders-ui-web')).toEqual(
          suffixedTags('ui', LibraryPlatform.Web),
        );
        expect(
          readJson(tree, 'libs/orders/ui-web/tsconfig.lib.json').compilerOptions
            .lib,
        ).toContain('DOM');
      });
    });

    describe('features scaffolding on a suffixed root', () => {
      it('writes the lit module and controller into features-web and removes the @nx/js sample', async () => {
        await domainGenerator(tree, {
          ...baseOptions,
          preset: 'lit',
          platform: 'web',
          unitTestRunner: 'vitest',
          layers: ['contracts', 'features'],
        });

        const root = 'libs/orders/features-web';
        expect(tree.exists(`${root}/src/lib/orders-features.module.ts`)).toBe(
          true,
        );
        expect(
          tree.exists(
            `${root}/src/lib/controllers/orders-facade.controller.ts`,
          ),
        ).toBe(true);
        expect(tree.exists(`${root}/src/lib/orders-features-web.ts`)).toBe(
          false,
        );
        expect(tree.exists(`${root}/src/lib/orders-features-web.spec.ts`)).toBe(
          false,
        );
        expect(
          readJson(tree, `${root}/package.json`).dependencies?.[
            'orders-contracts'
          ],
        ).toBeDefined();
      });

      it('writes the react hook into features-web', async () => {
        await domainGenerator(tree, {
          ...baseOptions,
          preset: 'react',
          platform: 'web',
          layers: ['features'],
        });

        expect(
          tree.exists(
            'libs/orders/features-web/src/lib/hooks/use-orders-facade.ts',
          ),
        ).toBe(true);
        expect(
          tree.exists(
            'libs/orders/features-web/src/lib/orders-features.module.ts',
          ),
        ).toBe(true);
      });
    });

    describe('at most one library per context, layer and platform', () => {
      it('skips --platform=native when the unsuffixed native features exists, with a warning', async () => {
        await domainGenerator(tree, {
          ...baseOptions,
          preset: 'react-native',
          layers: ['contracts', 'core', 'features'],
        });
        const before = filesUnder('libs/orders');

        await domainGenerator(tree, {
          ...baseOptions,
          preset: 'react-native',
          platform: 'native',
          layers: ['features'],
        });

        expect(tree.exists('libs/orders/features-native')).toBe(false);
        expect(filesUnder('libs/orders')).toEqual(before);
        expect(warn).toHaveBeenCalledWith(
          expect.stringMatching(
            /Skipped orders-features-native: orders-features \(libs\/orders\/features\).*\(TD-0020\)/,
          ),
        );
      });

      it('skips the unsuffixed features when features-native already exists', async () => {
        await domainGenerator(tree, { ...nativeOptions, layers: ['features'] });

        await domainGenerator(tree, {
          ...baseOptions,
          preset: 'react-native',
          layers: ['features'],
        });

        expect(tree.exists('libs/orders/features')).toBe(false);
        expect(warn).toHaveBeenCalledWith(
          expect.stringContaining('orders-features-native'),
        );
        expect(td0020Warnings()).toHaveLength(1);
      });

      it('reads the tags from the project configuration, wherever the library lives', async () => {
        addProjectConfiguration(tree, 'orders-mobile', {
          root: 'libs/orders/mobile',
          tags: suffixedTags('features', LibraryPlatform.Native),
        });

        await domainGenerator(tree, { ...nativeOptions, layers: ['features'] });

        expect(tree.exists('libs/orders/features-native')).toBe(false);
        expect(mockReactNativeLibraryGenerator).not.toHaveBeenCalled();
        expect(warn).toHaveBeenCalledWith(
          expect.stringContaining('orders-mobile (libs/orders/mobile)'),
        );
      });
    });

    describe('a second platform on an existing context', () => {
      it('adds only features-web and leaves everything else byte-identical', async () => {
        await domainGenerator(tree, {
          ...nativeOptions,
          layers: ['contracts', 'core', 'features', 'ui'],
        });
        const roots = ['contracts', 'core', 'features-native', 'ui-native'].map(
          (layer) => `libs/orders/${layer}`,
        );
        const before = roots.map(filesUnder);
        const rootConfig = tree.read(ESLINT_CONFIG, 'utf-8');
        const projectsBefore = tree.children('libs/orders');

        await domainGenerator(tree, {
          ...baseOptions,
          preset: 'react',
          platform: 'web',
          layers: ['features'],
        });

        expect(
          tree
            .children('libs/orders')
            .filter((child) => !projectsBefore.includes(child)),
        ).toEqual(['features-web']);
        expect(sortedTags('orders-features-web')).toEqual(
          suffixedTags('features', LibraryPlatform.Web),
        );
        expect(roots.map(filesUnder)).toEqual(before);
        expect(tree.read(ESLINT_CONFIG, 'utf-8')).toBe(rootConfig);
        expect(
          rootDepConstraints().filter(
            (entry) => entry.sourceTag === 'domain:orders',
          ),
        ).toHaveLength(1);
        for (const { sourceTag } of PLATFORM_DEP_CONSTRAINTS) {
          expect(
            rootDepConstraints().filter(
              (entry) => entry.sourceTag === sourceTag,
            ),
          ).toHaveLength(1);
        }
        expect(td0020Warnings()).toEqual([]);
      });
    });

    describe('TD-0021 on suffixed libraries', () => {
      it('writes the node:* block into every suffixed web and native config', async () => {
        await domainGenerator(tree, nativeOptions);
        await domainGenerator(tree, {
          ...baseOptions,
          preset: 'react',
          platform: 'web',
          layers: ['features'],
        });

        expect(hasNodeBuiltinsBlock('libs/orders/features-native')).toBe(true);
        expect(hasNodeBuiltinsBlock('libs/orders/ui-native')).toBe(true);
        expect(hasNodeBuiltinsBlock('libs/orders/features-web')).toBe(true);
      });

      it('adds the three platform constraints after a suffixed-only run', async () => {
        await domainGenerator(tree, nativeOptions);

        const constraints = rootDepConstraints();
        for (const entry of PLATFORM_DEP_CONSTRAINTS) {
          expect(constraints).toContainEqual(entry);
        }
      });

      it('writes no node:* block into ui-node, but still adds the constraints', async () => {
        await domainGenerator(tree, {
          ...baseOptions,
          preset: 'none',
          platform: 'node',
          layers: ['ui'],
        });

        expect(platformTags('orders-ui-node')).toEqual([LibraryPlatform.Node]);
        expect(hasNodeBuiltinsBlock('libs/orders/ui-node')).toBe(false);
        const constraints = rootDepConstraints();
        for (const entry of PLATFORM_DEP_CONSTRAINTS) {
          expect(constraints).toContainEqual(entry);
        }
      });
    });

    describe('idempotency', () => {
      it('changes nothing on a second identical run and warns about no duplicate', async () => {
        const options: DomainGeneratorSchema = {
          ...nativeOptions,
          layers: ['contracts', 'core', 'features', 'ui'],
        };

        await domainGenerator(tree, options);
        const files = filesUnder('libs/orders');
        const rootConfig = tree.read(ESLINT_CONFIG, 'utf-8');
        await domainGenerator(tree, options);

        expect(filesUnder('libs/orders')).toEqual(files);
        expect(tree.read(ESLINT_CONFIG, 'utf-8')).toBe(rootConfig);
        for (const root of ['features-native', 'ui-native']) {
          expect(
            (
              tree.read(`libs/orders/${root}/${ESLINT_CONFIG}`, 'utf-8') ?? ''
            ).split('node:*'),
          ).toHaveLength(2);
        }
        expect(td0020Warnings()).toEqual([]);
      });
    });

    describe('infrastructure-<platform> library (TD-0020)', () => {
      const infraRoot = 'libs/orders/infrastructure-node';

      const infraTags = (platform: LibraryPlatform): string[] =>
        [
          LibraryScope.Domain,
          'domain:orders',
          LibraryType.Infrastructure,
          platform,
        ].sort();

      const contractsWarnings = (): unknown[] =>
        warn.mock.calls
          .map(([message]) => message)
          .filter(
            (message) =>
              typeof message === 'string' &&
              message.includes('No contracts library at libs/orders/contracts'),
          );

      const nodeOptions: DomainGeneratorSchema = {
        ...baseOptions,
        platform: 'node',
        layers: ['infrastructure'],
      };

      it('adds infrastructure-node and the ports library it implements to an existing context and leaves contracts and core byte-identical', async () => {
        await domainGenerator(tree, baseOptions);
        const before = ['contracts', 'core'].map((layer) =>
          filesUnder(`libs/orders/${layer}`),
        );

        await domainGenerator(tree, nodeOptions);

        expect(tree.children('libs/orders').sort()).toEqual([
          'contracts',
          'core',
          'infrastructure-node',
          'ports',
        ]);
        expect(
          ['contracts', 'core'].map((layer) =>
            filesUnder(`libs/orders/${layer}`),
          ),
        ).toEqual(before);
        expect(tree.exists('libs/orders/infrastructure')).toBe(false);
      });

      it('tags the library with scope, domain, type and platform', async () => {
        await domainGenerator(tree, nodeOptions);

        expect(sortedTags('orders-infrastructure-node')).toEqual(
          infraTags(LibraryPlatform.Node),
        );
        // The project is named after the option; `@nx/js` scopes the package
        // of an unprefixed library with the workspace's own npm scope.
        expect(
          readProjectConfiguration(tree, 'orders-infrastructure-node').root,
        ).toBe(infraRoot);
      });

      it('applies the organization prefix to the project and package name', async () => {
        await domainGenerator(tree, { ...nodeOptions, prefix: '@acme' });

        expect(readJson(tree, `${infraRoot}/package.json`).name).toBe(
          '@acme/orders-infrastructure-node',
        );
        expect(sortedTags('@acme/orders-infrastructure-node')).toEqual(
          infraTags(LibraryPlatform.Node),
        );
      });

      it('writes exactly the barrel, the module and its spec, with role suffixes (TD-0023)', async () => {
        await domainGenerator(tree, nodeOptions);

        const sources = Object.keys(filesUnder(`${infraRoot}/src`)).sort();

        expect(sources).toEqual([
          `${infraRoot}/src/index.ts`,
          `${infraRoot}/src/lib/orders-infrastructure-node.module.spec.ts`,
          `${infraRoot}/src/lib/orders-infrastructure-node.module.ts`,
        ]);
        for (const path of sources) {
          expect(path).toMatch(/(\/index\.ts|\.module(\.spec)?\.ts)$/);
        }
      });

      it('exports the one ContainerModule from the barrel and nothing else', async () => {
        await domainGenerator(tree, nodeOptions);

        expect(tree.read(`${infraRoot}/src/index.ts`, 'utf-8')).toBe(
          "export * from './lib/orders-infrastructure-node.module';\n",
        );

        const module =
          tree.read(
            `${infraRoot}/src/lib/orders-infrastructure-node.module.ts`,
            'utf-8',
          ) ?? '';
        expect(module).toContain(
          'export const ordersNodeInfrastructureModule = new ContainerModule(',
        );
        // Its ports come from the context's ports library (TD-0024, TD-0025),
        // never from a contracts interface.
        expect(module).toContain('`orders-ports` declares as');
        expect(module).toContain('ports/src/lib/<x>.port.ts');
        expect(module).toContain('bound to the ports `orders-ports` declares');
        expect(module).not.toContain('.interface.ts');
        expect(module).not.toContain('orders-contracts');
        // A repository over platform storage stays in core (TD-0025), and so
        // does a resolver (TD-0023).
        expect(module).not.toContain('.repository.ts');
        expect(module).not.toContain('.resolver.ts');
        expect(module).toContain('a repository stays in `core`');
        expect(module.match(/^export /gm)).toHaveLength(1);
      });

      it('writes the .js extension into the barrel of an ES module library', async () => {
        // A TS-solution workspace: `@nx/js` gives the library `"type":
        // "module"`, so the barrel needs the extension `nodenext` resolves.
        writeJson(tree, 'tsconfig.base.json', {
          compilerOptions: {
            composite: true,
            declarationMap: true,
            emitDeclarationOnly: true,
            module: 'nodenext',
            moduleResolution: 'nodenext',
            strict: true,
            target: 'es2022',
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

        await domainGenerator(tree, nodeOptions);

        expect(readJson(tree, `${infraRoot}/package.json`).type).toBe('module');
        expect(tree.read(`${infraRoot}/src/index.ts`, 'utf-8')).toBe(
          "export * from './lib/orders-infrastructure-node.module.js';\n",
        );
      });

      it('imports neither core nor the kernel in any written file', async () => {
        await domainGenerator(tree, nodeOptions);

        for (const [path, content] of Object.entries(filesUnder(infraRoot))) {
          expect(content).not.toMatch(/orders-core['"]/);
          // The jest config names the kernel as a package to compile, which
          // imports nothing (ADR-0008).
          if (!/jest\.config\./.test(path)) {
            expect(content).not.toContain('@tactical-ddd/core');
          }
        }
      });

      it('declares the container and nothing its files do not import', async () => {
        await domainGenerator(tree, nodeOptions);

        const dependencies: Record<string, string> =
          readJson(tree, `${infraRoot}/package.json`).dependencies ?? {};

        // `tslib` is the entry `@nx/js` writes for any tsc-built library
        // (`importHelpers`); the generator adds the container alone, which the
        // module imports.
        expect(
          Object.keys(dependencies).filter((name) => name !== 'tslib'),
        ).toEqual(['inversify']);
        expect(
          tree.read(
            `${infraRoot}/src/lib/orders-infrastructure-node.module.ts`,
            'utf-8',
          ),
        ).toContain("from 'inversify'");
        // No written file imports the ports library this run created next to
        // it: `@nx/dependency-checks` would report the declaration as unused.
        for (const content of Object.values(filesUnder(`${infraRoot}/src`))) {
          expect(content).not.toMatch(/from ['"][^'"]*orders-ports['"]/);
        }
        expect(tree.exists('libs/orders/ports/package.json')).toBe(true);
        expect(dependencies).not.toHaveProperty('orders-ports');
        expect(dependencies).not.toHaveProperty('orders-contracts');
        expect(dependencies).not.toHaveProperty('@tactical-ddd/core');
        expect(readJson(tree, 'package.json').dependencies.inversify).toBe(
          '^8.0.0',
        );
      });

      it('turns on decorators and the container and kernel jest transform as for core', async () => {
        await domainGenerator(tree, nodeOptions);

        const { compilerOptions } = readJson(
          tree,
          `${infraRoot}/tsconfig.lib.json`,
        );
        expect(compilerOptions.experimentalDecorators).toBe(true);
        expect(compilerOptions.emitDecoratorMetadata).toBe(true);
        expect(tree.read('jest.preset.js', 'utf-8')).toContain(
          "transformIgnorePatterns: ['node_modules/(?!(inversify|@inversifyjs)/)']",
        );
        expect(tree.read(`${infraRoot}/jest.config.cts`, 'utf-8')).toContain(
          "preset: '../../../jest.preset.js'",
        );
        expect(tree.read(`${infraRoot}/jest.config.cts`, 'utf-8')).toContain(
          "transformIgnorePatterns: ['node_modules/(?!(inversify|@inversifyjs|@tactical-ddd/core)/)']",
        );
      });

      it.each([
        ['web', LibraryPlatform.Web, true],
        ['native', LibraryPlatform.Native, true],
        ['node', LibraryPlatform.Node, false],
      ] as const)(
        'with --platform=%s carries the platform tag, node:* block %s, and the platform constraints once',
        async (platform, tag, blocked) => {
          await domainGenerator(tree, {
            ...baseOptions,
            platform,
            layers: ['infrastructure'],
          });

          const root = `libs/orders/infrastructure-${platform}`;
          expect(platformTags(`orders-infrastructure-${platform}`)).toEqual([
            tag,
          ]);
          expect(hasNodeBuiltinsBlock(root)).toBe(blocked);
          for (const { sourceTag } of PLATFORM_DEP_CONSTRAINTS) {
            expect(
              rootDepConstraints().filter(
                (entry) => entry.sourceTag === sourceTag,
              ),
            ).toHaveLength(1);
          }
        },
      );

      it('warns once when the context has no contracts library', async () => {
        await domainGenerator(tree, nodeOptions);

        expect(contractsWarnings()).toHaveLength(1);
        expect(contractsWarnings()[0]).toEqual(
          expect.stringContaining(
            'are declared in orders-ports as ports/src/lib/<x>.port.ts',
          ),
        );
        expect(contractsWarnings()[0]).toEqual(
          expect.stringContaining('(TD-0024, TD-0025)'),
        );
        expect(contractsWarnings()[0]).not.toEqual(
          expect.stringContaining('.interface.ts'),
        );
      });

      it('does not warn when the contracts library exists or is created in the same run', async () => {
        await domainGenerator(tree, {
          ...nodeOptions,
          layers: ['contracts', 'infrastructure'],
        });

        expect(contractsWarnings()).toEqual([]);
      });

      it('skips with the TD-0020 warning when another project already is the node infrastructure library', async () => {
        addProjectConfiguration(tree, 'orders-adapters', {
          root: 'libs/orders/adapters',
          tags: infraTags(LibraryPlatform.Node),
        });
        const before = filesUnder('libs/orders');

        await domainGenerator(tree, nodeOptions);

        expect(tree.exists(infraRoot)).toBe(false);
        expect(filesUnder('libs/orders')).toEqual(before);
        expect(warn).toHaveBeenCalledWith(
          expect.stringMatching(
            /Skipped orders-infrastructure-node: orders-adapters \(libs\/orders\/adapters\).*\(TD-0020\)/,
          ),
        );
      });

      it('changes nothing on a second identical run', async () => {
        const options: DomainGeneratorSchema = {
          ...nodeOptions,
          layers: ['contracts', 'core', 'infrastructure'],
        };

        await domainGenerator(tree, options);
        const files = filesUnder('libs/orders');
        const rootConfig = tree.read(ESLINT_CONFIG, 'utf-8');
        await domainGenerator(tree, options);

        expect(filesUnder('libs/orders')).toEqual(files);
        expect(tree.read(ESLINT_CONFIG, 'utf-8')).toBe(rootConfig);
        expect(td0020Warnings()).toEqual([]);
      });

      it('sits next to features-native under the react-native preset', async () => {
        await domainGenerator(tree, {
          ...baseOptions,
          preset: 'react-native',
          platform: 'native',
          layers: ['infrastructure', 'features'],
        });

        // The features hook imports the facade, so `contracts` comes along.
        expect(tree.children('libs/orders').sort()).toEqual([
          'contracts',
          'features-native',
          'infrastructure-native',
          'ports',
        ]);
        expect(sortedTags('orders-infrastructure-native')).toEqual(
          infraTags(LibraryPlatform.Native),
        );
        expect(hasNodeBuiltinsBlock('libs/orders/infrastructure-native')).toBe(
          true,
        );
      });
    });
  });

  describe('layers option (ADR-0007)', () => {
    const { layers } = readJsonFile<{
      properties: {
        layers: {
          description: string;
          default: string[];
          items: { enum: string[] };
          'x-prompt': string;
        };
      } & Record<string, unknown>;
    }>(join(__dirname, 'schema.json')).properties;

    it('lists ports as the last layer and keeps it out of the default', () => {
      expect(layers.items.enum).toEqual([
        'contracts',
        'core',
        'ui',
        'features',
        'infrastructure',
        'ports',
      ]);
      expect(layers.default).toEqual(['contracts', 'core']);
    });

    it('names ports in the description and the prompt', () => {
      expect(layers.description).toContain("'ports'");
      expect(layers.description).toContain('TD-0024');
      expect(layers['x-prompt']).toContain('ports');
    });

    it('adds no option of its own for the ports library', () => {
      const { properties } = readJsonFile<{
        properties: Record<string, unknown>;
      }>(join(__dirname, 'schema.json'));

      expect(Object.keys(properties)).not.toContain('ports');
    });
  });

  describe('ports library (ADR-0007, TD-0024)', () => {
    const portsRoot = 'libs/orders/ports';

    const PORTS_TAGS = [
      LibraryScope.Domain,
      'domain:orders',
      LibraryType.Ports,
    ].sort();

    const portsOptions: DomainGeneratorSchema = {
      ...baseOptions,
      layers: ['ports'],
    };

    const infrastructureOptions: DomainGeneratorSchema = {
      ...baseOptions,
      platform: 'node',
      layers: ['infrastructure'],
    };

    let warn: jest.SpyInstance;

    beforeEach(() => {
      warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    afterEach(() => {
      warn.mockRestore();
    });

    const warnings = (fragment: string): unknown[] =>
      warn.mock.calls
        .map(([message]) => message)
        .filter(
          (message) =>
            typeof message === 'string' && message.includes(fragment),
        );

    const sourceEntries = (sourceTag: string): DepConstraint[] =>
      rootDepConstraints().filter((entry) => entry.sourceTag === sourceTag);

    describe('--layers=ports', () => {
      it('writes libs/<context>/ports with exactly the three TD-0024 tags, and no other layer', async () => {
        await domainGenerator(tree, portsOptions);

        expect(tree.children('libs/orders')).toEqual(['ports']);
        expect(readProjectConfiguration(tree, 'orders-ports').root).toBe(
          portsRoot,
        );
        expect(sortedTags('orders-ports')).toEqual(PORTS_TAGS);
      });

      it('applies the organization prefix to the project and package name', async () => {
        await domainGenerator(tree, { ...portsOptions, prefix: '@acme' });

        expect(readJson(tree, `${portsRoot}/package.json`).name).toBe(
          '@acme/orders-ports',
        );
        expect(sortedTags('@acme/orders-ports')).toEqual(PORTS_TAGS);
      });

      it('writes an empty barrel and nothing else under src — no template port, no sample (TD-0023)', async () => {
        await domainGenerator(tree, portsOptions);

        expect(filesUnder(`${portsRoot}/src`)).toEqual({
          [`${portsRoot}/src/index.ts`]: '',
        });
        expect(tree.exists(`${portsRoot}/src/lib/orders-ports.ts`)).toBe(false);
      });

      it('has no spec and no test runner config: the library holds no class or function', async () => {
        await domainGenerator(tree, {
          ...portsOptions,
          unitTestRunner: 'jest',
        });

        const files = Object.keys(filesUnder(portsRoot));

        expect(files.filter((path) => path.endsWith('.spec.ts'))).toEqual([]);
        expect(
          files.filter((path) => /\/(jest|vitest|vite)\.config\./.test(path)),
        ).toEqual([]);
        expect(tree.exists(`${portsRoot}/tsconfig.spec.json`)).toBe(false);
      });

      it.each<[string, Partial<DomainGeneratorSchema>]>([
        ['--platform=web', { platform: 'web', layers: ['ports'] }],
        [
          '--platform=node with infrastructure',
          { platform: 'node', layers: ['ports', 'infrastructure'] },
        ],
        ['--preset=react', { preset: 'react', layers: ['ports'] }],
        [
          '--preset=react-native with infrastructure',
          { preset: 'react-native', layers: ['ports', 'infrastructure'] },
        ],
      ])(
        'never tags or suffixes the library with a platform (%s)',
        async (_, options) => {
          await domainGenerator(tree, { ...baseOptions, ...options });

          expect(sortedTags('orders-ports')).toEqual(PORTS_TAGS);
          expect(platformTags('orders-ports')).toEqual([]);
          expect(
            tree
              .children('libs/orders')
              .filter((child) => child.startsWith('ports')),
          ).toEqual(['ports']);
        },
      );
    });

    describe('brought along by infrastructure', () => {
      it('creates the ports library next to infrastructure-<platform> when the context has none', async () => {
        await domainGenerator(tree, infrastructureOptions);

        expect(tree.children('libs/orders').sort()).toEqual([
          'infrastructure-node',
          'ports',
        ]);
        expect(sortedTags('orders-ports')).toEqual(PORTS_TAGS);
        expect(tree.read(`${portsRoot}/src/index.ts`, 'utf-8')).toBe('');
      });

      it('leaves an existing ports library as it is', async () => {
        await domainGenerator(tree, portsOptions);
        tree.write(
          `${portsRoot}/src/lib/clock.port.ts`,
          'export interface ClockPort {\n  now(): number;\n}\n',
        );
        tree.write(
          `${portsRoot}/src/index.ts`,
          "export * from './lib/clock.port';\n",
        );
        const before = filesUnder(portsRoot);

        await domainGenerator(tree, infrastructureOptions);

        expect(filesUnder(portsRoot)).toEqual(before);
        expect(tree.exists('libs/orders/infrastructure-node')).toBe(true);
      });

      it('writes no ports library when the infrastructure library is skipped (TD-0020)', async () => {
        addProjectConfiguration(tree, 'orders-adapters', {
          root: 'libs/orders/adapters',
          tags: [
            LibraryScope.Domain,
            'domain:orders',
            LibraryType.Infrastructure,
            LibraryPlatform.Node,
          ],
        });

        await domainGenerator(tree, infrastructureOptions);

        expect(tree.exists(portsRoot)).toBe(false);
        // Decided once per run, so the skip is reported once.
        expect(warnings('Skipped orders-infrastructure-node')).toHaveLength(1);
      });

      it('writes no ports library for a run that asks for neither ports nor infrastructure', async () => {
        await domainGenerator(tree, {
          ...baseOptions,
          preset: 'react',
          layers: ['contracts', 'core', 'ui', 'features'],
        });

        expect(tree.exists(portsRoot)).toBe(false);
        expect(sourceEntries(LibraryType.Ports)).toEqual([]);
      });
    });

    describe('idempotency', () => {
      it('changes no file of it on a second identical run', async () => {
        await domainGenerator(tree, portsOptions);
        const files = filesUnder(portsRoot);
        const rootConfig = tree.read(ESLINT_CONFIG, 'utf-8');

        await domainGenerator(tree, portsOptions);

        expect(filesUnder(portsRoot)).toEqual(files);
        expect(tree.read(ESLINT_CONFIG, 'utf-8')).toBe(rootConfig);
      });

      it('is shared by a second platform: nothing of it changes and no second one appears', async () => {
        await domainGenerator(tree, infrastructureOptions);
        const files = filesUnder(portsRoot);
        const rootConfig = tree.read(ESLINT_CONFIG, 'utf-8');

        await domainGenerator(tree, infrastructureOptions);

        expect(filesUnder('libs/orders/ports')).toEqual(files);
        expect(tree.read(ESLINT_CONFIG, 'utf-8')).toBe(rootConfig);

        await domainGenerator(tree, {
          ...infrastructureOptions,
          platform: 'web',
        });

        expect(filesUnder(portsRoot)).toEqual(files);
        expect(tree.children('libs/orders').sort()).toEqual([
          'infrastructure-node',
          'infrastructure-web',
          'ports',
        ]);
        expect(sourceEntries(LibraryType.Ports)).toHaveLength(1);
        expect(
          (tree.read(`${portsRoot}/${ESLINT_CONFIG}`, 'utf-8') ?? '').split(
            'node:*',
          ),
        ).toHaveLength(2);
      });
    });

    describe('dependencies', () => {
      it.each<[string, Partial<DomainGeneratorSchema>]>([
        ['alone', { layers: ['ports'] }],
        [
          'next to contracts and core',
          { layers: ['contracts', 'core', 'ports'] },
        ],
        [
          'brought along by infrastructure-node',
          { platform: 'node', layers: ['contracts', 'infrastructure'] },
        ],
        [
          'in a prefixed workspace',
          { prefix: '@acme', layers: ['contracts', 'core', 'ports'] },
        ],
      ])(
        'declares nothing its empty barrel does not import: no container, no kernel, no workspace sibling (%s)',
        async (_, overrides) => {
          await domainGenerator(tree, { ...baseOptions, ...overrides });

          const manifest = readJson(tree, `${portsRoot}/package.json`);
          const dependencies: Record<string, string> =
            manifest.dependencies ?? {};

          expect(tree.read(`${portsRoot}/src/index.ts`, 'utf-8')).toBe('');
          // `tslib` is the entry `@nx/js` writes for any tsc-built library
          // (`importHelpers`), the contracts one included; the generator adds
          // nothing to it.
          expect(
            Object.keys(dependencies).filter((name) => name !== 'tslib'),
          ).toEqual([]);
          expect(dependencies).not.toHaveProperty('inversify');
          expect(dependencies).not.toHaveProperty('@tactical-ddd/core');
          expect(manifest.peerDependencies ?? {}).toEqual({});
        },
      );

      it('leaves the container version the workspace already manages, and declares none in the library', async () => {
        updateJson(tree, 'package.json', (pkg) => ({
          ...pkg,
          dependencies: { ...pkg.dependencies, inversify: '^8.1.0' },
        }));

        await domainGenerator(tree, portsOptions);

        expect(
          readJson(tree, `${portsRoot}/package.json`).dependencies ?? {},
        ).not.toHaveProperty('inversify');
        expect(readJson(tree, 'package.json').dependencies.inversify).toBe(
          '^8.1.0',
        );
      });

      it('adds the container to the workspace for a ports-only run, and not the kernel', async () => {
        await domainGenerator(tree, portsOptions);

        const { dependencies } = readJson(tree, 'package.json');

        expect(dependencies.inversify).toBe('^8.0.0');
        expect(dependencies).not.toHaveProperty('@tactical-ddd/core');
      });

      it('gives the lib tsconfig a resolution that reads `exports`, and no decorator support', async () => {
        // The integrated base: classic `node` resolution, which cannot find
        // the container's `exports`-only manifest.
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

        await domainGenerator(tree, {
          ...baseOptions,
          layers: ['contracts', 'ports'],
        });

        const { compilerOptions } = readJson(
          tree,
          `${portsRoot}/tsconfig.lib.json`,
        );

        expect(compilerOptions).toMatchObject({
          module: 'nodenext',
          moduleResolution: 'nodenext',
        });
        expect(compilerOptions).not.toHaveProperty('experimentalDecorators');
        // The same resolution the contracts library gets.
        expect(compilerOptions.moduleResolution).toBe(
          readJson(tree, 'libs/orders/contracts/tsconfig.lib.json')
            .compilerOptions.moduleResolution,
        );
      });
    });

    describe('no generated library declares it (TD-0024, ADR-0007)', () => {
      /** Every name a library's manifest declares, whatever the section. */
      const declaredPackages = (root: string): string[] => {
        const manifest = `${root}/package.json`;
        if (!tree.exists(manifest)) {
          return [];
        }
        const {
          dependencies = {},
          peerDependencies = {},
          devDependencies = {},
          optionalDependencies = {},
        } = readJson(tree, manifest);

        return Object.keys({
          ...dependencies,
          ...peerDependencies,
          ...devDependencies,
          ...optionalDependencies,
        });
      };

      it.each<[string, Partial<DomainGeneratorSchema>, string]>([
        ['without a prefix, under npm', {}, 'package-lock.json'],
        ['with a prefix, under npm', { prefix: '@acme' }, 'package-lock.json'],
        ['without a prefix, under pnpm', {}, 'pnpm-lock.yaml'],
        ['with a prefix, under pnpm', { prefix: '@acme' }, 'pnpm-lock.yaml'],
      ])(
        'no generated library declares the ports package (%s)',
        async (_, overrides, lockFile) => {
          tree.write(lockFile, lockFile.endsWith('.json') ? '{}' : '');

          await domainGenerator(tree, {
            ...baseOptions,
            ...overrides,
            preset: 'react',
            layers: [
              'contracts',
              'core',
              'ports',
              'features',
              'infrastructure',
            ],
          });

          const layers = tree.children('libs/orders').sort();

          expect(layers).toEqual([
            'contracts',
            'core',
            'features',
            'infrastructure-web',
            'ports',
          ]);
          // No template imports the ports library, so no manifest names it:
          // the first use case or adapter that does gets the declaration from
          // `nx lint --fix`.
          for (const layer of layers) {
            expect(
              declaredPackages(`libs/orders/${layer}`).filter((name) =>
                name.endsWith('orders-ports'),
              ),
            ).toEqual([]);
          }
        },
      );

      it('declares no ports package in a core library written after the ports library exists', async () => {
        await domainGenerator(tree, portsOptions);

        await domainGenerator(tree, { ...baseOptions, layers: ['core'] });

        expect(declaredPackages('libs/orders/core')).toEqual(
          expect.arrayContaining(['orders-contracts', 'inversify']),
        );
        expect(declaredPackages('libs/orders/core')).not.toContain(
          'orders-ports',
        );
      });

      it('declares no ports package in an infrastructure library written after the ports library exists', async () => {
        await domainGenerator(tree, portsOptions);

        await domainGenerator(tree, infrastructureOptions);

        expect(declaredPackages('libs/orders/infrastructure-node')).toContain(
          'inversify',
        );
        expect(
          declaredPackages('libs/orders/infrastructure-node'),
        ).not.toContain('orders-ports');
      });

      it('leaves a core library that existed before the ports library as it is', async () => {
        await domainGenerator(tree, baseOptions);
        const before = filesUnder('libs/orders/core');

        await domainGenerator(tree, infrastructureOptions);

        expect(filesUnder('libs/orders/core')).toEqual(before);
      });

      it('names the prefixed ports package in the infrastructure module comment', async () => {
        await domainGenerator(tree, {
          ...baseOptions,
          prefix: '@acme',
          platform: 'node',
          layers: ['contracts', 'core', 'infrastructure'],
        });

        expect(
          tree.read(
            'libs/orders/infrastructure-node/src/lib/orders-infrastructure-node.module.ts',
            'utf-8',
          ),
        ).toContain('`@acme/orders-ports` declares as');
      });
    });

    describe('root constraints (TD-0024)', () => {
      it('adds the type:ports entry to the root config, once', async () => {
        await domainGenerator(tree, portsOptions);

        expect(sourceEntries(LibraryType.Ports)).toEqual([
          PORTS_DEP_CONSTRAINT,
        ]);
        expect(PORTS_DEP_CONSTRAINT.onlyDependOnLibsWithTags).toEqual([
          LibraryType.Contracts,
          LibraryType.Ports,
        ]);
      });

      it('never lists type:ports in the per-domain constraint', async () => {
        await domainGenerator(tree, infrastructureOptions);

        expect(sourceEntries('domain:orders')).toEqual([
          {
            sourceTag: 'domain:orders',
            onlyDependOnLibsWithTags: [
              'domain:orders',
              LibraryScope.Shared,
              LibraryType.Contracts,
            ],
          },
        ]);
      });

      it('appends type:ports to the lists of a workspace initialised before it existed, keeping what they hold', async () => {
        // A pre-0.6 table: no `type:ports` anywhere, and a `type:core` entry
        // the workspace extended.
        const seeded: DepConstraint[] = [
          {
            sourceTag: LibraryType.Core,
            onlyDependOnLibsWithTags: [
              LibraryType.Contracts,
              LibraryType.Utils,
              LibraryType.Core,
              'type:legacy',
            ],
            bannedExternalImports: ['axios'],
          },
          {
            sourceTag: LibraryType.Infrastructure,
            onlyDependOnLibsWithTags: [
              LibraryType.Contracts,
              LibraryType.Utils,
              LibraryType.Infrastructure,
            ],
          },
          {
            sourceTag: LibraryType.Features,
            onlyDependOnLibsWithTags: [
              LibraryType.Contracts,
              LibraryType.Ui,
              LibraryType.Features,
            ],
          },
          {
            sourceTag: LibraryType.Contracts,
            onlyDependOnLibsWithTags: [LibraryType.Contracts],
          },
        ];
        tree.write(
          ESLINT_CONFIG,
          ROOT_ESLINT_WITH_RULE.replace(
            'depConstraints: []',
            `depConstraints: ${JSON.stringify(seeded)}`,
          ),
        );
        expect(rootDepConstraints()).toEqual(seeded);

        await domainGenerator(tree, infrastructureOptions);

        expect(sourceEntries(LibraryType.Core)).toEqual([
          {
            ...seeded[0],
            onlyDependOnLibsWithTags: [
              LibraryType.Contracts,
              LibraryType.Utils,
              LibraryType.Core,
              'type:legacy',
              LibraryType.Ports,
            ],
          },
        ]);
        expect(
          sourceEntries(LibraryType.Infrastructure)[0].onlyDependOnLibsWithTags,
        ).toEqual([
          LibraryType.Contracts,
          LibraryType.Utils,
          LibraryType.Infrastructure,
          LibraryType.Ports,
        ]);
        expect(sourceEntries(LibraryType.Ports)).toEqual([
          PORTS_DEP_CONSTRAINT,
        ]);
        // Only the two sides of a port and the composition roots gain it.
        expect(sourceEntries(LibraryType.Features)).toEqual([seeded[2]]);
        expect(sourceEntries(LibraryType.Contracts)).toEqual([seeded[3]]);
      });

      it('changes none of the init constraints, which already name type:ports', async () => {
        tree.write(
          ESLINT_CONFIG,
          ROOT_ESLINT_WITH_RULE.replace(
            'depConstraints: []',
            `depConstraints: ${JSON.stringify(DEP_CONSTRAINTS)}`,
          ),
        );

        await domainGenerator(tree, portsOptions);

        for (const entry of DEP_CONSTRAINTS) {
          expect(sourceEntries(entry.sourceTag)).toEqual([entry]);
        }
      });

      it('extends a domain:<name> row the workspace edited instead of overwriting it', async () => {
        const edited = {
          sourceTag: 'domain:orders',
          onlyDependOnLibsWithTags: ['domain:orders', 'scope:vendor'],
          bannedExternalImports: ['moment'],
        };
        tree.write(
          ESLINT_CONFIG,
          ROOT_ESLINT_WITH_RULE.replace(
            'depConstraints: []',
            `depConstraints: ${JSON.stringify([edited])}`,
          ),
        );

        await domainGenerator(tree, baseOptions);
        await domainGenerator(tree, baseOptions);

        expect(sourceEntries('domain:orders')).toEqual([
          {
            ...edited,
            onlyDependOnLibsWithTags: [
              'domain:orders',
              'scope:vendor',
              LibraryScope.Shared,
              LibraryType.Contracts,
            ],
          },
        ]);
      });

      it('creates the boundary rule with the whole baseline table, not only its own rows', async () => {
        tree.write(ESLINT_CONFIG, 'export default [];\n');

        await domainGenerator(tree, baseOptions);

        for (const entry of [...DEP_CONSTRAINTS, ...PLATFORM_DEP_CONSTRAINTS]) {
          expect(sourceEntries(entry.sourceTag)).toEqual([entry]);
        }
        expect(sourceEntries('domain:orders')).toHaveLength(1);
      });

      it('creates the boundary rule with the type:ports entry when the root config has none, without a skip warning', async () => {
        tree.write(ESLINT_CONFIG, 'export default [];\n');

        await domainGenerator(tree, portsOptions);

        expect(sourceEntries(LibraryType.Ports)).toEqual([
          PORTS_DEP_CONSTRAINT,
        ]);
        expect(sourceEntries('domain:orders')).toHaveLength(1);
        expect(warnings('skipping module boundary rules')).toEqual([]);
      });

      it('reports a workspace without an ESLint config once, not once per edit', async () => {
        tree.delete(ESLINT_CONFIG);

        await domainGenerator(tree, { ...portsOptions, linter: 'none' });

        expect(tree.exists(portsRoot)).toBe(true);
        expect(warnings('No supported ESLint config found')).toHaveLength(1);
      });
    });

    describe('node:* block (TD-0021)', () => {
      it.each<[string, Partial<DomainGeneratorSchema>]>([
        ['--layers=ports', { layers: ['ports'] }],
        [
          'a node infrastructure run',
          { platform: 'node', layers: ['infrastructure'] },
        ],
      ])(
        'writes the block into the ports config, whatever the platform (%s)',
        async (_, options) => {
          await domainGenerator(tree, { ...baseOptions, ...options });

          expect(hasNodeBuiltinsBlock(portsRoot)).toBe(true);
        },
      );

      it('warns that the block was not added when the ports library has no ESLint config', async () => {
        const actual = jest.requireActual<typeof import('@nx/js')>('@nx/js');
        // The first `@nx/js` call of a ports-only run is the ports library.
        jest
          .mocked(jsLibraryGenerator)
          .mockImplementationOnce((host, schema) =>
            actual.libraryGenerator(host, { ...schema, linter: 'none' }),
          );

        await domainGenerator(tree, { ...portsOptions, linter: 'eslint' });

        expect(tree.exists(`${portsRoot}/${ESLINT_CONFIG}`)).toBe(false);
        expect(warnings('the TD-0021 block rejecting node:*')).toEqual([
          expect.stringContaining(`No ESLint config found in ${portsRoot}:`),
        ]);
      });

      it('does not warn about the block under linter none', async () => {
        await domainGenerator(tree, { ...portsOptions, linter: 'none' });

        expect(warnings('the TD-0021 block rejecting node:*')).toEqual([]);
      });
    });
  });

  // The React (web) runtime policy is unit-tested directly against
  // `reactRuntimeDependencies` (see react-runtime.spec.ts) and the end-to-end
  // wiring (skipPackageJson + the deferral) is covered by the e2e suite.

  describe('module specs and passWithNoTests (ADR-0018)', () => {
    const TEST_CONFIG_FILES = [
      'jest.config.cts',
      'jest.config.ts',
      'jest.config.cjs',
      'jest.config.js',
      'jest.config.mjs',
      'vitest.config.ts',
      'vitest.config.mts',
      'vite.config.ts',
      'vite.config.mts',
    ];

    /** The library's test configs, by path, with their content. */
    const testConfigs = (root: string): Record<string, string> =>
      Object.fromEntries(
        TEST_CONFIG_FILES.map((file) => `${root}/${file}`)
          .filter((path) => tree.exists(path))
          .map((path) => [path, tree.read(path, 'utf-8') ?? '']),
      );

    /** The one config that names the runner, with its content. */
    const testConfig = (root: string): string => {
      const configs = Object.values(testConfigs(root)).filter((content) =>
        /jest|test\s*:/.test(content),
      );
      expect(configs).toHaveLength(1);
      return configs[0] ?? '';
    };

    const occurrences = (content: string): number =>
      content.split('passWithNoTests').length - 1;

    /** Libraries whose template writes a module, with the spec beside it. */
    const MODULE_SPECS = [
      {
        root: 'libs/orders/core',
        spec: 'libs/orders/core/src/lib/orders-core.module.spec.ts',
        moduleExport: 'ordersCoreModule',
      },
      {
        root: 'libs/orders/infrastructure-node',
        spec: 'libs/orders/infrastructure-node/src/lib/orders-infrastructure-node.module.spec.ts',
        moduleExport: 'ordersNodeInfrastructureModule',
      },
    ];

    /** `features` under preset `none`: no template group, no module, no spec. */
    const SPECLESS = 'libs/orders/features-node';

    describe.each(['jest', 'vitest'] as const)('with %s', (unitTestRunner) => {
      const options: DomainGeneratorSchema = {
        ...baseOptions,
        unitTestRunner,
        platform: 'node',
        layers: ['contracts', 'core', 'features', 'infrastructure'],
      };

      it('writes a spec loading the module beside core and infrastructure-node (TD-0023)', async () => {
        await domainGenerator(tree, options);

        for (const { root, spec, moduleExport } of MODULE_SPECS) {
          const content = tree.read(spec, 'utf-8') ?? '';

          expect({ spec, exists: tree.exists(spec) }).toEqual({
            spec,
            exists: true,
          });
          expect(hasFileRole(spec)).toBe(true);
          expect(content).toContain("import { Container } from 'inversify';");
          expect(content).toContain('new Container()');
          expect(content).toContain(`container.load(${moduleExport})`);
          expect(content).toContain('expect(');
          // Each binding added later gets a line resolving it.
          expect(content).toContain('container.get(');
          // Imported only where the runner's API is not global.
          expect(content.includes("from 'vitest'")).toBe(
            appTestRunner(tree, root)?.globals === false,
          );
        }
        expect(filesWithoutRole(tree)).toEqual([]);
      });

      it('resolves the facade the core module binds', async () => {
        await domainGenerator(tree, options);

        const content =
          tree.read(
            'libs/orders/core/src/lib/orders-core.module.spec.ts',
            'utf-8',
          ) ?? '';

        expect(content).toContain(
          "import { OrdersFacade } from 'orders-contracts';",
        );
        expect(content).toContain(
          "import { CoreOrdersFacade } from './application/orders.facade';",
        );
        expect(content).toContain(
          'expect(container.get(OrdersFacade.$)).toBeInstanceOf(CoreOrdersFacade);',
        );
      });

      it('gives passWithNoTests to features-node only, once', async () => {
        await domainGenerator(tree, options);

        for (const { root } of MODULE_SPECS) {
          expect({ root, count: occurrences(testConfig(root)) }).toEqual({
            root,
            count: 0,
          });
        }
        const config = testConfig(SPECLESS);
        expect(occurrences(config)).toBe(1);
        expect(config).toContain('passWithNoTests: true');
        expect(tree.children(`${SPECLESS}/src/lib`)).toEqual([]);
      });

      it('writes no test config for contracts and ports', async () => {
        await domainGenerator(tree, options);

        expect(testConfigs('libs/orders/contracts')).toEqual({});
        expect(testConfigs('libs/orders/ports')).toEqual({});
      });

      it('changes no test config and no module spec on a second run', async () => {
        await domainGenerator(tree, options);
        const roots = [SPECLESS, ...MODULE_SPECS.map(({ root }) => root)];
        const configs = roots.map(testConfigs);
        const specs = MODULE_SPECS.map(({ spec }) => tree.read(spec, 'utf-8'));

        await domainGenerator(tree, options);

        expect(roots.map(testConfigs)).toEqual(configs);
        expect(
          MODULE_SPECS.map(({ spec }) => tree.read(spec, 'utf-8')),
        ).toEqual(specs);
      });
    });

    it('keeps the container transform entries of a jest config', async () => {
      await domainGenerator(tree, {
        ...baseOptions,
        platform: 'node',
        layers: ['contracts', 'core', 'infrastructure'],
      });

      for (const { root } of MODULE_SPECS) {
        const config = testConfig(root);
        expect(config).toContain('transformIgnorePatterns');
        expect(config).toContain('inversify');
        expect(config).toContain('@tactical-ddd/core');
      }
    });

    it('writes no module spec and no test config under the runner none', async () => {
      await domainGenerator(tree, {
        ...baseOptions,
        unitTestRunner: 'none',
        platform: 'node',
        layers: ['contracts', 'core', 'features', 'infrastructure'],
      });

      for (const { root, spec } of MODULE_SPECS) {
        expect({ root, configs: testConfigs(root) }).toEqual({
          root,
          configs: {},
        });
        expect({ spec, exists: tree.exists(spec) }).toEqual({
          spec,
          exists: false,
        });
      }
    });

    it('leaves ui alone: it keeps the sample spec of its generator', async () => {
      await domainGenerator(tree, { ...baseOptions, layers: ['ui'] });

      expect(tree.exists('libs/orders/ui/src/lib/orders-ui.spec.ts')).toBe(
        true,
      );
      expect(occurrences(testConfig('libs/orders/ui'))).toBe(0);
    });

    it('writes the module spec of the lit features library, with no passWithNoTests', async () => {
      await domainGenerator(tree, {
        ...baseOptions,
        preset: 'lit',
        unitTestRunner: 'vitest',
        layers: ['features'],
      });

      const spec =
        'libs/orders/features/src/lib/orders-features.module.spec.ts';
      const content = tree.read(spec, 'utf-8') ?? '';

      expect(content).toContain('container.load(ordersFeaturesModule)');
      expect(content.includes("from 'vitest'")).toBe(
        appTestRunner(tree, 'libs/orders/features')?.globals === false,
      );
      expect(occurrences(testConfig('libs/orders/features'))).toBe(0);
    });

    it('writes the module spec of the react features library when its generator writes a test config', async () => {
      mockReactLibraryGenerator.mockImplementationOnce(async (t, opts) => {
        writeStubLibrary(t, opts);
        t.write(
          `${opts.directory}/jest.config.cts`,
          "module.exports = {\n  displayName: 'orders-features',\n  preset: '../../../jest.preset.js',\n};\n",
        );
        return () => undefined;
      });

      await domainGenerator(tree, {
        ...baseOptions,
        preset: 'react',
        layers: ['features'],
      });

      const content =
        tree.read(
          'libs/orders/features/src/lib/orders-features.module.spec.ts',
          'utf-8',
        ) ?? '';
      expect(content).toContain('container.load(ordersFeaturesModule)');
      expect(content).not.toContain("from 'vitest'");
      expect(occurrences(testConfig('libs/orders/features'))).toBe(0);
    });

    it('writes the module spec of the vue features library, importing from vitest when globals are off', async () => {
      mockVueLibraryGenerator.mockImplementationOnce(async (t, opts) => {
        writeStubLibrary(t, opts);
        t.write(
          `${opts.directory}/vite.config.ts`,
          "import { defineConfig } from 'vite';\n\nexport default defineConfig({\n  test: {\n    environment: 'jsdom',\n  },\n});\n",
        );
        return () => undefined;
      });

      await domainGenerator(tree, {
        ...baseOptions,
        preset: 'vue',
        layers: ['features'],
      });

      const content =
        tree.read(
          'libs/orders/features/src/lib/orders-features.module.spec.ts',
          'utf-8',
        ) ?? '';
      expect(content).toContain(
        "import { describe, expect, it } from 'vitest';",
      );
      expect(content).toContain(
        "import { ordersFeaturesModule } from './orders-features.module",
      );
      expect(content).toContain('container.load(ordersFeaturesModule)');
      expect(occurrences(testConfig('libs/orders/features'))).toBe(0);
    });

    it('writes no react features spec when the library has no test config', async () => {
      await domainGenerator(tree, {
        ...baseOptions,
        preset: 'react',
        layers: ['features'],
      });

      expect(
        tree.exists(
          'libs/orders/features/src/lib/orders-features.module.spec.ts',
        ),
      ).toBe(false);
    });
  });
});
