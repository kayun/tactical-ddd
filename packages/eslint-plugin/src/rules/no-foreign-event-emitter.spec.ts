import { renderGroup } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { noForeignEventEmitter } from './no-foreign-event-emitter.js';

const MESSAGE_IDS = ['foreignEventEmitterImport'] as const;

const CORE = 'libs/orders/core/src/lib/application/place-order.use-case.ts';
const CONTRACTS = 'libs/orders/contracts/src/lib/events/order-placed.event.ts';

const foreign = (source: string) =>
  ({ messageId: 'foreignEventEmitterImport', data: { source } }) as const;

describe('no-foreign-event-emitter', () => {
  it('points its docs at TD-0022', () => {
    expect(noForeignEventEmitter.meta.docs?.url).toBe(recordUrl('TD-0022'));
  });

  it('declares one message per bullet', () => {
    expect(Object.keys(noForeignEventEmitter.meta.messages)).toEqual([
      ...MESSAGE_IDS,
    ]);
  });

  it.each(MESSAGE_IDS)('cites TD-0022 and no other record in %s', (id) => {
    const message = noForeignEventEmitter.meta.messages[id];
    expect(message.startsWith('TD-0022: ')).toBe(true);
    expect(message.match(/TD-\d{4}/g)).toEqual(['TD-0022']);
  });
});

ruleTester.run('no-foreign-event-emitter', noForeignEventEmitter, {
  valid: [
    ...renderGroup('event'),
    ...renderGroup('event', { declareUnion: false }),
    ...renderGroup('domain-contracts'),
    ...renderGroup('shared-contracts'),
    ...renderGroup('domain-core'),
    ...renderGroup('event-handler'),
    // Not enabled in an infrastructure or a features library.
    {
      filename: 'libs/orders/infrastructure/src/lib/x.ts',
      code: "import { EventEmitter } from 'events';",
    },
    {
      filename: 'libs/orders/features/src/lib/x.ts',
      code: "import mitt from 'mitt';",
    },
    // node:events is left to the TD-0021 `node:*` block.
    {
      filename: 'libs/orders/core/src/lib/x.ts',
      code: "import { EventEmitter } from 'node:events';",
    },
    // Not a subpath of `events`.
    {
      filename: 'libs/orders/core/src/lib/x.ts',
      code: "import { on } from 'events-utils';",
    },
    // A computed specifier is not read.
    { filename: CORE, code: 'const m = await import(name);' },
    // The ESLint config is never checked.
    {
      filename: 'libs/orders/core/eslint.config.mjs',
      code: "import events from 'events';",
    },
  ],
  invalid: [
    {
      filename: CORE,
      code: "import { EventEmitter2 } from 'eventemitter2';",
      errors: [foreign('eventemitter2')],
    },
    {
      filename: 'libs/shared/contracts/src/lib/x.ts',
      code: "import { EventEmitter } from 'events';",
      errors: [foreign('events')],
    },
    {
      filename: CONTRACTS,
      code: "export * from 'mitt';",
      errors: [foreign('mitt')],
    },
    {
      filename: CONTRACTS,
      code: "export { default as mitt } from 'mitt';",
      errors: [foreign('mitt')],
    },
    {
      filename: CORE,
      code: "import { x } from 'events/x';",
      errors: [foreign('events/x')],
    },
    {
      filename: CORE,
      code: "const mitt = await import('mitt');",
      errors: [foreign('mitt')],
    },
    {
      filename: CORE,
      code: "const { EventEmitter } = require('events');",
      errors: [foreign('events')],
    },
    {
      filename: CORE,
      code: "import E = require('eventemitter2');",
      errors: [foreign('eventemitter2')],
    },
    {
      filename: CONTRACTS,
      code: "import type { EventEmitter } from 'events';",
      errors: [foreign('events')],
    },
    {
      filename: 'libs/orders/core/src/lib/place-order.use-case.spec.ts',
      code: "import mitt from 'mitt';",
      errors: [foreign('mitt')],
    },
  ],
});
