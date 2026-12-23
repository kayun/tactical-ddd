import { renderAllGroups } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { noReflectMetadata } from './no-reflect-metadata.js';

describe('no-reflect-metadata', () => {
  it('points its docs at TD-0017', () => {
    expect(noReflectMetadata.meta.docs?.url).toBe(recordUrl('TD-0017'));
  });

  it('cites TD-0017 and no other record', () => {
    const message = noReflectMetadata.meta.messages.reflectMetadataImport;
    expect(message.startsWith('TD-0017: ')).toBe(true);
    expect(message.match(/TD-\d{4}/g)).toEqual(['TD-0017']);
  });
});

const error = { messageId: 'reflectMetadataImport' } as const;

ruleTester.run('no-reflect-metadata', noReflectMetadata, {
  valid: [
    // Every rendered template group with its option variants (ADR-0027).
    ...renderAllGroups(),
    {
      filename: 'libs/orders/core/src/lib/application/x.ts',
      code: "import { injectable, inject } from 'inversify';",
    },
    {
      filename: 'libs/orders/core/src/lib/x.spec.ts',
      code: "import { Container } from 'inversify';",
    },
    {
      filename: 'tools/scripts/x.ts',
      code: "import { readFileSync } from 'node:fs';",
    },
    {
      filename: 'apps/web/src/composition-root.ts',
      code: "import { Container } from 'inversify';",
    },
    {
      filename: 'libs/orders/core/src/lib/x.ts',
      code: "import 'reflect-metadata/lite';",
    },
    {
      filename: 'libs/orders/core/src/lib/x.ts',
      code: "export async function load(): Promise<unknown> { return import('reflect-metadata'); }",
    },
  ],
  invalid: [
    {
      filename: 'libs/orders/core/src/lib/application/place-order.ts',
      code: "import 'reflect-metadata';",
      errors: [error],
    },
    {
      filename: 'libs/orders/features/src/lib/use-orders.ts',
      code: "import 'reflect-metadata';",
      errors: [error],
    },
    {
      filename: 'apps/web/src/composition-root.ts',
      code: "import 'reflect-metadata';\nimport { Container } from 'inversify';",
      errors: [{ ...error, line: 1 }],
    },
    {
      filename: 'libs/orders/core/src/lib/x.spec.ts',
      code: "import { Reflect } from 'reflect-metadata';",
      errors: [error],
    },
  ],
});
