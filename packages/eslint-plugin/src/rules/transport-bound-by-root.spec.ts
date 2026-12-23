import {
  renderGroup,
  type InfrastructurePlatform,
} from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { transportBoundByRoot } from './transport-bound-by-root.js';

const PLATFORMS: readonly InfrastructurePlatform[] = ['node', 'web', 'native'];

const SHARED_MODULE = 'libs/shared/infrastructure/src/lib/x.module.ts';
const CORE_MODULE = 'libs/orders/core/src/lib/orders-core.module.ts';
const MODULE_SPEC = 'libs/orders/core/src/lib/orders-core.module.spec.ts';

const SHARED_INFRASTRUCTURE = renderGroup('shared-infrastructure');
const COMPOSITION_ROOT = renderGroup('composition-root');

const TRANSPORT_BIND = `import { HttpTransport } from '@org/shared-contracts';
import { FetchHttpTransport } from './fetch-http-transport.adapter';
bind(HttpTransport.$).to(FetchHttpTransport).inSingletonScope();`;

const CONFIG_DOUBLE = `import { FetchHttpTransportConfigPort } from '@org/shared-infrastructure';
container.bind(FetchHttpTransportConfigPort.$).toConstantValue({ baseUrl: '/' });`;

const TRANSPORT_DOUBLE = `import { HttpTransport } from '@org/shared-contracts';
container.bind(HttpTransport.$).toConstantValue({ send: jest.fn() });`;

const error = (token: string) =>
  ({ messageId: 'transportBoundOutsideRoot', data: { token } }) as const;

describe('transport-bound-by-root', () => {
  it('points its docs at TD-0026', () => {
    expect(transportBoundByRoot.meta.docs?.url).toBe(recordUrl('TD-0026'));
  });

  it('cites TD-0026 and no other record', () => {
    const message =
      transportBoundByRoot.meta.messages.transportBoundOutsideRoot;
    expect(message.startsWith('TD-0026: ')).toBe(true);
    expect(message.match(/TD-\d{4}/g)).toEqual(['TD-0026']);
  });

  it('declares one message for its one bullet', () => {
    expect(Object.keys(transportBoundByRoot.meta.messages)).toEqual([
      'transportBoundOutsideRoot',
    ]);
  });

  it('is checked against the adapter spec that binds a config double', () => {
    const spec = SHARED_INFRASTRUCTURE.find((file) =>
      file.filename.endsWith('fetch-http-transport.adapter.spec.ts'),
    );
    expect(spec?.code).toContain(
      'FetchHttpTransportConfigPort.$).toConstantValue',
    );
  });

  it('is checked against the composition root that binds the transport', () => {
    const root = COMPOSITION_ROOT.find((file) =>
      file.filename.endsWith('src/composition-root.ts'),
    );
    expect(root?.code).toContain('bind(HttpTransport.$)');
  });
});

ruleTester.run('transport-bound-by-root', transportBoundByRoot, {
  valid: [
    ...COMPOSITION_ROOT,
    ...renderGroup('composition-root-spec'),
    ...SHARED_INFRASTRUCTURE,
    ...PLATFORMS.flatMap((platform) =>
      renderGroup('shared-infrastructure-platform', { platform }),
    ),
    ...PLATFORMS.flatMap((platform) =>
      renderGroup('domain-infrastructure', { platform }),
    ),
    ...renderGroup('config-port'),
    // toConstantValue doubles in a module spec and an application spec.
    { filename: MODULE_SPEC, code: CONFIG_DOUBLE },
    { filename: MODULE_SPEC, code: TRANSPORT_DOUBLE },
    { filename: 'apps/web/src/composition-root.spec.ts', code: CONFIG_DOUBLE },
    {
      filename: 'apps/web/src/composition-root.spec.ts',
      code: TRANSPORT_DOUBLE,
    },
    // The ESLint config is never checked.
    {
      filename: 'libs/shared/infrastructure/eslint.config.mjs',
      code: TRANSPORT_BIND,
    },
  ],
  invalid: [
    {
      filename: SHARED_MODULE,
      code: TRANSPORT_BIND,
      errors: [error('HttpTransport')],
    },
    {
      filename: SHARED_MODULE,
      code: CONFIG_DOUBLE,
      errors: [error('FetchHttpTransportConfigPort')],
    },
    {
      filename: CORE_MODULE,
      code: TRANSPORT_BIND,
      errors: [error('HttpTransport')],
    },
    {
      filename: 'apps/web/src/main.ts',
      code: TRANSPORT_BIND,
      errors: [error('HttpTransport')],
    },
    // A spec binding something other than a constant is not a double.
    {
      filename: MODULE_SPEC,
      code: `import { HttpTransport } from '@org/shared-contracts';
container.bind(HttpTransport.$).to(FakeTransport);`,
      errors: [error('HttpTransport')],
    },
    // The bullet names no *.testing.* file.
    {
      filename: 'libs/shared/infrastructure/src/lib/transport.testing.ts',
      code: TRANSPORT_DOUBLE,
      errors: [error('HttpTransport')],
    },
    {
      filename: SHARED_MODULE,
      code: `import { HttpTransport as T } from '@org/shared-contracts';
bind(T.$).to(FetchHttpTransport);`,
      errors: [error('HttpTransport')],
    },
  ],
});
