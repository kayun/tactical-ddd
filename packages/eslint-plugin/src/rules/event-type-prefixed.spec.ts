import { renderGroup } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { eventTypePrefixed } from './event-type-prefixed.js';

const MESSAGE_IDS = ['eventTypeWithoutContextPrefix'] as const;

const EVENT_FILE = 'libs/orders/contracts/src/lib/events/order-placed.event.ts';

const fact = (
  type: string,
) => `import type { DomainEvent } from '@tactical-ddd/core';
export type OrderPlaced = DomainEvent<'${type}', { id: string }>;`;

const unprefixed = (type: string, context = 'orders') =>
  ({
    messageId: 'eventTypeWithoutContextPrefix',
    data: { type, context },
  }) as const;

describe('event-type-prefixed', () => {
  it('points its docs at TD-0022', () => {
    expect(eventTypePrefixed.meta.docs?.url).toBe(recordUrl('TD-0022'));
  });

  it('declares one message per bullet', () => {
    expect(Object.keys(eventTypePrefixed.meta.messages)).toEqual([
      ...MESSAGE_IDS,
    ]);
  });

  it.each(MESSAGE_IDS)('cites TD-0022 and no other record in %s', (id) => {
    const message = eventTypePrefixed.meta.messages[id];
    expect(message.startsWith('TD-0022: ')).toBe(true);
    expect(message.match(/TD-\d{4}/g)).toEqual(['TD-0022']);
  });

  it('is checked against the fact the event generator writes', () => {
    const [event] = renderGroup('event');
    expect(event?.filename).toBe(EVENT_FILE);
    expect(event?.code).toContain("'orders.OrderPlaced'");
  });
});

ruleTester.run('event-type-prefixed', eventTypePrefixed, {
  valid: [
    ...renderGroup('event'),
    ...renderGroup('event', { declareUnion: false }),
    ...renderGroup('event', { context: 'order-history' }),
    ...renderGroup('domain-contracts'),
    ...renderGroup('shared-contracts'),
    ...renderGroup('domain-core'),
    ...renderGroup('event-handler'),
    // The file name is not read: any contracts source file is checked.
    {
      filename: 'libs/orders/contracts/src/lib/x.ts',
      code: fact('orders.OrderPlaced'),
    },
    // A spec, a core library and shared contracts are not checked.
    {
      filename:
        'libs/orders/contracts/src/lib/events/order-placed.event.spec.ts',
      code: fact('OrderPlaced'),
    },
    { filename: 'libs/orders/core/src/lib/x.ts', code: fact('OrderPlaced') },
    {
      filename: 'libs/shared/contracts/src/lib/x.ts',
      code: fact('OrderPlaced'),
    },
    // A DomainEvent that is not the kernel's.
    {
      filename: EVENT_FILE,
      code: `import type { DomainEvent } from './local';
export type OrderPlaced = DomainEvent<'OrderPlaced', { id: string }>;`,
    },
    // A template literal type is not read.
    {
      filename: EVENT_FILE,
      code: `import type { DomainEvent } from '@tactical-ddd/core';
export type OrderPlaced = DomainEvent<\`OrderPlaced\`, { id: string }>;`,
    },
  ],
  invalid: [
    {
      filename: EVENT_FILE,
      code: fact('OrderPlaced'),
      errors: [unprefixed('OrderPlaced')],
    },
    {
      filename: EVENT_FILE,
      code: fact('billing.OrderPlaced'),
      errors: [unprefixed('billing.OrderPlaced')],
    },
    {
      filename: EVENT_FILE,
      code: `import { type DomainEvent as Fact } from '@tactical-ddd/core';
export type OrderPlaced = Fact<'ordersOrderPlaced', { id: string }>;`,
      errors: [unprefixed('ordersOrderPlaced')],
    },
    {
      filename:
        'libs/team/orders/contracts/src/lib/events/order-placed.event.ts',
      code: fact('team.OrderPlaced'),
      errors: [unprefixed('team.OrderPlaced')],
    },
  ],
});
