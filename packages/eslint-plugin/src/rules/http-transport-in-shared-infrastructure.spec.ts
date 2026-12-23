import {
  renderGroup,
  type InfrastructurePlatform,
} from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { httpTransportInSharedInfrastructure } from './http-transport-in-shared-infrastructure.js';

const PLATFORMS: readonly InfrastructurePlatform[] = ['node', 'web', 'native'];

const SHARED_INFRASTRUCTURE = renderGroup('shared-infrastructure');

const TRANSPORT = `import { HttpTransport } from '@org/shared-contracts';
export class XTransport implements HttpTransport {
  send() {}
}`;

const DOUBLE = `import { HttpTransport } from '@org/shared-contracts';
class RecordingTransport implements HttpTransport {
  send() {}
}`;

const error = (className: string, library: string) =>
  ({
    messageId: 'httpTransportOutsideSharedInfrastructure',
    data: { className, library },
  }) as const;

describe('http-transport-in-shared-infrastructure', () => {
  it('points its docs at TD-0026', () => {
    expect(httpTransportInSharedInfrastructure.meta.docs?.url).toBe(
      recordUrl('TD-0026'),
    );
  });

  it('cites TD-0026 and no other record', () => {
    const message =
      httpTransportInSharedInfrastructure.meta.messages
        .httpTransportOutsideSharedInfrastructure;
    expect(message.startsWith('TD-0026: ')).toBe(true);
    expect(message.match(/TD-\d{4}/g)).toEqual(['TD-0026']);
  });

  it('declares one message for its one bullet', () => {
    expect(
      Object.keys(httpTransportInSharedInfrastructure.meta.messages),
    ).toEqual(['httpTransportOutsideSharedInfrastructure']);
  });

  it('is checked against the shared transport the shared kernel writes', () => {
    const adapter = SHARED_INFRASTRUCTURE.find((file) =>
      file.filename.endsWith('src/lib/fetch-http-transport.adapter.ts'),
    );
    expect(adapter?.code).toContain('implements HttpTransport');
  });
});

ruleTester.run(
  'http-transport-in-shared-infrastructure',
  httpTransportInSharedInfrastructure,
  {
    valid: [
      ...SHARED_INFRASTRUCTURE,
      ...PLATFORMS.flatMap((platform) =>
        renderGroup('shared-infrastructure-platform', { platform }),
      ),
      ...PLATFORMS.flatMap((platform) =>
        renderGroup('domain-infrastructure', { platform }),
      ),
      ...renderGroup('domain-core'),
      ...renderGroup('domain-interceptor'),
      ...renderGroup('resolver'),
      ...renderGroup('composition-root'),
      // A hand-written double in a spec and in a testing file (TD-0017).
      {
        filename:
          'libs/orders/core/src/lib/infrastructure/resolvers/x.resolver.spec.ts',
        code: DOUBLE,
      },
      {
        filename: 'libs/orders/core/src/lib/transport.testing.ts',
        code: DOUBLE,
      },
      // Another name.
      {
        filename: 'libs/orders/core/src/lib/infrastructure/x.adapter.ts',
        code: `import { HttpTransportConfig } from '@org/shared-contracts';
export class X implements HttpTransportConfig {}`,
      },
      // Namespace access is not resolved (documented miss).
      {
        filename: 'libs/orders/core/src/lib/x.ts',
        code: `import * as C from '@org/shared-contracts';
export class X implements C.HttpTransport {}`,
      },
      // Plain shared infrastructure: its second transport is the workspace check's.
      {
        filename: 'libs/shared/infrastructure/src/lib/x.ts',
        code: TRANSPORT,
      },
    ],
    invalid: [
      {
        filename: 'libs/orders/core/src/lib/infrastructure/x.adapter.ts',
        code: TRANSPORT,
        errors: [error('XTransport', 'libs/orders/core')],
      },
      {
        filename: 'libs/orders/infrastructure-web/src/lib/x.ts',
        code: TRANSPORT,
        errors: [error('XTransport', 'libs/orders/infrastructure-web')],
      },
      {
        filename: 'libs/orders/core/src/lib/x.ts',
        code: `import { HttpTransport as Transport } from '@org/shared-contracts';
export class Y implements Transport {}`,
        errors: [error('Y', 'libs/orders/core')],
      },
      {
        filename: 'libs/orders/core/src/lib/x.ts',
        code: `import { HttpTransport } from '@org/shared-contracts';
export const Z = class implements HttpTransport {};`,
        errors: [error('Z', 'libs/orders/core')],
      },
      // A class with no name and no \`const\` to take one from.
      {
        filename: 'libs/orders/core/src/lib/x.ts',
        code: `import { HttpTransport } from '@org/shared-contracts';
export default class implements HttpTransport {}`,
        errors: [error('an anonymous class', 'libs/orders/core')],
      },
      // The bullet's glob matches a shared platform library too.
      {
        filename: 'libs/shared/infrastructure-node/src/lib/x.ts',
        code: TRANSPORT,
        errors: [error('XTransport', 'libs/shared/infrastructure-node')],
      },
    ],
  },
);
