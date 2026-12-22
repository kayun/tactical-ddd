import { renderGroup } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { noUseCaseInAdapter } from './no-use-case-in-adapter.js';

const ADAPTER = 'libs/orders/core/src/lib/infrastructure/x.adapter.ts';
const USE_CASE = '../application/use-cases/place-order.use-case';

/** The built message of the rule, with its placeholder filled in. */
function message(source: string): string {
  return noUseCaseInAdapter.meta.messages.useCaseInAdapter.replace(
    /\{\{\s*(\w+)\s*\}\}/g,
    () => source,
  );
}

/** One report naming `source`; its built text is checked to start with TD-0004. */
function error(source: string): {
  messageId: 'useCaseInAdapter';
  data: { source: string };
} {
  const text = message(source);
  expect(text.startsWith('TD-0004: ')).toBe(true);
  expect(text).toContain(source);
  return { messageId: 'useCaseInAdapter', data: { source } };
}

const IMPORTS_USE_CASE = `import { PlaceOrderUseCase } from '${USE_CASE}';`;

describe('no-use-case-in-adapter', () => {
  it('points its docs at TD-0004', () => {
    expect(noUseCaseInAdapter.meta.docs?.url).toBe(recordUrl('TD-0004'));
  });

  it('cites TD-0004 and no other record, with a reason', () => {
    const built = noUseCaseInAdapter.meta.messages.useCaseInAdapter;
    expect(built.match(/TD-\d{4}/g)).toEqual(['TD-0004']);
    expect(built.startsWith('TD-0004: ')).toBe(true);
    const [reason] = built.slice('TD-0004: '.length).split(' — ');
    expect(reason?.trim()).not.toBe('');
  });

  it('declares one message for its one bullet', () => {
    expect(Object.keys(noUseCaseInAdapter.meta.messages)).toEqual([
      'useCaseInAdapter',
    ]);
  });
});

ruleTester.run('no-use-case-in-adapter', noUseCaseInAdapter, {
  valid: [
    ...renderGroup('resolver'),
    ...renderGroup('domain-interceptor'),
    ...renderGroup('domain-core'),
    // Ports are not use cases.
    {
      filename: ADAPTER,
      code: `import type { PaymentPort } from '../application/ports/payment.port';`,
    },
    // An application/ file may import a use case.
    {
      filename: 'libs/orders/core/src/lib/application/orders.facade.ts',
      code: `import { PlaceOrderUseCase } from './use-cases/place-order.use-case';`,
    },
    // Exempt files.
    {
      filename: 'libs/orders/core/src/lib/infrastructure/x.adapter.spec.ts',
      code: IMPORTS_USE_CASE,
    },
    {
      filename: 'libs/orders/core/src/lib/infrastructure/x.testing.ts',
      code: IMPORTS_USE_CASE,
    },
    // Another layer.
    {
      filename: 'libs/orders/infrastructure-web/src/lib/x.adapter.ts',
      code: IMPORTS_USE_CASE,
    },
    // A bare specifier and a non-literal `import()` are left alone.
    {
      filename: ADAPTER,
      code: `import { OrdersCoreModule } from 'orders-core';`,
    },
    { filename: ADAPTER, code: 'const m = await import(name);' },
    // A use-cases/ folder of another library.
    {
      filename: ADAPTER,
      code: `import { X } from '../../../../../billing/core/src/lib/application/use-cases/x';`,
    },
  ],
  invalid: [
    // TD-0004 #5.
    {
      filename: ADAPTER,
      code: IMPORTS_USE_CASE,
      errors: [error(USE_CASE)],
    },
    // A nested adapter, with an ESM extension.
    {
      filename: 'libs/orders/core/src/lib/infrastructure/resolvers/x.ts',
      code: `import { PlaceOrderUseCase } from '../../application/use-cases/place-order.use-case.js';`,
      errors: [error('../../application/use-cases/place-order.use-case.js')],
    },
    // A type-only import, a re-export and a dynamic import.
    {
      filename: ADAPTER,
      code: `import type { PlaceOrderUseCase } from '${USE_CASE}';`,
      errors: [error(USE_CASE)],
    },
    {
      filename: ADAPTER,
      code: `export { PlaceOrderUseCase } from '${USE_CASE}';`,
      errors: [error(USE_CASE)],
    },
    {
      filename: ADAPTER,
      code: `const m = await import('../application/use-cases/x');`,
      errors: [error('../application/use-cases/x')],
    },
    // The folder itself.
    {
      filename: ADAPTER,
      code: `export * from '../application/use-cases';`,
      errors: [error('../application/use-cases')],
    },
    // A platform core library.
    {
      filename: 'libs/orders/core-node/src/lib/infrastructure/x.adapter.ts',
      code: IMPORTS_USE_CASE,
      errors: [error(USE_CASE)],
    },
  ],
});
