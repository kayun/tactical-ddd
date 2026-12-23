import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import {
  Tree,
  readJson,
  readProjectConfiguration,
  getProjects,
  updateJson,
  writeJson,
} from '@nx/devkit';

import {
  lintConfigHasOverride,
  updateOverrideInLintConfig,
} from '@nx/eslint/internal';
import { libraryGenerator as jsLibraryGenerator } from '@nx/js';
import { ensureTypescript } from '@nx/js/internal';

import { sharedKernelGenerator } from './shared-kernel';
import { SharedKernelGeneratorSchema } from './schema';
import { LibraryPlatform, LibraryScope, LibraryType } from '../../types';
import { PLATFORM_DEP_CONSTRAINTS } from '../init/module-boundaries';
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

// Prettier v3 ships as ESM behind a CJS shim whose top-level `import()` throws
// under jest's VM ("dynamic import callback was invoked without
// --experimental-vm-modules"). `@nx/js`'s init generator loads it eagerly via
// `ensurePackage('prettier')`. Stub it so neither `require` nor `import` evaluates
// the real shim; the no-op formatter is irrelevant to what these tests assert.
jest.mock('prettier', () => ({
  __esModule: true,
  resolveConfig: async () => ({}),
  getFileInfo: async () => ({ ignored: false, inferredParser: 'typescript' }),
  format: async (content: string) => content,
}));

// `@nx/js` runs for real, behind a passthrough so a test can wrap its calls —
// the only way to get a library, or a workspace root, without an ESLint config
// when the run asked for one. The factory names no outer binding:
// `shared-kernel.ts` imports `@nx/js` eagerly.
jest.mock('@nx/js', () => {
  const actual = jest.requireActual<typeof import('@nx/js')>('@nx/js');
  return {
    ...actual,
    libraryGenerator: jest.fn(actual.libraryGenerator),
  };
});

describe('shared-kernel generator', () => {
  let tree: Tree;

  const baseOptions: SharedKernelGeneratorSchema = {
    directory: 'libs/shared',
    linter: 'eslint',
    unitTestRunner: 'jest',
    bundler: 'none',
    prefix: '',
  };

  // The three kernel layers: generated project name, library root and type tag.
  const LAYERS = [
    {
      project: 'shared-contracts',
      root: 'libs/shared/contracts',
      type: LibraryType.Contracts,
    },
    {
      project: 'shared-utils',
      root: 'libs/shared/utils',
      type: LibraryType.Utils,
    },
    {
      project: 'shared-infrastructure',
      root: 'libs/shared/infrastructure',
      type: LibraryType.Infrastructure,
    },
  ] as const;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  it('should run successfully', async () => {
    // Resolves to the install task; assert on the value rather than invoking it
    // (which `.toThrow()` would do, spawning a real package install).
    await expect(sharedKernelGenerator(tree, baseOptions)).resolves.toEqual(
      expect.any(Function),
    );
  });

  describe('library creation', () => {
    beforeEach(async () => {
      await sharedKernelGenerator(tree, baseOptions);
    });

    it.each(LAYERS)(
      'creates the $project library at $root',
      ({ project, root }) => {
        const config = readProjectConfiguration(tree, project);

        expect(config).toBeDefined();
        expect(config.root).toBe(root);
      },
    );

    it('creates exactly the three kernel libraries', () => {
      const names = [...getProjects(tree).keys()].sort();

      expect(names).toEqual(
        ['shared-contracts', 'shared-infrastructure', 'shared-utils'].sort(),
      );
    });
  });

  describe('nx tags', () => {
    beforeEach(async () => {
      await sharedKernelGenerator(tree, baseOptions);
    });

    it.each(LAYERS)(
      'tags $project with scope:shared and its layer type',
      ({ project, type }) => {
        const { tags } = readProjectConfiguration(tree, project);

        expect(tags).toEqual(
          expect.arrayContaining([LibraryScope.Shared, type]),
        );
      },
    );

    it('never tags any shared library with scope:domain', () => {
      for (const { project } of LAYERS) {
        const { tags } = readProjectConfiguration(tree, project);
        expect(tags).not.toContain(LibraryScope.Domain);
      }
    });
  });

  describe('directory option', () => {
    it('generates the libraries under the provided directory', async () => {
      await sharedKernelGenerator(tree, {
        ...baseOptions,
        directory: 'libs/platform',
      });

      expect(readProjectConfiguration(tree, 'shared-contracts').root).toBe(
        'libs/platform/contracts',
      );
      expect(readProjectConfiguration(tree, 'shared-utils').root).toBe(
        'libs/platform/utils',
      );
      expect(readProjectConfiguration(tree, 'shared-infrastructure').root).toBe(
        'libs/platform/infrastructure',
      );
    });
  });

  describe('prefix option', () => {
    it('prefixes the library names when a prefix is given', async () => {
      await sharedKernelGenerator(tree, {
        ...baseOptions,
        prefix: '@my-org',
      });

      const names = [...getProjects(tree).keys()].sort();

      expect(names).toEqual(
        [
          '@my-org/shared-contracts',
          '@my-org/shared-infrastructure',
          '@my-org/shared-utils',
        ].sort(),
      );
    });

    it('uses unprefixed names when no prefix is given', async () => {
      await sharedKernelGenerator(tree, baseOptions);

      expect(() =>
        readProjectConfiguration(tree, 'shared-contracts'),
      ).not.toThrow();
    });
  });

  // Tasks are inferred (Project Crystal) rather than written as explicit
  // executor targets, so these assert the per-layer config files the inferred
  // plugins key off — robust to both flat (`eslint.config.*`) and, in the
  // ESLint-8 unit env, legacy (`.eslintrc.*`) formats.
  const ESLINT_CONFIG_FILES = [
    'eslint.config.mjs',
    'eslint.config.js',
    'eslint.config.cjs',
    '.eslintrc.json',
    '.eslintrc.js',
    '.eslintrc.cjs',
  ];
  const JEST_CONFIG_FILES = [
    'jest.config.ts',
    'jest.config.cts',
    'jest.config.js',
    'jest.config.cjs',
    'jest.config.mjs',
  ];
  const layerHasConfig = (project: string, candidates: string[]): boolean => {
    const { root } = readProjectConfiguration(tree, project);
    return candidates.some((name) => tree.exists(`${root}/${name}`));
  };

  describe('unitTestRunner option', () => {
    it('always generates contracts without a test setup', async () => {
      // contracts holds only compile-time types, so it is hard-coded to 'none'
      // regardless of the requested runner.
      await sharedKernelGenerator(tree, {
        ...baseOptions,
        unitTestRunner: 'jest',
      });

      expect(layerHasConfig('shared-contracts', JEST_CONFIG_FILES)).toBe(false);
    });

    it('sets up jest for utils and infrastructure when jest is selected', async () => {
      await sharedKernelGenerator(tree, {
        ...baseOptions,
        unitTestRunner: 'jest',
      });

      expect(layerHasConfig('shared-utils', JEST_CONFIG_FILES)).toBe(true);
      expect(layerHasConfig('shared-infrastructure', JEST_CONFIG_FILES)).toBe(
        true,
      );
    });

    it('names the node types in the tsconfig.json the jest config is compiled against', async () => {
      // ts-node compiles `jest.config.cts` against the library's
      // `tsconfig.json`; TypeScript 6 (Nx 24) loads no `@types` package it does
      // not name, so `module.exports` would not type-check.
      await sharedKernelGenerator(tree, {
        ...baseOptions,
        unitTestRunner: 'jest',
      });

      for (const root of ['libs/shared/utils', 'libs/shared/infrastructure']) {
        expect(
          readJson(tree, `${root}/tsconfig.json`).compilerOptions.types,
        ).toEqual(['node']);
      }
      // contracts has no jest config, so nothing is named there.
      expect(
        readJson(tree, 'libs/shared/contracts/tsconfig.json').compilerOptions
          ?.types,
      ).toBeUndefined();
    });

    it('tests utils and infrastructure with Vitest in node — the kernel needs no DOM', async () => {
      // A programmatic call of `@nx/js:library` gets no schema default, and
      // the Vitest configuration it delegates to then falls back to `jsdom`.
      await sharedKernelGenerator(tree, {
        ...baseOptions,
        unitTestRunner: 'vitest',
      });

      for (const root of ['libs/shared/utils', 'libs/shared/infrastructure']) {
        const config = [
          'vite.config.ts',
          'vite.config.mts',
          'vitest.config.ts',
          'vitest.config.mts',
        ]
          .map((file) => tree.read(`${root}/${file}`, 'utf-8'))
          .find((content) => content != null);

        expect(config).toContain("environment: 'node'");
        expect(config).not.toContain('jsdom');
      }
    });

    it('sets up no test runner anywhere when the runner is none', async () => {
      await sharedKernelGenerator(tree, {
        ...baseOptions,
        unitTestRunner: 'none',
      });

      for (const { project } of LAYERS) {
        expect(layerHasConfig(project, JEST_CONFIG_FILES)).toBe(false);
      }
    });
  });

  describe('linter option', () => {
    it('sets up eslint for every layer when eslint is selected', async () => {
      await sharedKernelGenerator(tree, {
        ...baseOptions,
        linter: 'eslint',
      });

      for (const { project } of LAYERS) {
        expect(layerHasConfig(project, ESLINT_CONFIG_FILES)).toBe(true);
      }
    });

    it('sets up no linter when the linter is none', async () => {
      await sharedKernelGenerator(tree, {
        ...baseOptions,
        linter: 'none',
      });

      for (const { project } of LAYERS) {
        expect(layerHasConfig(project, ESLINT_CONFIG_FILES)).toBe(false);
      }
    });
  });

  describe('bundler option', () => {
    it('adds a build target to every layer when a bundler is selected', async () => {
      await sharedKernelGenerator(tree, {
        ...baseOptions,
        bundler: 'tsc',
      });

      for (const { project } of LAYERS) {
        expect(
          readProjectConfiguration(tree, project).targets?.['build'],
        ).toBeDefined();
      }
    });

    it('adds no build target when the bundler is none', async () => {
      await sharedKernelGenerator(tree, {
        ...baseOptions,
        bundler: 'none',
      });

      for (const { project } of LAYERS) {
        expect(
          readProjectConfiguration(tree, project).targets?.['build'],
        ).toBeUndefined();
      }
    });
  });

  describe('contracts source scaffolding', () => {
    beforeEach(async () => {
      await sharedKernelGenerator(tree, baseOptions);
    });

    it('removes the default placeholder lib file', () => {
      expect(
        tree.exists('libs/shared/contracts/src/lib/shared-contracts.ts'),
      ).toBe(false);
    });

    it('scaffolds the interface source files', () => {
      expect(
        tree.exists(
          'libs/shared/contracts/src/lib/interfaces/http-transport.interface.ts',
        ),
      ).toBe(true);
      expect(
        tree.exists(
          'libs/shared/contracts/src/lib/interfaces/event-bus.interface.ts',
        ),
      ).toBe(true);
    });

    it('writes no HttpClient or Store port into a new library', () => {
      expect(
        tree.exists(
          'libs/shared/contracts/src/lib/interfaces/http-client.interface.ts',
        ),
      ).toBe(false);
      expect(
        tree.exists(
          'libs/shared/contracts/src/lib/interfaces/store.interface.ts',
        ),
      ).toBe(false);
      expect(
        tree
          .children('libs/shared/contracts/src/lib/interfaces')
          .sort((a, b) => a.localeCompare(b)),
      ).toEqual(['event-bus.interface.ts', 'http-transport.interface.ts']);
    });

    it('barrel-exports every interface from index.ts', () => {
      const index = tree.read('libs/shared/contracts/src/index.ts', 'utf-8');

      expect(index).toContain('http-transport.interface');
      expect(index).toContain('event-bus.interface');
      expect(index).not.toContain('http-client');
      expect(index).not.toContain('store');
    });
  });

  describe('port tokens (TD-0001, TD-0017)', () => {
    const INTERFACES = [
      ['http-transport.interface.ts', 'HttpTransport'],
      ['http-transport.interface.ts', 'HttpInterceptor'],
      ['event-bus.interface.ts', 'EventBus'],
    ] as const;

    it('types every token with the kernel ServiceToken through a type-only import', async () => {
      await sharedKernelGenerator(tree, baseOptions);

      for (const [file, port] of INTERFACES) {
        const source =
          tree.read(
            `libs/shared/contracts/src/lib/interfaces/${file}`,
            'utf-8',
          ) ?? '';

        expect(source).toMatch(
          /import type \{[^}]*\bServiceToken\b[^}]*\} from '@tactical-ddd\/core'/,
        );
        expect(source).toContain(
          `$: Symbol.for('shared/${port}') as ServiceToken<${port}>`,
        );
        expect(source).not.toContain(`from 'inversify'`);
      }
    });

    it('declares the kernel, not the container, in the contracts manifest when the library has one', async () => {
      await sharedKernelGenerator(tree, { ...baseOptions, bundler: 'tsc' });

      const dependencies =
        readJson(tree, 'libs/shared/contracts/package.json').dependencies ?? {};

      expect(dependencies).toHaveProperty('@tactical-ddd/core');
      expect(dependencies).not.toHaveProperty('inversify');
    });

    it('adds the container to the workspace when it manages no version yet', async () => {
      await sharedKernelGenerator(tree, baseOptions);

      expect(readJson(tree, 'package.json').dependencies.inversify).toBe(
        '^8.0.0',
      );
    });

    it('leaves an existing container version untouched, and follows it in the manifest', async () => {
      updateJson(tree, 'package.json', (pkg) => {
        pkg.dependencies = { ...pkg.dependencies, inversify: '8.1.0' };
        return pkg;
      });

      await sharedKernelGenerator(tree, { ...baseOptions, bundler: 'tsc' });

      expect(readJson(tree, 'package.json').dependencies.inversify).toBe(
        '8.1.0',
      );
      // The adapter's library imports the container, so its manifest
      // follows the workspace's range.
      expect(
        readJson(tree, 'libs/shared/infrastructure/package.json').dependencies
          .inversify,
      ).toBe('8.1.0');
    });

    describe('the produced contracts tsconfig chain compiles', () => {
      // The mirror of the domain generator's check: the type-only import of
      // the container has to resolve, and inversify publishes an `exports`
      // map only, which the classic `node` resolution of an integrated
      // workspace cannot read (TS2307 — a program diagnostic the e2e build
      // catches; here the config is parsed, its option pairs validated and
      // the resolution the generator writes asserted).
      const ts = ensureTypescript();
      const CONFIG = 'libs/shared/contracts/tsconfig.lib.json';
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

      it('in an integrated workspace (tsconfig paths, module: commonjs)', async () => {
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

        await sharedKernelGenerator(tree, { ...baseOptions, bundler: 'tsc' });

        expect(
          readJson(tree, 'libs/shared/contracts/tsconfig.json').compilerOptions
            .module,
        ).toBe('commonjs');
        expect(configDiagnostics(CONFIG)).toEqual([]);
        expect(readJson(tree, CONFIG).compilerOptions).toMatchObject({
          module: 'nodenext',
          moduleResolution: 'nodenext',
        });
        // Resolution only: the contracts library has no decorated class.
        expect(readJson(tree, CONFIG).compilerOptions).not.toHaveProperty(
          'experimentalDecorators',
        );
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

        await sharedKernelGenerator(tree, { ...baseOptions, bundler: 'tsc' });

        expect(configDiagnostics(CONFIG)).toEqual([]);
        // The inherited resolution already reads `exports`: left alone.
        expect(readJson(tree, CONFIG).compilerOptions).not.toHaveProperty(
          'moduleResolution',
        );
      });
    });
  });

  describe('transport port (TD-0001, TD-0016)', () => {
    const HTTP_TRANSPORT =
      'libs/shared/contracts/src/lib/interfaces/http-transport.interface.ts';
    const source = () => tree.read(HTTP_TRANSPORT, 'utf-8') ?? '';

    beforeEach(async () => {
      await sharedKernelGenerator(tree, baseOptions);
    });

    it('aliases the kernel HttpTransport and declares its token', () => {
      const kernelImport =
        /import type \{([^}]*)\} from '@tactical-ddd\/core'/.exec(
          source(),
        )?.[1] ?? '';

      expect(kernelImport).toMatch(/\bHttpTransport as KernelHttpTransport\b/);
      expect(kernelImport).toMatch(
        /\bHttpInterceptor as KernelHttpInterceptor\b/,
      );
      expect(kernelImport).toMatch(/\bHttpError\b/);
      expect(kernelImport).toMatch(/\bHttpNext\b/);
      expect(source()).toContain(
        'export type HttpTransport = KernelHttpTransport;',
      );
      expect(source()).toContain(
        "$: Symbol.for('shared/HttpTransport') as ServiceToken<HttpTransport>",
      );
    });

    it('aliases the kernel HttpInterceptor and declares its multi-bound token (TD-0027)', () => {
      expect(source()).toContain(
        'export type HttpInterceptor = KernelHttpInterceptor;',
      );
      expect(source()).toContain(
        "$: Symbol.for('shared/HttpInterceptor') as ServiceToken<HttpInterceptor>",
      );
    });

    it('re-exports HttpNext and HttpError as types only (TD-0001, TD-0027)', () => {
      expect(source()).toContain('export type { HttpError, HttpNext };');
      expect(source()).not.toMatch(/export (?!type)[^\n]*\bHttpError\b/);
      expect(source()).not.toMatch(/export (?!type)[^\n]*\bHttpNext\b/);
    });

    it('re-exports the kernel request types, as types', () => {
      expect(source()).toContain(
        "export type { HttpRequest, HttpMethod, HttpQuery } from '@tactical-ddd/core'",
      );
    });

    it('imports the kernel for types only and holds no runtime logic', () => {
      expect(source()).not.toMatch(
        /(?:import|export) \{[^}]*\} from '@tactical-ddd\/core'/,
      );
      expect(source()).not.toMatch(/export \* from/);
      expect(source()).not.toMatch(/\bclass\s/);
      expect(source()).not.toMatch(/\bnew\s/);
      expect(source()).not.toMatch(/\bfunction\b/);
    });

    it('is the port the bus token is typed like', () => {
      const eventBus =
        tree.read(
          'libs/shared/contracts/src/lib/interfaces/event-bus.interface.ts',
          'utf-8',
        ) ?? '';

      expect(eventBus).toContain('typed like `HttpTransport.$`');
      expect(eventBus).not.toContain('HttpClient');
    });
  });

  describe('event bus contract (TD-0022)', () => {
    const EVENT_BUS =
      'libs/shared/contracts/src/lib/interfaces/event-bus.interface.ts';
    const source = () => tree.read(EVENT_BUS, 'utf-8') ?? '';

    const useTsSolutionLayout = () => {
      writeJson(tree, 'tsconfig.base.json', {
        compilerOptions: {
          composite: true,
          declarationMap: true,
          emitDeclarationOnly: true,
          lib: ['es2022'],
          module: 'nodenext',
          moduleResolution: 'nodenext',
          skipLibCheck: true,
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
    };

    it('re-exports the kernel EventHandler and aliases the kernel EventBus', async () => {
      await sharedKernelGenerator(tree, baseOptions);

      expect(source()).toContain(
        "export type { EventHandler } from '@tactical-ddd/core'",
      );
      expect(source()).toMatch(
        /export type EventBus<TEvent extends DomainEvent = DomainEvent>\s*=\s*KernelEventBus<TEvent>/,
      );
    });

    it('imports the kernel for types only and holds no runtime logic', async () => {
      await sharedKernelGenerator(tree, baseOptions);

      expect(source()).toContain("from '@tactical-ddd/core'");
      expect(source()).not.toMatch(
        /import \{[^}]*\} from '@tactical-ddd\/core'/,
      );
      expect(source()).not.toMatch(/\bclass\s/);
      expect(source()).not.toMatch(/\bnew\s/);
      expect(source()).not.toMatch(/\bfunction\b/);
    });

    it('declares the kernel in the contracts manifest (ts-solution layout)', async () => {
      useTsSolutionLayout();

      await sharedKernelGenerator(tree, { ...baseOptions, bundler: 'tsc' });

      expect(
        readJson(tree, 'libs/shared/contracts/package.json').dependencies?.[
          '@tactical-ddd/core'
        ],
      ).toBeDefined();
    });

    it('follows a pinned kernel version and leaves it untouched', async () => {
      useTsSolutionLayout();
      updateJson(tree, 'package.json', (pkg) => {
        pkg.dependencies = {
          ...pkg.dependencies,
          '@tactical-ddd/core': '0.1.5',
        };
        return pkg;
      });

      await sharedKernelGenerator(tree, { ...baseOptions, bundler: 'tsc' });

      expect(
        readJson(tree, 'package.json').dependencies['@tactical-ddd/core'],
      ).toBe('0.1.5');
      expect(
        readJson(tree, 'libs/shared/contracts/package.json').dependencies[
          '@tactical-ddd/core'
        ],
      ).toBe('0.1.5');
    });

    it('adds the kernel to the workspace when it manages no version yet', async () => {
      await sharedKernelGenerator(tree, baseOptions);

      expect(
        readJson(tree, 'package.json').dependencies['@tactical-ddd/core'],
      ).toBeDefined();
    });
  });

  describe('contracts barrel honors the resolved module format', () => {
    it('omits .js extensions for a CommonJS library (tsc bundler)', async () => {
      await sharedKernelGenerator(tree, { ...baseOptions, bundler: 'tsc' });

      const index = tree.read('libs/shared/contracts/src/index.ts', 'utf-8');

      expect(index).toContain("'./lib/interfaces/http-transport.interface'");
      expect(index).toContain("'./lib/interfaces/event-bus.interface'");
      expect(index).not.toContain('.interface.js');
      expect(index).not.toContain('store.interface');
      expect(index).not.toContain('http-client.interface');
    });

    it('appends .js extensions for an ESM library (vite bundler)', async () => {
      await sharedKernelGenerator(tree, { ...baseOptions, bundler: 'vite' });

      const index = tree.read('libs/shared/contracts/src/index.ts', 'utf-8');

      expect(index).toContain("'./lib/interfaces/http-transport.interface.js'");
      expect(index).toContain("'./lib/interfaces/event-bus.interface.js'");
      expect(index).not.toContain('store.interface');
      expect(index).not.toContain('http-client.interface');
    });
  });

  describe.each([
    { layer: 'utils', root: 'libs/shared/utils', placeholder: 'shared-utils' },
    {
      layer: 'infrastructure',
      root: 'libs/shared/infrastructure',
      placeholder: 'shared-infrastructure',
    },
  ])('$layer source scaffolding', ({ root, placeholder }) => {
    beforeEach(async () => {
      await sharedKernelGenerator(tree, baseOptions);
    });

    it('removes the default placeholder lib and spec files', () => {
      expect(tree.exists(`${root}/src/lib/${placeholder}.ts`)).toBe(false);
      expect(tree.exists(`${root}/src/lib/${placeholder}.spec.ts`)).toBe(false);
    });
  });

  it('leaves an empty barrel index.ts in utils', async () => {
    await sharedKernelGenerator(tree, baseOptions);

    expect(tree.read('libs/shared/utils/src/index.ts', 'utf-8')?.trim()).toBe(
      '',
    );
  });

  describe('fetch transport adapter (TD-0005, TD-0016, TD-0025, TD-0027)', () => {
    const ROOT = 'libs/shared/infrastructure';
    const BARREL = `${ROOT}/src/index.ts`;
    const ADAPTER = `${ROOT}/src/lib/fetch-http-transport.adapter.ts`;
    const CONFIG_PORT = `${ROOT}/src/lib/fetch-http-transport-config.port.ts`;
    const SPEC = `${ROOT}/src/lib/fetch-http-transport.adapter.spec.ts`;
    const read = (file: string): string => tree.read(file, 'utf-8') ?? '';

    /** Every file under `root`, path to content. */
    const filesUnder = (root: string): Map<string, string> => {
      const found = new Map<string, string>();
      const walk = (directory: string): void => {
        for (const child of tree.children(directory)) {
          const path = `${directory}/${child}`;
          if (tree.isFile(path)) {
            found.set(path, read(path));
          } else {
            walk(path);
          }
        }
      };
      walk(root);
      return found;
    };

    /** The module specifiers the `.ts` files under `src/` import or re-export. */
    const importedSpecifiers = (): string[] =>
      [...filesUnder(`${ROOT}/src`)]
        .filter(([path]) => path.endsWith('.ts'))
        .flatMap(([, source]) =>
          [...source.matchAll(/\bfrom\s+'([^']+)'/g)].map((match) => match[1]),
        );

    it('writes the adapter, its config port, its spec and the barrel', async () => {
      await sharedKernelGenerator(tree, baseOptions);

      expect([...filesUnder(`${ROOT}/src`).keys()].sort()).toEqual(
        [ADAPTER, BARREL, CONFIG_PORT, SPEC].sort(),
      );
    });

    it('exports the adapter and the config port from the barrel (TD-0005)', async () => {
      await sharedKernelGenerator(tree, { ...baseOptions, bundler: 'tsc' });

      expect(read(BARREL).trim().split('\n')).toEqual([
        "export * from './lib/fetch-http-transport.adapter';",
        "export * from './lib/fetch-http-transport-config.port';",
      ]);
      expect(read(ADAPTER)).toContain(
        "from './fetch-http-transport-config.port';",
      );
      expect(read(SPEC)).toContain("from './fetch-http-transport.adapter';");
    });

    it('appends .js to every relative specifier of an ESM library (vite bundler)', async () => {
      await sharedKernelGenerator(tree, { ...baseOptions, bundler: 'vite' });

      expect(read(BARREL).trim().split('\n')).toEqual([
        "export * from './lib/fetch-http-transport.adapter.js';",
        "export * from './lib/fetch-http-transport-config.port.js';",
      ]);

      const relative = importedSpecifiers().filter((specifier) =>
        specifier.startsWith('.'),
      );
      expect(relative.length).toBeGreaterThan(0);
      expect(
        relative.filter((specifier) => !specifier.endsWith('.js')),
      ).toEqual([]);
    });

    it('implements the HttpTransport of shared-contracts as an injectable class over the global fetch (TD-0005)', async () => {
      await sharedKernelGenerator(tree, baseOptions);

      const adapter = read(ADAPTER);

      // The workspace's port, not the kernel type it aliases: a change of the
      // port breaks the adapter, not the binding in the composition root.
      expect(adapter).toMatch(
        /import type \{[^}]*\bHttpTransport\b[^}]*\} from 'shared-contracts'/,
      );
      expect(adapter).toMatch(
        /@injectable\(\)\s+export class FetchHttpTransport implements HttpTransport \{/,
      );
      expect(adapter).toMatch(
        /@inject\(FetchHttpTransportConfigPort\.\$\)\s+private readonly config: FetchHttpTransportConfigPort,/,
      );
      // The signature of the kernel port, word for word.
      expect(adapter).toContain(
        'send<TResponse>(request: HttpRequest): Promise<TResponse> {',
      );
      expect(adapter).toMatch(/\bawait fetch\(/);
      // The kernel's one error; the adapter declares none of its own, and no
      // token beside the implementation (TD-0023, TD-0027).
      expect(adapter).not.toMatch(/FetchHttp\w*Error/);
      expect(adapter).not.toMatch(/\bclass \w+ extends Error\b/);
      expect(adapter).not.toContain('Symbol.for(');
    });

    it('takes HttpError and interceptTransport from the kernel as values (TD-0026, TD-0027)', async () => {
      await sharedKernelGenerator(tree, baseOptions);

      const adapter = read(ADAPTER);

      expect(adapter).toContain(
        "import { HttpError, interceptTransport } from '@tactical-ddd/core';",
      );
      // The token and its type, from the workspace's contracts library.
      expect(adapter).toContain(
        "import { HttpInterceptor } from 'shared-contracts';",
      );
      expect(adapter).toContain(
        "import { inject, injectable, multiInject, optional } from 'inversify';",
      );
    });

    it('takes every HttpInterceptor.$ binding by optional multi-injection and sends through interceptTransport (TD-0027)', async () => {
      await sharedKernelGenerator(tree, baseOptions);

      const adapter = read(ADAPTER);

      // Optional, so a workspace without an interceptor still resolves it.
      expect(adapter).toMatch(
        /@multiInject\(HttpInterceptor\.\$\)\s+@optional\(\)\s+interceptors: readonly HttpInterceptor\[\] = \[\],/,
      );
      expect(adapter).toMatch(
        /this\.chain = interceptTransport\(\s*\{[^}]*this\.fetchOnce<TResponse>\(request\),?\s*\},\s*interceptors,?\s*\);/,
      );
      expect(adapter).toMatch(
        /async send<TResponse>\(request: HttpRequest\): Promise<TResponse> \{[^}]*?resolveUrl\(this\.config\.getFetchHttpTransportConfig\(\)\.baseUrl, request\.url\);\s+return this\.chain\.send<TResponse>\(request\);\s+\}/,
      );
      // `meta` reaches the interceptors and is never read for the wire.
      expect(adapter).not.toMatch(/request\.meta|\bmeta\s*[:,}]/);
    });

    it('takes the port from the prefixed contracts package', async () => {
      await sharedKernelGenerator(tree, { ...baseOptions, prefix: '@my-org' });

      expect(read(ADAPTER)).toMatch(
        /import type \{[^}]*\bHttpTransport\b[^}]*\} from '@my-org\/shared-contracts'/,
      );
      expect(read(SPEC)).toContain("from '@my-org/shared-contracts'");
    });

    it('rejects a status outside 2xx with the kernel HttpError (TD-0027)', async () => {
      await sharedKernelGenerator(tree, baseOptions);

      expect(read(ADAPTER)).toMatch(
        /if \(!response\.ok\) \{[^}]*throw new HttpError\(\{\s+status: response\.status,\s+body: parseErrorBody\(text, contentType\),\s+method: request\.method,\s+url: errorUrl,\s+\}\);/,
      );
      expect(read(SPEC)).toContain(
        "it('rejects on a status outside 2xx with the kernel HttpError'",
      );
    });

    it('rejects a 2xx body that is not the JSON it claims to be with an HttpError, the parse error as the cause', async () => {
      await sharedKernelGenerator(tree, baseOptions);

      // The success path does not let the bare `SyntaxError` out.
      expect(read(ADAPTER)).toMatch(
        /try \{\s+return parseBody\(text, contentType\) as TResponse;\s+\} catch \(error\) \{[^]*?throw new HttpError\(\s+\{\s+status: response\.status,\s+body: text,\s+method: request\.method,\s+url: errorUrl,\s+\},\s+\{ cause: error \},\s+\);/,
      );
      expect(read(SPEC)).toContain(
        "it('rejects with an HttpError caused by the parse error when a 2xx response is not the JSON it claims to be'",
      );
    });

    it('resolves the address against baseUrl with new URL and rejects one that leaves it (TD-0026)', async () => {
      await sharedKernelGenerator(tree, baseOptions);

      const adapter = read(ADAPTER);
      const spec = read(SPEC);

      expect(adapter).toContain(
        'function resolveUrl(baseUrl: string, url: string): URL {',
      );
      expect(adapter).not.toMatch(/export function resolveUrl/);
      expect(adapter).toContain('new URL(baseUrl)');
      expect(adapter).toMatch(/new URL\(url\.replace\([^)]*\), base\)/);
      expect(adapter).toContain('throw outsideBase(url);');
      expect(adapter).toContain('new TypeError(');
      expect(adapter).toContain('resolved.origin !== base.origin');
      expect(adapter).toContain('!resolved.pathname.startsWith(base.pathname)');
      // The query is appended as before; the error url carries none (TD-0027).
      expect(adapter).toContain('withQuery(address, request.query)');
      // Appended through `searchParams`, so a url's own query is kept.
      expect(adapter).toContain(
        'result.searchParams.append(name, String(value))',
      );
      expect(adapter).toContain(
        'const errorUrl = `${address.origin}${address.pathname}`;',
      );
      expect(adapter).not.toContain('joinUrl');
      for (const url of [
        "'../admin'",
        "'a/../../x'",
        "'//evil.example/x'",
        "'https://evil.example/x'",
      ]) {
        expect(spec).toContain(url);
      }
      expect(spec).toContain('expect(failure).toBeInstanceOf(TypeError);');
      expect(spec).toContain('expect(calls).toEqual([]);');
    });

    it('leaves the reading of a status to a resolver, not to a use case (TD-0016)', async () => {
      await sharedKernelGenerator(tree, baseOptions);

      const adapter = read(ADAPTER);

      expect(adapter).toMatch(/only a resolver reads its status \(TD-0016\)/);
      expect(adapter).not.toMatch(/or the use case/);
    });

    it('declares the config port with getFetchHttpTransportConfig() and a typed token (TD-0005)', async () => {
      await sharedKernelGenerator(tree, baseOptions);

      const port = read(CONFIG_PORT);

      expect(port).toContain(
        "import type { ServiceToken } from '@tactical-ddd/core'",
      );
      expect(port).toMatch(
        /export type FetchHttpTransportConfigPort = Readonly<\{\s+getFetchHttpTransportConfig\(\): FetchHttpTransportConfig;\s+\}>/,
      );
      expect(port).toMatch(
        /export type FetchHttpTransportConfig = Readonly<\{\s+baseUrl: string;\s+headers\?: Readonly<Record<string, string>>;\s+\}>/,
      );
      expect(port).toMatch(
        /\$: Symbol\.for\(\s*'shared\/FetchHttpTransportConfigPort',?\s*\) as ServiceToken<FetchHttpTransportConfigPort>/,
      );
      // Types and the token only: the application implements the port.
      expect(port).not.toMatch(/\bclass\s/);
      expect(port).not.toMatch(/\bfunction\b/);
    });

    it('declares exactly the contracts library, the container and the kernel in the manifest (TD-0024, TD-0026)', async () => {
      tree.write('pnpm-lock.yaml', '');

      await sharedKernelGenerator(tree, { ...baseOptions, bundler: 'tsc' });

      const dependencies: Record<string, string> =
        readJson(tree, `${ROOT}/package.json`).dependencies ?? {};
      // What `@nx/js:library` declares by itself, read from the sibling
      // library the generator adds nothing to.
      const declaredByNx: Record<string, string> =
        readJson(tree, 'libs/shared/utils/package.json').dependencies ?? {};

      expect(
        Object.keys(dependencies)
          .filter((name) => !(name in declaredByNx))
          .sort(),
      ).toEqual(['@tactical-ddd/core', 'inversify', 'shared-contracts']);
      expect(dependencies.inversify).toBe('^8.0.0');
      // The kernel at the range the contracts library declares.
      expect(dependencies['@tactical-ddd/core']).toBe(
        readJson(tree, 'libs/shared/contracts/package.json').dependencies[
          '@tactical-ddd/core'
        ],
      );
      // The sibling library through the workspace protocol (TD-0017).
      expect(dependencies['shared-contracts']).toBe('workspace:*');
    });

    it('declares the contracts library as any version under npm, which has no workspace protocol', async () => {
      tree.write('package-lock.json', '{}');

      await sharedKernelGenerator(tree, {
        ...baseOptions,
        bundler: 'tsc',
        prefix: '@my-org',
      });

      expect(
        readJson(tree, `${ROOT}/package.json`).dependencies[
          '@my-org/shared-contracts'
        ],
      ).toBe('*');
    });

    it.each(['jest', 'vitest'] as const)(
      'imports nothing but the contracts library, the container, the kernel and its own files (%s)',
      async (unitTestRunner) => {
        await sharedKernelGenerator(tree, { ...baseOptions, unitTestRunner });

        const packages = importedSpecifiers().filter(
          (specifier) => !specifier.startsWith('.'),
        );

        // The declared packages are imported, and nothing else is: no
        // `node:` built-in, no platform SDK, no test runner (TD-0021, TD-0025).
        expect([...new Set(packages)].sort()).toEqual([
          '@tactical-ddd/core',
          'inversify',
          'shared-contracts',
        ]);
        for (const source of filesUnder(`${ROOT}/src`).values()) {
          expect(source).not.toMatch(/node:|react-native|react-dom/);
          expect(source).not.toMatch(/\brequire\(|\bimport\(/);
        }
      },
    );

    it('imports HttpError from the kernel and the HttpInterceptor token from contracts in the spec', async () => {
      await sharedKernelGenerator(tree, baseOptions);

      expect(read(SPEC)).toContain(
        "import { HttpError, HttpMethod } from '@tactical-ddd/core';",
      );
      expect(read(SPEC)).toContain(
        "import { HttpInterceptor } from 'shared-contracts';",
      );
      expect(read(SPEC)).not.toMatch(/FetchHttp\w*Error/);
      // Resolved from a real container, with no and with several interceptors.
      expect(read(SPEC)).toContain(
        "import { Container, ContainerModule } from 'inversify';",
      );
      expect(read(SPEC)).toContain(
        'container.bind(HttpInterceptor.$).toConstantValue(interceptor);',
      );
      // Binding order across container modules: the root's first (TD-0027).
      expect(read(SPEC)).toContain('new ContainerModule((options) => {');
      expect(read(SPEC)).toContain("container.load(module('a'), module('b'));");
      expect(read(SPEC)).toContain(
        "expect(log).toEqual(['root>', 'a>', 'b>', 'fetch', '<b', '<a', '<root']);",
      );
      // Hand-written doubles only, so the same file runs under both runners
      // (TD-0017).
      expect(read(SPEC)).not.toMatch(/\b(?:jest|vi)\./);
    });

    it('turns the decorator compiler options on in the lib and spec tsconfigs (TD-0017)', async () => {
      await sharedKernelGenerator(tree, baseOptions);

      for (const file of ['tsconfig.lib.json', 'tsconfig.spec.json']) {
        const { compilerOptions } = readJson(tree, `${ROOT}/${file}`);

        expect(compilerOptions.experimentalDecorators).toBe(true);
        expect(compilerOptions.emitDecoratorMetadata).toBe(true);
        expect(compilerOptions.moduleResolution).toBe('nodenext');
      }
    });

    it('lets jest compile the container and the kernel for the adapter spec (ADR-0008)', async () => {
      await sharedKernelGenerator(tree, baseOptions);

      const config = read(`${ROOT}/jest.config.cts`);
      expect(config).toContain('jest.preset.js');
      expect(config).toContain(
        "transformIgnorePatterns: ['node_modules/(?!(inversify|@inversifyjs|@tactical-ddd/core)/)']",
      );
      // The workspace preset keeps naming the container only.
      expect(read('jest.preset.js')).toContain(
        "transformIgnorePatterns: ['node_modules/(?!(inversify|@inversifyjs)/)']",
      );
      expect(read('jest.preset.js')).not.toContain('@tactical-ddd/core');
      // Only the library that loads the kernel as a value gets the entry.
      expect(read('libs/shared/contracts/jest.config.cts')).not.toContain(
        '@tactical-ddd/core',
      );
    });

    it('writes no kernel entry into the config of a vitest library, which loads ESM as it is', async () => {
      await sharedKernelGenerator(tree, {
        ...baseOptions,
        unitTestRunner: 'vitest',
      });

      expect(
        tree.children(ROOT).filter((file) => file.startsWith('jest.config')),
      ).toEqual([]);
      for (const file of tree.children(ROOT)) {
        if (/^vite(?:st)?\.config\./.test(file)) {
          expect(read(`${ROOT}/${file}`)).not.toContain('@tactical-ddd/core');
        }
      }
    });

    it('writes the same spec for vitest, which runs it on its globals', async () => {
      const jestTree = createTreeWithEmptyWorkspace();
      await sharedKernelGenerator(jestTree, baseOptions);

      await sharedKernelGenerator(tree, {
        ...baseOptions,
        unitTestRunner: 'vitest',
      });

      expect(read(SPEC)).toBe(jestTree.read(SPEC, 'utf-8'));
      expect(read(SPEC)).not.toContain("from 'vitest'");

      const config = [
        'vite.config.ts',
        'vite.config.mts',
        'vitest.config.ts',
        'vitest.config.mts',
      ]
        .map((file) => tree.read(`${ROOT}/${file}`, 'utf-8'))
        .find((content) => content != null);
      expect(config).toContain('globals: true');
      expect(
        readJson(tree, `${ROOT}/tsconfig.spec.json`).compilerOptions.types,
      ).toContain('vitest/globals');
    });

    it('writes no spec into a library without a test runner', async () => {
      await sharedKernelGenerator(tree, {
        ...baseOptions,
        unitTestRunner: 'none',
      });

      expect([...filesUnder(`${ROOT}/src`).keys()].sort()).toEqual(
        [ADAPTER, BARREL, CONFIG_PORT].sort(),
      );
      // Nor a jest config to carry the kernel entry.
      expect(
        tree.children(ROOT).filter((file) => file.startsWith('jest.config')),
      ).toEqual([]);
    });

    describe('beside a contracts library the run did not write', () => {
      const HTTP_TRANSPORT =
        'libs/shared/contracts/src/lib/interfaces/http-transport.interface.ts';
      let warn: jest.SpyInstance;

      beforeEach(() => {
        warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      });

      afterEach(() => {
        warn.mockRestore();
      });

      const adapterWarnings = (): string[] =>
        warn.mock.calls
          .map((call: unknown[]) => String(call[0]))
          .filter((line) => line.includes(ADAPTER));

      it('warns once that the adapter needs the transport port an earlier contracts library lacks', async () => {
        // A contracts library as a release before the transport port wrote
        // it: the generator finds it and does not rewrite it.
        writeJson(tree, 'libs/shared/contracts/project.json', {
          name: 'shared-contracts',
          sourceRoot: 'libs/shared/contracts/src',
          projectType: 'library',
        });

        await sharedKernelGenerator(tree, baseOptions);

        expect(tree.exists(ADAPTER)).toBe(true);
        expect(tree.exists(HTTP_TRANSPORT)).toBe(false);
        expect(adapterWarnings()).toHaveLength(1);
        expect(adapterWarnings()[0]).toContain(
          'imports HttpTransport from shared-contracts',
        );
        expect(adapterWarnings()[0]).toContain(HTTP_TRANSPORT);
        expect(adapterWarnings()[0]).toContain('HttpInterceptor.$');
      });

      it('warns once that the adapter needs the interceptor a transport port of before TD-0027 lacks', async () => {
        writeJson(tree, 'libs/shared/contracts/project.json', {
          name: 'shared-contracts',
          sourceRoot: 'libs/shared/contracts/src',
          projectType: 'library',
        });
        const port = 'export type HttpTransport = unknown;\n';
        tree.write(HTTP_TRANSPORT, port);

        await sharedKernelGenerator(tree, baseOptions);

        expect(tree.exists(ADAPTER)).toBe(true);
        expect(tree.read(HTTP_TRANSPORT, 'utf-8')).toBe(port);
        expect(adapterWarnings()).toHaveLength(1);
        expect(adapterWarnings()[0]).toContain(
          'imports HttpInterceptor from shared-contracts',
        );
        expect(adapterWarnings()[0]).toContain(HTTP_TRANSPORT);
        expect(adapterWarnings()[0]).toContain('HttpInterceptor.$');
      });

      it('says nothing when the same run wrote the port', async () => {
        await sharedKernelGenerator(tree, baseOptions);

        expect(tree.exists(HTTP_TRANSPORT)).toBe(true);
        expect(adapterWarnings()).toEqual([]);
      });
    });

    describe('on a later run', () => {
      let log: jest.SpyInstance;

      beforeEach(() => {
        log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
      });

      afterEach(() => {
        log.mockRestore();
      });

      const adapterLines = (): string[] =>
        log.mock.calls
          .map((call: unknown[]) => String(call[0]))
          .filter((line) => line.includes('fetch-http-transport'));

      it('changes nothing and says nothing about the adapter', async () => {
        await sharedKernelGenerator(tree, { ...baseOptions, bundler: 'tsc' });
        const before = filesUnder(ROOT);
        const workspaceManifest = read('package.json');
        log.mockClear();

        await sharedKernelGenerator(tree, { ...baseOptions, bundler: 'tsc' });

        expect(filesUnder(ROOT)).toEqual(before);
        expect(read('package.json')).toBe(workspaceManifest);
        expect(adapterLines()).toEqual([]);
      });

      it('writes nothing into an existing library without the adapter and names it once as optional', async () => {
        // A library as a release before the transport adapter wrote it.
        await sharedKernelGenerator(tree, { ...baseOptions, bundler: 'tsc' });
        tree.delete(ADAPTER);
        tree.delete(CONFIG_PORT);
        tree.delete(SPEC);
        tree.write(BARREL, '');
        updateJson(tree, `${ROOT}/package.json`, (pkg) => {
          delete pkg.dependencies['shared-contracts'];
          delete pkg.dependencies.inversify;
          return pkg;
        });
        // A jest config as that release wrote it, without the kernel.
        tree.write(
          `${ROOT}/jest.config.cts`,
          "module.exports = { displayName: 'shared-infrastructure', preset: '../../../jest.preset.js' };\n",
        );
        const before = filesUnder(ROOT);
        log.mockClear();

        await sharedKernelGenerator(tree, { ...baseOptions, bundler: 'tsc' });

        expect(filesUnder(ROOT)).toEqual(before);
        expect(adapterLines()).toHaveLength(1);
        expect(adapterLines()[0]).toContain('Optional');
        expect(adapterLines()[0]).toContain(ADAPTER);
        expect(adapterLines()[0]).toContain(CONFIG_PORT);
        expect(adapterLines()[0]).toContain('by hand');
        expect(adapterLines()[0]).toContain(
          'declare shared-contracts, inversify and @tactical-ddd/core',
        );
        expect(adapterLines()[0]).toContain('TD-0027');
      });
    });
  });

  describe('README description files', () => {
    describe('without a prefix', () => {
      beforeEach(async () => {
        await sharedKernelGenerator(tree, baseOptions);
      });

      it.each(LAYERS)(
        'writes a titled README into the $project library',
        ({ project, root }) => {
          expect(tree.exists(`${root}/README.md`)).toBe(true);
          // The default `@nx/js` README is overwritten with ours, whose H1 is
          // the package name — unprefixed here.
          expect(tree.read(`${root}/README.md`, 'utf-8')).toContain(
            `# ${project}`,
          );
        },
      );
    });

    describe('what the READMEs promise', () => {
      beforeEach(async () => {
        await sharedKernelGenerator(tree, baseOptions);
      });

      it('names the transport and bus ports in the contracts README, and no earlier port', () => {
        const readme =
          tree.read('libs/shared/contracts/README.md', 'utf-8') ?? '';

        expect(readme).toContain('`HttpTransport.$`');
        expect(readme).toContain('`EventBus.$`');
        expect(readme).not.toMatch(/HttpClient|\bStore\b/);
      });

      it('does not let a contracts library import shared-utils in the utils README (TD-0001)', () => {
        const readme = tree.read('libs/shared/utils/README.md', 'utf-8') ?? '';

        expect(readme).not.toContain('`contracts`/`core`');
        expect(readme).toMatch(
          /rejects the import from a `contracts` or a `ports`\s+library/,
        );
        expect(readme).toContain('**May import:** `shared-contracts` only.');
      });

      it('lists what lint allows the infrastructure library and names the transport adapter', () => {
        const readme =
          tree.read('libs/shared/infrastructure/README.md', 'utf-8') ?? '';

        expect(readme).toContain(
          '**May import:** `shared-contracts` and `shared-utils`',
        );
        expect(readme).toContain('`FetchHttpTransport`');
        expect(readme).toContain('`HttpTransport`');
        expect(readme).toContain('`FetchHttpTransportConfigPort`');
        expect(readme).toContain(
          '`shared-contracts`, `inversify` and `@tactical-ddd/core`',
        );
        // The kernel's error and the interceptor token (TD-0027).
        expect(readme).toContain('`HttpError`');
        expect(readme).toContain('`HttpInterceptor.$`');
        expect(readme).not.toMatch(/FetchHttp\w*Error/);
        // A status is a resolver's to read, never a use case's (TD-0016).
        expect(readme).toMatch(/Only a\s+resolver/);
        expect(readme).toMatch(/not the JSON it claims to be/);
        // The address is resolved inside the base url (TD-0026).
        expect(readme).toContain('`new URL`');
        expect(readme).toContain('`TypeError`');
        expect(readme).not.toContain('joins the base url');
        expect(readme).not.toMatch(/HttpClient|\bStore\b|node:/);
        expect(readme).not.toContain('or `shared-utils`');
      });

      it('lists what lint allows a platform infrastructure library and names the transport port', async () => {
        await sharedKernelGenerator(tree, {
          ...baseOptions,
          platforms: ['web'],
        });

        const readme =
          tree.read('libs/shared/infrastructure-web/README.md', 'utf-8') ?? '';

        expect(readme).toContain(
          '**May import:** `shared-contracts`, `shared-utils` and `shared-infrastructure`',
        );
        expect(readme).toContain('`HttpTransport`');
        expect(readme).toContain('`FetchHttpTransport`');
        expect(readme).not.toMatch(/HttpClient|\bStore\b|node:/);
        expect(readme).not.toContain(
          'Imports from a domain library, `shared-utils`',
        );
      });
    });

    describe('with a prefix', () => {
      beforeEach(async () => {
        await sharedKernelGenerator(tree, {
          ...baseOptions,
          prefix: '@my-org',
        });
      });

      it.each(LAYERS)(
        'titles the $project README with the prefixed package name',
        ({ project, root }) => {
          expect(tree.read(`${root}/README.md`, 'utf-8')).toContain(
            `# @my-org/${project}`,
          );
        },
      );
    });
  });

  describe('idempotency', () => {
    it('is safe to run multiple times without throwing', async () => {
      await sharedKernelGenerator(tree, baseOptions);

      // Resolves to the install task; assert on the value rather than invoking
      // it (which `.toThrow()` would do, spawning a real package install).
      await expect(sharedKernelGenerator(tree, baseOptions)).resolves.toEqual(
        expect.any(Function),
      );
    });

    it('does not recreate or overwrite libraries that already exist', async () => {
      await sharedKernelGenerator(tree, baseOptions);

      const sentinel = 'libs/shared/contracts/src/sentinel.ts';
      tree.write(sentinel, 'export const sentinel = true;');

      await sharedKernelGenerator(tree, baseOptions);

      expect(tree.exists(sentinel)).toBe(true);
      expect(readProjectConfiguration(tree, 'shared-contracts').root).toBe(
        'libs/shared/contracts',
      );
    });

    it('keeps exactly one project per layer after repeated runs', async () => {
      await sharedKernelGenerator(tree, baseOptions);
      await sharedKernelGenerator(tree, baseOptions);

      expect(getProjects(tree).size).toBe(LAYERS.length);
    });

    it('scaffolds a layer whose directory exists but was never generated', async () => {
      // An aborted run can leave an empty `libs/shared/<layer>` directory with
      // no library manifest. The directory existing must not make the generator
      // skip the layer — it should still be scaffolded.
      tree.write('libs/shared/contracts/src/.gitkeep', '');

      await sharedKernelGenerator(tree, baseOptions);

      // The project is registered (manifest-agnostic: `@nx/js:library` writes
      // `project.json` in this integrated workspace) and its source exists.
      expect(readProjectConfiguration(tree, 'shared-contracts').root).toBe(
        'libs/shared/contracts',
      );
      expect(tree.exists('libs/shared/contracts/src/index.ts')).toBe(true);
    });

    describe('the event bus contract (TD-0022)', () => {
      const EVENT_BUS =
        'libs/shared/contracts/src/lib/interfaces/event-bus.interface.ts';
      const BARREL = 'libs/shared/contracts/src/index.ts';
      let log: jest.SpyInstance;

      beforeEach(() => {
        log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
      });

      afterEach(() => {
        log.mockRestore();
      });

      const loggedLines = () =>
        log.mock.calls.map((call: unknown[]) => String(call[0]));

      it('changes nothing on a second run', async () => {
        await sharedKernelGenerator(tree, { ...baseOptions, bundler: 'tsc' });

        const snapshot = () =>
          [
            EVENT_BUS,
            'libs/shared/contracts/src/lib/interfaces/http-transport.interface.ts',
            BARREL,
            'libs/shared/contracts/package.json',
            'package.json',
          ].map((file) => tree.read(file, 'utf-8'));
        const before = snapshot();
        log.mockClear();

        await sharedKernelGenerator(tree, { ...baseOptions, bundler: 'tsc' });

        expect(snapshot()).toEqual(before);
        expect(
          loggedLines().filter((line) => line.includes('by hand')),
        ).toEqual([]);
      });

      it('does not rewrite an existing library and names the file to add by hand', async () => {
        await sharedKernelGenerator(tree, baseOptions);
        tree.delete(EVENT_BUS);
        const barrel = tree.read(BARREL, 'utf-8');
        log.mockClear();

        await sharedKernelGenerator(tree, baseOptions);

        expect(tree.exists(EVENT_BUS)).toBe(false);
        expect(
          loggedLines().filter((line) =>
            line.includes('event-bus.interface.ts'),
          ),
        ).toHaveLength(1);
        expect(tree.read(BARREL, 'utf-8')).toBe(barrel);
      });
    });

    describe('the transport port (TD-0016)', () => {
      const INTERFACES = 'libs/shared/contracts/src/lib/interfaces';
      const HTTP_TRANSPORT = `${INTERFACES}/http-transport.interface.ts`;
      const HTTP_CLIENT = `${INTERFACES}/http-client.interface.ts`;
      const STORE = `${INTERFACES}/store.interface.ts`;
      const BARREL = 'libs/shared/contracts/src/index.ts';
      // A contracts library as a release before the transport port wrote it.
      const OLD_HTTP_CLIENT =
        "export interface HttpClient {\n  get<T>(url: string): Promise<T>;\n}\n\nexport const HttpClient = { $: Symbol.for('HttpClient') };\n";
      const OLD_STORE =
        "export interface Store {\n  get<T>(key: string): Promise<T | null>;\n}\n\nexport const Store = { $: Symbol.for('Store') };\n";
      const OLD_BARREL =
        "export * from './lib/interfaces/http-client.interface';\nexport * from './lib/interfaces/store.interface';\nexport * from './lib/interfaces/event-bus.interface';\n";
      let log: jest.SpyInstance;

      beforeEach(async () => {
        log = jest.spyOn(console, 'log').mockImplementation(() => undefined);

        await sharedKernelGenerator(tree, baseOptions);
        tree.delete(HTTP_TRANSPORT);
        tree.write(HTTP_CLIENT, OLD_HTTP_CLIENT);
        tree.write(STORE, OLD_STORE);
        tree.write(BARREL, OLD_BARREL);
        log.mockClear();
      });

      afterEach(() => {
        log.mockRestore();
      });

      const transportLines = () =>
        log.mock.calls
          .map((call: unknown[]) => String(call[0]))
          .filter((line) => line.includes('http-transport.interface.ts'));
      const contractsSources = () =>
        tree
          .children(INTERFACES)
          .sort((a, b) => a.localeCompare(b))
          .map((file) => [file, tree.read(`${INTERFACES}/${file}`, 'utf-8')]);

      it('keeps the ports of an earlier release and deletes nothing', async () => {
        await sharedKernelGenerator(tree, baseOptions);

        expect(tree.read(HTTP_CLIENT, 'utf-8')).toBe(OLD_HTTP_CLIENT);
        expect(tree.read(STORE, 'utf-8')).toBe(OLD_STORE);
        expect(tree.read(BARREL, 'utf-8')).toBe(OLD_BARREL);
      });

      it('does not write the transport port into an existing library and names the file to add by hand', async () => {
        await sharedKernelGenerator(tree, baseOptions);

        expect(tree.exists(HTTP_TRANSPORT)).toBe(false);
        expect(transportLines()).toHaveLength(1);
        expect(transportLines()[0]).toContain(HTTP_TRANSPORT);
        expect(transportLines()[0]).toContain('by hand');
        expect(transportLines()[0]).toContain('barrel');
        expect(transportLines()[0]).toContain('HttpTransport.$');
        expect(transportLines()[0]).toContain('HttpInterceptor.$');
      });

      it('says nothing once the file is there', async () => {
        const port =
          'export type HttpTransport = unknown;\nexport type HttpInterceptor = unknown;\n';
        tree.write(HTTP_TRANSPORT, port);

        await sharedKernelGenerator(tree, baseOptions);

        expect(transportLines()).toEqual([]);
        expect(tree.read(HTTP_TRANSPORT, 'utf-8')).toBe(port);
      });

      it('names what an older port lacks of TD-0027 and leaves the file as it is', async () => {
        const port = 'export type HttpTransport = unknown;\n';
        tree.write(HTTP_TRANSPORT, port);

        await sharedKernelGenerator(tree, baseOptions);

        expect(transportLines()).toHaveLength(1);
        expect(transportLines()[0]).toContain(HTTP_TRANSPORT);
        expect(transportLines()[0]).toContain('by hand');
        expect(transportLines()[0]).toContain('HttpInterceptor.$');
        expect(transportLines()[0]).toContain('HttpNext');
        expect(transportLines()[0]).toContain('HttpError');
        expect(transportLines()[0]).toContain('TD-0027');
        expect(tree.read(HTTP_TRANSPORT, 'utf-8')).toBe(port);
      });

      it('changes nothing on a further run', async () => {
        await sharedKernelGenerator(tree, baseOptions);
        const sources = contractsSources();
        const barrel = tree.read(BARREL, 'utf-8');
        log.mockClear();

        await sharedKernelGenerator(tree, baseOptions);

        expect(contractsSources()).toEqual(sources);
        expect(tree.read(BARREL, 'utf-8')).toBe(barrel);
        expect(transportLines()).toHaveLength(1);
      });
    });
  });
  describe('file roles (TD-0023)', () => {
    // Every file the generator writes under `libs/**/src` carries a role
    // suffix, or is `index.ts`, a `use-*.ts` hook/composable or `.gitkeep`.
    it.each<[string, Partial<SharedKernelGeneratorSchema>]>([
      ['without platforms', {}],
      ['with platforms', { platforms: ['node', 'web', 'native'] }],
    ])(
      'names every written source file by its role (%s)',
      async (_, options) => {
        await sharedKernelGenerator(tree, { ...baseOptions, ...options });

        const written = tree.listChanges().map((change) => change.path);

        expect(written).toContain(
          'libs/shared/contracts/src/lib/interfaces/event-bus.interface.ts',
        );
        expect(written).toContain(
          'libs/shared/contracts/src/lib/interfaces/http-transport.interface.ts',
        );
        expect(written).toContain(
          'libs/shared/infrastructure/src/lib/fetch-http-transport.adapter.ts',
        );
        expect(written).toContain(
          'libs/shared/infrastructure/src/lib/fetch-http-transport-config.port.ts',
        );
        expect(written).toContain(
          'libs/shared/infrastructure/src/lib/fetch-http-transport.adapter.spec.ts',
        );
        expect(filesWithoutRole(tree)).toEqual([]);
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

    const guideOptions: SharedKernelGeneratorSchema = {
      ...baseOptions,
      platforms: ['web'],
    };

    const LAYER_IDS: Record<(typeof LAYERS)[number]['root'], string> = {
      'libs/shared/contracts': 'shared-contracts',
      'libs/shared/utils': 'shared-utils',
      'libs/shared/infrastructure': 'shared-infrastructure',
    };

    const LIBRARY_LAYERS: ReadonlyArray<[string, string]> = [
      ...LAYERS.map(({ root }): [string, string] => [root, LAYER_IDS[root]]),
      ['libs/shared/infrastructure-web', 'shared-infrastructure-platform'],
      ['libs/shared/ui-web', 'shared-ui-platform'],
    ];

    /** Every `AGENTS.md`/`CLAUDE.md` under `libs/`, by path, with its content. */
    const libraryGuides = (): Record<string, string> => {
      const guides: Record<string, string> = {};
      const walk = (dir: string): void => {
        for (const child of tree.children(dir)) {
          const path = `${dir}/${child}`;
          if (!tree.isFile(path)) {
            walk(path);
          } else if (/\/(AGENTS|CLAUDE)\.md$/.test(path)) {
            guides[path] = tree.read(path, 'utf-8') ?? '';
          }
        }
      };
      walk('libs');
      return guides;
    };

    it.each<'AGENTS.md' | 'CLAUDE.md'>(['AGENTS.md', 'CLAUDE.md'])(
      'writes each created library its layer section, named like the root %s',
      async (name) => {
        seedRootGuide(name);

        await sharedKernelGenerator(tree, guideOptions);

        for (const [root, layer] of LIBRARY_LAYERS) {
          const guide = tree.read(`${root}/${name}`, 'utf-8') ?? '';
          expect(guide.startsWith(GUIDE_START)).toBe(true);
          expect(guide.split('\n', 1)[0]).toContain(`layer=${layer}`);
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

      await sharedKernelGenerator(tree, guideOptions);

      expect(libraryGuides()).toEqual({});
      expect(error).not.toHaveBeenCalled();
      error.mockRestore();
    });

    it('writes no library guide when the root guide has no generated section', async () => {
      tree.write('AGENTS.md', '# Our guide\n\nTeam rules.\n');

      await sharedKernelGenerator(tree, guideOptions);

      expect(libraryGuides()).toEqual({});
    });

    it('keeps the team text of a guide the library already had', async () => {
      seedRootGuide('AGENTS.md');
      const team = '# Team notes\n\nKeep me.\n';
      tree.write('libs/shared/utils/AGENTS.md', team);

      await sharedKernelGenerator(tree, guideOptions);

      const guide = tree.read('libs/shared/utils/AGENTS.md', 'utf-8') ?? '';
      expect(guide.startsWith(`${team.trimEnd()}\n\n${GUIDE_START}`)).toBe(
        true,
      );
      expect(guide.split(GUIDE_START)[1]).toContain('layer=shared-utils');
    });

    it('changes no library guide on a second run', async () => {
      seedRootGuide('AGENTS.md');
      await sharedKernelGenerator(tree, guideOptions);
      const first = libraryGuides();

      await sharedKernelGenerator(tree, guideOptions);

      expect(libraryGuides()).toEqual(first);
    });

    it('writes a guide only for the libraries the run created', async () => {
      seedRootGuide('AGENTS.md');
      await sharedKernelGenerator(tree, guideOptions);
      const utilsGuide = 'libs/shared/utils/AGENTS.md';
      const original = tree.read(utilsGuide, 'utf-8') ?? '';
      expect(original).toContain(GUIDE_END);
      const edited = original.replace(
        GUIDE_END,
        `Edited by hand.\n${GUIDE_END}`,
      );
      tree.write(utilsGuide, edited);

      await sharedKernelGenerator(tree, {
        ...guideOptions,
        platforms: ['web', 'node'],
      });

      expect(tree.read(utilsGuide, 'utf-8')).toBe(edited);
      const nodeGuide =
        tree.read('libs/shared/infrastructure-node/AGENTS.md', 'utf-8') ?? '';
      expect(nodeGuide.startsWith(GUIDE_START)).toBe(true);
      expect(nodeGuide.split('\n', 1)[0]).toContain(
        'layer=shared-infrastructure-platform',
      );
    });

    it('names every source file by its role with library guides at the library roots', async () => {
      seedRootGuide('AGENTS.md');

      await sharedKernelGenerator(tree, guideOptions);

      expect(filesWithoutRole(tree)).toEqual([]);
      for (const [root] of LIBRARY_LAYERS) {
        expect(tree.exists(`${root}/AGENTS.md`)).toBe(true);
      }
    });
  });

  describe('platforms option (TD-0020, TD-0021)', () => {
    const ESLINT_CONFIG = 'eslint.config.mjs';

    const tagsOf = (project: string): string[] =>
      readProjectConfiguration(tree, project).tags ?? [];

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

    const platformConstraints = (): DepConstraint[] =>
      rootDepConstraints().filter((entry) =>
        entry.sourceTag.startsWith('platform:'),
      );

    const hasNodeBuiltinsBlock = (root: string): boolean =>
      lintConfigHasOverride(tree, root, (override) => {
        const rule = override.rules?.['no-restricted-imports'];
        return (
          Array.isArray(rule) &&
          JSON.stringify(rule[1] ?? null).includes('"group":["node:*"]')
        );
      });

    /** Every file in the tree, path to content. */
    const snapshot = (): Map<string, string> =>
      new Map(
        tree
          .listChanges()
          .filter((change) => change.type !== 'DELETE')
          .map((change) => [
            change.path,
            tree.read(change.path, 'utf-8') ?? '',
          ]),
      );

    describe('infrastructure-<platform>', () => {
      beforeEach(async () => {
        await sharedKernelGenerator(tree, {
          ...baseOptions,
          platforms: ['node'],
        });
      });

      it('creates libs/shared/infrastructure-node with exactly the three tags', () => {
        const config = readProjectConfiguration(
          tree,
          'shared-infrastructure-node',
        );

        expect(config.root).toBe('libs/shared/infrastructure-node');
        expect([...(config.tags ?? [])].sort()).toEqual(
          [
            LibraryScope.Shared,
            LibraryType.Infrastructure,
            LibraryPlatform.Node,
          ].sort(),
        );
      });

      it('writes one ContainerModule, its spec and a barrel exporting only it', () => {
        const root = 'libs/shared/infrastructure-node';

        expect(tree.children(`${root}/src/lib`).sort()).toEqual([
          'shared-infrastructure-node.module.spec.ts',
          'shared-infrastructure-node.module.ts',
        ]);
        expect(tree.read(`${root}/src/index.ts`, 'utf-8')).toBe(
          "export * from './lib/shared-infrastructure-node.module';\n",
        );

        const module =
          tree.read(
            `${root}/src/lib/shared-infrastructure-node.module.ts`,
            'utf-8',
          ) ?? '';
        expect(module).toContain(
          "import { ContainerModule } from 'inversify';",
        );
        expect(module.match(/^export /gm)).toHaveLength(1);
        expect(module).toContain(
          'export const sharedNodeInfrastructureModule = new ContainerModule(',
        );
      });

      it('uses no layer name of a domain in a file name or an export', () => {
        const root = 'libs/shared/infrastructure-node';
        const names = [
          ...tree.children(`${root}/src/lib`),
          tree.read(`${root}/src/index.ts`, 'utf-8') ?? '',
        ].join('\n');

        expect(names).not.toMatch(/contracts|core|features/);
      });

      it('lets jest compile the container and the kernel for its adapters (ADR-0008)', () => {
        expect(
          tree.read('libs/shared/infrastructure-node/jest.config.cts', 'utf-8'),
        ).toContain(
          "transformIgnorePatterns: ['node_modules/(?!(inversify|@inversifyjs|@tactical-ddd/core)/)']",
        );
      });

      it('writes no ui library for node', () => {
        expect(tree.exists('libs/shared/ui-node')).toBe(false);
        expect(getProjects(tree).has('shared-ui-node')).toBe(false);
      });

      it('writes no node:* block into the node config', () => {
        expect(hasNodeBuiltinsBlock('libs/shared/infrastructure-node')).toBe(
          false,
        );
      });

      it('adds the three platform constraints to the root config', () => {
        for (const entry of PLATFORM_DEP_CONSTRAINTS) {
          expect(rootDepConstraints()).toContainEqual(entry);
        }
      });
    });

    it('declares the container in the manifest of a platform infrastructure library', async () => {
      await sharedKernelGenerator(tree, {
        ...baseOptions,
        bundler: 'tsc',
        platforms: ['node'],
      });

      expect(
        readJson(tree, 'libs/shared/infrastructure-node/package.json')
          .dependencies?.inversify,
      ).toBe('^8.0.0');
    });

    it('leaves the base infrastructure barrel as a run without platforms writes it', async () => {
      const plain = createTreeWithEmptyWorkspace();
      await sharedKernelGenerator(plain, baseOptions);

      await sharedKernelGenerator(tree, {
        ...baseOptions,
        platforms: ['node', 'web', 'native'],
      });

      expect(
        tree.read('libs/shared/infrastructure/src/index.ts', 'utf-8'),
      ).toBe(plain.read('libs/shared/infrastructure/src/index.ts', 'utf-8'));
    });

    it.each([[[]], [['node', 'web', 'native']]] as const)(
      'tags none of the three base libraries with a platform (platforms: %j)',
      async (platforms) => {
        await sharedKernelGenerator(tree, {
          ...baseOptions,
          platforms: [...platforms],
        });

        for (const { project } of LAYERS) {
          expect(
            tagsOf(project).filter((tag) => tag.startsWith('platform:')),
          ).toEqual([]);
        }
      },
    );

    describe('web and native', () => {
      beforeEach(async () => {
        await sharedKernelGenerator(tree, {
          ...baseOptions,
          platforms: ['web', 'native'],
        });
      });

      it.each([
        ['web', LibraryPlatform.Web],
        ['native', LibraryPlatform.Native],
      ] as const)(
        'creates infrastructure-%s and ui-%s with their tags',
        (platform, tag) => {
          expect(
            readProjectConfiguration(tree, `shared-infrastructure-${platform}`)
              .root,
          ).toBe(`libs/shared/infrastructure-${platform}`);
          expect(
            [...tagsOf(`shared-infrastructure-${platform}`)].sort(),
          ).toEqual(
            [LibraryScope.Shared, LibraryType.Infrastructure, tag].sort(),
          );

          expect(
            readProjectConfiguration(tree, `shared-ui-${platform}`).root,
          ).toBe(`libs/shared/ui-${platform}`);
          expect([...tagsOf(`shared-ui-${platform}`)].sort()).toEqual(
            [LibraryScope.Shared, LibraryType.Ui, tag].sort(),
          );
        },
      );

      it.each(['web', 'native'])(
        'leaves the ui-%s barrel empty',
        (platform) => {
          expect(
            tree.read(`libs/shared/ui-${platform}/src/index.ts`, 'utf-8'),
          ).toBe('');
          expect(
            tree.exists(
              `libs/shared/ui-${platform}/src/lib/shared-ui-${platform}.ts`,
            ),
          ).toBe(false);
        },
      );

      it('compiles ui-web against the DOM lib, and ui-native without it', () => {
        expect(
          readJson(tree, 'libs/shared/ui-web/tsconfig.lib.json').compilerOptions
            .lib,
        ).toContain('DOM');
        expect(
          readJson(tree, 'libs/shared/ui-native/tsconfig.lib.json')
            .compilerOptions.lib ?? [],
        ).not.toContain('DOM');
      });

      it('exports the platform-named module from each infrastructure barrel', () => {
        expect(
          tree.read(
            'libs/shared/infrastructure-web/src/lib/shared-infrastructure-web.module.ts',
            'utf-8',
          ),
        ).toContain('export const sharedWebInfrastructureModule');
        expect(
          tree.read(
            'libs/shared/infrastructure-native/src/lib/shared-infrastructure-native.module.ts',
            'utf-8',
          ),
        ).toContain('export const sharedNativeInfrastructureModule');
      });

      it.each([
        // Platform-free, and imported on every platform (TD-0021, amended).
        'libs/shared/contracts',
        'libs/shared/infrastructure-web',
        'libs/shared/ui-web',
        'libs/shared/infrastructure-native',
        'libs/shared/ui-native',
      ])('writes the node:* block into %s', (root) => {
        expect(hasNodeBuiltinsBlock(root)).toBe(true);
      });

      // TD-0021, Rejected alternatives: the platform-free `utils` and
      // `infrastructure` libraries stay without the block.
      it.each(['libs/shared/utils', 'libs/shared/infrastructure'])(
        'writes no node:* block into %s',
        (root) => {
          expect(hasNodeBuiltinsBlock(root)).toBe(false);
        },
      );
    });

    describe('node:* block in shared/contracts (TD-0021)', () => {
      const contractsRoot = 'libs/shared/contracts';

      /** The flat config `@nx/js` wrote for a library, whatever its extension. */
      const configPath = (root: string): string =>
        `${root}/${
          ESLINT_CONFIG_FILES.find((name) => tree.exists(`${root}/${name}`)) ??
          ESLINT_CONFIG
        }`;

      const contractsConfig = (): string =>
        tree.read(configPath(contractsRoot), 'utf-8') ?? '';

      let warn: jest.SpyInstance;

      beforeEach(() => {
        warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      });

      afterEach(() => {
        warn.mockRestore();
      });

      const missingConfigWarnings = (): string[] =>
        warn.mock.calls
          .map((call) => String(call[0]))
          .filter((message) => message.includes('No ESLint config found in'));

      it('writes the block into libs/shared/contracts on a run without platforms', async () => {
        await sharedKernelGenerator(tree, baseOptions);

        expect(hasNodeBuiltinsBlock(contractsRoot)).toBe(true);
        expect(contractsConfig()).toContain(
          'Node built-in: not available in a browser or React Native bundle (TD-0021).',
        );
        expect(missingConfigWarnings()).toEqual([]);
      });

      it.each(['libs/shared/utils', 'libs/shared/infrastructure'])(
        'writes no block into %s on a run without platforms',
        async (root) => {
          await sharedKernelGenerator(tree, baseOptions);

          expect(hasNodeBuiltinsBlock(root)).toBe(false);
        },
      );

      it('keeps the block of shared/contracts on a node-only run, and writes none into the platform:node libraries', async () => {
        await sharedKernelGenerator(tree, {
          ...baseOptions,
          platforms: ['node'],
        });

        expect(hasNodeBuiltinsBlock(contractsRoot)).toBe(true);
        expect(hasNodeBuiltinsBlock('libs/shared/infrastructure-node')).toBe(
          false,
        );
      });

      it('writes the block once and leaves the config as it was on a second run', async () => {
        await sharedKernelGenerator(tree, baseOptions);
        const first = contractsConfig();

        await sharedKernelGenerator(tree, baseOptions);

        expect(contractsConfig()).toBe(first);
        expect(first.split('node:*')).toHaveLength(2);
      });

      it('does not rewrite the config of a contracts library that already exists', async () => {
        await sharedKernelGenerator(tree, baseOptions);
        // A library from before the amendment: a config without the block, as
        // the sibling `utils` library still has it.
        const own = tree.read(configPath('libs/shared/utils'), 'utf-8') ?? '';
        tree.write(configPath(contractsRoot), own);

        await sharedKernelGenerator(tree, {
          ...baseOptions,
          platforms: ['web'],
        });

        expect(own).not.toContain('node:*');
        expect(contractsConfig()).toBe(own);
        expect(hasNodeBuiltinsBlock(contractsRoot)).toBe(false);
        // The libraries the second run did create carry it.
        expect(hasNodeBuiltinsBlock('libs/shared/ui-web')).toBe(true);
        expect(missingConfigWarnings()).toEqual([]);
      });

      it('writes no config and logs no warning under linter none', async () => {
        await sharedKernelGenerator(tree, { ...baseOptions, linter: 'none' });

        expect(layerHasConfig('shared-contracts', ESLINT_CONFIG_FILES)).toBe(
          false,
        );
        expect(missingConfigWarnings()).toEqual([]);
      });
    });

    it('adds no platform constraint on a run without platforms', async () => {
      await sharedKernelGenerator(tree, baseOptions);

      expect(platformConstraints()).toEqual([]);
    });

    it('extends a workspace platform:web entry, keeping its keys, and adds the missing ones', async () => {
      await sharedKernelGenerator(tree, baseOptions);
      const workspaceWeb = {
        sourceTag: 'platform:web',
        notDependOnLibsWithTags: ['platform:node'],
        bannedExternalImports: ['react-native'],
      };
      tree.write(
        ESLINT_CONFIG,
        `export default [
  {
    files: ['**/*.ts', '**/*.js'],
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        { depConstraints: [${JSON.stringify(workspaceWeb)}] },
      ],
    },
  },
];
`,
      );

      await sharedKernelGenerator(tree, {
        ...baseOptions,
        platforms: ['web'],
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

    it('creates one library for a platform named twice', async () => {
      await sharedKernelGenerator(tree, {
        ...baseOptions,
        platforms: ['web', 'web'],
      });

      expect(
        [...getProjects(tree).keys()].filter((name) => name.endsWith('-web')),
      ).toEqual(
        expect.arrayContaining(['shared-infrastructure-web', 'shared-ui-web']),
      );
      expect(getProjects(tree).size).toBe(LAYERS.length + 2);
    });

    it('adds only the new platform on a second run and leaves every earlier file as it was', async () => {
      await sharedKernelGenerator(tree, {
        ...baseOptions,
        platforms: ['node'],
      });
      const before = snapshot();
      const projectsBefore = new Set(getProjects(tree).keys());

      await sharedKernelGenerator(tree, {
        ...baseOptions,
        platforms: ['node', 'web'],
      });

      const added = [...getProjects(tree).keys()].filter(
        (name) => !projectsBefore.has(name),
      );
      expect(added.sort()).toEqual(
        ['shared-infrastructure-web', 'shared-ui-web'].sort(),
      );

      const after = snapshot();
      for (const [path, content] of before) {
        if (path.startsWith('libs/shared/') || path === ESLINT_CONFIG) {
          expect({ path, content: after.get(path) }).toEqual({ path, content });
        }
      }
    });

    it('changes nothing on an identical second run', async () => {
      const options: SharedKernelGeneratorSchema = {
        ...baseOptions,
        platforms: ['node', 'web'],
      };
      await sharedKernelGenerator(tree, options);
      const before = snapshot();

      await sharedKernelGenerator(tree, options);

      expect(snapshot()).toEqual(before);
    });

    describe('with the linter set to none', () => {
      let warn: jest.SpyInstance;

      beforeEach(() => {
        warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      });

      afterEach(() => {
        warn.mockRestore();
      });

      it('creates the tagged platform libraries without any ESLint config or warning', async () => {
        await sharedKernelGenerator(tree, {
          ...baseOptions,
          linter: 'none',
          platforms: ['web'],
        });

        for (const project of ['shared-infrastructure-web', 'shared-ui-web']) {
          expect(tagsOf(project)).toEqual(
            expect.arrayContaining([LibraryPlatform.Web]),
          );
          expect(layerHasConfig(project, ESLINT_CONFIG_FILES)).toBe(false);
        }
        expect(tree.exists(ESLINT_CONFIG)).toBe(false);

        const messages = warn.mock.calls.map((call) => String(call[0]));
        expect(
          messages.filter((message) =>
            message.includes('No ESLint config found in'),
          ),
        ).toEqual([]);
      });
    });
  });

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

    const PLATFORMS = ['node', 'web', 'native'] as const;

    /** Each `infrastructure-<platform>` with the module spec beside its module. */
    const MODULE_SPECS = PLATFORMS.map((platform) => ({
      root: `libs/shared/infrastructure-${platform}`,
      spec: `libs/shared/infrastructure-${platform}/src/lib/shared-infrastructure-${platform}.module.spec.ts`,
      moduleExport: `shared${platform[0]?.toUpperCase()}${platform.slice(1)}InfrastructureModule`,
    }));

    /** Libraries created with a test runner and no spec. */
    const SPECLESS = [
      'libs/shared/utils',
      'libs/shared/ui-web',
      'libs/shared/ui-native',
    ];

    describe.each(['jest', 'vitest'] as const)('with %s', (unitTestRunner) => {
      const options: SharedKernelGeneratorSchema = {
        ...baseOptions,
        unitTestRunner,
        platforms: [...PLATFORMS],
      };

      it('writes a spec loading the module beside each infrastructure-<platform> module (TD-0023)', async () => {
        await sharedKernelGenerator(tree, options);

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
      });

      it('gives the module libraries no passWithNoTests', async () => {
        await sharedKernelGenerator(tree, options);

        for (const { root } of MODULE_SPECS) {
          expect({ root, count: occurrences(testConfig(root)) }).toEqual({
            root,
            count: 0,
          });
        }
      });

      it('lets every library created without a spec pass with no tests, once', async () => {
        await sharedKernelGenerator(tree, options);

        for (const root of SPECLESS) {
          const config = testConfig(root);
          expect({ root, count: occurrences(config) }).toEqual({
            root,
            count: 1,
          });
          expect(config).toContain('passWithNoTests: true');
        }
      });

      it('leaves the infrastructure library, which brings its own spec, and contracts alone', async () => {
        await sharedKernelGenerator(tree, options);

        expect(occurrences(testConfig('libs/shared/infrastructure'))).toBe(0);
        expect(
          tree.exists(
            'libs/shared/infrastructure/src/lib/fetch-http-transport.adapter.spec.ts',
          ),
        ).toBe(true);
        expect(testConfigs('libs/shared/contracts')).toEqual({});
      });

      it('keeps the environment ADR-0006 gives each library', async () => {
        await sharedKernelGenerator(tree, options);

        if (unitTestRunner === 'vitest') {
          expect(testConfig('libs/shared/ui-web')).toContain(
            "environment: 'jsdom'",
          );
          expect(testConfig('libs/shared/utils')).toContain(
            "environment: 'node'",
          );
        } else {
          expect(testConfig('libs/shared/utils')).toContain(
            "testEnvironment: 'node'",
          );
        }
      });

      it('changes no test config and no module spec on a second run', async () => {
        await sharedKernelGenerator(tree, options);
        const roots = [...SPECLESS, ...MODULE_SPECS.map(({ root }) => root)];
        const configs = roots.map(testConfigs);
        const specs = MODULE_SPECS.map(({ spec }) => tree.read(spec, 'utf-8'));

        await sharedKernelGenerator(tree, options);

        expect(roots.map(testConfigs)).toEqual(configs);
        expect(
          MODULE_SPECS.map(({ spec }) => tree.read(spec, 'utf-8')),
        ).toEqual(specs);
      });
    });

    it('writes no test config and no module spec under the runner none', async () => {
      await sharedKernelGenerator(tree, {
        ...baseOptions,
        unitTestRunner: 'none',
        platforms: [...PLATFORMS],
      });

      for (const root of [
        ...SPECLESS,
        ...MODULE_SPECS.map(({ root }) => root),
      ]) {
        expect({ root, configs: testConfigs(root) }).toEqual({
          root,
          configs: {},
        });
      }
      for (const { spec } of MODULE_SPECS) {
        expect({ spec, exists: tree.exists(spec) }).toEqual({
          spec,
          exists: false,
        });
      }
    });
  });

  describe('lint rule keys (TD-0028)', () => {
    const CONTRACTS = 'libs/shared/contracts';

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

    /** Every changed file of the tree, path to content. */
    const snapshot = (): Map<string, string> =>
      new Map(
        tree
          .listChanges()
          .filter((change) => change.type !== 'DELETE')
          .map((change) => [
            change.path,
            tree.read(change.path, 'utf-8') ?? '',
          ]),
      );

    it.each<[string, LintLayer]>([
      [CONTRACTS, 'contracts'],
      ['libs/shared/utils', 'utils'],
      ['libs/shared/infrastructure', 'infrastructure'],
      ['libs/shared/infrastructure-web', 'infrastructure'],
      ['libs/shared/ui-web', 'ui'],
    ])("gives %s one block of the %s keys as 'error'", async (root, layer) => {
      await sharedKernelGenerator(tree, { ...baseOptions, platforms: ['web'] });

      expect(tacticalBlocks(root)).toEqual(layerBlock(layer));
    });

    it('declares the plugin and registers it in the root config', async () => {
      await sharedKernelGenerator(tree, baseOptions);

      expect(devDependencies()[PLUGIN_PACKAGE]).toEqual(expect.any(String));
      expect(hasTacticalPlugin(tree)).toBe(true);
    });

    it('keeps a range the workspace already declares', async () => {
      updateJson(tree, 'package.json', (pkg) => ({
        ...pkg,
        devDependencies: { ...pkg.devDependencies, [PLUGIN_PACKAGE]: '1.2.3' },
      }));

      await sharedKernelGenerator(tree, baseOptions);

      expect(devDependencies()[PLUGIN_PACKAGE]).toBe('1.2.3');
    });

    it("keeps a key set to 'off' when a rerun adds a platform", async () => {
      const [off] = ruleKeysFor('contracts');
      await sharedKernelGenerator(tree, baseOptions);
      updateOverrideInLintConfig(
        tree,
        CONTRACTS,
        (override) => off in (override.rules ?? {}),
        (override) => ({
          ...override,
          rules: { ...override.rules, [off]: 'off' },
        }),
      );

      await sharedKernelGenerator(tree, {
        ...baseOptions,
        platforms: ['node'],
      });

      expect(tacticalBlocks(CONTRACTS)).toEqual([
        { ...layerBlock('contracts')[0], [off]: 'off' },
      ]);
      expect(tacticalBlocks('libs/shared/infrastructure-node')).toEqual(
        layerBlock('infrastructure'),
      );
    });

    it('changes nothing on a second run', async () => {
      const options: SharedKernelGeneratorSchema = {
        ...baseOptions,
        platforms: ['web'],
      };
      await sharedKernelGenerator(tree, options);
      const first = snapshot();

      await sharedKernelGenerator(tree, options);

      expect(snapshot()).toEqual(first);
    });

    describe('reports what it could not do', () => {
      const actual = jest.requireActual<typeof import('@nx/js')>('@nx/js');
      let warn: jest.SpyInstance;

      beforeEach(() => {
        warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      });

      afterEach(() => {
        warn.mockRestore();
        jest
          .mocked(jsLibraryGenerator)
          .mockImplementation(actual.libraryGenerator);
      });

      const warnings = (fragment: string): string[] =>
        warn.mock.calls
          .map((call) => String(call[0]))
          .filter((message) => message.includes(fragment));

      it('still writes the library keys and warns once when the workspace root has no config', async () => {
        // Each library gets its own config; the root one `@nx/js` writes
        // beside it is removed again.
        jest
          .mocked(jsLibraryGenerator)
          .mockImplementation(async (host, schema) => {
            const task = await actual.libraryGenerator(host, schema);
            for (const file of ESLINT_CONFIG_FILES) {
              if (host.exists(file)) {
                host.delete(file);
              }
            }
            return task;
          });

        await sharedKernelGenerator(tree, baseOptions);

        expect(tacticalBlocks(CONTRACTS)).toEqual(layerBlock('contracts'));
        expect(hasTacticalPlugin(tree)).toBe(false);
        expect(
          warnings(
            `No supported ESLint config in the workspace root — the ${PLUGIN_PACKAGE} plugin was not added`,
          ),
        ).toHaveLength(1);
      });

      it('warns once, naming the keys, for a linted library without a config', async () => {
        // The first `@nx/js` call of a run is the contracts library.
        jest
          .mocked(jsLibraryGenerator)
          .mockImplementationOnce((host, schema) =>
            actual.libraryGenerator(host, { ...schema, linter: 'none' }),
          );

        await sharedKernelGenerator(tree, baseOptions);

        expect(warnings(`No supported ESLint config in ${CONTRACTS}`)).toEqual([
          expect.stringContaining(
            `No supported ESLint config in ${CONTRACTS} — ${ruleKeysFor('contracts').join(', ')} was not added. Add it by hand.`,
          ),
        ]);
        expect(tacticalBlocks('libs/shared/utils')).toEqual(
          layerBlock('utils'),
        );
      });

      it('does not warn about the keys under linter none', async () => {
        await sharedKernelGenerator(tree, { ...baseOptions, linter: 'none' });

        expect(warnings('No supported ESLint config in')).toEqual([]);
      });
    });

    it('writes no key, declares and registers nothing under linter none', async () => {
      await sharedKernelGenerator(tree, { ...baseOptions, linter: 'none' });

      expect(devDependencies()).not.toHaveProperty([PLUGIN_PACKAGE]);
      expect(hasTacticalPlugin(tree)).toBe(false);
      expect(tacticalBlocks(CONTRACTS)).toEqual([]);
    });
  });
});
