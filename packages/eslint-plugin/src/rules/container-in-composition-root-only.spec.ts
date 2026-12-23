import {
  renderGroup,
  type FeaturesPreset,
  type InfrastructurePlatform,
} from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { containerInCompositionRootOnly } from './container-in-composition-root-only.js';

const PRESETS: readonly FeaturesPreset[] = ['react', 'vue', 'lit'];
const PLATFORMS: readonly InfrastructurePlatform[] = ['node', 'web', 'native'];

const NEW_CONTAINER = `import { Container } from 'inversify';
export const container = new Container();`;

describe('container-in-composition-root-only', () => {
  it('points its docs at TD-0017', () => {
    expect(containerInCompositionRootOnly.meta.docs?.url).toBe(
      recordUrl('TD-0017'),
    );
  });

  it('cites TD-0017 and no other record', () => {
    const message =
      containerInCompositionRootOnly.meta.messages.containerOutsideRoot;
    expect(message.startsWith('TD-0017: ')).toBe(true);
    expect(message.match(/TD-\d{4}/g)).toEqual(['TD-0017']);
  });

  it('declares one message for its one bullet', () => {
    expect(Object.keys(containerInCompositionRootOnly.meta.messages)).toEqual([
      'containerOutsideRoot',
    ]);
  });
});

const error = { messageId: 'containerOutsideRoot' } as const;

ruleTester.run(
  'container-in-composition-root-only',
  containerInCompositionRootOnly,
  {
    valid: [
      // The application's composition root and its spec.
      ...renderGroup('composition-root'),
      ...renderGroup('composition-root-spec'),
      // Core: module, facade, barrel and the module spec's own container.
      ...renderGroup('domain-core'),
      ...PRESETS.flatMap((preset) =>
        renderGroup('domain-features', { preset }),
      ),
      ...PLATFORMS.flatMap((platform) => [
        ...renderGroup('domain-infrastructure', { platform }),
        ...renderGroup('shared-infrastructure-platform', { platform }),
      ]),
      // A *.testing.ts file may build its own container.
      {
        filename: 'libs/orders/core/src/lib/orders.testing.ts',
        code: NEW_CONTAINER,
      },
      // An ESLint config is not checked, beside or under src/.
      {
        filename: 'libs/orders/core/eslint.config.mjs',
        code: NEW_CONTAINER,
      },
      {
        filename: 'libs/orders/core/src/eslint.config.mjs',
        code: NEW_CONTAINER,
      },
      // A Container that is not inversify's.
      {
        filename: 'libs/orders/core/src/lib/application/x.ts',
        code: `import { Container } from './container';
export const box = new Container();`,
      },
      // A type-only import binds no value.
      {
        filename: 'libs/orders/core/src/lib/application/x.ts',
        code: `import type { Container } from 'inversify';
export type Box = Container;`,
      },
    ],
    invalid: [
      {
        filename: 'libs/orders/core/src/lib/application/place-order.ts',
        code: NEW_CONTAINER,
        errors: [error],
      },
      {
        filename: 'libs/orders/features/src/lib/orders-features.module.ts',
        code: NEW_CONTAINER,
        errors: [error],
      },
      {
        filename: 'apps/web/src/main.ts',
        code: NEW_CONTAINER,
        errors: [error],
      },
      {
        filename: 'libs/orders/core/src/lib/application/place-order.ts',
        code: `import { Container as C } from 'inversify';
export const container = new C({ defaultScope: 'Singleton' });`,
        errors: [error],
      },
      {
        filename: 'libs/shared/utils/src/lib/x.ts',
        code: `import * as inversify from 'inversify';
export const container = new inversify.Container();`,
        errors: [error],
      },
      // A composition-root.ts outside an application's src/ is not the root.
      {
        filename: 'libs/orders/core/src/composition-root.ts',
        code: NEW_CONTAINER,
        errors: [error],
      },
    ],
  },
);
