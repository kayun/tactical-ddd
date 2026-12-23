import {
  renderGroup,
  type FeaturesPreset,
  type InfrastructurePlatform,
} from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { bindOwnFacadeOnly } from './bind-own-facade-only.js';

const PRESETS: readonly FeaturesPreset[] = ['react', 'vue', 'lit'];
const PLATFORMS: readonly InfrastructurePlatform[] = ['node', 'web', 'native'];

const FOREIGN_BIND = `import { ContainerModule } from 'inversify';
import { PaymentsFacade } from 'payments-contracts';
import { CorePaymentsFacade } from './payments.facade';
export const ordersCoreModule = new ContainerModule((options) => {
  options.bind(PaymentsFacade.$).to(CorePaymentsFacade).inSingletonScope();
});`;

const FOREIGN_DOUBLE = `import { Container } from 'inversify';
import { PaymentsFacade } from 'payments-contracts';
export function container(): Container {
  const container = new Container();
  container.bind(PaymentsFacade.$).toConstantValue({});
  return container;
}`;

describe('bind-own-facade-only', () => {
  it('points its docs at TD-0017', () => {
    expect(bindOwnFacadeOnly.meta.docs?.url).toBe(recordUrl('TD-0017'));
  });

  it('cites TD-0017 and no other record', () => {
    const message = bindOwnFacadeOnly.meta.messages.foreignFacadeBound;
    expect(message.startsWith('TD-0017: ')).toBe(true);
    expect(message.match(/TD-\d{4}/g)).toEqual(['TD-0017']);
  });

  it('declares one message for its one bullet', () => {
    expect(Object.keys(bindOwnFacadeOnly.meta.messages)).toEqual([
      'foreignFacadeBound',
    ]);
  });
});

ruleTester.run('bind-own-facade-only', bindOwnFacadeOnly, {
  valid: [
    // The core module binds its own facade; the module spec builds a container.
    ...renderGroup('domain-core'),
    ...renderGroup('domain-interceptor'),
    ...PRESETS.flatMap((preset) => renderGroup('domain-features', { preset })),
    ...PLATFORMS.flatMap((platform) =>
      renderGroup('shared-infrastructure-platform', { platform }),
    ),
    // An application is not a library module.
    ...renderGroup('composition-root'),
    // A kebab-case context binds its PascalCase facade.
    {
      filename: 'libs/order-history/core/src/lib/order-history-core.module.ts',
      code: `import { OrderHistoryFacade } from 'order-history-contracts';
options.bind(OrderHistoryFacade.$).to(CoreOrderHistoryFacade);`,
    },
    // A spec and a *.testing.ts file bind doubles of other facades.
    {
      filename: 'libs/orders/core/src/lib/orders-core.module.spec.ts',
      code: FOREIGN_DOUBLE,
    },
    {
      filename: 'libs/orders/core/src/lib/orders.testing.ts',
      code: FOREIGN_DOUBLE,
    },
    // An ESLint config, a file outside src/ and an unscoped library.
    {
      filename: 'libs/orders/core/eslint.config.mjs',
      code: FOREIGN_BIND,
    },
    {
      filename: 'libs/orders/core/jest.config.ts',
      code: FOREIGN_BIND,
    },
    {
      filename: 'libs/x/src/lib/x.module.ts',
      code: FOREIGN_BIND,
    },
    // A token that is not a facade's.
    {
      filename: 'libs/orders/core/src/lib/orders-core.module.ts',
      code: `import { PaymentsPort } from 'payments-ports';
options.bind(PaymentsPort.$).to(Adapter);`,
    },
  ],
  invalid: [
    {
      filename: 'libs/orders/core/src/lib/orders-core.module.ts',
      code: FOREIGN_BIND,
      errors: [
        { messageId: 'foreignFacadeBound', data: { facade: 'PaymentsFacade' } },
      ],
    },
    {
      filename: 'libs/orders/core/src/lib/orders-core.module.ts',
      code: `import { PaymentsFacade as P } from 'payments-contracts';
options.bind(P.$).to(CorePaymentsFacade);`,
      errors: [
        { messageId: 'foreignFacadeBound', data: { facade: 'PaymentsFacade' } },
      ],
    },
    // A shared library binds no facade at all.
    {
      filename: 'libs/shared/infrastructure/src/lib/x.module.ts',
      code: `import { OrdersFacade } from 'orders-contracts';
bind(OrdersFacade.$).to(CoreOrdersFacade);`,
      errors: [
        { messageId: 'foreignFacadeBound', data: { facade: 'OrdersFacade' } },
      ],
    },
    {
      filename:
        'libs/order-history/features/src/lib/order-history-features.module.ts',
      code: `import { OrdersFacade } from 'orders-contracts';
options.bind(OrdersFacade.$).toConstantValue(facade);`,
      errors: [
        { messageId: 'foreignFacadeBound', data: { facade: 'OrdersFacade' } },
      ],
    },
  ],
});
