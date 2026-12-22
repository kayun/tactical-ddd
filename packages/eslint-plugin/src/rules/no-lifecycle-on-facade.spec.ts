import { renderGroup } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { noLifecycleOnFacade } from './no-lifecycle-on-facade.js';

const CONTRACTS =
  'libs/orders/contracts/src/lib/interfaces/orders-facade.interface.ts';
const SHARED = 'libs/shared/contracts/src/lib/interfaces/x-facade.interface.ts';
const PLATFORM = 'libs/orders/contracts-web/src/lib/orders-facade.interface.ts';

const START_COMMAND =
  'export type OrdersFacade = Facade<{\n  queries: { list(): Query<Order[]> };\n  commands: { start(): Command };\n}>;';

/** The built message of the rule, with its placeholders filled in. */
function message(data: Readonly<Record<string, string>>): string {
  return noLifecycleOnFacade.meta.messages.lifecycleOnFacade.replace(
    /\{\{\s*(\w+)\s*\}\}/g,
    (_, key: string) => data[key] ?? '',
  );
}

function error(
  name: string,
  owner = 'OrdersFacade',
): {
  messageId: 'lifecycleOnFacade';
  data: Record<string, string>;
} {
  return { messageId: 'lifecycleOnFacade', data: { name, owner } };
}

describe('no-lifecycle-on-facade', () => {
  it('points its docs at TD-0017', () => {
    expect(noLifecycleOnFacade.meta.docs?.url).toBe(recordUrl('TD-0017'));
  });

  it('cites TD-0017 and no other record, with a reason', () => {
    const built = noLifecycleOnFacade.meta.messages.lifecycleOnFacade;
    expect(built.match(/TD-\d{4}/g)).toEqual(['TD-0017']);
    expect(built.startsWith('TD-0017: ')).toBe(true);
    const [reason] = built.slice('TD-0017: '.length).split(' — ');
    expect(reason?.trim()).not.toBe('');
  });

  it('declares one message for its one bullet', () => {
    expect(Object.keys(noLifecycleOnFacade.meta.messages)).toEqual([
      'lifecycleOnFacade',
    ]);
  });

  it('names the record, the owner and the member in the reported text', () => {
    const text = message({ name: 'start', owner: 'OrdersFacade' });
    expect(text).toMatch(/^TD-0017: OrdersFacade declares start, /);
    expect(text).toContain('composition-root.ts');
  });
});

ruleTester.run('no-lifecycle-on-facade', noLifecycleOnFacade, {
  valid: [
    ...renderGroup('domain-contracts'),
    ...renderGroup('domain-contracts', { context: 'billing' }),
    ...renderGroup('domain-contracts', { esm: true }),
    ...renderGroup('shared-contracts'),
    ...renderGroup('port'),
    ...renderGroup('config-port'),
    ...renderGroup('resolver-port'),
    ...renderGroup('shared-infrastructure'),
    // Specs, testing files, other layers.
    {
      filename: 'libs/orders/contracts/src/lib/x.spec.ts',
      code: START_COMMAND,
    },
    {
      filename: 'libs/orders/contracts/src/lib/orders.testing.ts',
      code: START_COMMAND,
    },
    {
      filename: 'libs/orders/core/src/lib/application/orders.facade.ts',
      code: START_COMMAND,
    },
    { filename: 'libs/orders/features/src/lib/x.ts', code: START_COMMAND },
    {
      filename: 'libs/orders/contracts/eslint.config.mjs',
      code: START_COMMAND,
    },
    // Names that only sound like a lifecycle step.
    {
      filename: CONTRACTS,
      code: 'export type OrdersFacade = Facade<{\n  watches: { readonly start$: Watch<boolean>; readonly startedAt$: Watch<Date> };\n  commands: { restartDevice(): Command; startCheckout(): Command };\n}>;',
    },
    // A lifecycle name on a type that is not a facade.
    {
      filename: CONTRACTS,
      code: 'export type OrdersClock = { start(): void; stop(): void };',
    },
    {
      filename: CONTRACTS,
      code: 'export interface Facade { dispose(): void }',
    },
    // A role imported from another file is not followed.
    {
      filename: CONTRACTS,
      code: "import type { OrdersAdmin } from './orders-admin';\nexport type OrdersFacade = OrdersCatalog & OrdersAdmin;\ntype OrdersCatalog = Facade<{ queries: { list(): Query<Order[]> } }>;",
    },
    // A named spec is not followed.
    {
      filename: CONTRACTS,
      code: 'type OrdersSpec = { commands: { start(): Command } };\nexport type OrdersFacade = Facade<OrdersSpec>;',
    },
    // `dispose` nested in a parameter or a DTO type.
    {
      filename: CONTRACTS,
      code: 'export type OrdersFacade = Facade<{\n  commands: { configure(options: { dispose: boolean }): Command };\n  queries: { device(): Query<{ readonly stop: string }> };\n}>;',
    },
    // A computed key.
    {
      filename: CONTRACTS,
      code: "export type OrdersFacade = { [Symbol.for('start')](): void };",
    },
  ],
  invalid: [
    {
      filename: CONTRACTS,
      code: START_COMMAND,
      errors: [
        {
          messageId: 'lifecycleOnFacade',
          data: { name: 'start', owner: 'OrdersFacade' },
        },
      ],
    },
    {
      filename: CONTRACTS,
      code: 'export type OrdersFacade = { readonly dispose: () => void };',
      errors: [error('dispose')],
    },
    {
      filename: CONTRACTS,
      code: 'export type OrdersCatalog = Facade<{ queries: { list(): Query<Order[]> } }>;\nexport type OrdersAdmin = Facade<{ commands: { initialize(): Command } }>;\nexport type OrdersFacade = OrdersCatalog & OrdersAdmin;',
      errors: [error('initialize', 'the role OrdersAdmin of OrdersFacade')],
    },
    {
      filename: CONTRACTS,
      code: 'export interface OrdersFacade {\n  shutdown(): void;\n}',
      errors: [error('shutdown')],
    },
    {
      filename: CONTRACTS,
      code: "export type OrdersFacade = { 'stop'(): void };",
      errors: [error('stop')],
    },
    // A type literal in the facade's intersection.
    {
      filename: CONTRACTS,
      code: 'type OrdersCatalog = Facade<{ queries: { list(): Query<Order[]> } }>;\nexport type OrdersFacade = OrdersCatalog & { dispose(): void };',
      errors: [error('dispose')],
    },
    // A role shared by two facades is reported once.
    {
      filename: CONTRACTS,
      code: 'type Admin = { stop(): void };\nexport type OrdersFacade = Admin & Catalog;\nexport type BillingFacade = Admin & Catalog;\ntype Catalog = { list(): void };',
      errors: [error('stop', 'the role Admin of OrdersFacade')],
    },
    {
      filename: SHARED,
      code: 'export type XFacade = Facade<{ commands: { start(): Command } }>;',
      errors: [error('start', 'XFacade')],
    },
    {
      filename: PLATFORM,
      code: START_COMMAND,
      errors: [error('start')],
    },
  ],
});
