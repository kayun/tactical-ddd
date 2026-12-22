import { renderGroup } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { facadeIsATypeAlias } from './facade-is-a-type-alias.js';

const CONTRACTS =
  'libs/orders/contracts/src/lib/interfaces/orders-facade.interface.ts';
const SHARED = 'libs/shared/contracts/src/lib/interfaces/x-facade.interface.ts';
const PLATFORM = 'libs/orders/contracts-web/src/lib/orders-facade.interface.ts';

const INTERFACE =
  'export interface OrdersFacade {\n  list(): Query<Order[]>;\n}';

/** The built message of the rule, with its placeholders filled in. */
function message(data: Readonly<Record<string, string>>): string {
  return facadeIsATypeAlias.meta.messages.facadeIsAnInterface.replace(
    /\{\{\s*(\w+)\s*\}\}/g,
    (_, key: string) => data[key] ?? '',
  );
}

function error(name = 'OrdersFacade'): {
  messageId: 'facadeIsAnInterface';
  data: Record<string, string>;
} {
  return { messageId: 'facadeIsAnInterface', data: { name } };
}

describe('facade-is-a-type-alias', () => {
  it('points its docs at TD-0002', () => {
    expect(facadeIsATypeAlias.meta.docs?.url).toBe(recordUrl('TD-0002'));
  });

  it('cites TD-0002 and no other record, with a reason', () => {
    const built = facadeIsATypeAlias.meta.messages.facadeIsAnInterface;
    expect(built.match(/TD-\d{4}/g)).toEqual(['TD-0002']);
    expect(built.startsWith('TD-0002: ')).toBe(true);
    const [reason] = built.slice('TD-0002: '.length).split(' — ');
    expect(reason?.trim()).not.toBe('');
  });

  it('declares one message for its one clause', () => {
    expect(Object.keys(facadeIsATypeAlias.meta.messages)).toEqual([
      'facadeIsAnInterface',
    ]);
  });

  it('names the record and the facade in the reported text', () => {
    const text = message({ name: 'OrdersFacade' });
    expect(text).toMatch(/^TD-0002: OrdersFacade is an interface/);
    expect(text).toContain('type OrdersFacade = Facade<{…}>');
  });
});

ruleTester.run('facade-is-a-type-alias', facadeIsATypeAlias, {
  valid: [
    ...renderGroup('domain-contracts'),
    ...renderGroup('domain-contracts', { context: 'billing' }),
    ...renderGroup('domain-contracts', { esm: true }),
    ...renderGroup('shared-contracts'),
    ...renderGroup('port'),
    ...renderGroup('config-port'),
    ...renderGroup('resolver-port'),
    ...renderGroup('shared-infrastructure'),
    {
      filename: CONTRACTS,
      code: 'export type OrdersFacade = OrdersCatalog & OrdersCheckout;',
    },
    // A role written as an interface is not the bullet.
    {
      filename: CONTRACTS,
      code: 'export interface OrdersCatalog {\n  list(): Query<Order[]>;\n}',
    },
    { filename: CONTRACTS, code: 'export interface Facade {}' },
    // Specs, testing files, other layers.
    { filename: 'libs/orders/contracts/src/lib/x.spec.ts', code: INTERFACE },
    {
      filename: 'libs/orders/contracts/src/lib/orders.testing.ts',
      code: INTERFACE,
    },
    { filename: 'libs/orders/core/src/lib/application/x.ts', code: INTERFACE },
    { filename: 'libs/orders/features/src/lib/x.ts', code: INTERFACE },
  ],
  invalid: [
    {
      filename: CONTRACTS,
      code: INTERFACE,
      errors: [
        { messageId: 'facadeIsAnInterface', data: { name: 'OrdersFacade' } },
      ],
    },
    {
      filename: CONTRACTS,
      code: 'interface OrdersFacade extends OrdersCatalog, OrdersCheckout {}',
      errors: [error()],
    },
    {
      filename: CONTRACTS,
      code: 'declare interface CoreOrdersFacade {}',
      errors: [error('CoreOrdersFacade')],
    },
    {
      filename: SHARED,
      code: 'export interface XFacade {}',
      errors: [error('XFacade')],
    },
    { filename: PLATFORM, code: INTERFACE, errors: [error()] },
  ],
});
