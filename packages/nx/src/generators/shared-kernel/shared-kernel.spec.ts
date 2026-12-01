import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import {
  Tree,
  readJson,
  readProjectConfiguration,
  getProjects,
  updateJson,
  writeJson,
} from '@nx/devkit';

import { ensureTypescript } from '@nx/js/internal';

import { sharedKernelGenerator } from './shared-kernel';
import { SharedKernelGeneratorSchema } from './schema';
import { LibraryScope, LibraryType } from '../../types';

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
          'libs/shared/contracts/src/lib/interfaces/http-client.interface.ts',
        ),
      ).toBe(true);
      expect(
        tree.exists(
          'libs/shared/contracts/src/lib/interfaces/store.interface.ts',
        ),
      ).toBe(true);
    });

    it('barrel-exports both interfaces from index.ts', () => {
      const index = tree.read('libs/shared/contracts/src/index.ts', 'utf-8');

      expect(index).toContain('http-client.interface');
      expect(index).toContain('store.interface');
    });
  });

  describe('port tokens (TD-0001, TD-0017)', () => {
    const INTERFACES = [
      ['http-client.interface.ts', 'HttpClient'],
      ['store.interface.ts', 'Store'],
    ] as const;

    it('types every token with ServiceIdentifier through a type-only import', async () => {
      await sharedKernelGenerator(tree, baseOptions);

      for (const [file, port] of INTERFACES) {
        const source =
          tree.read(
            `libs/shared/contracts/src/lib/interfaces/${file}`,
            'utf-8',
          ) ?? '';

        expect(source).toContain(
          `import type { ServiceIdentifier } from 'inversify'`,
        );
        expect(source).toContain(
          `$: Symbol.for('${port}') as ServiceIdentifier<${port}>`,
        );
        expect(source).not.toMatch(/import \{[^}]*\} from 'inversify'/);
      }
    });

    it('declares the container in the contracts manifest when the library has one', async () => {
      await sharedKernelGenerator(tree, { ...baseOptions, bundler: 'tsc' });

      const dependencies =
        readJson(tree, 'libs/shared/contracts/package.json').dependencies ?? {};

      expect(dependencies.inversify).toBe('^8.0.0');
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
      expect(
        readJson(tree, 'libs/shared/contracts/package.json').dependencies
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

  describe('contracts barrel honors the resolved module format', () => {
    it('omits .js extensions for a CommonJS library (tsc bundler)', async () => {
      await sharedKernelGenerator(tree, { ...baseOptions, bundler: 'tsc' });

      const index = tree.read('libs/shared/contracts/src/index.ts', 'utf-8');

      expect(index).toContain("'./lib/interfaces/http-client.interface'");
      expect(index).not.toContain('.interface.js');
    });

    it('appends .js extensions for an ESM library (vite bundler)', async () => {
      await sharedKernelGenerator(tree, { ...baseOptions, bundler: 'vite' });

      const index = tree.read('libs/shared/contracts/src/index.ts', 'utf-8');

      expect(index).toContain("'./lib/interfaces/http-client.interface.js'");
      expect(index).toContain("'./lib/interfaces/store.interface.js'");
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

    it('leaves an empty barrel index.ts', () => {
      expect(tree.read(`${root}/src/index.ts`, 'utf-8')?.trim()).toBe('');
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
  });
});
