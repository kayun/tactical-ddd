import { renderGroup } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { noResolverPortOutsideCore } from './no-resolver-port-outside-core.js';

const PORT = 'libs/orders/ports/src/lib/sign-in.port.ts';
const FACADE = 'libs/orders/contracts/src/lib/orders.facade.ts';
const SIGN_IN = 'export type SignInPort = Resolver<SignInInput, SignInOutput>;';

/** The built message of the rule, with its placeholders filled in. */
function message(data: Readonly<Record<string, string>>): string {
  return noResolverPortOutsideCore.meta.messages.resolverPortOutsideCore.replace(
    /\{\{\s*(\w+)\s*\}\}/g,
    (_, key: string) => data[key] ?? '',
  );
}

function error(layer: 'ports' | 'contracts'): {
  messageId: 'resolverPortOutsideCore';
  data: { layer: string };
} {
  return { messageId: 'resolverPortOutsideCore', data: { layer } };
}

describe('no-resolver-port-outside-core', () => {
  it('points its docs at TD-0025', () => {
    expect(noResolverPortOutsideCore.meta.docs.url).toBe(recordUrl('TD-0025'));
  });

  it('cites TD-0025 and no other record, with a reason', () => {
    const built =
      noResolverPortOutsideCore.meta.messages.resolverPortOutsideCore;
    expect(built.match(/TD-\d{4}/g)).toEqual(['TD-0025']);
    expect(built.startsWith('TD-0025: ')).toBe(true);
    const [reason] = built.slice('TD-0025: '.length).split(' — ');
    expect(reason?.trim()).not.toBe('');
  });

  it('declares one message for its one bullet', () => {
    expect(Object.keys(noResolverPortOutsideCore.meta.messages)).toEqual([
      'resolverPortOutsideCore',
    ]);
  });

  it('names the record and the generator in the reported text', () => {
    const text = message({ layer: 'ports' });
    expect(text).toMatch(/^TD-0025: Resolver<…> in a ports library/);
    expect(text).toContain('nx g @tactical-ddd/nx:resolver');
    expect(text).toContain('application/ports/<x>.port.ts');
  });
});

ruleTester.run('no-resolver-port-outside-core', noResolverPortOutsideCore, {
  valid: [
    ...renderGroup('domain-contracts'),
    ...renderGroup('shared-contracts'),
    ...renderGroup('port'),
    ...renderGroup('port', { placement: 'core' }),
    ...renderGroup('config-port'),
    // The port the resolver generator writes into core (ADR-0020).
    ...renderGroup('resolver-port'),
    ...renderGroup('shared-infrastructure'),
    {
      filename:
        'libs/orders/core/src/lib/infrastructure/resolvers/sign-in.resolver.ts',
      code: 'export class SignInResolver extends HttpResolver<A, B> implements Resolver<A, B> {}',
    },
    // Exempt files and other layers.
    {
      filename: 'libs/orders/contracts/src/lib/x.spec.ts',
      code: 'type X = Resolver<A, B>;',
    },
    {
      filename: 'libs/orders/core/src/lib/application/x.testing.ts',
      code: 'export type X = Resolver<A, B>;',
    },
    {
      filename: 'libs/orders/infrastructure-web/src/lib/x.ts',
      code: 'export type X = Resolver<A, B>;',
    },
    {
      filename: 'libs/shared/infrastructure/src/lib/x.ts',
      code: 'export type X = Resolver<A, B>;',
    },
    {
      filename: 'libs/orders/ports/eslint.config.mjs',
      code: 'export default [];',
    },
    // Not `Resolver<`.
    {
      filename: PORT,
      code: "import type { Resolver } from '@tactical-ddd/core';",
    },
    { filename: PORT, code: 'export type X = HttpResolver<A, B>;' },
    { filename: PORT, code: 'export type X = CachedResolver<A, B>;' },
    {
      filename: PORT,
      code: "import type { Resolver as Call } from '@tactical-ddd/core';\nexport type X = Call<A, B>;",
    },
  ],
  invalid: [
    {
      filename: PORT,
      code: SIGN_IN,
      errors: [{ message: message({ layer: 'ports' }) }],
    },
    {
      filename: FACADE,
      code: SIGN_IN,
      errors: [{ message: message({ layer: 'contracts' }) }],
    },
    {
      filename: 'libs/shared/contracts/src/lib/x.ts',
      code: SIGN_IN,
      errors: [error('contracts')],
    },
    {
      filename: 'libs/orders/ports-web/src/lib/x.ts',
      code: SIGN_IN,
      errors: [error('ports')],
    },
    {
      filename: 'libs/orders/contracts/src/lib/orders.testing.ts',
      code: SIGN_IN,
      errors: [error('contracts')],
    },
    {
      filename: PORT,
      code: 'export interface X extends Resolver<A, B> {}',
      errors: [error('ports')],
    },
    {
      filename: PORT,
      code: 'export class X implements Resolver<A, B> {}',
      errors: [error('ports')],
    },
    {
      filename: FACADE,
      code: 'export type X = core.Resolver<A, B>;',
      errors: [error('contracts')],
    },
    {
      filename: PORT,
      code: 'export type X = Resolver<A, B>;\nexport type Y = { call: Resolver<C, D> };',
      errors: [
        { ...error('ports'), line: 1 },
        { ...error('ports'), line: 2 },
      ],
    },
  ],
});
