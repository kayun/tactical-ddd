import { renderGroup } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { tokenTypedAsServiceToken } from './token-typed-as-service-token.js';

const CONTRACTS = 'libs/orders/contracts/src/lib/orders.facade.ts';
const PORTS = 'libs/orders/ports/src/lib/payment-gateway.port.ts';
const CORE_PORT =
  'libs/orders/core/src/lib/application/ports/payment-gateway.port.ts';
const SHARED_INFRA =
  'libs/shared/infrastructure/src/lib/fetch-http-transport-config.port.ts';
const PLATFORM = 'libs/orders/contracts-web/src/lib/x.ts';

const BARE = "export const OrdersFacade = { $: Symbol.for('orders/Facade') };";

/** The built message of the rule, with its placeholders filled in. */
function message(data: Readonly<Record<string, string>>): string {
  return tokenTypedAsServiceToken.meta.messages.tokenNotServiceToken.replace(
    /\{\{\s*(\w+)\s*\}\}/g,
    (_, key: string) => data[key] ?? '',
  );
}

function error(token = "Symbol.for('orders/Facade')"): {
  messageId: 'tokenNotServiceToken';
  data: { token: string };
} {
  return { messageId: 'tokenNotServiceToken', data: { token } };
}

describe('token-typed-as-service-token', () => {
  it('points its docs at TD-0017', () => {
    expect(tokenTypedAsServiceToken.meta.docs.url).toBe(recordUrl('TD-0017'));
  });

  it('cites TD-0017 and no other record, with a reason', () => {
    const built = tokenTypedAsServiceToken.meta.messages.tokenNotServiceToken;
    expect(built.match(/TD-\d{4}/g)).toEqual(['TD-0017']);
    expect(built.startsWith('TD-0017: ')).toBe(true);
    const [reason] = built.slice('TD-0017: '.length).split(' — ');
    expect(reason?.trim()).not.toBe('');
  });

  it('declares one message for its one bullet', () => {
    expect(Object.keys(tokenTypedAsServiceToken.meta.messages)).toEqual([
      'tokenNotServiceToken',
    ]);
  });

  it('names the record and the kernel type in the reported text', () => {
    const text = message({ token: "Symbol.for('orders/Facade')" });
    expect(text).toMatch(
      /^TD-0017: the token Symbol\.for\('orders\/Facade'\) is not cast as ServiceToken<T>/,
    );
    expect(text).toContain("from '@tactical-ddd/core'");
  });

  it('renders the templates that declare tokens', () => {
    const files = [
      ...renderGroup('domain-contracts'),
      ...renderGroup('port'),
      ...renderGroup('shared-infrastructure'),
    ];
    expect(
      files.filter(({ code }) => code.includes('Symbol.for(')).length,
    ).toBeGreaterThan(2);
  });
});

ruleTester.run('token-typed-as-service-token', tokenTypedAsServiceToken, {
  valid: [
    ...renderGroup('domain-contracts'),
    ...renderGroup('domain-contracts', { context: 'billing' }),
    ...renderGroup('domain-contracts', { esm: true }),
    ...renderGroup('shared-contracts'),
    ...renderGroup('shared-contracts', { esm: true }),
    ...renderGroup('port'),
    ...renderGroup('port', { placement: 'core' }),
    ...renderGroup('config-port'),
    ...renderGroup('resolver-port'),
    ...renderGroup('resolver-port', { context: 'billing', esm: true }),
    ...renderGroup('shared-infrastructure'),
    ...renderGroup('shared-infrastructure', { esm: true }),
    // The cast across several lines, as the shared infrastructure writes it.
    {
      filename: SHARED_INFRA,
      code: "export const X = {\n  $: Symbol.for(\n    'shared/X',\n  ) as ServiceToken<X>,\n};",
    },
    // Other symbols.
    { filename: CONTRACTS, code: "export const s = Symbol('orders/X');" },
    { filename: CONTRACTS, code: 'export const it = Symbol.iterator;' },
    { filename: CONTRACTS, code: "export const k = Symbol['for']('x');" },
    // A Symbol.for( that declares no token: a well-known key, a key in use.
    {
      filename: 'libs/orders/core/src/lib/domain/money.ts',
      code: "export class Money {\n  [Symbol.for('nodejs.util.inspect.custom')]() {\n    return 'Money';\n  }\n}",
    },
    {
      filename: 'libs/orders/infrastructure/src/lib/x.adapter.ts',
      code: "export function load(registry: Registry) {\n  return registry.get(Symbol.for('orders/X'));\n}",
    },
    { filename: CONTRACTS, code: "const local = Symbol.for('orders/X');" },
    {
      filename: CONTRACTS,
      code: "export const X = { key: Symbol.for('orders/X') };",
    },
    // Specs, testing files and the ESLint config: doubles and uses of a key.
    { filename: 'libs/orders/core/src/lib/x.spec.ts', code: BARE },
    { filename: 'libs/orders/contracts/src/lib/orders.testing.ts', code: BARE },
    { filename: 'libs/orders/core/eslint.config.mjs', code: BARE },
    // Layers that do not declare tokens, and the application.
    { filename: 'libs/orders/ui/src/lib/x.ts', code: BARE },
    { filename: 'libs/orders/features/src/lib/x.ts', code: BARE },
    { filename: 'libs/shared/utils/src/lib/x.ts', code: BARE },
    { filename: 'apps/web/src/composition-root.ts', code: BARE },
  ],
  invalid: [
    {
      filename: CONTRACTS,
      code: BARE,
      errors: [{ message: message({ token: "Symbol.for('orders/Facade')" }) }],
    },
    {
      filename: PORTS,
      code: "export const P = { $: Symbol.for('orders/Facade') as ServiceIdentifier<P> };",
      errors: [error()],
    },
    { filename: CORE_PORT, code: BARE, errors: [error()] },
    {
      filename: SHARED_INFRA,
      code: "export const P = { $: Symbol.for('orders/Facade') satisfies ServiceToken<P> };",
      errors: [error()],
    },
    { filename: PLATFORM, code: BARE, errors: [error()] },
    {
      filename: CONTRACTS,
      code: "export const P = { $: Symbol.for('orders/Facade') as unknown as ServiceToken<P> };",
      errors: [error()],
    },
    {
      filename: CONTRACTS,
      code: "export const P = { $: <ServiceToken<P>>Symbol.for('orders/Facade') };",
      errors: [error()],
    },
    {
      filename: CONTRACTS,
      code: "export const P = { $: Symbol.for('orders/Facade') as ServiceToken };",
      errors: [error()],
    },
    {
      filename: PORTS,
      code: 'export const P = { $: Symbol.for(name) };',
      errors: [error('Symbol.for(…)')],
    },
    // A token declared in an unexported object, or as an exported const.
    {
      filename: CORE_PORT,
      code: "const P = { '$': Symbol.for('orders/Facade') };",
      errors: [error()],
    },
    {
      filename: CONTRACTS,
      code: "export const P = Symbol.for('orders/Facade') as ServiceIdentifier<P>;",
      errors: [error()],
    },
  ],
});
