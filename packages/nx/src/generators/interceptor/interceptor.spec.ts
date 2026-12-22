import { addProjectConfiguration, readJson, type Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';

import { interceptorGenerator, interceptorNames } from './interceptor';
import type { InterceptorGeneratorSchema } from './schema';
import { domainGenerator } from '../domain/domain';
import type { DomainGeneratorSchema } from '../domain/schema';
import { sharedKernelGenerator } from '../shared-kernel/shared-kernel';
import { filesWithoutRole, hasFileRole } from '../../utils/file-roles.testing';
import { loadEnsureTypescript } from '../../utils/module-bindings';
import {
  resolveSharedKernel,
  SHARED_KERNEL_COMMAND,
} from '../../utils/resolve-context';

// TypeScript through `ensureTypescript()`, as the generator reaches it
// (ADR-0014); the node type is derived from what it returns.
const ts = loadEnsureTypescript()();
type Node = Parameters<typeof ts.forEachChild>[0];

// See domain.spec.ts: prettier's ESM shim does not load under jest's VM, and the
// delegated `@nx/js` generator loads it eagerly.
jest.mock('prettier', () => ({
  __esModule: true,
  resolveConfig: async () => ({}),
  getFileInfo: async () => ({ ignored: false, inferredParser: 'typescript' }),
  format: async (content: string) => content,
}));

const CORE = 'libs/orders/core';
const CORE_BARREL = `${CORE}/src/index.ts`;
const CORE_MANIFEST = `${CORE}/package.json`;
const CORE_MODULE = `${CORE}/src/lib/orders-core.module.ts`;
const INTERCEPTORS = `${CORE}/src/lib/infrastructure/interceptors`;
const AUTH = `${INTERCEPTORS}/auth.interceptor.ts`;
const AUTH_SPEC = `${INTERCEPTORS}/auth.interceptor.spec.ts`;
const BIND_AUTH =
  'options.bind(HttpInterceptor.$).to(AuthInterceptor).inSingletonScope()';

const SHARED_INFRASTRUCTURE = 'libs/shared/infrastructure';
const SHARED_BARREL = `${SHARED_INFRASTRUCTURE}/src/index.ts`;
const SHARED_AUTH = `${SHARED_INFRASTRUCTURE}/src/lib/auth.interceptor.ts`;
const ROOT_BIND =
  'container.bind(HttpInterceptor.$).to(AuthInterceptor).inSingletonScope();';
const COMPOSITION_ROOT = 'apps/shop/src/composition-root.ts';

describe('interceptor generator', () => {
  let tree: Tree;
  let warn: jest.SpyInstance;
  let log: jest.SpyInstance;

  const read = (path: string): string => tree.read(path, 'utf-8') ?? '';

  const sharedKernel = () =>
    sharedKernelGenerator(tree, {
      directory: 'libs/shared',
      prefix: '@proj',
      linter: 'none',
      unitTestRunner: 'none',
      bundler: 'tsc',
    });

  const domain = () =>
    domainGenerator(tree, {
      name: 'orders',
      directory: 'libs/orders',
      layers: ['contracts', 'core'],
      preset: 'none',
      linter: 'none',
      unitTestRunner: 'jest',
      bundler: 'tsc',
      prefix: '@proj',
    } satisfies DomainGeneratorSchema);

  const run = (options: Partial<InterceptorGeneratorSchema> = {}) =>
    interceptorGenerator(tree, { name: 'auth', domain: 'orders', ...options });

  const runShared = (options: Partial<InterceptorGeneratorSchema> = {}) =>
    interceptorGenerator(tree, { name: 'auth', ...options });

  const kernel = () => {
    const { contracts, infrastructure } = resolveSharedKernel(tree);
    if (contracts === undefined || infrastructure === undefined) {
      throw new Error('the spec needs the shared kernel');
    }
    return { contracts, infrastructure };
  };

  const lines = (spy: jest.SpyInstance): string[] =>
    spy.mock.calls.map(([line]) => String(line));

  /** Every file the tree changed, with its content: a no-op leaves it equal. */
  const snapshot = (): Record<string, string> =>
    Object.fromEntries(
      tree
        .listChanges()
        .map((change) => change.path)
        .filter((path) => tree.isFile(path))
        .sort()
        .map((path) => [path, read(path)]),
    );

  /** The imports and bind calls of a module file. */
  const moduleShape = (path: string) => {
    const source = ts.createSourceFile(
      path,
      read(path),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS,
    );
    const imports: Array<{ names: string[]; from: string }> = [];
    const binds: string[] = [];
    const visit = (node: Node): void => {
      if (
        ts.isImportDeclaration(node) &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        const bindings = node.importClause?.namedBindings;
        imports.push({
          from: node.moduleSpecifier.text,
          names:
            bindings && ts.isNamedImports(bindings)
              ? bindings.elements.map((element) => element.name.text)
              : [],
        });
      }
      if (
        ts.isExpressionStatement(node) &&
        node.expression.getText(source).includes('.bind(')
      ) {
        binds.push(node.expression.getText(source));
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return { imports, binds };
  };

  const occurrences = (text: string, needle: string): number =>
    text.split(needle).length - 1;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('interceptorNames', () => {
    it.each(['auth', 'Auth', 'auth-interceptor', 'AuthInterceptor'])(
      'derives auth / AuthInterceptor from %s',
      (name) => {
        expect(interceptorNames(name)).toEqual({
          fileName: 'auth',
          className: 'Auth',
        });
      },
    );

    it('keeps a name that is only the suffix', () => {
      expect(interceptorNames('interceptor').fileName).toBe('interceptor');
    });
  });

  describe('with a domain', () => {
    beforeEach(async () => {
      await sharedKernel();
      await domain();
      log.mockClear();
      warn.mockClear();
    });

    it('writes the interceptor and its spec in the core with TD-0023 names', async () => {
      await run();

      for (const path of [AUTH, AUTH_SPEC]) {
        expect(tree.exists(path)).toBe(true);
        expect(hasFileRole(path)).toBe(true);
      }
      expect(filesWithoutRole(tree)).toEqual([]);
    });

    it('writes a stateless injectable HttpInterceptor over the shared contracts (TD-0027)', async () => {
      await run();

      const interceptor = read(AUTH);
      expect(interceptor).toContain('@injectable()');
      expect(interceptor).toContain(
        'export class AuthInterceptor implements HttpInterceptor {',
      );
      expect(interceptor).toContain(
        `import type { HttpInterceptor, HttpNext, HttpRequest } from '${kernel().contracts.importPath}';`,
      );
      expect(interceptor).toContain('return next<TResponse>(request);');
      expect(interceptor).toContain('ordersCoreModule');
      expect(interceptor).not.toMatch(/\bprivate\b|\blet\b|constructor\(/);
    });

    it('writes a spec over a recording next', async () => {
      await run();

      const spec = read(AUTH_SPEC);
      expect(spec).toContain(
        "import { AuthInterceptor } from './auth.interceptor';",
      );
      expect(spec).toContain(
        'await new AuthInterceptor().intercept(request, next);',
      );
      expect(spec).toContain('expect(requests).toEqual([request]);');
      expect(spec).not.toContain('import { describe');
      expect(spec).not.toMatch(/jest\.fn|vi\.fn| as HttpRequest/);
    });

    it('binds it on HttpInterceptor.$ in the core module (ADR-0014)', async () => {
      await run();

      const { imports, binds } = moduleShape(CORE_MODULE);
      expect(imports).toEqual(
        expect.arrayContaining([
          { names: ['HttpInterceptor'], from: kernel().contracts.importPath },
          {
            names: ['AuthInterceptor'],
            from: './infrastructure/interceptors/auth.interceptor',
          },
        ]),
      );
      expect(binds.filter((bind) => bind === BIND_AUTH)).toHaveLength(1);
    });

    it('binds two interceptors of one module both', async () => {
      await run();
      await run({ name: 'locale' });

      const binds = moduleShape(CORE_MODULE).binds.filter((bind) =>
        bind.includes('bind(HttpInterceptor.$)'),
      );
      expect(binds).toEqual([
        BIND_AUTH,
        'options.bind(HttpInterceptor.$).to(LocaleInterceptor).inSingletonScope()',
      ]);
    });

    it('leaves the core barrel as it was (TD-0017)', async () => {
      const barrel = read(CORE_BARREL);

      await run();

      expect(read(CORE_BARREL)).toBe(barrel);
      expect(read(CORE_BARREL)).not.toContain('.interceptor');
    });

    it('declares the shared contracts in the core manifest', async () => {
      await run();

      expect(
        readJson(tree, CORE_MANIFEST).dependencies[
          kernel().contracts.importPath
        ],
      ).toBe('*');
    });

    it('is a no-op on a second run', async () => {
      await run();
      const before = snapshot();

      await run();

      expect(snapshot()).toEqual(before);
      expect(
        moduleShape(CORE_MODULE).binds.filter((bind) => bind === BIND_AUTH),
      ).toHaveLength(1);
    });

    it('writes auth.interceptor.ts from auth-interceptor', async () => {
      await run({ name: 'auth-interceptor' });

      expect(tree.exists(AUTH)).toBe(true);
      expect(read(AUTH)).not.toContain('InterceptorInterceptor');
    });

    it('keeps an existing interceptor file, logs it and still binds', async () => {
      tree.write(AUTH, '// hand-written\n');

      await run();

      expect(read(AUTH)).toBe('// hand-written\n');
      expect(lines(log)).toEqual(
        expect.arrayContaining([
          expect.stringContaining(`${AUTH} exists; kept as it is.`),
        ]),
      );
      expect(moduleShape(CORE_MODULE).binds).toEqual(
        expect.arrayContaining([BIND_AUTH]),
      );
    });

    it('writes the file but leaves an unrecognised module and logs the bind line', async () => {
      const handWritten =
        "import { ContainerModule } from 'inversify';\n" +
        'const load = () => undefined;\n' +
        'export const ordersCoreModule = new ContainerModule(load);\n';
      tree.write(CORE_MODULE, handWritten);

      await run();

      expect(tree.exists(AUTH)).toBe(true);
      expect(read(CORE_MODULE)).toBe(handWritten);
      expect(lines(warn)).toEqual(
        expect.arrayContaining([expect.stringContaining(`${BIND_AUTH};`)]),
      );
    });

    it('writes the file and logs the bind lines when the core has no module', async () => {
      tree.delete(CORE_MODULE);

      await run();

      expect(tree.exists(AUTH)).toBe(true);
      expect(tree.exists(CORE_MODULE)).toBe(false);
      const warned = lines(warn).join('\n');
      expect(warned).toContain('No *.module.ts');
      expect(warned).toContain(`${BIND_AUTH};`);
      expect(warned).toContain(
        "import { AuthInterceptor } from './infrastructure/interceptors/auth.interceptor';",
      );
    });

    it('uses .js specifiers in an ES module core', async () => {
      tree.write(
        CORE_MANIFEST,
        JSON.stringify({ ...readJson(tree, CORE_MANIFEST), type: 'module' }),
      );

      await run();

      expect(read(AUTH_SPEC)).toContain("from './auth.interceptor.js';");
      expect(moduleShape(CORE_MODULE).imports).toEqual(
        expect.arrayContaining([
          {
            names: ['AuthInterceptor'],
            from: './infrastructure/interceptors/auth.interceptor.js',
          },
        ]),
      );
    });

    it('writes no spec when the core has no test runner, and says so', async () => {
      tree.delete(`${CORE}/jest.config.ts`);
      tree.delete(`${CORE}/jest.config.cts`);

      await run();

      expect(tree.exists(AUTH)).toBe(true);
      expect(tree.exists(AUTH_SPEC)).toBe(false);
      expect(lines(log)).toEqual(
        expect.arrayContaining([
          expect.stringContaining(`${AUTH_SPEC} was not written.`),
        ]),
      );
    });

    it('rejects an unknown domain and writes nothing', async () => {
      const before = snapshot();

      await expect(run({ domain: 'billing' })).rejects.toThrow(
        'nx g @tactical-ddd/nx:domain',
      );
      expect(snapshot()).toEqual(before);
    });

    it('rejects an invalid name and writes nothing', async () => {
      const before = snapshot();

      await expect(run({ name: '../x' })).rejects.toThrow(
        'is not a valid element name',
      );
      expect(snapshot()).toEqual(before);
    });
  });

  describe('without a domain', () => {
    beforeEach(async () => {
      await sharedKernel();
      await domain();
      log.mockClear();
      warn.mockClear();
    });

    it.each([
      ['omitted', undefined],
      ['empty', ''],
      ['blank', '  '],
    ])(
      'writes a shared interceptor when the domain is %s',
      async (_, value) => {
        await runShared(value === undefined ? {} : { domain: value });

        expect(tree.exists(SHARED_AUTH)).toBe(true);
        expect(hasFileRole(SHARED_AUTH)).toBe(true);
        expect(tree.exists(AUTH)).toBe(false);
        expect(filesWithoutRole(tree)).toEqual([]);
      },
    );

    it('writes a business-agnostic injectable HttpInterceptor (TD-0005)', async () => {
      await runShared();

      const interceptor = read(SHARED_AUTH);
      expect(interceptor).toContain('@injectable()');
      expect(interceptor).toContain(
        'export class AuthInterceptor implements HttpInterceptor {',
      );
      expect(interceptor).toContain(`from '${kernel().contracts.importPath}';`);
      expect(interceptor).not.toMatch(/\bprivate\b|\blet\b|constructor\(/);
      expect(interceptor).not.toContain('orders');
    });

    it('exports it from the shared infrastructure barrel once, after two runs', async () => {
      await runShared();
      await runShared();

      expect(
        occurrences(read(SHARED_BARREL), "from './lib/auth.interceptor'"),
      ).toBe(1);
    });

    it('logs the binding line for the composition root', async () => {
      await runShared();

      const logged = lines(log).join('\n');
      expect(logged).toContain(ROOT_BIND);
      expect(logged).toContain(
        `import { AuthInterceptor } from '${kernel().infrastructure.importPath}';`,
      );
      expect(logged).toContain('before the domain modules are loaded');
    });

    it('leaves an existing composition root byte-identical', async () => {
      const root =
        "import { Container } from 'inversify';\n" +
        'export const container = new Container();\n';
      tree.write(COMPOSITION_ROOT, root);

      await runShared();

      expect(read(COMPOSITION_ROOT)).toBe(root);
    });

    it('writes no spec and binds nothing in a core module', async () => {
      const module = read(CORE_MODULE);

      await runShared();

      expect(
        tree.exists(
          `${SHARED_INFRASTRUCTURE}/src/lib/auth.interceptor.spec.ts`,
        ),
      ).toBe(false);
      expect(read(CORE_MODULE)).toBe(module);
    });

    it('is a no-op on a second run', async () => {
      await runShared();
      const before = snapshot();

      await runShared();

      expect(snapshot()).toEqual(before);
    });

    it('keeps an existing shared interceptor file', async () => {
      tree.write(SHARED_AUTH, '// hand-written\n');

      await runShared();

      expect(read(SHARED_AUTH)).toBe('// hand-written\n');
      expect(
        occurrences(read(SHARED_BARREL), "from './lib/auth.interceptor'"),
      ).toBe(1);
    });
  });

  describe('rejections', () => {
    it.each([
      ['with a domain', { domain: 'orders' }],
      ['without a domain', {}],
    ])(
      'rejects a workspace without shared contracts %s, naming shared-kernel',
      async (_, options) => {
        await domain();
        const before = snapshot();

        await expect(
          interceptorGenerator(tree, { name: 'auth', ...options }),
        ).rejects.toThrow(SHARED_KERNEL_COMMAND);
        expect(snapshot()).toEqual(before);
      },
    );

    it('rejects a shared interceptor without a platform-free shared infrastructure', async () => {
      addProjectConfiguration(tree, 'kernel-api', {
        root: 'packages/kernel/api',
        sourceRoot: 'packages/kernel/api/src',
        projectType: 'library',
        targets: {},
        tags: ['scope:shared', 'type:contracts'],
      });
      tree.write(
        'packages/kernel/api/package.json',
        JSON.stringify({ name: '@acme/kernel-api' }),
      );
      const before = snapshot();

      await expect(runShared()).rejects.toThrow(SHARED_KERNEL_COMMAND);
      expect(snapshot()).toEqual(before);
    });
  });

  describe('module spec (TD-0017)', () => {
    /** Whitespace dropped, so the assertions do not depend on Prettier's wrapping. */
    const squash = (text: string): string => text.replace(/\s+/g, '');
    const count = (text: string, needle: string): number =>
      squash(text).split(squash(needle)).length - 1;
    const warned = (): string =>
      warn.mock.calls.map(([line]) => String(line)).join('\n');
    const HAND_WRITTEN = `describe('module', () => {
  it('is hand-written', () => {
    expect(true).toBe(true);
  });
});
`;

    const MODULE_SPEC = `${CORE}/src/lib/orders-core.module.spec.ts`;
    const line = (className: string): string =>
      `expect(container.getAll(HttpInterceptor.$)).toContainEqual(expect.any(${className}));`;

    beforeEach(async () => {
      await sharedKernel();
      await domain();
      log.mockClear();
      warn.mockClear();
    });

    it('asserts each interceptor once among all of HttpInterceptor.$ (TD-0027)', async () => {
      await run();
      await run({ name: 'retry' });

      const spec = read(MODULE_SPEC);
      expect(count(spec, line('AuthInterceptor'))).toBe(1);
      expect(count(spec, line('RetryInterceptor'))).toBe(1);
      expect(count(spec, 'import { HttpInterceptor }')).toBe(1);

      await run();
      await run({ name: 'retry' });
      expect(read(MODULE_SPEC)).toBe(spec);
    });

    it('logs the lines for a spec it does not recognise and leaves it byte-identical', async () => {
      tree.write(MODULE_SPEC, HAND_WRITTEN);

      await run();

      expect(tree.exists(AUTH)).toBe(true);
      expect(read(MODULE_SPEC)).toBe(HAND_WRITTEN);
      expect(warned()).toContain(MODULE_SPEC);
      expect(count(warned(), line('AuthInterceptor'))).toBe(1);
    });

    it('leaves the spec byte-identical when the module is unrecognised', async () => {
      const scaffolded = read(MODULE_SPEC);
      tree.write(CORE_MODULE, 'export const ordersCoreModule = undefined;\n');

      await run();

      expect(tree.exists(AUTH)).toBe(true);
      expect(read(MODULE_SPEC)).toBe(scaffolded);
      // The warning names the module only: no spec line for a binding the
      // module does not hold.
      expect(warned()).toContain(CORE_MODULE);
      expect(warned()).not.toContain(MODULE_SPEC);
      expect(count(warned(), line('AuthInterceptor'))).toBe(0);
    });
  });
});
