import { renderGroup } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { portsTypesOnly } from './ports-types-only.js';

const RECORDS = {
  codeInPorts: 'TD-0024',
  inversifyImport: 'TD-0017',
} as const;

describe('ports-types-only', () => {
  it('points its docs at TD-0024', () => {
    expect(portsTypesOnly.meta.docs.url).toBe(recordUrl('TD-0024'));
  });

  it.each(Object.entries(RECORDS))(
    '%s cites %s and no other record',
    (id, record) => {
      const messages: Readonly<Record<string, string>> =
        portsTypesOnly.meta.messages;
      const message = messages[id] ?? '';
      expect(message.match(/TD-\d{4}/g)).toEqual([record]);
      expect(message.startsWith(`${record}: `)).toBe(true);
      expect(message.slice(`${record}: `.length).trim()).not.toBe('');
    },
  );

  it('declares one message per cited bullet', () => {
    expect(Object.keys(portsTypesOnly.meta.messages).sort()).toEqual(
      Object.keys(RECORDS).sort(),
    );
  });

  it('accepts at least one rendered template of each port group', () => {
    expect(renderGroup('port').length).toBeGreaterThan(0);
    expect(renderGroup('config-port').length).toBeGreaterThan(0);
  });

  it('renders the ports templates to a ports path', () => {
    for (const { filename } of [
      ...renderGroup('port'),
      ...renderGroup('config-port'),
    ]) {
      expect(filename).toMatch(/^libs\/orders\/ports\/src\/lib\//);
    }
  });
});

const PORT = 'libs/orders/ports/src/lib/payment-gateway.port.ts';
const BARREL = 'libs/orders/ports/src/index.ts';
const CORE = 'libs/orders/core/src/lib/application/x.ts';

/** The built message of a messageId, with its placeholders filled in. */
function message(
  messageId: keyof typeof RECORDS,
  data: Readonly<Record<string, string>> = {},
): string {
  const messages: Readonly<Record<string, string>> =
    portsTypesOnly.meta.messages;
  return (messages[messageId] ?? '').replace(
    /\{\{\s*(\w+)\s*\}\}/g,
    (_, key: string) => data[key] ?? '',
  );
}

function code(construct: string): {
  messageId: 'codeInPorts';
  data: { construct: string };
} {
  return { messageId: 'codeInPorts', data: { construct } };
}

const INVERSIFY = { messageId: 'inversifyImport' } as const;

function rendered(
  templates: readonly { code: string; filename: string }[],
): { code: string; filename: string }[] {
  return templates.map(({ code, filename }) => ({ code, filename }));
}

describe('ports-types-only messages', () => {
  it('names the record of each bullet in the reported text', () => {
    expect(message('codeInPorts', { construct: 'a class' })).toContain(
      'TD-0024',
    );
    expect(message('inversifyImport')).toContain('TD-0017');
    expect(message('codeInPorts', { construct: 'a class' })).toMatch(
      /^TD-0024: a class in a ports library/,
    );
    expect(message('inversifyImport')).toMatch(/^TD-0017: /);
  });
});

ruleTester.run('ports-types-only', portsTypesOnly, {
  valid: [
    ...rendered(renderGroup('port')),
    ...rendered(renderGroup('config-port')),
    ...rendered(renderGroup('port', { context: 'billing', port: 'ledger' })),
    ...rendered(renderGroup('config-port', { context: 'billing' })),
    ...rendered(renderGroup('port', { esm: true })),
    // The other-layer neighbour: the same template rendered into core.
    ...rendered(renderGroup('port', { placement: 'core' })),
    { filename: BARREL, code: '' },
    {
      filename: BARREL,
      code: "export * from './lib/payment-gateway.port';",
    },
    {
      filename: BARREL,
      code: "export * from './lib/payment-gateway.port.js';",
    },
    {
      filename: PORT,
      code: "import type { ServiceToken } from '@tactical-ddd/core';\nexport type X = ServiceToken<string>;",
    },
    {
      filename: PORT,
      code: "import { type ServiceToken } from '@tactical-ddd/core';\nexport type X = ServiceToken<string>;",
    },
    {
      filename: PORT,
      code: "import type { OrdersFacade } from '@org/orders-contracts';\nexport type X = OrdersFacade;",
    },
    {
      filename: PORT,
      code: "export type { OrderId } from '@org/orders-contracts';",
    },
    {
      filename: PORT,
      code: "import { Draft } from './draft';\nexport type X = Draft;",
    },
    {
      filename: PORT,
      code: "import type { ServiceToken } from '@tactical-ddd/core';\nexport interface DraftStoragePort { save(draft: string): Promise<void>; }\nexport type Mapper = (value: string) => number;\nexport const DraftStoragePort = { $: Symbol.for('orders/DraftStoragePort') as ServiceToken<DraftStoragePort> };",
    },
    {
      filename: PORT,
      code: 'export const make = () => ({});',
    },
    {
      filename: PORT,
      code: "import type { Container } from '@inversifyjs/core';\nexport type X = Container;",
    },
    {
      filename: CORE,
      code: "import { injectable } from 'inversify';\n@injectable()\nexport class X {}\nexport function f() {}",
    },
    {
      filename: 'libs/orders/infrastructure-web/src/lib/adapters/x.adapter.ts',
      code: "import { injectable } from 'inversify';\n@injectable()\nexport class XAdapter {}",
    },
    {
      filename: 'libs/orders/core/src/lib/application/x.spec.ts',
      code: "import { injectable } from 'inversify';\nclass Fake {}\nfunction f() {}",
    },
    {
      filename: 'libs/orders/core/src/lib/application/x.testing.ts',
      code: "import { injectable } from 'inversify';\n@injectable()\nexport class FakeX {}",
    },
    {
      filename: 'libs/orders/ports/eslint.config.mjs',
      code: "import nx from '@nx/eslint-plugin';\nexport default [...nx.configs.base];\nfunction f() {}",
    },
  ],
  invalid: [
    // TD-0024 #6: class.
    {
      filename: PORT,
      code: 'export class X {}',
      errors: [{ message: message('codeInPorts', { construct: 'a class' }) }],
    },
    {
      filename: PORT,
      code: 'export abstract class X { abstract run(): void; }',
      errors: [code('a class')],
    },
    {
      filename: PORT,
      code: 'export const X = class {};',
      errors: [code('a class')],
    },
    // TD-0024 #6: @injectable, reported once through its class.
    {
      filename: PORT,
      code: '@injectable()\nexport class X {}',
      errors: [code('an @injectable class')],
    },
    {
      filename: PORT,
      code: '@di.injectable\nexport class X {}',
      errors: [code('an @injectable class')],
    },
    // TD-0024 #6: function.
    {
      filename: PORT,
      code: 'export function f() {}',
      errors: [code('a function')],
    },
    {
      filename: PORT,
      code: 'const f = function () {};',
      errors: [code('a function')],
    },
    {
      filename: PORT,
      code: 'export declare function f(): void;',
      errors: [code('a function')],
    },
    // TD-0024 #6: an import without `type` from a package.
    {
      filename: PORT,
      code: "import { ServiceToken } from '@tactical-ddd/core';",
      errors: [code("a value import of '@tactical-ddd/core'")],
    },
    {
      filename: PORT,
      code: "import { type A, B } from '@org/orders-contracts';",
      errors: [code("a value import of '@org/orders-contracts'")],
    },
    {
      filename: PORT,
      code: "import '@org/x';",
      errors: [code("a value import of '@org/x'")],
    },
    {
      filename: BARREL,
      code: "export * from '@org/orders-contracts';",
      errors: [code("a value import of '@org/orders-contracts'")],
    },
    {
      filename: BARREL,
      code: "export { X } from '@org/orders-contracts';",
      errors: [code("a value import of '@org/orders-contracts'")],
    },
    // TD-0024 #6 names no exemption: specs and testing files are checked.
    {
      filename: 'libs/orders/ports/src/lib/x.spec.ts',
      code: 'class Fake {}',
      errors: [code('a class')],
    },
    {
      filename: 'libs/orders/ports/src/lib/x.testing.ts',
      code: 'export class FakeX {}',
      errors: [code('a class')],
    },
    // TD-0017 #6, ports clause: any import from inversify, reported once.
    {
      filename: PORT,
      code: "import type { ServiceIdentifier } from 'inversify';",
      errors: [{ message: message('inversifyImport') }],
    },
    {
      filename: PORT,
      code: "import { type interfaces } from 'inversify';",
      errors: [INVERSIFY],
    },
    {
      filename: PORT,
      code: "import { injectable } from 'inversify';",
      errors: [INVERSIFY],
    },
    {
      filename: PORT,
      code: "import 'inversify';",
      errors: [INVERSIFY],
    },
    {
      filename: BARREL,
      code: "export * from 'inversify';",
      errors: [INVERSIFY],
    },
    // Both bullets, each on its own node.
    {
      filename: PORT,
      code: "import { injectable } from 'inversify';\n@injectable()\nexport class X {}",
      errors: [
        { ...INVERSIFY, line: 1 },
        { ...code('an @injectable class'), line: 3 },
      ],
    },
  ],
});
