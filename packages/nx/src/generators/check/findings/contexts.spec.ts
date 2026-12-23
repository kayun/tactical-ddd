import type { Tree } from '@nx/devkit';

import { domainGenerator } from '../../domain/domain';
import { changesDuring, scaffoldedTree } from '../check.testing';
import { buildCheckContext } from '../context';
import type { Finding } from '../finding';
import { contexts } from './contexts';

// See init.spec.ts: prettier's ESM shim does not load under jest's VM, and the
// delegated `@nx/js` generators load it eagerly.
jest.mock('prettier', () => ({
  __esModule: true,
  resolveConfig: async () => ({}),
  getFileInfo: async () => ({ ignored: false, inferredParser: 'typescript' }),
  format: async (content: string) => content,
}));

jest.setTimeout(60_000);

const CONTRACTS_ROOT = 'libs/orders/contracts';
const CORE_ROOT = 'libs/orders/core';
const PORTS_ROOT = 'libs/orders/ports';
const ORDER_PLACED =
  "import type { DomainEvent } from '@tactical-ddd/core';\n\nexport type OrderPlaced = DomainEvent<\n  'orders/order-placed',\n  { id: string; occurredAt: string }\n>;\n";
const SHARED_CONTRACTS_ROOT = 'libs/shared/contracts';
const SHARED_INFRASTRUCTURE_INDEX = 'libs/shared/infrastructure/src/index.ts';

describe('contexts findings', () => {
  let tree: Tree;
  let findings: Finding[];

  const run = (): Finding[] => contexts(tree, buildCheckContext(tree));

  const ids = (): string[] =>
    [...new Set(findings.map((finding) => finding.id))].sort();

  const read = (path: string): string => tree.read(path, 'utf-8') ?? '';

  const append = (path: string, line: string): void =>
    tree.write(path, `${read(path)}${line}\n`);

  beforeEach(async () => {
    tree = await scaffoldedTree();
  });

  afterEach(async () => {
    expect(
      await changesDuring(tree, async () => {
        findings = run();
      }),
    ).toEqual([]);
  });

  it('reports nothing on the scaffolded baseline', () => {
    findings = run();

    expect(findings).toEqual([]);
  });

  it('reports one-facade-token-per-context for a second facade token in contracts', () => {
    const file = `${CONTRACTS_ROOT}/src/lib/interfaces/audit-facade.interface.ts`;
    tree.write(
      file,
      [
        "import type { ServiceToken } from '@tactical-ddd/core';",
        '',
        'export type AuditFacade = { audit(): void };',
        '',
        'export const AuditFacade = {',
        "  $: Symbol.for('orders/AuditFacade') as ServiceToken<AuditFacade>,",
        '};',
        '',
      ].join('\n'),
    );

    findings = run();

    expect(ids()).toEqual(['one-facade-token-per-context']);
    expect(findings).toEqual([
      expect.objectContaining({
        record: 'TD-0002',
        project: '@proj/orders-contracts',
        file,
        message: expect.stringMatching(/^TD-0002: context orders .+ — /),
      }),
    ]);
  });

  it('reports one-facade-class-per-context for a second Core*Facade class', () => {
    const file = `${CORE_ROOT}/src/lib/application/legacy-orders.facade.ts`;
    tree.write(
      file,
      "import { OrdersFacade } from '@proj/orders-contracts';\n\nexport abstract class CoreOrdersFacade implements OrdersFacade {}\n",
    );

    findings = run();

    expect(ids()).toEqual(['one-facade-class-per-context']);
    expect(findings).toEqual([
      expect.objectContaining({
        record: 'TD-0002',
        project: '@proj/orders-core',
        file,
        message: expect.stringMatching(/^TD-0002: context orders /),
      }),
    ]);
  });

  it('reports no-facade-cycle once when two cores inject each other’s facade', async () => {
    const silence = jest
      .spyOn(console, 'log')
      .mockImplementation(() => undefined);
    await domainGenerator(tree, {
      directory: 'libs/billing',
      name: 'billing',
      layers: ['contracts', 'core'],
      prefix: '@proj',
      linter: 'eslint',
      unitTestRunner: 'jest',
      bundler: 'tsc',
    });
    silence.mockRestore();
    const inject = (
      facadeFile: string,
      className: string,
      other: string,
    ): void => {
      tree.write(
        facadeFile,
        read(facadeFile)
          .replace(
            "import { injectable } from 'inversify';",
            `import { inject, injectable } from 'inversify';\nimport { ${other}Facade } from '@proj/${other.toLowerCase()}-contracts';`,
          )
          .replace(
            new RegExp(`(export class ${className} implements \\w+ \\{)`),
            `$1\n  constructor(@inject(${other}Facade.$) private readonly other: ${other}Facade) {}\n`,
          ),
      );
    };
    const ordersFacade = `${CORE_ROOT}/src/lib/application/orders.facade.ts`;
    const billingFacade =
      'libs/billing/core/src/lib/application/billing.facade.ts';
    inject(ordersFacade, 'CoreOrdersFacade', 'Billing');
    inject(billingFacade, 'CoreBillingFacade', 'Orders');
    expect(read(ordersFacade)).toContain('@inject(BillingFacade.$)');
    expect(read(billingFacade)).toContain('@inject(OrdersFacade.$)');

    findings = run();

    expect(ids()).toEqual(['no-facade-cycle']);
    expect(findings).toEqual([
      expect.objectContaining({
        record: 'TD-0003',
        project: '@proj/billing-core',
        file: billingFacade,
        message: expect.stringContaining(ordersFacade),
      }),
    ]);
  });

  it('reports facade-interface-in-contracts with the domain fix when contracts is deleted', () => {
    tree.delete(CONTRACTS_ROOT);

    findings = run();

    expect(ids()).toEqual(['facade-interface-in-contracts']);
    expect(findings).toEqual([
      expect.objectContaining({
        record: 'TD-0007',
        project: '@proj/orders-core',
        message: expect.stringMatching(/^TD-0007: context orders .+ — /),
        fix: 'nx g @tactical-ddd/nx:domain --layers=contracts --name=orders --directory=libs/orders',
      }),
    ]);
    expect(findings[0].fix).toContain('domain --layers=contracts');
  });

  it('reports facade-interface-in-contracts on the core facade when contracts stops exporting its interface', () => {
    tree.write(`${CONTRACTS_ROOT}/src/index.ts`, '');

    findings = run();

    expect(ids()).toEqual(['facade-interface-in-contracts']);
    expect(findings).toEqual([
      expect.objectContaining({
        record: 'TD-0007',
        project: '@proj/orders-contracts',
        file: `${CORE_ROOT}/src/lib/application/orders.facade.ts`,
        message: expect.stringMatching(
          /^TD-0007: CoreOrdersFacade implements no OrdersFacade exported by /,
        ),
      }),
    ]);
  });

  it('reports facade-interface-in-contracts on the token when the core has no Core<Token>', () => {
    const facade = `${CORE_ROOT}/src/lib/application/orders.facade.ts`;
    tree.write(
      facade,
      read(facade).replace(
        'export class CoreOrdersFacade',
        'export class OrdersFacadeImpl',
      ),
    );

    findings = run();

    expect(ids()).toEqual(['facade-interface-in-contracts']);
    expect(findings).toEqual([
      expect.objectContaining({
        record: 'TD-0007',
        project: '@proj/orders-core',
        file: `${CONTRACTS_ROOT}/src/lib/interfaces/orders-facade.interface.ts`,
        message: expect.stringMatching(
          /^TD-0007: @proj\/orders-contracts exports OrdersFacade but libs\/orders\/core has no CoreOrdersFacade/,
        ),
      }),
    ]);
  });

  it('names the context directory, not libs/<domain>, in the facade-interface-in-contracts fix', async () => {
    const silence = jest
      .spyOn(console, 'log')
      .mockImplementation(() => undefined);
    await domainGenerator(tree, {
      directory: 'libs/sales/billing',
      name: 'billing',
      layers: ['contracts', 'core'],
      prefix: '@proj',
      linter: 'eslint',
      unitTestRunner: 'jest',
      bundler: 'tsc',
    });
    silence.mockRestore();
    tree.delete('libs/sales/billing/contracts');

    findings = run();

    expect(ids()).toEqual(['facade-interface-in-contracts']);
    expect(findings).toEqual([
      expect.objectContaining({
        message: expect.stringContaining('writes libs/sales/billing/contracts'),
        fix: 'nx g @tactical-ddd/nx:domain --layers=contracts --name=billing --directory=libs/sales/billing',
      }),
    ]);
  });

  it('reports port-exported-from-contracts for a storage port in the contracts barrel', () => {
    tree.write(
      `${CONTRACTS_ROOT}/src/lib/orders-storage.port.ts`,
      'export type OrdersStoragePort = { save(value: string): void };\n',
    );
    append(
      `${CONTRACTS_ROOT}/src/index.ts`,
      "export * from './lib/orders-storage.port';",
    );

    findings = run();

    expect(ids()).toEqual(['port-exported-from-contracts']);
    expect(findings).toEqual([
      expect.objectContaining({
        record: 'TD-0024',
        project: '@proj/orders-contracts',
        file: `${CONTRACTS_ROOT}/src/index.ts`,
        message: expect.stringContaining('OrdersStoragePort'),
      }),
    ]);
  });

  it('reports port-exported-from-contracts under TD-0002 for a storage port in shared contracts', () => {
    tree.write(
      `${SHARED_CONTRACTS_ROOT}/src/lib/cache-storage.port.ts`,
      'export type CacheStoragePort = { save(value: string): void };\n',
    );
    append(
      `${SHARED_CONTRACTS_ROOT}/src/index.ts`,
      "export * from './lib/cache-storage.port';",
    );

    findings = run();

    expect(ids()).toEqual(['port-exported-from-contracts']);
    expect(findings).toEqual([
      expect.objectContaining({
        record: 'TD-0002',
        file: `${SHARED_CONTRACTS_ROOT}/src/index.ts`,
        message: expect.stringMatching(
          /^TD-0002: .+CacheStoragePort .+ in shared infrastructure$/,
        ),
      }),
    ]);
  });

  it('does not ask contracts to export a config port that port-exported-from-contracts would move out', () => {
    tree.write(
      `${CONTRACTS_ROOT}/src/lib/orders-config.port.ts`,
      'export type OrdersConfigPort = { baseUrl: string };\n',
    );

    findings = run();

    expect(findings).toEqual([]);
  });

  it('reports config-port-exported under TD-0005 for an unexported config port outside shared infrastructure', () => {
    const file = `${PORTS_ROOT}/src/lib/orders-config.port.ts`;
    tree.write(file, 'export type OrdersConfigPort = { baseUrl: string };\n');

    findings = run();

    expect(ids()).toEqual(['config-port-exported']);
    expect(findings).toEqual([
      expect.objectContaining({
        record: 'TD-0005',
        project: '@proj/orders-ports',
        file,
        message: expect.stringMatching(
          /^TD-0005: orders-config\.port\.ts is not exported by /,
        ),
      }),
    ]);
  });

  it('reports config-port-exported when the shared barrel drops the config port', () => {
    tree.write(
      SHARED_INFRASTRUCTURE_INDEX,
      read(SHARED_INFRASTRUCTURE_INDEX).replace(
        "export * from './lib/fetch-http-transport-config.port';\n",
        '',
      ),
    );
    expect(read(SHARED_INFRASTRUCTURE_INDEX)).not.toContain('config.port');

    findings = run();

    expect(ids()).toEqual(['config-port-exported']);
    expect(findings).toEqual([
      expect.objectContaining({
        record: 'TD-0025',
        project: '@proj/shared-infrastructure',
        file: 'libs/shared/infrastructure/src/lib/fetch-http-transport-config.port.ts',
      }),
    ]);
  });

  it('reports port-implemented-outside-core for a ports-library port implemented only in core', () => {
    const port = `${PORTS_ROOT}/src/lib/clock.port.ts`;
    tree.write(port, 'export type ClockPort = { now(): Date };\n');
    append(`${PORTS_ROOT}/src/index.ts`, "export * from './lib/clock.port';");
    tree.write(
      `${CORE_ROOT}/src/lib/infrastructure/system-clock.ts`,
      "import type { ClockPort } from '@proj/orders-ports';\n\nexport class SystemClock implements ClockPort {\n  now(): Date {\n    return new Date();\n  }\n}\n",
    );

    findings = run();

    expect(ids()).toEqual(['port-implemented-outside-core']);
    expect(findings).toEqual([
      expect.objectContaining({
        record: 'TD-0025',
        project: '@proj/orders-ports',
        file: port,
      }),
    ]);
  });

  it('reports event-has-handler for an event no other context subscribes to', () => {
    const file = `${CONTRACTS_ROOT}/src/lib/events/order-placed.event.ts`;
    tree.write(file, ORDER_PLACED);

    findings = run();

    expect(ids()).toEqual(['event-has-handler']);
    expect(findings).toEqual([
      expect.objectContaining({
        record: 'TD-0022',
        project: '@proj/orders-contracts',
        file,
        message: expect.stringContaining("appears in no .on(' call"),
        fix: 'nx g @tactical-ddd/nx:event --domain=orders --name=order-placed --subscriber=<context>',
      }),
    ]);
  });

  it('reports no event-has-handler when the only subscription is in the composition root', () => {
    tree.write(
      `${CONTRACTS_ROOT}/src/lib/events/order-placed.event.ts`,
      ORDER_PLACED,
    );
    const root = 'apps/shop/src/composition-root.ts';
    append(
      root,
      "export const subscribe = (bus: { on(type: string, handler: () => void): () => void }) => bus.on('orders/order-placed', () => undefined);",
    );

    findings = run();

    expect(findings).toEqual([]);
  });

  it('reports no event-has-handler when a handler of the same context subscribes', () => {
    tree.write(
      `${CONTRACTS_ROOT}/src/lib/events/order-placed.event.ts`,
      ORDER_PLACED,
    );
    tree.write(
      `${CORE_ROOT}/src/lib/application/order-placed-audit.ts`,
      "export function audit(bus: { on(type: string, handler: () => void): () => void }): () => void {\n  return bus.on('orders/order-placed', () => undefined);\n}\n",
    );

    findings = run();

    expect(findings).toEqual([]);
  });
});
