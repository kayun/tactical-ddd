import { renderAllGroups } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { noDevTimeImport } from './no-dev-time-import.js';

describe('no-dev-time-import', () => {
  it('points its docs at TD-0007', () => {
    expect(noDevTimeImport.meta.docs?.url).toBe(recordUrl('TD-0007'));
  });

  it('names one record per message', () => {
    expect(
      noDevTimeImport.meta.messages.generatorPackageImport.startsWith(
        'TD-0007: ',
      ),
    ).toBe(true);
    expect(
      noDevTimeImport.meta.messages.eslintPluginImport.startsWith('TD-0028: '),
    ).toBe(true);
  });
});

ruleTester.run('no-dev-time-import', noDevTimeImport, {
  valid: [
    // Every rendered template group with its option variants (ADR-0027).
    ...renderAllGroups(),
    {
      filename: 'eslint.config.mjs',
      code: "import tacticalDdd from '@tactical-ddd/eslint-plugin';",
    },
    {
      filename: 'libs/orders/core/eslint.config.mjs',
      code: "import tacticalDdd from '@tactical-ddd/eslint-plugin';",
    },
    {
      filename: 'libs/orders/core/src/eslint.config.mjs',
      code: "import tacticalDdd from '@tactical-ddd/eslint-plugin';",
    },
    {
      filename: 'tools/scripts/x.ts',
      code: "import { x } from '@tactical-ddd/nx';",
    },
    {
      filename: 'libs/orders/core/src/lib/x.spec.ts',
      code: "import { Container } from 'inversify';\nimport { Entity } from '@tactical-ddd/core';",
    },
    {
      filename: 'libs/orders/core/src/lib/x.testing.ts',
      code: "import { Container } from 'inversify';\nimport { Entity } from '@tactical-ddd/core';",
    },
    {
      filename: 'apps/web/src/composition-root.ts',
      code: "import { Container } from 'inversify';\nimport { EventBus } from '@tactical-ddd/core';",
    },
    {
      filename: 'libs/orders/core/src/lib/domain/order.ts',
      code: "import { AggregateRoot } from '@tactical-ddd/core';",
    },
    {
      filename: 'libs/orders/core/src/lib/x.ts',
      code: "import { x } from '@tactical-ddd/nx-e2e';",
    },
    {
      filename: 'libs/orders/core/src/lib/x.ts',
      code: 'const name = "@tactical-ddd/nx";\nvoid import(name);',
    },
    {
      filename: 'libs/orders/core/src/lib/x.ts',
      code: 'void import(`@tactical-ddd/nx`);',
    },
    {
      filename: 'libs/orders/core/jest.config.ts',
      code: "import { x } from '@tactical-ddd/nx';",
    },
  ],
  invalid: [
    {
      filename: 'libs/orders/core/src/eslint.config.mjs',
      code: "import { x } from '@tactical-ddd/nx';",
      errors: [{ messageId: 'generatorPackageImport' }],
    },
    {
      filename: 'libs/orders/core/src/lib/application/x.ts',
      code: "import { x } from '@tactical-ddd/nx';",
      errors: [{ messageId: 'generatorPackageImport' }],
    },
    {
      filename: 'apps/web/src/main.ts',
      code: "void import('@tactical-ddd/nx/src/utils/x');",
      errors: [{ messageId: 'generatorPackageImport' }],
    },
    {
      filename: 'libs/shared/utils/src/index.ts',
      code: "export * from '@tactical-ddd/nx';",
      errors: [{ messageId: 'generatorPackageImport' }],
    },
    {
      filename: 'libs/orders/contracts/src/lib/a.ts',
      code: "export { a } from '@tactical-ddd/nx';",
      errors: [{ messageId: 'generatorPackageImport' }],
    },
    {
      filename: 'libs/orders/contracts/src/lib/a.ts',
      code: "import type { T } from '@tactical-ddd/nx';",
      errors: [{ messageId: 'generatorPackageImport' }],
    },
    {
      filename: 'libs/orders/core/src/lib/x.spec.ts',
      code: "import { x } from '@tactical-ddd/nx';",
      errors: [{ messageId: 'generatorPackageImport' }],
    },
    {
      filename: 'libs/orders/core-web/src/lib/x.ts',
      code: "import plugin from '@tactical-ddd/eslint-plugin';",
      errors: [{ messageId: 'eslintPluginImport' }],
    },
    {
      filename: 'apps/web/src/x.ts',
      code: "void import('@tactical-ddd/eslint-plugin');",
      errors: [{ messageId: 'eslintPluginImport' }],
    },
    {
      filename: 'libs/orders/core/src/lib/x.ts',
      code: "import { x } from '@tactical-ddd/nx';\nimport plugin from '@tactical-ddd/eslint-plugin';",
      errors: [
        { messageId: 'generatorPackageImport' },
        { messageId: 'eslintPluginImport' },
      ],
    },
  ],
});
