import { renderGroup } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { contractsTypesOnly } from './contracts-types-only.js';

const RECORDS = {
  valueImportFromKernel: 'TD-0001',
  inversifyValueImport: 'TD-0001',
  inversifyTypeImport: 'TD-0017',
  classOrFunction: 'TD-0001',
  numericOrHelperEnum: 'TD-0001',
  valueObjectInContracts: 'TD-0011',
} as const;

describe('contracts-types-only', () => {
  it('points its docs at TD-0001', () => {
    expect(contractsTypesOnly.meta.docs?.url).toBe(recordUrl('TD-0001'));
  });

  it.each(Object.entries(RECORDS))(
    '%s cites %s and no other record',
    (id, record) => {
      const messages: Readonly<Record<string, string>> =
        contractsTypesOnly.meta.messages;
      const message = messages[id] ?? '';
      expect(message.match(/TD-\d{4}/g)).toEqual([record]);
      expect(message.startsWith(`${record}: `)).toBe(true);
      expect(message.slice(`${record}: `.length).trim()).not.toBe('');
    },
  );

  it('declares one message per cited bullet', () => {
    expect(Object.keys(contractsTypesOnly.meta.messages).sort()).toEqual(
      Object.keys(RECORDS).sort(),
    );
  });

  it('accepts at least one rendered template of each contracts group', () => {
    expect(renderGroup('domain-contracts').length).toBeGreaterThan(0);
    expect(renderGroup('shared-contracts').length).toBeGreaterThan(0);
  });
});

const ORDERS = 'libs/orders/contracts/src/lib/orders.contract.ts';
const SHARED = 'libs/shared/contracts/src/lib/http-error.ts';

function rendered(
  templates: readonly { code: string; filename: string }[],
): { code: string; filename: string }[] {
  return templates.map(({ code, filename }) => ({ code, filename }));
}

ruleTester.run('contracts-types-only', contractsTypesOnly, {
  valid: [
    {
      filename: ORDERS,
      code: "export enum OrderStatus { Open = 'open', Closed = 'closed' }",
    },
    {
      filename: ORDERS,
      code: "export const enum Kind { A = 'a' }",
    },
    {
      filename: ORDERS,
      code: 'export type OrderId = string;\nexport interface Order { readonly id: OrderId; total(): number; }',
    },
    {
      filename: ORDERS,
      code: "import type { ServiceToken } from '@tactical-ddd/core';\nexport interface OrdersFacade { load(): void; }\nexport const OrdersFacade = Symbol.for('orders/OrdersFacade') as ServiceToken<OrdersFacade>;",
    },
    {
      filename: ORDERS,
      code: "import type { ServiceToken } from '@tactical-ddd/core';\nexport interface OrdersFacade { load(): void; }\nexport const OrdersFacade = { $: Symbol.for('orders/OrdersFacade') as ServiceToken<OrdersFacade> };",
    },
    {
      filename: SHARED,
      code: "export type { HttpError } from '@tactical-ddd/core';",
    },
    {
      filename: SHARED,
      code: "import { type Loadable, type ServiceToken } from '@tactical-ddd/core';\nexport type X = Loadable<ServiceToken<string>>;",
    },
    {
      filename: SHARED,
      code: "export { type HttpError } from '@tactical-ddd/core';",
    },
    {
      filename: 'libs/orders/contracts/src/index.ts',
      code: "export * from './lib/orders.contract';",
    },
    {
      filename: ORDERS,
      code: 'export type Mapper = (value: string) => number;',
    },
    {
      filename: ORDERS,
      code: "import { BillingFacade } from '@org/billing-contracts';\nexport type X = BillingFacade;",
    },
    {
      filename: ORDERS,
      code: "import { Container } from '@inversifyjs/container';\nexport type X = Container;",
    },
    {
      filename: ORDERS,
      code: 'export namespace Orders { export type Id = string; }',
    },
    {
      filename: ORDERS,
      code: 'declare global { interface Window { orders: string } }',
    },
    {
      filename: ORDERS,
      code: 'enum Mixed { A = OTHER, B = `b` }',
    },
    {
      filename: 'libs/orders/contracts/src/lib/orders.contract.spec.ts',
      code: "import { injectable } from 'inversify';\nclass Fake {}\nfunction f() {}",
    },
    {
      filename: 'libs/orders/core/src/lib/domain/x.ts',
      code: "import { injectable } from 'inversify';\nimport { ValueObject } from '@tactical-ddd/core';\nexport class Pin extends ValueObject<{ v: string }> {}\nenum N { A }",
    },
    {
      filename: 'libs/orders/contracts/jest.config.ts',
      code: 'export default { displayName: "x" };\nfunction f() {}',
    },
    {
      filename: 'libs/orders/contracts/eslint.config.mjs',
      code: 'export default [];\nfunction f() {}',
    },
    ...rendered(renderGroup('domain-contracts')),
    ...rendered(renderGroup('domain-contracts', { esm: true })),
    ...rendered(renderGroup('shared-contracts')),
    ...rendered(renderGroup('shared-contracts', { esm: true })),
  ],
  invalid: [
    // TD-0001 #1, lint half: a value import from the kernel.
    {
      filename: ORDERS,
      code: "import { ValueObject } from '@tactical-ddd/core';",
      errors: [{ messageId: 'valueImportFromKernel' }],
    },
    {
      filename: SHARED,
      code: "export { HttpError } from '@tactical-ddd/core';",
      errors: [{ messageId: 'valueImportFromKernel' }],
    },
    {
      filename: SHARED,
      code: "export * from '@tactical-ddd/core';",
      errors: [{ messageId: 'valueImportFromKernel' }],
    },
    {
      filename: ORDERS,
      code: "import { type ServiceToken, ValueObject } from '@tactical-ddd/core';",
      errors: [{ messageId: 'valueImportFromKernel' }],
    },
    // TD-0001 #2: a value import of inversify.
    {
      filename: ORDERS,
      code: "import { injectable } from 'inversify';",
      errors: [{ messageId: 'inversifyValueImport' }],
    },
    {
      filename: 'libs/orders/contracts-web/src/lib/x.ts',
      code: "import 'inversify';",
      errors: [{ messageId: 'inversifyValueImport' }],
    },
    // TD-0017 #6, contracts clause: a type-only import from inversify.
    {
      filename: ORDERS,
      code: "import type { ServiceIdentifier } from 'inversify';",
      errors: [{ messageId: 'inversifyTypeImport' }],
    },
    {
      filename: ORDERS,
      code: "import { type interfaces } from 'inversify';",
      errors: [{ messageId: 'inversifyTypeImport' }],
    },
    // TD-0001 #3: the class or function keyword.
    {
      filename: ORDERS,
      code: 'class Order {}',
      errors: [{ messageId: 'classOrFunction' }],
    },
    {
      filename: ORDERS,
      code: 'export abstract class Order { abstract total(): number; }',
      errors: [{ messageId: 'classOrFunction' }],
    },
    {
      filename: ORDERS,
      code: 'export function total(): number { return 0; }',
      errors: [{ messageId: 'classOrFunction' }],
    },
    {
      filename: ORDERS,
      code: 'export const f = function () { return 0; };',
      errors: [{ messageId: 'classOrFunction' }],
    },
    {
      filename: ORDERS,
      code: 'export declare function total(): number;',
      errors: [{ messageId: 'classOrFunction' }],
    },
    {
      filename: ORDERS,
      code: 'export declare class Order {}',
      errors: [{ messageId: 'classOrFunction' }],
    },
    {
      filename: ORDERS,
      code: "import type { ValueObject } from '@tactical-ddd/core';\nclass Pin extends ValueObject<{ v: string }> {}",
      errors: [{ messageId: 'classOrFunction' }],
    },
    // TD-0001 #4: a numeric enum member, or an enum merged with helpers.
    {
      filename: ORDERS,
      code: 'export enum S { A }',
      errors: [{ messageId: 'numericOrHelperEnum' }],
    },
    {
      filename: ORDERS,
      code: "export enum S { A = 1, B = -2, C = 'c' }",
      errors: [
        { messageId: 'numericOrHelperEnum', column: 17 },
        { messageId: 'numericOrHelperEnum', column: 24 },
      ],
    },
    {
      filename: ORDERS,
      code: "export enum S { A = 'a' }\nexport namespace S { export function parse(v: string): S { return v as S; } }",
      errors: [
        { messageId: 'numericOrHelperEnum', line: 2, column: 8 },
        { messageId: 'classOrFunction', line: 2, column: 29 },
      ],
    },
    // TD-0011 #7, lint half: a value object exported from contracts.
    {
      filename: ORDERS,
      code: "import type { ValueObject } from '@tactical-ddd/core';\nexport class Pin extends ValueObject<{ v: string }> {}",
      errors: [{ messageId: 'valueObjectInContracts' }],
    },
    {
      filename: ORDERS,
      code: "import type * as td from '@tactical-ddd/core';\nclass Pin extends td.ValueObject<{ v: string }> {}\nexport { Pin };",
      errors: [{ messageId: 'valueObjectInContracts' }],
    },
    {
      filename: ORDERS,
      code: "import type { ValueObject } from '@tactical-ddd/core';\nexport const Pin = class extends ValueObject<{ v: string }> {};",
      errors: [{ messageId: 'valueObjectInContracts' }],
    },
    {
      filename: ORDERS,
      code: "import type { ValueObject } from '@tactical-ddd/core';\nclass Pin extends ValueObject<{ v: string }> {}\nexport default Pin;",
      errors: [{ messageId: 'valueObjectInContracts' }],
    },
    {
      filename: ORDERS,
      code: "import type { ValueObject } from '@tactical-ddd/core';\nexport default class extends ValueObject<{ v: string }> {}",
      errors: [{ messageId: 'valueObjectInContracts' }],
    },
    // TD-0001 names no exemption for test doubles: a `*.testing.*` file of a
    // contracts library is checked like any other source file.
    {
      filename: 'libs/orders/contracts/src/lib/orders.testing.ts',
      code: 'export class FakeOrders {}\nexport function make() {}',
      errors: [
        { messageId: 'classOrFunction' },
        { messageId: 'classOrFunction' },
      ],
    },
  ],
});
