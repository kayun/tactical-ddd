import {
  renderGroup,
  type InfrastructurePlatform,
} from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { configPortBoundByRoot } from './config-port-bound-by-root.js';

const PLATFORMS: readonly InfrastructurePlatform[] = ['node', 'web', 'native'];

const CORE_MODULE = 'libs/orders/core/src/lib/orders-core.module.ts';
const SHARED_MODULE = 'libs/shared/infrastructure/src/lib/x.module.ts';

type MessageId = keyof typeof configPortBoundByRoot.meta.messages;

const RECORD_OF: Readonly<Record<MessageId, string>> = {
  configPortBoundBySharedModule: 'TD-0005',
  configPortBoundByLibraryModule: 'TD-0025',
};

/** One report; its built text is checked to start with the bullet's record. */
function error(
  messageId: MessageId,
  port: string,
): { messageId: MessageId; data: { port: string } } {
  const text = configPortBoundByRoot.meta.messages[messageId];
  expect(text.startsWith(`${RECORD_OF[messageId]}: `)).toBe(true);
  return { messageId, data: { port } };
}

const TD_0025 = (port = 'PaymentConfigPort') =>
  error('configPortBoundByLibraryModule', port);
const TD_0005 = (port = 'MailerConfigPort') =>
  error('configPortBoundBySharedModule', port);

const PAYMENT_BIND = `import { ContainerModule } from 'inversify';
import { PaymentConfigPort } from 'orders-ports';
export const ordersCoreModule = new ContainerModule((options) => {
  options.bind(PaymentConfigPort.$).toConstantValue({ url: '/pay' });
});`;

const PAYMENT_DOUBLE = `import { Container } from 'inversify';
import { PaymentConfigPort } from 'orders-ports';
const container = new Container();
container.bind(PaymentConfigPort.$).toConstantValue({ url: '/pay' });`;

const MAILER_BIND = `import { MailerConfigPort } from './mailer.config.port';
bind(MailerConfigPort.$).toConstantValue({ host: 'smtp' });`;

describe('config-port-bound-by-root', () => {
  it('points its docs at TD-0025', () => {
    expect(configPortBoundByRoot.meta.docs?.url).toBe(recordUrl('TD-0025'));
  });

  it.each(Object.entries(RECORD_OF))(
    '%s cites %s and no other record, with a reason',
    (messageId, record) => {
      const built = configPortBoundByRoot.meta.messages[messageId as MessageId];
      expect(built.match(/TD-\d{4}/g)).toEqual([record]);
      const [reason] = built.slice(`${record}: `.length).split(' — ');
      expect(reason?.trim()).not.toBe('');
    },
  );

  it('declares one message per bullet', () => {
    expect(Object.keys(configPortBoundByRoot.meta.messages)).toEqual([
      'configPortBoundBySharedModule',
      'configPortBoundByLibraryModule',
    ]);
  });
});

ruleTester.run('config-port-bound-by-root', configPortBoundByRoot, {
  valid: [
    ...renderGroup('config-port'),
    ...PLATFORMS.flatMap((platform) =>
      renderGroup('domain-infrastructure', { platform }),
    ),
    ...renderGroup('shared-infrastructure'),
    ...PLATFORMS.flatMap((platform) =>
      renderGroup('shared-infrastructure-platform', { platform }),
    ),
    ...renderGroup('composition-root'),
    ...renderGroup('composition-root-spec'),
    // The application's composition root binds every config port.
    { filename: 'apps/web/src/composition-root.ts', code: PAYMENT_DOUBLE },
    // An application's *.module.ts is not a library's module.
    { filename: 'apps/web/src/app.module.ts', code: PAYMENT_BIND },
    // A *.module.ts outside a library's src/ is not a source file.
    { filename: 'libs/orders/core/x.module.ts', code: PAYMENT_BIND },
    // A module spec binds a toConstantValue double.
    {
      filename: 'libs/orders/core/src/lib/orders-core.module.spec.ts',
      code: PAYMENT_DOUBLE,
    },
    // A library file that is not a *.module.ts is outside the bullet.
    {
      filename: 'libs/orders/core/src/lib/infrastructure/x.adapter.ts',
      code: PAYMENT_BIND,
    },
    // Left to transport-bound-by-root (TD-0026 #4), so one node is reported once.
    {
      filename: SHARED_MODULE,
      code: `import { FetchHttpTransportConfigPort } from './fetch-http-transport.config.port';
bind(FetchHttpTransportConfigPort.$).toConstantValue({ baseUrl: '/' });`,
    },
    // A token that is not a config port's.
    {
      filename: CORE_MODULE,
      code: `import { PaymentPort } from 'orders-ports';
options.bind(PaymentPort.$).to(PaymentAdapter);`,
    },
  ],
  invalid: [
    { filename: CORE_MODULE, code: PAYMENT_BIND, errors: [TD_0025()] },
    {
      filename:
        'libs/orders/infrastructure-web/src/lib/orders-infrastructure-web.module.ts',
      code: PAYMENT_BIND,
      errors: [TD_0025()],
    },
    {
      filename: CORE_MODULE,
      code: `import { PaymentConfigPort as P } from 'orders-ports';
options.bind(P.$).toConstantValue({ url: '/pay' });`,
      errors: [TD_0025()],
    },
    // A library directly under libs/ has no shared scope.
    {
      filename: 'libs/x/src/lib/x.module.ts',
      code: PAYMENT_BIND,
      errors: [TD_0025()],
    },
    { filename: SHARED_MODULE, code: MAILER_BIND, errors: [TD_0005()] },
    {
      filename: 'libs/shared/infrastructure-node/src/lib/x.module.ts',
      code: MAILER_BIND,
      errors: [TD_0005()],
    },
  ],
});
