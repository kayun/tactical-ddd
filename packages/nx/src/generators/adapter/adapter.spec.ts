import { readJson, type Tree, writeJson } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';

import { adapterGenerator } from './adapter';
import type { AdapterGeneratorSchema } from './schema';
import { domainGenerator } from '../domain/domain';
import type { DomainGeneratorSchema } from '../domain/schema';
import { portGenerator } from '../port/port';
import type { PortGeneratorSchema } from '../port/schema';
import { loadEnsureTypescript } from '../../utils/module-bindings';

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
const CORE_MODULE = `${CORE}/src/lib/orders-core.module.ts`;
const CORE_ADAPTER = `${CORE}/src/lib/infrastructure/adapters/clock.adapter.ts`;
const INFRA = 'libs/orders/infrastructure-web';
const INFRA_BARREL = `${INFRA}/src/index.ts`;
const INFRA_MANIFEST = `${INFRA}/package.json`;
const INFRA_MODULE = `${INFRA}/src/lib/orders-infrastructure-web.module.ts`;
const WEB_ADAPTER = `${INFRA}/src/lib/stripe-payment-gateway.adapter.ts`;
const WEB_ADAPTER_SPEC = `${INFRA}/src/lib/stripe-payment-gateway.adapter.spec.ts`;
const PORTS_PACKAGE = '@proj/orders-ports';

describe('adapter generator', () => {
  let tree: Tree;
  let warn: jest.SpyInstance;
  let log: jest.SpyInstance;

  const read = (path: string): string => tree.read(path, 'utf-8') ?? '';

  const domain = (
    layers: string[],
    directory = 'libs/orders',
    platform?: DomainGeneratorSchema['platform'],
  ) =>
    domainGenerator(tree, {
      name: 'orders',
      directory,
      layers,
      preset: 'none',
      linter: 'none',
      unitTestRunner: 'jest',
      bundler: 'tsc',
      prefix: '@proj',
      ...(platform ? { platform } : {}),
    } satisfies DomainGeneratorSchema);

  const port = (name: string, placement?: PortGeneratorSchema['placement']) =>
    portGenerator(tree, {
      domain: 'orders',
      name,
      ...(placement ? { placement } : {}),
    });

  const runCore = (options: Partial<AdapterGeneratorSchema> = {}) =>
    adapterGenerator(tree, {
      domain: 'orders',
      name: 'clock',
      port: 'clock',
      ...options,
    });

  const runWeb = (options: Partial<AdapterGeneratorSchema> = {}) =>
    adapterGenerator(tree, {
      domain: 'orders',
      name: 'stripe-payment-gateway',
      port: 'payment-gateway',
      platform: 'web',
      ...options,
    });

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

  /** The imports, bind calls and module callback of a module file. */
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
    let parameters: string[] = [];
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
        ts.isNewExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'ContainerModule'
      ) {
        const [callback] = node.arguments ?? [];
        if (callback && ts.isArrowFunction(callback)) {
          parameters = callback.parameters.map((parameter) =>
            parameter.getText(source),
          );
        }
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
    return { imports, binds, parameters };
  };

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('in a generated context', () => {
    beforeEach(async () => {
      await domain(['contracts', 'core', 'infrastructure'], undefined, 'web');
      await port('clock');
      await port('payment-gateway', 'ports');
      await port('payment', 'config');
      log.mockClear();
      warn.mockClear();
    });

    it('writes a core adapter under infrastructure/adapters (TD-0025 row 1)', async () => {
      const barrel = read(CORE_BARREL);

      await runCore();

      const content = read(CORE_ADAPTER);
      expect(content).toContain('@injectable()');
      expect(content).toContain(
        'export class ClockAdapter implements ClockPort {}',
      );
      expect(content).toContain(
        "import type { ClockPort } from '../../application/ports/clock.port';",
      );
      expect(content).toContain('ordersCoreModule');
      expect(content).not.toContain('Symbol.for(');
      expect(read(CORE_BARREL)).toBe(barrel);
    });

    it('writes a platform adapter importing its port from the ports package (TD-0025 row 2, TD-0024)', async () => {
      const barrel = read(INFRA_BARREL);

      await runWeb();

      const content = read(WEB_ADAPTER);
      expect(content).toContain(
        'export class StripePaymentGatewayAdapter implements PaymentGatewayPort {}',
      );
      expect(content).toContain(
        `import type { PaymentGatewayPort } from '${PORTS_PACKAGE}';`,
      );
      expect(content).toContain('ordersWebInfrastructureModule');
      expect(content).not.toContain('-core');
      expect(read(INFRA_BARREL)).toBe(barrel);
    });

    it('writes a spec beside each adapter, so the library has a test to run', async () => {
      await runCore();
      await runWeb();

      const coreSpec = read(
        CORE_ADAPTER.replace('.adapter.ts', '.adapter.spec.ts'),
      );
      expect(coreSpec).toContain(
        "import { ClockAdapter } from './clock.adapter';",
      );
      expect(coreSpec).toContain(
        'expect(new ClockAdapter()).toBeInstanceOf(ClockAdapter);',
      );
      expect(coreSpec).not.toContain('import { describe');
      expect(read(WEB_ADAPTER_SPEC)).toContain(
        "import { StripePaymentGatewayAdapter } from './stripe-payment-gateway.adapter';",
      );
    });

    it('keeps an existing adapter spec', async () => {
      tree.write(WEB_ADAPTER_SPEC, "// the team's spec\n");

      await runWeb();

      expect(read(WEB_ADAPTER_SPEC)).toBe("// the team's spec\n");
    });

    it('writes no spec when the library has no test runner, and says so', async () => {
      tree.delete(`${INFRA}/jest.config.ts`);
      tree.delete(`${INFRA}/jest.config.cts`);
      log.mockClear();

      await runWeb();

      expect(tree.exists(WEB_ADAPTER)).toBe(true);
      expect(tree.exists(WEB_ADAPTER_SPEC)).toBe(false);
      expect(lines(log)).toEqual(
        expect.arrayContaining([
          expect.stringContaining(`${WEB_ADAPTER_SPEC} was not written.`),
        ]),
      );
    });

    it('binds the core adapter in the core module (ADR-0014)', async () => {
      await runCore();

      const { imports, binds } = moduleShape(CORE_MODULE);
      expect(imports).toEqual(
        expect.arrayContaining([
          {
            names: ['ClockPort'],
            from: './application/ports/clock.port',
          },
          {
            names: ['ClockAdapter'],
            from: './infrastructure/adapters/clock.adapter',
          },
        ]),
      );
      expect(
        binds.filter((bind) =>
          bind.includes(
            'bind(ClockPort.$).to(ClockAdapter).inSingletonScope()',
          ),
        ),
      ).toHaveLength(1);
    });

    it('binds the platform adapter in the infrastructure module and adds its parameter', async () => {
      await runWeb();

      const { imports, binds, parameters } = moduleShape(INFRA_MODULE);
      expect(imports).toEqual(
        expect.arrayContaining([
          { names: ['PaymentGatewayPort'], from: PORTS_PACKAGE },
          {
            names: ['StripePaymentGatewayAdapter'],
            from: './stripe-payment-gateway.adapter',
          },
          { names: ['ContainerModuleLoadOptions'], from: 'inversify' },
        ]),
      );
      expect(binds).toEqual([
        'options.bind(PaymentGatewayPort.$).to(StripePaymentGatewayAdapter).inSingletonScope()',
      ]);
      expect(parameters).toEqual(['options: ContainerModuleLoadOptions']);
      expect(read(INFRA_MODULE)).toContain('// Adapters go here');
      expect(imports.some(({ from }) => from.endsWith('-core'))).toBe(false);
    });

    it('declares the ports package once in the infrastructure manifest', async () => {
      const core = read(`${CORE}/package.json`);

      await runWeb();
      await runWeb({ name: 'paypal-payment-gateway' });

      expect(readJson(tree, INFRA_MANIFEST).dependencies[PORTS_PACKAGE]).toBe(
        '*',
      );
      expect(
        lines(log).filter((line) => line.includes(`Declared ${PORTS_PACKAGE}`)),
      ).toHaveLength(1);
      expect(read(`${CORE}/package.json`)).toBe(core);
    });

    it('keeps a ports package range already declared', async () => {
      writeJson(tree, INFRA_MANIFEST, {
        ...readJson(tree, INFRA_MANIFEST),
        peerDependencies: { [PORTS_PACKAGE]: '^1.0.0' },
      });

      await runWeb();

      const pkg = readJson(tree, INFRA_MANIFEST);
      expect(pkg.peerDependencies[PORTS_PACKAGE]).toBe('^1.0.0');
      expect(pkg.dependencies?.[PORTS_PACKAGE]).toBeUndefined();
    });

    it.each([
      ['core', () => runCore()],
      ['web', () => runWeb()],
    ])('is a no-op on a second run (%s)', async (_, run) => {
      await run();
      const before = snapshot();

      await run();

      expect(snapshot()).toEqual(before);
    });

    it('does not double -adapter in the names', async () => {
      await runCore({ name: 'clock-adapter' });

      expect(tree.exists(CORE_ADAPTER)).toBe(true);
      expect(read(CORE_ADAPTER)).not.toContain('AdapterAdapter');
    });

    it('keeps an existing adapter file, logs it and still binds', async () => {
      tree.write(CORE_ADAPTER, '// hand-written\n');

      await runCore();

      expect(read(CORE_ADAPTER)).toBe('// hand-written\n');
      expect(lines(log)).toEqual(
        expect.arrayContaining([
          expect.stringContaining(`${CORE_ADAPTER} exists; kept as it is.`),
        ]),
      );
      expect(moduleShape(CORE_MODULE).binds).toEqual(
        expect.arrayContaining([
          'options.bind(ClockPort.$).to(ClockAdapter).inSingletonScope()',
        ]),
      );
    });

    it('writes the adapter but leaves an unrecognised module and logs the bind line', async () => {
      const handWritten =
        "import { ContainerModule } from 'inversify';\n" +
        'const load = () => undefined;\n' +
        'export const ordersWebInfrastructureModule = new ContainerModule(load);\n';
      tree.write(INFRA_MODULE, handWritten);

      await runWeb();

      expect(tree.exists(WEB_ADAPTER)).toBe(true);
      expect(read(INFRA_MODULE)).toBe(handWritten);
      expect(lines(warn)).toEqual(
        expect.arrayContaining([
          expect.stringContaining(
            'options.bind(PaymentGatewayPort.$).to(StripePaymentGatewayAdapter).inSingletonScope();',
          ),
        ]),
      );
    });

    it('treats --platform=core as an omitted --platform (TD-0025 row 1, ADR-0005)', async () => {
      await runCore({ platform: 'core' });
      const withCore = snapshot();
      tree = createTreeWithEmptyWorkspace();
      await domain(['contracts', 'core', 'infrastructure'], undefined, 'web');
      await port('clock');
      await port('payment-gateway', 'ports');
      await port('payment', 'config');

      await runCore();

      expect(tree.exists(CORE_ADAPTER)).toBe(true);
      expect(snapshot()).toEqual(withCore);
      expect(moduleShape(CORE_MODULE).binds).toEqual(
        expect.arrayContaining([
          'options.bind(ClockPort.$).to(ClockAdapter).inSingletonScope()',
        ]),
      );
    });

    it('writes the adapter but creates no module when the library has none, and logs the lines to paste', async () => {
      tree.delete(CORE_MODULE);

      await runCore();

      expect(tree.exists(CORE_ADAPTER)).toBe(true);
      expect(tree.exists(CORE_MODULE)).toBe(false);
      expect(
        tree
          .children(`${CORE}/src/lib`)
          .filter((child) => child.endsWith('.module.ts')),
      ).toEqual([]);
      const warned = lines(warn).join('\n');
      expect(warned).toContain('ordersCoreModule');
      expect(warned).toContain(
        "import { ClockPort } from './application/ports/clock.port';",
      );
      expect(warned).toContain(
        "import { ClockAdapter } from './infrastructure/adapters/clock.adapter';",
      );
      expect(warned).toContain(
        'options.bind(ClockPort.$).to(ClockAdapter).inSingletonScope();',
      );
    });

    it('leaves an infrastructure library without a manifest alone', async () => {
      tree.delete(INFRA_MANIFEST);

      await runWeb();

      expect(tree.exists(WEB_ADAPTER)).toBe(true);
      expect(tree.exists(INFRA_MANIFEST)).toBe(false);
      expect(lines(log).some((line) => line.includes('Declared'))).toBe(false);
    });

    it('uses .js specifiers in an ES module library', async () => {
      writeJson(tree, `${CORE}/package.json`, {
        ...readJson(tree, `${CORE}/package.json`),
        type: 'module',
      });

      await runCore();

      expect(read(CORE_ADAPTER)).toContain(
        "from '../../application/ports/clock.port.js';",
      );
      expect(moduleShape(CORE_MODULE).imports).toEqual(
        expect.arrayContaining([
          {
            names: ['ClockAdapter'],
            from: './infrastructure/adapters/clock.adapter.js',
          },
        ]),
      );
    });

    describe('rejects and writes nothing', () => {
      const rejects = async (
        run: () => Promise<void>,
        message: string | RegExp,
      ) => {
        const before = snapshot();
        await expect(run()).rejects.toThrow(message);
        expect(snapshot()).toEqual(before);
      };

      it('a missing port, naming the option', () =>
        rejects(() => runCore({ port: 'ledger' }), '--port=ledger'));

      it('a platform adapter for a core port (TD-0025 row 1)', () =>
        rejects(() => runWeb({ port: 'clock' }), 'TD-0025 row 1'));

      it('a core adapter for a ports port (TD-0025 row 2)', () =>
        rejects(
          () => runCore({ port: 'payment-gateway' }),
          /TD-0025 row 2.*--platform/s,
        ));

      it.each(['payment', 'payment-config'])(
        'an adapter for the config port %s (TD-0025 row 4)',
        (name) => rejects(() => runWeb({ port: name }), 'TD-0025 row 4'),
      );

      it('a missing infrastructure-<platform> library', () =>
        rejects(
          () => runWeb({ platform: 'node' }),
          'nx g @tactical-ddd/nx:domain orders --directory=libs/orders --layers=infrastructure --platform=node',
        ));

      it('an unknown platform', () =>
        rejects(
          () =>
            runWeb({
              platform: 'desktop' as AdapterGeneratorSchema['platform'],
            }),
          'is not a platform',
        ));

      it('an invalid name', () =>
        rejects(
          () => runCore({ name: '../x' }),
          'is not a valid element name',
        ));
    });
  });

  it('rejects a missing context and writes nothing', async () => {
    const before = tree.listChanges().length;

    await expect(runCore()).rejects.toThrow('nx g @tactical-ddd/nx:domain');
    expect(tree.listChanges().length).toBe(before);
  });

  it('writes into a context outside libs/<name>, found by its tags (ADR-0015)', async () => {
    const directory = 'domains/sales';
    await domain(['contracts', 'core', 'infrastructure'], directory, 'web');
    await port('payment-gateway', 'ports');
    const infra = `${directory}/infrastructure-web`;
    const barrel = read(`${infra}/src/index.ts`);

    await runWeb();

    expect(
      tree.exists(`${infra}/src/lib/stripe-payment-gateway.adapter.ts`),
    ).toBe(true);
    const modules = tree
      .children(`${infra}/src/lib`)
      .filter((child) => child.endsWith('.module.ts'));
    expect(modules).toHaveLength(1);
    expect(moduleShape(`${infra}/src/lib/${modules[0]}`).binds).toEqual([
      'options.bind(PaymentGatewayPort.$).to(StripePaymentGatewayAdapter).inSingletonScope()',
    ]);
    expect(read(`${infra}/src/index.ts`)).toBe(barrel);
    expect(tree.exists('libs/orders')).toBe(false);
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

    const CORE_SPEC = `${CORE}/src/lib/orders-core.module.spec.ts`;
    const INFRA_SPEC = `${INFRA}/src/lib/orders-infrastructure-web.module.spec.ts`;
    const CORE_LINE =
      'expect(container.get(ClockPort.$)).toBeInstanceOf(ClockAdapter);';
    const WEB_LINE =
      'expect(container.get(PaymentGatewayPort.$)).toBeInstanceOf(StripePaymentGatewayAdapter);';

    beforeEach(async () => {
      await domain(['contracts', 'core', 'infrastructure'], undefined, 'web');
      await port('clock');
      await port('payment-gateway', 'ports');
      log.mockClear();
      warn.mockClear();
    });

    it('resolves a core adapter once in the core module spec (row 1)', async () => {
      await runCore();

      const spec = read(CORE_SPEC);
      expect(count(spec, CORE_LINE)).toBe(1);
      expect(spec).toContain('ClockPort }');
      expect(spec).toContain('ClockAdapter }');

      await runCore();
      expect(read(CORE_SPEC)).toBe(spec);
    });

    it('resolves a platform adapter once after the load inside expect(…) (row 2)', async () => {
      await runWeb();

      const spec = read(INFRA_SPEC);
      expect(count(spec, WEB_LINE)).toBe(1);
      expect(squash(spec).indexOf(squash(WEB_LINE))).toBeGreaterThan(
        squash(spec).indexOf('.not.toThrow();'),
      );
      expect(spec).toContain(
        `import { PaymentGatewayPort } from '${PORTS_PACKAGE}';`,
      );

      await runWeb();
      expect(read(INFRA_SPEC)).toBe(spec);
    });

    it('logs the lines for a spec it does not recognise and leaves it byte-identical', async () => {
      tree.write(CORE_SPEC, HAND_WRITTEN);
      tree.write(INFRA_SPEC, HAND_WRITTEN);

      await runCore();
      await runWeb();

      expect(tree.exists(CORE_ADAPTER)).toBe(true);
      expect(tree.exists(WEB_ADAPTER)).toBe(true);
      expect(read(CORE_SPEC)).toBe(HAND_WRITTEN);
      expect(read(INFRA_SPEC)).toBe(HAND_WRITTEN);
      expect(count(warned(), CORE_LINE)).toBe(1);
      expect(count(warned(), WEB_LINE)).toBe(1);
    });

    it('leaves the spec byte-identical when the module is unrecognised', async () => {
      const scaffolded = read(INFRA_SPEC);
      tree.write(
        INFRA_MODULE,
        'export const ordersWebInfrastructureModule = undefined;\n',
      );

      await runWeb();

      expect(tree.exists(WEB_ADAPTER)).toBe(true);
      expect(read(INFRA_SPEC)).toBe(scaffolded);
      // The warning names the module only: no spec line for a binding the
      // module does not hold.
      expect(warned()).toContain(INFRA_MODULE);
      expect(warned()).not.toContain(INFRA_SPEC);
      expect(count(warned(), WEB_LINE)).toBe(0);
    });
  });
});
