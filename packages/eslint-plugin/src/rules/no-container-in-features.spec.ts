import {
  renderGroup,
  type FeaturesPreset,
} from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { noContainerInFeatures } from './no-container-in-features.js';

const PRESETS: readonly FeaturesPreset[] = ['react', 'vue', 'lit'];

const HOOK = 'libs/orders/features/src/lib/hooks/use-orders-facade.ts';
const MODULE = 'libs/orders/features/src/lib/orders-features.module.ts';

describe('no-container-in-features', () => {
  it('points its docs at TD-0017', () => {
    expect(noContainerInFeatures.meta.docs?.url).toBe(recordUrl('TD-0017'));
  });

  it('cites TD-0017 and no other record', () => {
    const message = noContainerInFeatures.meta.messages.containerCallInFeatures;
    expect(message.startsWith('TD-0017: ')).toBe(true);
    expect(message.match(/TD-\d{4}/g)).toEqual(['TD-0017']);
  });

  it('declares one message for its one bullet', () => {
    expect(Object.keys(noContainerInFeatures.meta.messages)).toEqual([
      'containerCallInFeatures',
    ]);
  });
});

const error = { messageId: 'containerCallInFeatures' } as const;

const CONTAINER_CALLS = `container.load(ordersFeaturesModule);
container.get(OrdersFacade.$);`;

ruleTester.run('no-container-in-features', noContainerInFeatures, {
  valid: [
    // Module, hook/composable/controller and module spec of every preset.
    ...PRESETS.flatMap((preset) => renderGroup('domain-features', { preset })),
    // A useContainer selector.
    {
      filename: HOOK,
      code: `import { useContainer } from '@tactical-ddd/react';
export const useOrders = () => useContainer((container) => container.get(OrdersFacade.$));`,
    },
    {
      filename: HOOK,
      code: `export const useOrders = () =>
  useContainer(function (container) {
    return [A, B].map((token) => container.get(token));
  });`,
    },
    // The sibling module spec loads the module.
    {
      filename: 'libs/orders/features/src/lib/orders-features.module.spec.ts',
      code: `import { Container } from 'inversify';
const container = new Container();
container.load(ordersFeaturesModule);
container.get(OrdersFacade.$);`,
    },
    // .get( and .load( on something that is not a container.
    {
      filename: HOOK,
      code: `const cache = new Map<string, number>();
export const hit = cache.get('a');
export const page = loader.load(1);`,
    },
    // Another layer.
    {
      filename: 'libs/orders/core/src/lib/orders.module.ts',
      code: `options.bind(X).toDynamicValue(() => 1);`,
    },
    // A computed member is not the call the bullet names.
    {
      filename: HOOK,
      code: `container['get'](X);`,
    },
    // A *.testing.ts helper, an ESLint config (beside or under src/) and a
    // features file outside src/ are not checked.
    ...[
      'libs/orders/features/src/lib/orders.testing.ts',
      'libs/orders/features/eslint.config.mjs',
      'libs/orders/features/src/eslint.config.mjs',
      'libs/orders/features/vite.config.ts',
    ].map((filename) => ({ filename, code: CONTAINER_CALLS })),
  ],
  invalid: [
    {
      filename: 'libs/orders/features/src/lib/load.ts',
      code: `container.load(ordersFeaturesModule);`,
      errors: [error],
    },
    {
      filename: MODULE,
      code: `import { ContainerModule } from 'inversify';
export const ordersFeaturesModule = new ContainerModule((options) => {
  options.bind(CheckoutFlow).toDynamicValue(() => new CheckoutFlow());
});`,
      errors: [error],
    },
    {
      filename: 'libs/orders/features/src/lib/facade.ts',
      code: `export const facade = container.get(OrdersFacade.$);`,
      errors: [error],
    },
    {
      filename: HOOK,
      code: `export const useOrders = () => useContainer().get(OrdersFacade.$);`,
      errors: [error],
    },
    {
      filename: HOOK,
      code: `export const facade = appContainer.get(OrdersFacade.$);
class Holder { f() { return this.container.get(X); } }`,
      errors: [error, error],
    },
    // A second argument of useContainer is not its selector.
    {
      filename: HOOK,
      code: `useContainer(select, () => container.get(X));`,
      errors: [error],
    },
  ],
});
