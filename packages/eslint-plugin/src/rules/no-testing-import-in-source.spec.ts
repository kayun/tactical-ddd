import { renderAllGroups } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { noTestingImportInSource } from './no-testing-import-in-source.js';

const FILE = 'libs/orders/core/src/lib/application/orders.facade.ts';
const APP = 'apps/web/src/main.ts';
const IMPORT = "import { x } from './orders.testing';";

const reported = (source: string) =>
  ({ messageId: 'testingImportInSource', data: { source } }) as const;

describe('no-testing-import-in-source', () => {
  it('links its record', () => {
    expect(noTestingImportInSource.meta.docs?.url).toBe(recordUrl('TD-0023'));
  });

  it('cites TD-0023 and no other record', () => {
    const message = noTestingImportInSource.meta.messages.testingImportInSource;
    expect(message.startsWith('TD-0023: ')).toBe(true);
    expect(message.match(/TD-\d{4}/g)).toEqual(['TD-0023']);
  });
});

ruleTester.run('no-testing-import-in-source', noTestingImportInSource, {
  valid: [
    // Every rendered template group with its option variants (ADR-0027).
    ...renderAllGroups(),
    // A spec, a module spec and another test double may import one.
    {
      filename: 'libs/orders/core/src/lib/application/orders.facade.spec.ts',
      code: IMPORT,
    },
    {
      filename: 'libs/orders/core/src/lib/orders-core.module.spec.ts',
      code: IMPORT,
    },
    {
      filename: 'libs/orders/core/src/lib/in-memory-orders.testing.ts',
      code: IMPORT,
    },
    // `testing` elsewhere in the specifier.
    ...[
      '@acme/testing-utils',
      '@acme/orders/testing',
      './testing/helpers',
      './contesting',
      './orders.testing-data',
      './orders.testing.json',
    ].map((source) => ({
      filename: FILE,
      code: `import { x } from '${source}';`,
    })),
    // A specifier that is not a string literal.
    {
      filename: FILE,
      code: 'export async function load(name: string) { return import(name); }',
    },
    // Outside a library or application, and the ESLint config.
    { filename: 'tools/scripts/x.ts', code: IMPORT },
    { filename: 'libs/orders/core/eslint.config.mjs', code: IMPORT },
  ],
  invalid: [
    {
      filename: FILE,
      code: IMPORT,
      errors: [reported('./orders.testing')],
    },
    {
      filename: FILE,
      code: "import type { X } from './orders.testing';",
      errors: [reported('./orders.testing')],
    },
    {
      filename: FILE,
      code: "import { a } from './a.testing.js';",
      errors: [reported('./a.testing.js')],
    },
    {
      filename: FILE,
      code: "export { b } from '../b.testing.ts';",
      errors: [reported('../b.testing.ts')],
    },
    {
      filename: FILE,
      code: "export * from './c.testing.mts';",
      errors: [reported('./c.testing.mts')],
    },
    {
      filename: FILE,
      code: "export async function load() { return import('./d.testing'); }",
      errors: [reported('./d.testing')],
    },
    {
      filename: FILE,
      code: "export const e = require('./e.testing.cjs');",
      errors: [reported('./e.testing.cjs')],
    },
    {
      filename: FILE,
      code: "import f = require('./f.testing');",
      errors: [reported('./f.testing')],
    },
    {
      filename: FILE,
      code: "import { g } from '@acme/orders-core/src/lib/g.testing';",
      errors: [reported('@acme/orders-core/src/lib/g.testing')],
    },
    {
      filename: APP,
      code: IMPORT,
      errors: [reported('./orders.testing')],
    },
  ],
});
