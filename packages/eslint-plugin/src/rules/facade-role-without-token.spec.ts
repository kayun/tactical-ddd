import { renderGroup } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { facadeRoleWithoutToken } from './facade-role-without-token.js';

const CONTRACTS =
  'libs/orders/contracts/src/lib/interfaces/orders-facade.interface.ts';
const SHARED = 'libs/shared/contracts/src/lib/interfaces/x-facade.interface.ts';
const PLATFORM = 'libs/orders/contracts-web/src/lib/orders-facade.interface.ts';

/** The TD-0002 Decision sample: two roles, the facade and its one token. */
const ROLES = [
  "import type { Command, Facade, Query, ServiceToken } from '@tactical-ddd/core';",
  'export type OrdersCatalog = Facade<{ queries: { list(): Query<Order[]> } }>;',
  'export type OrdersCheckout = Facade<{ commands: { placeOrder(): Command } }>;',
  'export type OrdersFacade = OrdersCatalog & OrdersCheckout;',
  'export const OrdersFacade = {',
  "  $: Symbol.for('orders/OrdersFacade') as ServiceToken<OrdersFacade>,",
  '};',
].join('\n');

/** The TD-0002 roles with the facade's token written as `token`. */
function rolesWithFacadeToken(token: string): string {
  return [
    ...ROLES.split('\n').slice(0, 4),
    `export const OrdersFacade = { $: ${token} };`,
  ].join('\n');
}

const ROLE_TOKEN = `${ROLES}\nexport const OrdersCatalog = {\n  $: Symbol.for('orders/OrdersCatalog') as ServiceToken<OrdersCatalog>,\n};`;

/** The built message of the rule, with its placeholders filled in. */
function message(data: Readonly<Record<string, string>>): string {
  return facadeRoleWithoutToken.meta.messages.roleWithOwnToken.replace(
    /\{\{\s*(\w+)\s*\}\}/g,
    (_, key: string) => data[key] ?? '',
  );
}

function error(
  token: string,
  facade = 'OrdersFacade',
): {
  messageId: 'roleWithOwnToken';
  data: Record<string, string>;
} {
  return { messageId: 'roleWithOwnToken', data: { token, facade } };
}

describe('facade-role-without-token', () => {
  it('points its docs at TD-0002', () => {
    expect(facadeRoleWithoutToken.meta.docs?.url).toBe(recordUrl('TD-0002'));
  });

  it('cites TD-0002 and no other record, with a reason', () => {
    const built = facadeRoleWithoutToken.meta.messages.roleWithOwnToken;
    expect(built.match(/TD-\d{4}/g)).toEqual(['TD-0002']);
    expect(built.startsWith('TD-0002: ')).toBe(true);
    const [reason] = built.slice('TD-0002: '.length).split(' — ');
    expect(reason?.trim()).not.toBe('');
  });

  it('declares one message for its one clause', () => {
    expect(Object.keys(facadeRoleWithoutToken.meta.messages)).toEqual([
      'roleWithOwnToken',
    ]);
  });

  it('names the record, the token and the facade in the reported text', () => {
    const text = message({ token: 'OrdersCatalog.$', facade: 'OrdersFacade' });
    expect(text).toMatch(
      /^TD-0002: OrdersCatalog\.\$ gives a role of OrdersFacade a token/,
    );
    expect(text).toContain('inject OrdersFacade.$');
  });
});

ruleTester.run('facade-role-without-token', facadeRoleWithoutToken, {
  valid: [
    ...renderGroup('domain-contracts'),
    ...renderGroup('domain-contracts', { context: 'billing' }),
    ...renderGroup('domain-contracts', { esm: true }),
    ...renderGroup('shared-contracts'),
    ...renderGroup('port'),
    ...renderGroup('config-port'),
    ...renderGroup('resolver-port'),
    ...renderGroup('shared-infrastructure'),
    // The facade carries the one token; a use of it is legal.
    { filename: CONTRACTS, code: ROLES },
    {
      filename: CONTRACTS,
      code: `${ROLES}\nexport const ordersKey = OrdersFacade.$;`,
    },
    // The facade's own token stays legal under `satisfies`, `<T>` and `!`.
    {
      filename: CONTRACTS,
      code: rolesWithFacadeToken(
        "Symbol.for('orders/OrdersFacade') satisfies ServiceToken<OrdersFacade>",
      ),
    },
    {
      filename: CONTRACTS,
      code: rolesWithFacadeToken(
        "<ServiceToken<OrdersFacade>>Symbol.for('orders/OrdersFacade')",
      ),
    },
    {
      filename: CONTRACTS,
      code: rolesWithFacadeToken("Symbol.for('orders/OrdersFacade')!"),
    },
    // Two facades with a token each and no roles: the check's clause.
    {
      filename: CONTRACTS,
      code: [
        'export type OrdersFacade = Facade<{ queries: { list(): Query<Order[]> } }>;',
        "export const OrdersFacade = { $: Symbol.for('orders/OrdersFacade') as ServiceToken<OrdersFacade> };",
        'export type OrdersAdminFacade = Facade<{ commands: { purge(): Command } }>;',
        "export const OrdersAdminFacade = { $: Symbol.for('orders/OrdersAdminFacade') as ServiceToken<OrdersAdminFacade> };",
      ].join('\n'),
    },
    // Specs, testing files, ports and core.
    { filename: 'libs/orders/contracts/src/lib/x.spec.ts', code: ROLE_TOKEN },
    {
      filename: 'libs/orders/contracts/src/lib/orders.testing.ts',
      code: ROLE_TOKEN,
    },
    { filename: 'libs/orders/ports/src/lib/x.port.ts', code: ROLE_TOKEN },
    {
      filename: 'libs/orders/core/src/lib/application/x.ts',
      code: ROLE_TOKEN,
    },
    // A role imported from another file is not followed.
    {
      filename: CONTRACTS,
      code: "import { OrdersCatalog } from './orders-catalog';\nexport type OrdersFacade = OrdersCatalog & { x(): void };\nexport const key = OrdersCatalog.$;",
    },
  ],
  invalid: [
    {
      filename: CONTRACTS,
      code: ROLE_TOKEN,
      errors: [
        {
          messageId: 'roleWithOwnToken',
          data: { token: 'OrdersCatalog.$', facade: 'OrdersFacade' },
        },
      ],
    },
    {
      filename: CONTRACTS,
      code: `${ROLES}\nexport const catalogToken = Symbol.for('orders/OrdersCatalog');`,
      errors: [error("Symbol.for('orders/OrdersCatalog')")],
    },
    {
      filename: CONTRACTS,
      code: `${ROLES}\nexport const key = OrdersCheckout.$;`,
      errors: [error('OrdersCheckout.$')],
    },
    // A string-literal `'$'` key is a token like `$`; its `Symbol.for(` is
    // reported once, as the role's `$`.
    {
      filename: CONTRACTS,
      code: `${ROLES}\nexport const OrdersCatalog = { '$': Symbol.for('orders/OrdersCatalog') };`,
      errors: [error('OrdersCatalog.$')],
    },
    // A key that is not a string literal is named `Symbol.for(…)`.
    {
      filename: CONTRACTS,
      code: `${ROLES}\nconst key = 'orders/OrdersCatalog';\nexport const catalogToken = Symbol.for(key);`,
      errors: [error('Symbol.for(…)')],
    },
    // A role named like a facade is a role: its `$` is reported, not settled.
    {
      filename: CONTRACTS,
      code: [
        "import type { Command, Facade, Query, ServiceToken } from '@tactical-ddd/core';",
        'export type OrdersCatalog = Facade<{ queries: { list(): Query<Order[]> } }>;',
        'export type AdminFacade = Facade<{ commands: { purge(): Command } }>;',
        'export type OrdersFacade = OrdersCatalog & AdminFacade;',
        "export const OrdersFacade = { $: Symbol.for('orders/OrdersFacade') as ServiceToken<OrdersFacade> };",
        "export const AdminFacade = { $: Symbol.for('orders/AdminFacade') as ServiceToken<AdminFacade> };",
      ].join('\n'),
      errors: [error('AdminFacade.$')],
    },
    {
      filename: SHARED,
      code: `${ROLES}\nexport const key = OrdersCheckout.$;`,
      errors: [error('OrdersCheckout.$')],
    },
    {
      filename: PLATFORM,
      code: ROLE_TOKEN,
      errors: [error('OrdersCatalog.$')],
    },
  ],
});
