import { type Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';

import { appendToUnion } from './event-union';

const FILE = 'libs/orders/contracts/src/lib/events/order-placed.event.ts';

// `event/files/__fileName__.event.ts.template` rendered for the first fact of
// `orders`, comments shortened.
const FIRST_FACT = `import type { DomainEvent } from '@tactical-ddd/core';

/** A fact orders publishes. */
export type OrderPlaced = DomainEvent<
  'orders.OrderPlaced',
  { id: string; occurredAt: string }
>;

/** Every fact orders publishes. */
export type OrdersEvent = OrderPlaced;
`;

describe('appendToUnion', () => {
  let tree: Tree;

  const read = (): string => tree.read(FILE, 'utf-8') ?? '';

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    tree.write(FILE, FIRST_FACT);
  });

  it('appends the fact and its type import (CommonJS specifier)', () => {
    expect(
      appendToUnion(
        tree,
        FILE,
        'OrdersEvent',
        'OrderShipped',
        './order-shipped.event',
      ),
    ).toBe('added');

    expect(read()).toBe(
      FIRST_FACT.replace(
        "import type { DomainEvent } from '@tactical-ddd/core';",
        "import type { DomainEvent } from '@tactical-ddd/core';\n" +
          "import type { OrderShipped } from './order-shipped.event';",
      ).replace(
        'export type OrdersEvent = OrderPlaced;',
        'export type OrdersEvent = OrderPlaced | OrderShipped;',
      ),
    );
  });

  it('writes the .js specifier it is given for an ESM library', () => {
    appendToUnion(
      tree,
      FILE,
      'OrdersEvent',
      'OrderShipped',
      './order-shipped.event.js',
    );

    expect(read()).toContain(
      "import type { OrderShipped } from './order-shipped.event.js';",
    );
  });

  it('appends after the members the team added, a third fact last', () => {
    appendToUnion(
      tree,
      FILE,
      'OrdersEvent',
      'OrderShipped',
      './order-shipped.event',
    );

    appendToUnion(
      tree,
      FILE,
      'OrdersEvent',
      'OrderCancelled',
      './order-cancelled.event',
    );

    expect(read()).toContain(
      'export type OrdersEvent = OrderPlaced | OrderShipped | OrderCancelled;',
    );
  });

  it('is present, writing nothing, when the union already names the fact', () => {
    appendToUnion(
      tree,
      FILE,
      'OrdersEvent',
      'OrderShipped',
      './order-shipped.event',
    );
    const once = read();

    expect(
      appendToUnion(
        tree,
        FILE,
        'OrdersEvent',
        'OrderShipped',
        './order-shipped.event',
      ),
    ).toBe('present');
    expect(read()).toBe(once);
  });

  it.each([
    ['a missing file', (): void => tree.delete(FILE)],
    [
      'no exported union of that name',
      (): void =>
        tree.write(
          FILE,
          FIRST_FACT.replace('export type OrdersEvent', 'type OrdersEvent'),
        ),
    ],
    [
      'the fact imported from another specifier',
      (): void =>
        tree.write(
          FILE,
          `import type { OrderShipped } from './shipping.event';\n${FIRST_FACT}`,
        ),
    ],
  ])('is unrecognised, writing nothing, for %s', (_, arrange) => {
    arrange();
    const before = tree.exists(FILE) ? read() : null;

    expect(
      appendToUnion(
        tree,
        FILE,
        'OrdersEvent',
        'OrderShipped',
        './order-shipped.event',
      ),
    ).toBe('unrecognised');
    expect(tree.exists(FILE) ? read() : null).toBe(before);
  });
});
