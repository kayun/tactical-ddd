import { renderGroup } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { tokenKeyNamesItsOwner } from './token-key-names-its-owner.js';

const CONTRACTS = 'libs/orders/contracts/src/lib/orders.facade.ts';
const SHARED_CONTRACTS =
  'libs/shared/contracts/src/lib/interfaces/event-bus.interface.ts';
const SHARED_INFRA =
  'libs/shared/infrastructure/src/lib/fetch-http-transport-config.port.ts';
const NESTED_PORTS = 'libs/team/orders/ports/src/lib/clock.port.ts';
const CORE_PORT = 'libs/orders/core/src/lib/application/ports/clock.port.ts';

const BARE =
  "export const ClockPort = { $: Symbol.for('ClockPort') as ServiceToken<ClockPort> };";

/** The built message of the rule, with its placeholders filled in. */
function message(data: Readonly<Record<string, string>>): string {
  return tokenKeyNamesItsOwner.meta.messages.tokenKeyWithoutOwner.replace(
    /\{\{\s*(\w+)\s*\}\}/g,
    (_, key: string) => data[key] ?? '',
  );
}

function error(
  suggested: string,
  key = 'ClockPort',
): {
  messageId: 'tokenKeyWithoutOwner';
  data: { key: string; suggested: string };
} {
  return { messageId: 'tokenKeyWithoutOwner', data: { key, suggested } };
}

describe('token-key-names-its-owner', () => {
  it('points its docs at TD-0017', () => {
    expect(tokenKeyNamesItsOwner.meta.docs.url).toBe(recordUrl('TD-0017'));
  });

  it('cites TD-0017 and no other record, with a reason', () => {
    const built = tokenKeyNamesItsOwner.meta.messages.tokenKeyWithoutOwner;
    expect(built.match(/TD-\d{4}/g)).toEqual(['TD-0017']);
    expect(built.startsWith('TD-0017: ')).toBe(true);
    const [reason] = built.slice('TD-0017: '.length).split(' — ');
    expect(reason?.trim()).not.toBe('');
  });

  it('declares one message for its one bullet', () => {
    expect(Object.keys(tokenKeyNamesItsOwner.meta.messages)).toEqual([
      'tokenKeyWithoutOwner',
    ]);
  });

  it('names the record and the prefixed key in the reported text', () => {
    const text = message({ key: 'ClockPort', suggested: 'orders/ClockPort' });
    expect(text).toMatch(
      /^TD-0017: the token key 'ClockPort' has no owner prefix/,
    );
    expect(text).toContain("key it 'orders/ClockPort'");
  });
});

ruleTester.run('token-key-names-its-owner', tokenKeyNamesItsOwner, {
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
    // Non-literal keys.
    { filename: CONTRACTS, code: 'export const k = Symbol.for(key);' },
    {
      filename: CONTRACTS,
      code: 'export const k = Symbol.for(`${owner}/ClockPort`);',
    },
    // A key with another owner's prefix: the bullet names a missing prefix.
    {
      filename: CONTRACTS,
      code: "export const k = Symbol.for('billing/ClockPort');",
    },
    {
      filename: CONTRACTS,
      code: "export const k = Symbol.for('shared/EventBus');",
    },
    // Other symbols.
    { filename: CONTRACTS, code: "export const s = Symbol('ClockPort');" },
    // A Symbol.for( that declares no token: a well-known key, a key in use.
    {
      filename: 'libs/orders/core/src/lib/domain/money.ts',
      code: "export class Money {\n  [Symbol.for('nodejs.util.inspect.custom')]() {\n    return 'Money';\n  }\n}",
    },
    {
      filename: 'libs/orders/infrastructure/src/lib/x.adapter.ts',
      code: "export function load(registry: Registry) {\n  return registry.get(Symbol.for('X'));\n}",
    },
    { filename: CONTRACTS, code: "const local = Symbol.for('ClockPort');" },
    // Specs, testing files and the ESLint config.
    { filename: 'libs/orders/core/src/lib/x.spec.ts', code: BARE },
    { filename: 'libs/orders/contracts/src/lib/orders.testing.ts', code: BARE },
    { filename: 'libs/orders/ports/eslint.config.mjs', code: BARE },
    // Layers that do not declare tokens, and the application.
    { filename: 'libs/orders/ui/src/lib/x.ts', code: BARE },
    { filename: 'libs/orders/features/src/lib/x.ts', code: BARE },
    { filename: 'libs/shared/utils/src/lib/x.ts', code: BARE },
    { filename: 'apps/web/src/composition-root.ts', code: BARE },
    // A library directly under libs/ names no owner.
    { filename: 'libs/contracts/src/lib/x.ts', code: BARE },
  ],
  invalid: [
    {
      filename: CONTRACTS,
      code: BARE,
      errors: [
        {
          message: message({
            key: 'ClockPort',
            suggested: 'orders/ClockPort',
          }),
        },
      ],
    },
    {
      filename: SHARED_CONTRACTS,
      code: BARE,
      errors: [error('shared/ClockPort')],
    },
    { filename: SHARED_INFRA, code: BARE, errors: [error('shared/ClockPort')] },
    { filename: NESTED_PORTS, code: BARE, errors: [error('orders/ClockPort')] },
    { filename: CORE_PORT, code: BARE, errors: [error('orders/ClockPort')] },
    {
      filename: 'libs/orders/infrastructure-web/src/lib/clock.ts',
      code: BARE,
      errors: [error('orders/ClockPort')],
    },
    {
      filename: CONTRACTS,
      code: 'export const k = Symbol.for(`ClockPort`);',
      errors: [error('orders/ClockPort')],
    },
    {
      filename: CONTRACTS,
      code: "export const k = Symbol.for('/ClockPort');",
      errors: [error('orders/ClockPort', '/ClockPort')],
    },
    {
      filename: CONTRACTS,
      code: "export const k = Symbol.for('ClockPort');",
      errors: [{ ...error('orders/ClockPort'), column: 29 }],
    },
    // A token in an unexported object, through a cast.
    {
      filename: CORE_PORT,
      code: "const ClockPort = { $: Symbol.for('ClockPort') as ServiceToken<ClockPort> };",
      errors: [error('orders/ClockPort')],
    },
  ],
});
