import { renderGroup } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { noConfigPortInContracts } from './no-config-port-in-contracts.js';

const FACADE = 'libs/orders/contracts/src/lib/orders.facade.ts';
const BARREL = 'libs/orders/contracts/src/index.ts';
const SHARED =
  'libs/shared/contracts/src/lib/interfaces/http-config.interface.ts';
const PLATFORM = 'libs/orders/contracts-web/src/lib/x.ts';
const TESTING = 'libs/orders/contracts/src/lib/orders.testing.ts';

const INTERFACE =
  'export interface PaymentConfigPort { getPaymentConfig(): PaymentConfig }';
const TYPE =
  'export type PaymentConfigPort = Readonly<{ getPaymentConfig(): PaymentConfig }>;';
const TOKEN =
  "export const PaymentConfigPort = { $: Symbol.for('orders/PaymentConfigPort') as ServiceToken<PaymentConfigPort> };";
const DECLARED = 'declare const XConfigPort: unknown;';

/** The built message of the rule, with its placeholders filled in. */
function message(data: Readonly<Record<string, string>>): string {
  return noConfigPortInContracts.meta.messages.configPortInContracts.replace(
    /\{\{\s*(\w+)\s*\}\}/g,
    (_, key: string) => data[key] ?? '',
  );
}

function error(
  kind: string,
  name = 'PaymentConfigPort',
): {
  messageId: 'configPortInContracts';
  data: { kind: string; name: string };
} {
  return { messageId: 'configPortInContracts', data: { kind, name } };
}

describe('no-config-port-in-contracts', () => {
  it('points its docs at TD-0017', () => {
    expect(noConfigPortInContracts.meta.docs.url).toBe(recordUrl('TD-0017'));
  });

  it('cites TD-0017 and no other record, with a reason', () => {
    const built = noConfigPortInContracts.meta.messages.configPortInContracts;
    expect(built.match(/TD-\d{4}/g)).toEqual(['TD-0017']);
    expect(built.startsWith('TD-0017: ')).toBe(true);
    const [reason] = built.slice('TD-0017: '.length).split(' — ');
    expect(reason?.trim()).not.toBe('');
  });

  it('declares one message for its one bullet', () => {
    expect(Object.keys(noConfigPortInContracts.meta.messages)).toEqual([
      'configPortInContracts',
    ]);
  });

  it('names the record and the generator in the reported text', () => {
    const text = message({ kind: 'the type', name: 'PaymentConfigPort' });
    expect(text).toMatch(
      /^TD-0017: the type PaymentConfigPort declares a config port/,
    );
    expect(text).toContain('--placement=config');
  });

  it('renders the config-port template into the ports library', () => {
    const files = renderGroup('config-port');
    expect(files.length).toBeGreaterThan(0);
    expect(files.some(({ code }) => code.includes('PaymentConfigPort'))).toBe(
      true,
    );
  });
});

ruleTester.run('no-config-port-in-contracts', noConfigPortInContracts, {
  valid: [
    ...renderGroup('domain-contracts'),
    ...renderGroup('shared-contracts'),
    ...renderGroup('port'),
    ...renderGroup('port', { placement: 'core' }),
    ...renderGroup('config-port'),
    ...renderGroup('resolver-port'),
    // A shared adapter's config port, beside the adapter.
    ...renderGroup('shared-infrastructure'),
    // Imports and re-exports from a contracts barrel: TD-0024 #4, the check's.
    {
      filename: BARREL,
      code: "import type { PaymentConfigPort } from '@org/orders-ports';\nexport type X = PaymentConfigPort;",
    },
    {
      filename: BARREL,
      code: "export type { PaymentConfigPort } from '@org/orders-ports';",
    },
    {
      filename: BARREL,
      code: "export * from './lib/payment-config.port';",
    },
    // Names that do not end in ConfigPort.
    {
      filename: FACADE,
      code: 'export type PaymentConfig = Readonly<{ currency: string }>;',
    },
    { filename: FACADE, code: 'interface ConfigPortal {}' },
    // Exempt files and other layers.
    {
      filename: 'libs/orders/contracts/src/lib/x.spec.ts',
      code: 'type FakeConfigPort = { get(): string };',
    },
    {
      filename: 'libs/orders/core/src/lib/application/x.spec.ts',
      code: 'type FakeConfigPort = { get(): string };',
    },
    {
      filename: 'libs/orders/core/src/lib/application/x.testing.ts',
      code: 'export interface FakeConfigPort { get(): string }',
    },
    {
      filename: 'apps/web/src/composition-root.ts',
      code: "import type { PaymentConfigPort } from '@org/orders-ports';\nclass AppPaymentConfig implements PaymentConfigPort {}\nconst AppConfigPort = 1;",
    },
    {
      filename: 'libs/orders/contracts/eslint.config.mjs',
      code: 'const XConfigPort = 1;\nexport default [];',
    },
  ],
  invalid: [
    {
      filename: FACADE,
      code: INTERFACE,
      errors: [
        {
          message: message({
            kind: 'the interface',
            name: 'PaymentConfigPort',
          }),
        },
      ],
    },
    { filename: FACADE, code: TYPE, errors: [error('the type')] },
    {
      filename: FACADE,
      code: `${TYPE}\n${TOKEN}`,
      errors: [
        { ...error('the type'), line: 1 },
        { ...error('the token'), line: 2 },
      ],
    },
    {
      filename: FACADE,
      code: DECLARED,
      errors: [error('the token', 'XConfigPort')],
    },
    { filename: BARREL, code: INTERFACE, errors: [error('the interface')] },
    { filename: SHARED, code: TYPE, errors: [error('the type')] },
    {
      filename: SHARED,
      code: 'const HttpConfigPort = {};',
      errors: [error('the token', 'HttpConfigPort')],
    },
    { filename: PLATFORM, code: INTERFACE, errors: [error('the interface')] },
    { filename: TESTING, code: TYPE, errors: [error('the type')] },
  ],
});
