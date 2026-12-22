import { renderGroup } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { domainImportsKernelOnly } from './domain-imports-kernel-only.js';

const ENTITY = 'libs/orders/core/src/lib/domain/order.entity.ts';

/** The built message of the rule, with its placeholder filled in. */
function message(source: string): string {
  return domainImportsKernelOnly.meta.messages.importBeyondKernel.replace(
    /\{\{\s*(\w+)\s*\}\}/g,
    () => source,
  );
}

/** One report naming `source`; its built text is checked to start with TD-0004. */
function error(source: string): {
  messageId: 'importBeyondKernel';
  data: { source: string };
} {
  const text = message(source);
  expect(text.startsWith('TD-0004: ')).toBe(true);
  expect(text).toContain(source);
  return { messageId: 'importBeyondKernel', data: { source } };
}

const IMPORTS_INVERSIFY = `import { injectable } from 'inversify';`;

describe('domain-imports-kernel-only', () => {
  it('points its docs at TD-0004', () => {
    expect(domainImportsKernelOnly.meta.docs?.url).toBe(recordUrl('TD-0004'));
  });

  it('cites TD-0004 and no other record, with a reason', () => {
    const built = domainImportsKernelOnly.meta.messages.importBeyondKernel;
    expect(built.match(/TD-\d{4}/g)).toEqual(['TD-0004']);
    expect(built.startsWith('TD-0004: ')).toBe(true);
    const [reason] = built.slice('TD-0004: '.length).split(' — ');
    expect(reason?.trim()).not.toBe('');
  });

  it('declares one message for its one bullet', () => {
    expect(Object.keys(domainImportsKernelOnly.meta.messages)).toEqual([
      'importBeyondKernel',
    ]);
  });
});

ruleTester.run('domain-imports-kernel-only', domainImportsKernelOnly, {
  valid: [
    ...renderGroup('domain-core'),
    ...renderGroup('resolver'),
    ...renderGroup('domain-interceptor'),
    // (b) the kernel, and a subpath of it.
    {
      filename: ENTITY,
      code: `import { AggregateRoot } from '@tactical-ddd/core';`,
    },
    {
      filename: ENTITY,
      code: `import { Entity } from '@tactical-ddd/core/entity';`,
    },
    // (c) a type from contracts.
    {
      filename: ENTITY,
      code: `import type { OrderDto } from 'orders-contracts';`,
    },
    {
      filename: ENTITY,
      code: `import { type Money, type Currency } from '@org/shared-contracts';`,
    },
    {
      filename: ENTITY,
      code: `export type { OrderDto } from 'orders-contracts';`,
    },
    {
      filename: ENTITY,
      code: `export type * from 'orders-contracts';`,
    },
    // (d) the shared utils.
    { filename: ENTITY, code: `import { clamp } from 'shared-utils';` },
    { filename: ENTITY, code: `import { clamp } from '@org/shared-utils';` },
    // (a) relative paths inside the library root.
    {
      filename: ENTITY,
      code: `import { OrderId } from './order-id.value-object';`,
    },
    {
      filename: ENTITY,
      code: `import type { PaymentPort } from '../application/ports/payment.port';`,
    },
    {
      filename: 'libs/orders/core/src/lib/domain/order/order.entity.ts',
      code: `export * from '../../../index';`,
    },
    // Exempt files and other folders and layers.
    {
      filename: 'libs/orders/core/src/lib/domain/order.entity.spec.ts',
      code: IMPORTS_INVERSIFY,
    },
    {
      filename: 'libs/orders/core/src/lib/domain/order.testing.ts',
      code: IMPORTS_INVERSIFY,
    },
    {
      filename:
        'libs/orders/core/src/lib/application/use-cases/place-order.use-case.ts',
      code: IMPORTS_INVERSIFY,
    },
    {
      filename: 'libs/orders/contracts/src/lib/domain/order.ts',
      code: IMPORTS_INVERSIFY,
    },
    // A non-literal `import()` and `require()` are left alone.
    { filename: ENTITY, code: 'const m = await import(name);' },
    { filename: ENTITY, code: 'const m = require("axios");' },
  ],
  invalid: [
    // TD-0004 #2: a client library.
    {
      filename: ENTITY,
      code: IMPORTS_INVERSIFY,
      errors: [error('inversify')],
    },
    // A value from contracts.
    {
      filename: ENTITY,
      code: `import { OrderId } from 'orders-contracts';`,
      errors: [error('orders-contracts')],
    },
    {
      filename: ENTITY,
      code: `export * from 'orders-contracts';`,
      errors: [error('orders-contracts')],
    },
    // The shared infrastructure.
    {
      filename: ENTITY,
      code: `export { FetchHttpTransport } from '@org/shared-infrastructure';`,
      errors: [error('@org/shared-infrastructure')],
    },
    // A dynamic import of a client library.
    {
      filename: ENTITY,
      code: `const axios = await import('axios');`,
      errors: [error('axios')],
    },
    // A platform module.
    {
      filename: ENTITY,
      code: `import { randomUUID } from 'node:crypto';`,
      errors: [error('node:crypto')],
    },
    // A deep import of the shared utils.
    {
      filename: ENTITY,
      code: `import { clamp } from 'shared-utils/clamp';`,
      errors: [error('shared-utils/clamp')],
    },
    // A relative path climbing out of the library root.
    {
      filename: ENTITY,
      code: `import type { OrderDto } from '../../../../contracts/src/index';`,
      errors: [error('../../../../contracts/src/index')],
    },
    // An absolute path.
    {
      filename: ENTITY,
      code: `import { x } from '/tmp/x';`,
      errors: [error('/tmp/x')],
    },
    // A platform core library.
    {
      filename: 'libs/orders/core-web/src/lib/domain/order.entity.ts',
      code: IMPORTS_INVERSIFY,
      errors: [error('inversify')],
    },
  ],
});
