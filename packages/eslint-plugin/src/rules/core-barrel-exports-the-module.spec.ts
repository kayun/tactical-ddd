import { renderGroup } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { coreBarrelExportsTheModule } from './core-barrel-exports-the-module.js';

const BARREL = 'libs/orders/core/src/index.ts';

const RECORD_OF = {
  moreThanTheModule: 'TD-0002',
  adapterInBarrel: 'TD-0017',
  interceptorInBarrel: 'TD-0027',
} as const;

type MessageId = keyof typeof RECORD_OF;

const MESSAGE_IDS: readonly MessageId[] = [
  'moreThanTheModule',
  'adapterInBarrel',
  'interceptorInBarrel',
];

/** The built message of `messageId`, with its placeholders filled in. */
function message(
  messageId: MessageId,
  data: Readonly<Record<string, string>>,
): string {
  return coreBarrelExportsTheModule.meta.messages[messageId].replace(
    /\{\{\s*(\w+)\s*\}\}/g,
    (_, key: string) => data[key] ?? '',
  );
}

/** An error whose text is asserted to start with the bullet's record. */
function error(
  messageId: MessageId,
  what: string,
): { messageId: MessageId; data: { what: string } } {
  const text = message(messageId, { what });
  expect(text.startsWith(`${RECORD_OF[messageId]}: `)).toBe(true);
  expect(text.match(/TD-\d{4}/g)).toEqual([RECORD_OF[messageId]]);
  return { messageId, data: { what } };
}

const INVALID = "export * from './lib/application/orders.facade';";

describe('core-barrel-exports-the-module', () => {
  it('points its docs at TD-0002', () => {
    expect(coreBarrelExportsTheModule.meta.docs?.url).toBe(
      recordUrl('TD-0002'),
    );
  });

  it('declares one message per bullet', () => {
    expect(
      Object.keys(coreBarrelExportsTheModule.meta.messages).sort(),
    ).toEqual(Object.keys(RECORD_OF).sort());
  });

  it.each(MESSAGE_IDS)(
    'cites only its record in %s, with a reason',
    (messageId) => {
      const record = RECORD_OF[messageId];
      const built = coreBarrelExportsTheModule.meta.messages[messageId];
      expect(built.match(/TD-\d{4}/g)).toEqual([record]);
      expect(built.startsWith(`${record}: `)).toBe(true);
      const [reason] = built.slice(`${record}: `.length).split(' — ');
      expect(reason?.trim()).not.toBe('');
    },
  );
});

ruleTester.run('core-barrel-exports-the-module', coreBarrelExportsTheModule, {
  valid: [
    // The barrel, module and facade `nx g @tactical-ddd/nx:domain` writes.
    ...renderGroup('domain-core'),
    ...renderGroup('domain-core', { esm: true }),
    {
      filename: BARREL,
      code: "export { ordersCoreModule, startOrders } from './lib/orders-core.module';",
    },
    {
      filename: BARREL,
      code: "export * as orders from './lib/orders-core.module.js';",
    },
    {
      filename: BARREL,
      code: "import { ordersCoreModule } from './lib/orders-core.module';\nexport { ordersCoreModule };",
    },
    // A default export of a name imported from the module is the module.
    {
      filename: BARREL,
      code: "import m from './lib/orders-core.module';\nexport default m;",
    },
    {
      filename: 'libs/orders/core-web/src/index.ts',
      code: "export * from './lib/orders-core.module';",
    },
    // A side-effect import is not an export.
    { filename: BARREL, code: "import './lib/polyfill';" },
    // Exempt files, files that are not the barrel and other layers.
    { filename: 'libs/orders/core/src/index.spec.ts', code: INVALID },
    { filename: 'libs/orders/core/src/orders.testing.ts', code: INVALID },
    { filename: 'libs/orders/core/src/lib/x.ts', code: INVALID },
    { filename: 'libs/orders/contracts/src/index.ts', code: INVALID },
    { filename: 'libs/orders/features/src/index.ts', code: INVALID },
  ],
  invalid: [
    // TD-0002 #4: `.facade`, `.use-case`, `.port`.
    {
      filename: BARREL,
      code: INVALID,
      errors: [error('moreThanTheModule', "'./lib/application/orders.facade'")],
    },
    {
      filename: BARREL,
      code: "export { PlaceOrderUseCase } from './lib/application/use-cases/place-order.use-case';",
      errors: [
        error(
          'moreThanTheModule',
          "'./lib/application/use-cases/place-order.use-case'",
        ),
      ],
    },
    {
      filename: BARREL,
      code: "export type { PaymentPort } from './lib/application/ports/payment.port';",
      errors: [
        error('moreThanTheModule', "'./lib/application/ports/payment.port'"),
      ],
    },
    // TD-0017 #3: `.repository`, `.resolver`.
    {
      filename: BARREL,
      code: "export * from './lib/infrastructure/orders.repository';",
      errors: [
        error('adapterInBarrel', "'./lib/infrastructure/orders.repository'"),
      ],
    },
    {
      filename: BARREL,
      code: "export * from './lib/infrastructure/resolvers/sign-in.resolver';",
      errors: [
        error(
          'adapterInBarrel',
          "'./lib/infrastructure/resolvers/sign-in.resolver'",
        ),
      ],
    },
    // TD-0027 #4: `.interceptor`.
    {
      filename: BARREL,
      code: "export { AuthInterceptor } from './lib/infrastructure/interceptors/auth.interceptor';",
      errors: [
        error(
          'interceptorInBarrel',
          "'./lib/infrastructure/interceptors/auth.interceptor'",
        ),
      ],
    },
    // TD-0002 #4: any other non-module export.
    {
      filename: BARREL,
      code: 'export const VERSION = 1;',
      errors: [error('moreThanTheModule', 'a local declaration')],
    },
    {
      filename: BARREL,
      code: 'export default class Orders {}',
      errors: [error('moreThanTheModule', 'a local default export')],
    },
    {
      filename: BARREL,
      code: 'export = {};',
      errors: [error('moreThanTheModule', 'a local export assignment')],
    },
    // A default export of an imported name is classified by its specifier.
    {
      filename: BARREL,
      code: "import X from './lib/a.facade';\nexport default X;",
      errors: [error('moreThanTheModule', "'./lib/a.facade'")],
    },
    {
      filename: BARREL,
      code: 'const x = 1;\nexport { x };',
      errors: [error('moreThanTheModule', 'the local x')],
    },
    {
      filename: BARREL,
      code: "export * from 'inversify';",
      errors: [error('moreThanTheModule', "'inversify'")],
    },
    {
      filename: BARREL,
      code: "export * from './lib/domain/order';",
      errors: [error('moreThanTheModule', "'./lib/domain/order'")],
    },
    // A local export of an imported name is classified by its specifier.
    {
      filename: BARREL,
      code: "export { AuthInterceptor };\nimport { AuthInterceptor } from './lib/auth.interceptor.js';",
      errors: [error('interceptorInBarrel', "'./lib/auth.interceptor.js'")],
    },
    // ESM specifiers end in `.js`.
    {
      filename: BARREL,
      code: "export * from './lib/orders-core.module.js';\nexport * from './lib/application/orders.facade.js';\nexport * from './lib/infrastructure/orders.repository.js';",
      errors: [
        {
          ...error('moreThanTheModule', "'./lib/application/orders.facade.js'"),
          line: 2,
        },
        {
          ...error(
            'adapterInBarrel',
            "'./lib/infrastructure/orders.repository.js'",
          ),
          line: 3,
        },
      ],
    },
    // A platform `core` library.
    {
      filename: 'libs/orders/core-web/src/index.ts',
      code: INVALID,
      errors: [error('moreThanTheModule', "'./lib/application/orders.facade'")],
    },
  ],
});
