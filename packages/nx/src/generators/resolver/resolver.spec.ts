import {
  addProjectConfiguration,
  readJson,
  type Tree,
  writeJson,
} from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';

import { resolverGenerator } from './resolver';
import type { ResolverGeneratorSchema } from './schema';
import { domainGenerator } from '../domain/domain';
import type { DomainGeneratorSchema } from '../domain/schema';
import { portGenerator } from '../port/port';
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
const PORT = `${CORE}/src/lib/application/ports/sign-in.port.ts`;
const RESOLVER = `${CORE}/src/lib/infrastructure/resolvers/sign-in.resolver.ts`;
const RESOLVER_SPEC = `${CORE}/src/lib/infrastructure/resolvers/sign-in.resolver.spec.ts`;
const BIND = 'options.bind(SignInPort.$).to(SignInResolver).inSingletonScope()';

describe('resolver generator', () => {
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

  const domain = (directory = 'libs/orders') =>
    domainGenerator(tree, {
      name: 'orders',
      directory,
      layers: ['contracts', 'core'],
      preset: 'none',
      linter: 'none',
      unitTestRunner: 'jest',
      bundler: 'tsc',
      prefix: '@proj',
    } satisfies DomainGeneratorSchema);

  const run = (options: Partial<ResolverGeneratorSchema> = {}) =>
    resolverGenerator(tree, { domain: 'orders', name: 'sign-in', ...options });

  const contractsImport = (): string => {
    const { contracts } = resolveSharedKernel(tree);
    if (contracts === undefined) {
      throw new Error('the spec needs a shared contracts library');
    }
    return contracts.importPath;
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

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('in a generated context with the shared kernel', () => {
    beforeEach(async () => {
      await sharedKernel();
      await domain();
      log.mockClear();
      warn.mockClear();
    });

    it('writes the port, the resolver and its spec with TD-0023 names', async () => {
      await run();

      for (const path of [PORT, RESOLVER, RESOLVER_SPEC]) {
        expect(tree.exists(path)).toBe(true);
        expect(hasFileRole(path)).toBe(true);
      }
      expect(filesWithoutRole(tree)).toEqual([]);
    });

    it('writes a Resolver port and its token (TD-0016)', async () => {
      await run();

      const port = read(PORT);
      expect(port).toContain(
        "import type { Resolver, ServiceToken } from '@tactical-ddd/core';",
      );
      expect(port).toContain(
        'export type SignInPort = Resolver<SignInInput, SignInOutput>;',
      );
      expect(port).toContain(
        "$: Symbol.for('orders/SignInPort') as ServiceToken<SignInPort>,",
      );
      expect(port).toContain('replace with the endpoint');
    });

    it('writes an injectable HttpResolver taking HttpTransport.$ from the shared contracts (TD-0016, TD-0018)', async () => {
      await run();

      const resolver = read(RESOLVER);
      expect(resolver).toContain('@injectable()');
      expect(resolver).toContain(
        'export class SignInResolver extends HttpResolver<',
      );
      expect(resolver).toContain(
        'constructor(@inject(HttpTransport.$) transport: HttpTransport) {',
      );
      expect(resolver).toContain('super(transport);');
      expect(resolver).toContain(
        `import { HttpTransport } from '${contractsImport()}';`,
      );
      expect(resolver).toContain(
        "from '../../application/ports/sign-in.port';",
      );
      expect(resolver).toContain("return '/sign-in';");
      expect(resolver).not.toContain('shared-infrastructure');
      expect(resolver).toContain('ordersCoreModule');
    });

    it('writes a spec over a recording transport', async () => {
      await run();

      const spec = read(RESOLVER_SPEC);
      expect(spec).toContain(
        "import { SignInResolver } from './sign-in.resolver';",
      );
      expect(spec).toContain('new SignInResolver(transport).resolve({})');
      expect(spec).toContain("url: '/sign-in'");
      expect(spec).not.toContain('import { describe');
      expect(spec).not.toMatch(/jest\.fn|vi\.fn/);
    });

    it('binds the port to the resolver once in the core module (ADR-0014)', async () => {
      await run();

      const { imports, binds } = moduleShape(CORE_MODULE);
      expect(imports).toEqual(
        expect.arrayContaining([
          { names: ['SignInPort'], from: './application/ports/sign-in.port' },
          {
            names: ['SignInResolver'],
            from: './infrastructure/resolvers/sign-in.resolver',
          },
        ]),
      );
      expect(binds.filter((bind) => bind === BIND)).toHaveLength(1);
    });

    it('declares the shared contracts in the core manifest at the workspace range', async () => {
      await run();

      expect(
        readJson(tree, CORE_MANIFEST).dependencies[contractsImport()],
      ).toBe('*');
    });

    it('keeps a shared contracts range already declared', async () => {
      writeJson(tree, CORE_MANIFEST, {
        ...readJson(tree, CORE_MANIFEST),
        peerDependencies: { [contractsImport()]: '^1.0.0' },
      });

      await run();

      const pkg = readJson(tree, CORE_MANIFEST);
      expect(pkg.peerDependencies[contractsImport()]).toBe('^1.0.0');
      expect(pkg.dependencies?.[contractsImport()]).toBeUndefined();
    });

    it('leaves the core barrel as it was (TD-0017)', async () => {
      const barrel = read(CORE_BARREL);

      await run();

      expect(read(CORE_BARREL)).toBe(barrel);
    });

    it('is a no-op on a second run', async () => {
      await run();
      const before = snapshot();

      await run();

      expect(snapshot()).toEqual(before);
      expect(
        moduleShape(CORE_MODULE).binds.filter((bind) => bind === BIND),
      ).toHaveLength(1);
    });

    it.each(['sign-in', 'SignIn', 'sign-in-resolver'])(
      'derives the same files from %s',
      async (name) => {
        await run({ name });

        expect(tree.exists(PORT)).toBe(true);
        expect(tree.exists(RESOLVER)).toBe(true);
        expect(read(RESOLVER)).not.toContain('ResolverResolver');
      },
    );

    it('keeps an existing resolver file, logs it and still binds', async () => {
      tree.write(RESOLVER, '// hand-written\n');

      await run();

      expect(read(RESOLVER)).toBe('// hand-written\n');
      expect(lines(log)).toEqual(
        expect.arrayContaining([
          expect.stringContaining(`${RESOLVER} exists; kept as it is.`),
        ]),
      );
      expect(moduleShape(CORE_MODULE).binds).toEqual(
        expect.arrayContaining([BIND]),
      );
    });

    it('keeps a port the port generator wrote', async () => {
      await portGenerator(tree, { domain: 'orders', name: 'sign-in' });
      const port = read(PORT);

      await run();

      expect(read(PORT)).toBe(port);
      expect(tree.exists(RESOLVER)).toBe(true);
    });

    it('writes the files but leaves an unrecognised module and logs the bind line', async () => {
      const handWritten =
        "import { ContainerModule } from 'inversify';\n" +
        'const load = () => undefined;\n' +
        'export const ordersCoreModule = new ContainerModule(load);\n';
      tree.write(CORE_MODULE, handWritten);

      await run();

      expect(tree.exists(PORT)).toBe(true);
      expect(tree.exists(RESOLVER)).toBe(true);
      expect(read(CORE_MODULE)).toBe(handWritten);
      expect(lines(warn)).toEqual(
        expect.arrayContaining([expect.stringContaining(`${BIND};`)]),
      );
    });

    it('writes the files but creates no module when the core has none, and logs the lines to paste', async () => {
      tree.delete(CORE_MODULE);

      await run();

      expect(tree.exists(RESOLVER)).toBe(true);
      expect(tree.exists(CORE_MODULE)).toBe(false);
      const warned = lines(warn).join('\n');
      expect(warned).toContain('ordersCoreModule');
      expect(warned).toContain(
        "import { SignInPort } from './application/ports/sign-in.port';",
      );
      expect(warned).toContain(
        "import { SignInResolver } from './infrastructure/resolvers/sign-in.resolver';",
      );
      expect(warned).toContain(`${BIND};`);
    });

    it('uses .js specifiers in an ES module core', async () => {
      writeJson(tree, CORE_MANIFEST, {
        ...readJson(tree, CORE_MANIFEST),
        type: 'module',
      });

      await run();

      expect(read(RESOLVER)).toContain(
        "from '../../application/ports/sign-in.port.js';",
      );
      expect(read(RESOLVER_SPEC)).toContain("from './sign-in.resolver.js';");
      expect(moduleShape(CORE_MODULE).imports).toEqual(
        expect.arrayContaining([
          {
            names: ['SignInPort'],
            from: './application/ports/sign-in.port.js',
          },
          {
            names: ['SignInResolver'],
            from: './infrastructure/resolvers/sign-in.resolver.js',
          },
        ]),
      );
    });

    it('imports describe/expect/it from vitest in a core whose vitest config has no globals', async () => {
      tree.delete(`${CORE}/jest.config.ts`);
      tree.delete(`${CORE}/jest.config.cts`);
      tree.write(
        `${CORE}/vitest.config.ts`,
        "export default { test: { environment: 'node' } };\n",
      );

      await run();

      expect(read(RESOLVER_SPEC)).toMatch(
        /^import \{ describe, expect, it \} from 'vitest';/,
      );
    });

    it('imports nothing from vitest in a core whose vitest config sets globals', async () => {
      tree.delete(`${CORE}/jest.config.ts`);
      tree.delete(`${CORE}/jest.config.cts`);
      tree.write(
        `${CORE}/vitest.config.ts`,
        'export default { test: { globals: true } };\n',
      );

      await run();

      expect(read(RESOLVER_SPEC)).not.toContain('import { describe');
    });

    it('writes no spec when the core has no test runner, and says so', async () => {
      tree.delete(`${CORE}/jest.config.ts`);
      tree.delete(`${CORE}/jest.config.cts`);

      await run();

      expect(tree.exists(RESOLVER)).toBe(true);
      expect(tree.exists(RESOLVER_SPEC)).toBe(false);
      expect(lines(log)).toEqual(
        expect.arrayContaining([
          expect.stringContaining(`${RESOLVER_SPEC} was not written.`),
        ]),
      );
    });

    it('rejects an invalid name and writes nothing', async () => {
      const before = snapshot();

      await expect(run({ name: '../x' })).rejects.toThrow(
        'is not a valid element name',
      );
      expect(snapshot()).toEqual(before);
    });
  });

  it('rejects a workspace without shared contracts, naming shared-kernel, and writes nothing', async () => {
    await domain();
    const before = snapshot();

    await expect(run()).rejects.toThrow(SHARED_KERNEL_COMMAND);
    expect(snapshot()).toEqual(before);
    expect(tree.exists(RESOLVER)).toBe(false);
  });

  it('rejects a missing context and writes nothing', async () => {
    await sharedKernel();
    const before = snapshot();

    await expect(run()).rejects.toThrow('nx g @tactical-ddd/nx:domain');
    expect(snapshot()).toEqual(before);
  });

  it('writes into a core outside libs/<name>, found by its tags (ADR-0015)', async () => {
    await sharedKernel();
    await domain('domains/sales');
    const core = 'domains/sales/core';
    const modules = tree
      .children(`${core}/src/lib`)
      .filter((child) => child.endsWith('.module.ts'));

    await run();

    expect(
      tree.exists(
        `${core}/src/lib/infrastructure/resolvers/sign-in.resolver.ts`,
      ),
    ).toBe(true);
    expect(
      tree.exists(`${core}/src/lib/application/ports/sign-in.port.ts`),
    ).toBe(true);
    expect(modules).toHaveLength(1);
    expect(
      moduleShape(`${core}/src/lib/${modules[0]}`).binds.filter((bind) =>
        bind.includes('SignInPort'),
      ),
    ).toEqual([BIND]);
    expect(tree.exists('libs/orders')).toBe(false);
  });

  it('imports HttpTransport from shared contracts at a non-standard path (ADR-0019)', async () => {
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
    await domain();

    await run();

    expect(read(RESOLVER)).toContain(
      "import { HttpTransport } from '@acme/kernel-api';",
    );
    expect(read(RESOLVER_SPEC)).toContain(
      "import type { HttpTransport } from '@acme/kernel-api';",
    );
    expect(readJson(tree, CORE_MANIFEST).dependencies['@acme/kernel-api']).toBe(
      '*',
    );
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
    const LINE =
      'expect(container.get(SignInPort.$)).toBeInstanceOf(SignInResolver);';
    const DOUBLE = 'container.bind(HttpTransport.$).toConstantValue(';

    beforeEach(async () => {
      await sharedKernel();
      await domain();
      log.mockClear();
      warn.mockClear();
    });

    it('resolves each resolver once and binds one transport double before the load', async () => {
      await run();
      await run({ name: 'list-orders' });

      const spec = read(MODULE_SPEC);
      expect(count(spec, LINE)).toBe(1);
      expect(
        count(
          spec,
          'expect(container.get(ListOrdersPort.$)).toBeInstanceOf(ListOrdersResolver);',
        ),
      ).toBe(1);
      expect(count(spec, DOUBLE)).toBe(1);
      expect(squash(spec).indexOf(squash(DOUBLE))).toBeLessThan(
        squash(spec).indexOf('container.load('),
      );
      expect(spec).toContain(
        `import { HttpTransport } from '${contractsImport()}';`,
      );

      await run();
      await run({ name: 'list-orders' });
      expect(read(MODULE_SPEC)).toBe(spec);
    });

    it('logs the lines for a spec it does not recognise and leaves it byte-identical', async () => {
      tree.write(MODULE_SPEC, HAND_WRITTEN);

      await run();

      expect(tree.exists(RESOLVER)).toBe(true);
      expect(read(MODULE_SPEC)).toBe(HAND_WRITTEN);
      expect(warned()).toContain(MODULE_SPEC);
      expect(count(warned(), LINE)).toBe(1);
      expect(count(warned(), DOUBLE)).toBe(1);
    });

    it('leaves the spec byte-identical when the module is unrecognised', async () => {
      const scaffolded = read(MODULE_SPEC);
      tree.write(CORE_MODULE, 'export const ordersCoreModule = undefined;\n');

      await run();

      expect(tree.exists(RESOLVER)).toBe(true);
      expect(read(MODULE_SPEC)).toBe(scaffolded);
      // The warning names the module only: no spec line for a binding the
      // module does not hold.
      expect(warned()).toContain(CORE_MODULE);
      expect(warned()).not.toContain(MODULE_SPEC);
      expect(count(warned(), LINE)).toBe(0);
      expect(count(warned(), DOUBLE)).toBe(0);
    });
  });
});
