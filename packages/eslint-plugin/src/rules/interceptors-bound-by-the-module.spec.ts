import {
  renderGroup,
  type FeaturesPreset,
  type InfrastructurePlatform,
} from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { interceptorsBoundByTheModule } from './interceptors-bound-by-the-module.js';

const PRESETS: readonly FeaturesPreset[] = ['react', 'vue', 'lit'];
const PLATFORMS: readonly InfrastructurePlatform[] = ['node', 'web', 'native'];

const MODULE_BIND = `import { ContainerModule } from 'inversify';
import { HttpInterceptor } from 'shared-contracts';
import { AuthInterceptor } from './infrastructure/interceptors/auth.interceptor';
export const ordersCoreModule = new ContainerModule((options) => {
  options.bind(HttpInterceptor.$).to(AuthInterceptor).inSingletonScope();
});`;

const ROOT_BIND = `import { Container } from 'inversify';
import { HttpInterceptor } from 'shared-contracts';
import { SessionInterceptor } from './session.interceptor';
const container = new Container();
container.bind(HttpInterceptor.$).to(SessionInterceptor).inSingletonScope();`;

const SHARED_INFRASTRUCTURE = renderGroup('shared-infrastructure');

describe('interceptors-bound-by-the-module', () => {
  it('points its docs at TD-0027', () => {
    expect(interceptorsBoundByTheModule.meta.docs?.url).toBe(
      recordUrl('TD-0027'),
    );
  });

  it('cites TD-0027 and no other record', () => {
    const message =
      interceptorsBoundByTheModule.meta.messages.interceptorBoundOutsideModule;
    expect(message.startsWith('TD-0027: ')).toBe(true);
    expect(message.match(/TD-\d{4}/g)).toEqual(['TD-0027']);
  });

  it('declares one message for its one bullet', () => {
    expect(Object.keys(interceptorsBoundByTheModule.meta.messages)).toEqual([
      'interceptorBoundOutsideModule',
    ]);
  });

  it('is checked against the fetch-transport spec that binds HttpInterceptor.$', () => {
    const spec = SHARED_INFRASTRUCTURE.find((file) =>
      file.filename.endsWith('fetch-http-transport.adapter.spec.ts'),
    );
    expect(spec?.code).toContain('bind(HttpInterceptor.$)');
  });
});

const error = { messageId: 'interceptorBoundOutsideModule' } as const;

ruleTester.run(
  'interceptors-bound-by-the-module',
  interceptorsBoundByTheModule,
  {
    valid: [
      ...renderGroup('domain-core'),
      ...renderGroup('domain-interceptor'),
      ...PRESETS.flatMap((preset) =>
        renderGroup('domain-features', { preset }),
      ),
      ...renderGroup('composition-root'),
      ...renderGroup('composition-root-spec'),
      ...PLATFORMS.flatMap((platform) =>
        renderGroup('shared-infrastructure-platform', { platform }),
      ),
      ...SHARED_INFRASTRUCTURE,
      // The binding `nx g @tactical-ddd/nx:interceptor --domain` appends.
      {
        filename: 'libs/orders/core/src/lib/orders-core.module.ts',
        code: MODULE_BIND,
      },
      // A core library with a platform suffix.
      {
        filename: 'libs/orders/core-web/src/lib/orders-core.module.ts',
        code: MODULE_BIND,
      },
      // The composition root binds a business-agnostic interceptor.
      {
        filename: 'apps/web/src/composition-root.ts',
        code: ROOT_BIND,
      },
      // A spec, a *.testing.ts file, an ESLint config and a non-src file.
      {
        filename: 'libs/orders/features/src/lib/orders-features.module.spec.ts',
        code: ROOT_BIND,
      },
      {
        filename: 'libs/orders/core/src/lib/orders.testing.ts',
        code: ROOT_BIND,
      },
      {
        filename: 'libs/orders/core/eslint.config.mjs',
        code: ROOT_BIND,
      },
      {
        filename: 'libs/orders/core/jest.config.ts',
        code: ROOT_BIND,
      },
      // Another token is not this rule's.
      {
        filename: 'libs/orders/core/src/lib/application/x.ts',
        code: `import { HttpTransport } from 'shared-contracts';
container.bind(HttpTransport.$).to(FetchHttpTransport);`,
      },
    ],
    invalid: [
      {
        filename: 'libs/orders/core/src/lib/application/x.ts',
        code: ROOT_BIND,
        errors: [error],
      },
      {
        filename: 'libs/orders/core/src/lib/infrastructure/x.module.ts',
        code: MODULE_BIND,
        errors: [error],
      },
      {
        filename: 'libs/orders/features/src/lib/orders-features.module.ts',
        code: MODULE_BIND,
        errors: [error],
      },
      {
        filename: 'libs/shared/infrastructure/src/lib/x.module.ts',
        code: MODULE_BIND,
        errors: [error],
      },
      {
        filename: 'apps/web/src/main.ts',
        code: ROOT_BIND,
        errors: [error],
      },
      // A -core.module.ts outside src/lib/ is not the core module.
      {
        filename: 'libs/orders/core/src/orders-core.module.ts',
        code: MODULE_BIND,
        errors: [error],
      },
      {
        filename: 'libs/orders/core/src/lib/application/x.ts',
        code: `import { HttpInterceptor as I } from 'shared-contracts';
bind(I.$).to(AuthInterceptor);`,
        errors: [error],
      },
    ],
  },
);
