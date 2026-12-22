import {
  addProjectConfiguration,
  readJson,
  readJsonFile,
  type Tree,
  writeJson,
} from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { join } from 'path';

import { eventGenerator, eventNames, handlerNames } from './event';
import type { EventGeneratorSchema } from './schema';
import { domainGenerator } from '../domain/domain';
import type { DomainGeneratorSchema } from '../domain/schema';
import { sharedKernelGenerator } from '../shared-kernel/shared-kernel';
import { CORE_PACKAGE, coreVersion } from '../../utils/core-runtime';
import { filesWithoutRole, hasFileRole } from '../../utils/file-roles.testing';
import { loadEnsureTypescript } from '../../utils/module-bindings';
import {
  resolveSharedKernel,
  SHARED_KERNEL_COMMAND,
} from '../../utils/resolve-context';
import { workspacePackageRange } from '../../utils/workspace-package-range';

// TypeScript through `ensureTypescript()`, as the generators reach it.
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

const CONTRACTS = 'libs/orders/contracts';
const BARREL = `${CONTRACTS}/src/index.ts`;
const MANIFEST = `${CONTRACTS}/package.json`;
const EVENTS = `${CONTRACTS}/src/lib/events`;
const PLACED = `${EVENTS}/order-placed.event.ts`;
const SHIPPED = `${EVENTS}/order-shipped.event.ts`;
const PLACED_EXPORT = "export * from './lib/events/order-placed.event';";

const BILLING_CORE = 'libs/billing/core';
const BILLING_MANIFEST = `${BILLING_CORE}/package.json`;
const BILLING_MODULE = `${BILLING_CORE}/src/lib/billing-core.module.ts`;
const HANDLERS = `${BILLING_CORE}/src/lib/application/event-handlers`;
const HANDLER = `${HANDLERS}/order-placed.event-handler.ts`;
const HANDLER_SPEC = `${HANDLERS}/order-placed.event-handler.spec.ts`;
const BIND =
  'options.bind(OrderPlacedEventHandler).toSelf().inSingletonScope()';
const START = 'stops.push(container.get(OrderPlacedEventHandler).start())';

const COMPOSITION_ROOT = 'apps/shop/src/composition-root.ts';

const PLACED_FACT =
  'export type OrderPlaced = DomainEvent<\n' +
  "  'orders.OrderPlaced',\n" +
  '  { id: string; occurredAt: string }\n' +
  '>;';

describe('event generator', () => {
  let tree: Tree;
  let log: jest.SpyInstance;
  let warn: jest.SpyInstance;

  const read = (path: string): string => tree.read(path, 'utf-8') ?? '';

  const sharedKernel = () =>
    sharedKernelGenerator(tree, {
      directory: 'libs/shared',
      prefix: '@proj',
      linter: 'none',
      unitTestRunner: 'none',
      bundler: 'tsc',
    });

  const domain = (
    name: string,
    layers: DomainGeneratorSchema['layers'] = ['contracts', 'core'],
    directory = `libs/${name}`,
  ) =>
    domainGenerator(tree, {
      name,
      directory,
      layers,
      preset: 'none',
      linter: 'none',
      unitTestRunner: 'jest',
      bundler: 'tsc',
      prefix: '@proj',
    } satisfies DomainGeneratorSchema);

  const run = (options: Partial<EventGeneratorSchema> = {}) =>
    eventGenerator(tree, {
      domain: 'orders',
      name: 'order-placed',
      subscriber: 'billing',
      ...options,
    });

  const lines = (spy: jest.SpyInstance): string =>
    spy.mock.calls.map(([line]) => String(line)).join('\n');

  const packageNameOf = (manifest: string): string =>
    String(readJson(tree, manifest).name);

  const sharedContracts = (): string => {
    const { contracts } = resolveSharedKernel(tree);
    if (contracts === undefined) {
      throw new Error('the spec needs a shared contracts library');
    }
    return contracts.importPath;
  };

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

  /** The expression statements of a module file, as text. */
  const statements = (path: string): string[] => {
    const source = ts.createSourceFile(
      path,
      read(path),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS,
    );
    const found: string[] = [];
    const visit = (node: Node): void => {
      if (ts.isExpressionStatement(node)) {
        found.push(node.expression.getText(source));
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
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

  describe('eventNames', () => {
    it('names the fact, its context-qualified tag and the union', () => {
      expect(eventNames('orders', 'order-placed')).toEqual({
        fileName: 'order-placed',
        factName: 'OrderPlaced',
        eventType: 'orders.OrderPlaced',
        unionName: 'OrdersEvent',
      });
      expect(eventNames('order-billing', 'InvoiceSent')).toEqual({
        fileName: 'invoice-sent',
        factName: 'InvoiceSent',
        eventType: 'order-billing.InvoiceSent',
        unionName: 'OrderBillingEvent',
      });
    });
  });

  describe('handlerNames', () => {
    it('derives <Fact>EventHandler, and <Action>On<Fact>EventHandler from handler (TD-0009)', () => {
      expect(handlerNames('order-placed', undefined)).toEqual({
        fileName: 'order-placed',
        className: 'OrderPlacedEventHandler',
      });
      expect(handlerNames('order-placed', '')).toEqual({
        fileName: 'order-placed',
        className: 'OrderPlacedEventHandler',
      });
      expect(handlerNames('order-placed', 'issue-invoice')).toEqual({
        fileName: 'issue-invoice-on-order-placed',
        className: 'IssueInvoiceOnOrderPlacedEventHandler',
      });
    });
  });

  describe('with a publisher, a subscriber and the shared kernel', () => {
    beforeEach(async () => {
      await sharedKernel();
      await domain('orders');
      await domain('billing');
      log.mockClear();
      warn.mockClear();
    });

    it('writes the fact under contracts/src/lib/events through DomainEvent (TD-0022, TD-0023)', async () => {
      await run();

      expect(hasFileRole(PLACED)).toBe(true);
      const text = read(PLACED);
      expect(text).toContain(
        "import type { DomainEvent } from '@tactical-ddd/core';",
      );
      expect(text).toContain(PLACED_FACT);
      expect(text).toContain('export type OrdersEvent = OrderPlaced;');
      expect(text).not.toContain('Record<never, never>');
      expect(text).not.toMatch(/Readonly<\s*\{\s*type/);
      // Contracts get no spec (TD-0001).
      expect(tree.children(EVENTS)).toEqual(['order-placed.event.ts']);
    });

    it('holds only type declarations (TD-0001)', async () => {
      await run();

      const source = ts.createSourceFile(
        PLACED,
        read(PLACED),
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TS,
      );
      expect(source.statements.length).toBe(3);
      for (const statement of source.statements) {
        if (ts.isImportDeclaration(statement)) {
          expect(statement.importClause?.isTypeOnly).toBe(true);
          continue;
        }
        if (!ts.isTypeAliasDeclaration(statement)) {
          throw new Error(`not a type alias: ${statement.getText(source)}`);
        }
        expect(
          statement.modifiers?.some(
            (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
          ),
        ).toBe(true);
      }
      expect(read(PLACED)).not.toMatch(/\b(?:class|function|const|enum)\b/);
    });

    it('writes the handler and its spec in the subscriber core (TD-0022)', async () => {
      await run();

      expect(filesWithoutRole(tree)).toEqual([]);
      const handler = read(HANDLER);
      const publisher = packageNameOf(MANIFEST);
      expect(handler).toContain('@injectable()');
      expect(handler).toContain('export class OrderPlacedEventHandler {');
      expect(handler).toContain(
        '@inject(EventBus.$) private readonly bus: EventBus<OrdersEvent>',
      );
      expect(handler).toContain('start(): Unsubscribe {');
      expect(handler).toContain("return this.bus.on('orders.OrderPlaced',");
      expect(handler).toContain(
        `import { EventBus } from '${sharedContracts()}';`,
      );
      expect(handler).toContain(
        `import type { OrderPlaced, OrdersEvent } from '${publisher}';`,
      );
      expect(handler).toContain(
        "import type { Unsubscribe } from '@tactical-ddd/core';",
      );

      const spec = read(HANDLER_SPEC);
      expect(spec).toContain('new DomainEventBus<OrdersEvent>(');
      expect(spec).toContain(
        "import { OrderPlacedEventHandler } from './order-placed.event-handler';",
      );
      // jest's API is global.
      expect(spec).not.toContain("from 'jest'");
      // The handler is not exported from the core barrel (TD-0017).
      expect(read(`${BILLING_CORE}/src/index.ts`)).not.toContain(
        'event-handler',
      );
    });

    it('binds the handler in the core module and starts it in the start hook', async () => {
      await run();

      const found = statements(BILLING_MODULE);
      expect(found.filter((line) => line === BIND)).toHaveLength(1);
      expect(found.filter((line) => line === START)).toHaveLength(1);
      expect(read(BILLING_MODULE)).toContain(
        "import { OrderPlacedEventHandler } from './application/event-handlers/order-placed.event-handler';",
      );
    });

    it('names the handler after --handler', async () => {
      await run({ handler: 'issue-invoice' });

      expect(
        read(`${HANDLERS}/issue-invoice-on-order-placed.event-handler.ts`),
      ).toContain('export class IssueInvoiceOnOrderPlacedEventHandler {');
      expect(statements(BILLING_MODULE)).toContain(
        'stops.push(container.get(IssueInvoiceOnOrderPlacedEventHandler).start())',
      );
    });

    it('is byte-identical on a second run and keeps an edited fact', async () => {
      await run();
      const edited = read(PLACED).replace(
        '{ id: string; occurredAt: string }',
        '{ orderId: string }',
      );
      tree.write(PLACED, edited);
      const before = snapshot();

      await run();

      expect(snapshot()).toEqual(before);
      expect(read(PLACED)).toBe(edited);
      expect(lines(log)).toContain(`${PLACED} exists; kept as it is.`);
      expect(occurrences(read(BARREL), PLACED_EXPORT)).toBe(1);
    });

    it('appends a second fact to the union through the AST (TD-0007)', async () => {
      await run();
      log.mockClear();

      await run({ name: 'order-shipped' });

      const shipped = read(SHIPPED);
      expect(shipped).toContain(
        "export type OrderShipped = DomainEvent<\n  'orders.OrderShipped',",
      );
      expect(shipped).not.toContain('OrdersEvent');
      const placed = read(PLACED);
      expect(placed).toContain(
        "import type { OrderShipped } from './order-shipped.event';",
      );
      expect(placed).toContain(
        'export type OrdersEvent = OrderPlaced | OrderShipped;',
      );
      expect(lines(log)).not.toContain('AppEvent');
      expect(statements(BILLING_MODULE)).toEqual(
        expect.arrayContaining([
          START,
          'stops.push(container.get(OrderShippedEventHandler).start())',
        ]),
      );
    });

    it('uses .js specifiers in an ESM contracts library', async () => {
      writeJson(tree, MANIFEST, {
        ...readJson(tree, MANIFEST),
        type: 'module',
      });

      await run();
      await run({ name: 'order-shipped' });

      expect(read(BARREL)).toContain(
        "export * from './lib/events/order-placed.event.js';",
      );
      expect(read(BARREL)).not.toContain(PLACED_EXPORT);
      expect(read(PLACED)).toContain(
        "import type { OrderShipped } from './order-shipped.event.js';",
      );
    });

    it('uses .js specifiers in an ESM subscriber core', async () => {
      writeJson(tree, BILLING_MANIFEST, {
        ...readJson(tree, BILLING_MANIFEST),
        type: 'module',
      });

      await run();

      expect(read(BILLING_MODULE)).toContain(
        "import { OrderPlacedEventHandler } from './application/event-handlers/order-placed.event-handler.js';",
      );
      expect(read(HANDLER_SPEC)).toContain(
        "from './order-placed.event-handler.js';",
      );
    });

    it('logs the AppEvent line on the first fact only, and never opens a composition root', async () => {
      const root =
        "import { Container } from 'inversify';\n\n" +
        'export type AppEvent = never;\n' +
        'export const container = new Container();\n';
      tree.write(COMPOSITION_ROOT, root);

      await run();

      expect(lines(log)).toContain(
        `import type { OrdersEvent } from '${packageNameOf(MANIFEST)}';`,
      );
      expect(lines(log)).toContain('export type AppEvent = … | OrdersEvent;');
      expect(read(COMPOSITION_ROOT)).toBe(root);

      log.mockClear();
      await run({ name: 'order-shipped' });

      expect(lines(log)).not.toContain('AppEvent');
      expect(read(COMPOSITION_ROOT)).toBe(root);
    });

    it('writes the files and logs the start line when the hook is not recognised', async () => {
      const module = read(BILLING_MODULE).replace(
        '  const stops: Array<() => void> = [];\n',
        '',
      );
      tree.write(BILLING_MODULE, module);

      await run();

      expect(tree.exists(HANDLER)).toBe(true);
      expect(statements(BILLING_MODULE)).toContain(BIND);
      expect(statements(BILLING_MODULE)).not.toContain(START);
      expect(lines(warn)).toContain(
        'stops.push(container.get(OrderPlacedEventHandler).start());',
      );
    });

    it('leaves the union as it is on a second run of the second fact', async () => {
      await run();
      await run({ name: 'order-shipped' });
      const placed = read(PLACED);
      warn.mockClear();

      await run({ name: 'order-shipped' });

      expect(read(PLACED)).toBe(placed);
      expect(lines(warn)).not.toContain('OrdersEvent');
    });

    it('writes no handler spec and says so when the subscriber core has no test runner', async () => {
      for (const child of tree.children(BILLING_CORE)) {
        if (child.startsWith('jest.config.')) {
          tree.delete(`${BILLING_CORE}/${child}`);
        }
      }

      await run();

      expect(tree.exists(HANDLER)).toBe(true);
      expect(tree.exists(HANDLER_SPEC)).toBe(false);
      expect(lines(log)).toContain(
        `has no jest or vitest configuration: ${HANDLER_SPEC} was not written.`,
      );
    });

    it('imports the test API from vitest in a subscriber core without vitest globals', async () => {
      for (const child of tree.children(BILLING_CORE)) {
        if (child.startsWith('jest.config.')) {
          tree.delete(`${BILLING_CORE}/${child}`);
        }
      }
      tree.write(
        `${BILLING_CORE}/vitest.config.mts`,
        "import { defineConfig } from 'vitest/config';\n\n" +
          "export default defineConfig({ test: { environment: 'node' } });\n",
      );

      await run();

      expect(read(HANDLER_SPEC)).toContain(
        "import { describe, expect, it } from 'vitest';",
      );
    });

    it('writes the handler and logs the bind and start lines when the subscriber core has no module', async () => {
      tree.delete(BILLING_MODULE);

      await run();

      expect(tree.exists(HANDLER)).toBe(true);
      expect(tree.exists(BILLING_MODULE)).toBe(false);
      expect(lines(warn)).toContain(
        `No *.module.ts was found in ${BILLING_CORE}/src/lib`,
      );
      expect(lines(warn)).toContain(
        'options.bind(OrderPlacedEventHandler).toSelf().inSingletonScope();',
      );
      expect(lines(warn)).toContain(
        'stops.push(container.get(OrderPlacedEventHandler).start());',
      );
    });

    it('writes the handler and logs the bind line when the module is not recognised', async () => {
      const module =
        "import { createModule } from './create-module';\n\n" +
        'export const billingCoreModule = createModule();\n';
      tree.write(BILLING_MODULE, module);

      await run();

      expect(tree.exists(HANDLER)).toBe(true);
      expect(read(BILLING_MODULE)).toBe(module);
      expect(lines(warn)).toContain(
        `${BILLING_MODULE} is not in a shape the generator can edit; bind the handler in billingCoreModule by hand:`,
      );
      expect(lines(warn)).toContain(
        'options.bind(OrderPlacedEventHandler).toSelf().inSingletonScope();',
      );
    });

    it('declares core in the publisher contracts at coreVersion(tree), keeping a declared range', async () => {
      const { dependencies = {}, ...manifest } = readJson<{
        dependencies?: Record<string, string>;
      }>(tree, MANIFEST);
      writeJson(tree, MANIFEST, {
        ...manifest,
        dependencies: Object.fromEntries(
          Object.entries(dependencies).filter(
            ([name]) => name !== CORE_PACKAGE,
          ),
        ),
      });
      const range = coreVersion(tree);

      await run();

      expect(readJson(tree, MANIFEST).dependencies[CORE_PACKAGE]).toBe(range);

      writeJson(tree, MANIFEST, {
        ...readJson(tree, MANIFEST),
        dependencies: { [CORE_PACKAGE]: '~0.1.0' },
      });
      await run({ name: 'order-shipped' });

      expect(readJson(tree, MANIFEST).dependencies[CORE_PACKAGE]).toBe(
        '~0.1.0',
      );
    });

    it('keeps a core range declared in peerDependencies', async () => {
      const { dependencies = {}, ...manifest } = readJson<{
        dependencies?: Record<string, string>;
      }>(tree, MANIFEST);
      writeJson(tree, MANIFEST, {
        ...manifest,
        dependencies: Object.fromEntries(
          Object.entries(dependencies).filter(
            ([name]) => name !== CORE_PACKAGE,
          ),
        ),
        peerDependencies: { [CORE_PACKAGE]: '^0.1.0' },
      });

      await run();

      const after = readJson<{
        dependencies?: Record<string, string>;
        peerDependencies?: Record<string, string>;
      }>(tree, MANIFEST);
      expect(after.dependencies?.[CORE_PACKAGE]).toBeUndefined();
      expect(after.peerDependencies?.[CORE_PACKAGE]).toBe('^0.1.0');
    });

    it('declares the publisher contracts and the shared contracts in the subscriber core', async () => {
      await run();

      const dependencies = readJson(tree, BILLING_MANIFEST).dependencies;
      expect(dependencies[packageNameOf(MANIFEST)]).toBe(
        workspacePackageRange(tree),
      );
      expect(dependencies[sharedContracts()]).toBe(workspacePackageRange(tree));
      expect(dependencies[CORE_PACKAGE]).toBeDefined();
    });

    it.each([
      ['order-changed', 'TD-0009'],
      ['order-updated', 'TD-0009'],
      ['cart-invalidated', 'TD-0009'],
      ['refund-request', 'TD-0022'],
      ['ship-order-command', 'TD-0022'],
      ['orders-query', 'TD-0022'],
    ])('rejects %s, citing %s, before any write', async (name, record) => {
      const before = snapshot();

      await expect(run({ name })).rejects.toThrow(record);
      expect(snapshot()).toEqual(before);
      expect(tree.exists(EVENTS)).toBe(false);
    });

    it('rejects an invalid name or handler before any write', async () => {
      const before = snapshot();

      await expect(run({ name: '../x' })).rejects.toThrow(
        /not a valid element name/,
      );
      await expect(run({ handler: '../x' })).rejects.toThrow(
        /not a valid element name/,
      );
      expect(snapshot()).toEqual(before);
    });

    it('rejects an unknown subscriber before any write', async () => {
      const before = snapshot();

      await expect(run({ subscriber: 'shipping' })).rejects.toThrow(
        'No library is tagged "domain:shipping"',
      );
      expect(snapshot()).toEqual(before);
    });

    it('rejects a subscriber without core before any write', async () => {
      addProjectConfiguration(tree, 'shipping-contracts', {
        root: 'libs/shipping/contracts',
        sourceRoot: 'libs/shipping/contracts/src',
        projectType: 'library',
        tags: ['domain:shipping', 'type:contracts'],
      });
      const before = snapshot();

      await expect(run({ subscriber: 'shipping' })).rejects.toThrow(
        'nx g @tactical-ddd/nx:domain shipping',
      );
      expect(snapshot()).toEqual(before);
    });
  });

  describe('schema', () => {
    it('requires the subscriber and offers handler with a prompt', () => {
      const schema = readJsonFile<{
        required: string[];
        properties: Record<string, { 'x-prompt'?: string; pattern?: string }>;
      }>(join(__dirname, 'schema.json'));

      expect(schema.required).toEqual(['domain', 'name', 'subscriber']);
      for (const option of ['domain', 'name', 'subscriber', 'handler']) {
        expect(schema.properties[option]['x-prompt']).toBeDefined();
      }
      // An empty answer keeps the default (ADR-0023).
      expect(
        new RegExp(schema.properties['handler'].pattern ?? '').test(''),
      ).toBe(true);
    });
  });

  describe('without the shared kernel', () => {
    it('names the shared-kernel command before any write (ADR-0019)', async () => {
      await domain('orders');
      await domain('billing');
      const before = snapshot();

      await expect(run()).rejects.toThrow(SHARED_KERNEL_COMMAND);
      expect(snapshot()).toEqual(before);
      expect(tree.exists(EVENTS)).toBe(false);
    });
  });

  describe('with libraries outside libs/<name>', () => {
    it('writes the fact, the handler, the wiring and the manifests into the tag-resolved libraries (ADR-0015)', async () => {
      await sharedKernel();
      await domain('orders', ['contracts', 'core'], 'packages/kernel/orders');
      await domain('billing', ['contracts', 'core'], 'domains/billing');
      const contracts = 'packages/kernel/orders/contracts';
      const core = 'domains/billing/core';
      const contractsManifest = `${contracts}/package.json`;
      writeJson(tree, contractsManifest, {
        ...readJson(tree, contractsManifest),
        dependencies: {},
      });

      await run();

      expect(
        tree.exists(`${contracts}/src/lib/events/order-placed.event.ts`),
      ).toBe(true);
      expect(read(`${contracts}/src/index.ts`)).toContain(PLACED_EXPORT);
      expect(readJson(tree, contractsManifest).dependencies[CORE_PACKAGE]).toBe(
        coreVersion(tree),
      );
      expect(
        tree.exists(
          `${core}/src/lib/application/event-handlers/order-placed.event-handler.ts`,
        ),
      ).toBe(true);
      const modules = tree
        .children(`${core}/src/lib`)
        .filter((child) => child.endsWith('.module.ts'));
      expect(modules).toHaveLength(1);
      const found = statements(`${core}/src/lib/${modules[0]}`);
      expect(found).toContain(BIND);
      expect(found).toContain(START);
      expect(
        readJson(tree, `${core}/package.json`).dependencies[
          packageNameOf(contractsManifest)
        ],
      ).toBe(workspacePackageRange(tree));
      expect(tree.exists('libs/orders')).toBe(false);
      expect(tree.exists('libs/billing')).toBe(false);
    });
  });

  describe('rejections', () => {
    it('names the domain command when the publisher has no contracts library', async () => {
      await sharedKernel();
      await domain('billing');
      // `domain --layers=core` brings contracts along (the facade lives there),
      // so the core-only context is declared by its tags.
      addProjectConfiguration(tree, 'orders-core', {
        root: 'libs/orders/core',
        sourceRoot: 'libs/orders/core/src',
        projectType: 'library',
        tags: ['domain:orders', 'type:core'],
      });
      const before = snapshot();

      await expect(run()).rejects.toThrow(
        'nx g @tactical-ddd/nx:domain orders --directory=libs/orders --layers=contracts',
      );
      expect(tree.exists(EVENTS)).toBe(false);
      expect(snapshot()).toEqual(before);
    });

    it("propagates resolveContext's error for an unknown publisher", async () => {
      await expect(run({ domain: 'sales' })).rejects.toThrow(
        'No library is tagged "domain:sales"',
      );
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

    const MODULE_SPEC = `${BILLING_CORE}/src/lib/billing-core.module.spec.ts`;
    const line = (className: string): string =>
      `expect(container.get(${className})).toBeInstanceOf(${className});`;
    const DOUBLE =
      'container.bind(EventBus.$).toConstantValue(new DomainEventBus({ ' +
      'onError: (error, event) => { console.error({ eventType: event.type, error }); } }));';

    beforeEach(async () => {
      await sharedKernel();
      await domain('orders');
      await domain('billing');
      log.mockClear();
      warn.mockClear();
    });

    it('resolves each handler once and binds one real bus before the load (TD-0022)', async () => {
      await run();
      await run({ name: 'order-shipped' });

      const spec = read(MODULE_SPEC);
      expect(count(spec, line('OrderPlacedEventHandler'))).toBe(1);
      expect(count(spec, line('OrderShippedEventHandler'))).toBe(1);
      expect(count(spec, DOUBLE)).toBe(1);
      expect(squash(spec).indexOf(squash(DOUBLE))).toBeLessThan(
        squash(spec).indexOf('container.load('),
      );
      expect(spec).toContain(
        `import { EventBus } from '${sharedContracts()}';`,
      );
      expect(spec).toContain(
        "import { DomainEventBus } from '@tactical-ddd/core';",
      );

      await run();
      await run({ name: 'order-shipped' });
      expect(read(MODULE_SPEC)).toBe(spec);
    });

    it('logs the lines for a spec it does not recognise and leaves it byte-identical', async () => {
      tree.write(MODULE_SPEC, HAND_WRITTEN);

      await run();

      expect(tree.exists(HANDLER)).toBe(true);
      expect(read(MODULE_SPEC)).toBe(HAND_WRITTEN);
      expect(warned()).toContain(MODULE_SPEC);
      expect(count(warned(), line('OrderPlacedEventHandler'))).toBe(1);
      expect(count(warned(), DOUBLE)).toBe(1);
    });

    it('leaves the spec byte-identical when the module is unrecognised', async () => {
      const scaffolded = read(MODULE_SPEC);
      tree.write(
        BILLING_MODULE,
        'export const billingCoreModule = undefined;\n',
      );

      await run();

      expect(tree.exists(HANDLER)).toBe(true);
      expect(read(MODULE_SPEC)).toBe(scaffolded);
      // The warning names the module only: no spec line for a binding the
      // module does not hold.
      expect(warned()).toContain(BILLING_MODULE);
      expect(warned()).not.toContain(MODULE_SPEC);
      expect(count(warned(), line('OrderPlacedEventHandler'))).toBe(0);
      expect(count(warned(), DOUBLE)).toBe(0);
    });
  });
});
