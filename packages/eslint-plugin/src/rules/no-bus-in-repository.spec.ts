import {
  renderGroup,
  type InfrastructurePlatform,
} from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { noBusInRepository } from './no-bus-in-repository.js';

const PLATFORMS: readonly InfrastructurePlatform[] = ['node', 'web', 'native'];

const ADAPTER =
  'libs/orders/core/src/lib/infrastructure/adapters/order-repository.adapter.ts';
const STORED =
  'libs/orders/core/src/lib/infrastructure/repositories/stored-order.repository.ts';
const WEB_ADAPTER =
  'libs/orders/infrastructure-web/src/lib/order-repository.adapter.ts';
const USE_CASE = 'libs/orders/core/src/lib/application/place-order.use-case.ts';
const TESTING = 'libs/orders/core/src/lib/orders.testing.ts';

const SHARED_BUS = "import { EventBus } from '@org/shared-contracts';\n";
const KERNEL_BUS = "import type { EventBus } from '@tactical-ddd/core';\n";

const CONSTRUCTOR = {
  messageId: 'busInRepository',
  data: { clause: 'takes `EventBus` in its constructor' },
} as const;
const inSave = (method: string) =>
  ({
    messageId: 'busInRepository',
    data: { clause: `calls \`${method}\` inside \`save\`` },
  }) as const;

describe('no-bus-in-repository', () => {
  it('points its docs at TD-0015', () => {
    expect(noBusInRepository.meta.docs?.url).toBe(recordUrl('TD-0015'));
  });

  it('declares one message for its one bullet', () => {
    expect(Object.keys(noBusInRepository.meta.messages)).toEqual([
      'busInRepository',
    ]);
  });

  it('cites TD-0015 and no other record', () => {
    const message = noBusInRepository.meta.messages.busInRepository;
    expect(message.startsWith('TD-0015: ')).toBe(true);
    expect(message.match(/TD-\d{4}/g)).toEqual(['TD-0015']);
  });
});

ruleTester.run('no-bus-in-repository', noBusInRepository, {
  valid: [
    ...renderGroup('domain-core'),
    ...renderGroup('use-case'),
    ...PLATFORMS.flatMap((platform) =>
      renderGroup('domain-infrastructure', { platform }),
    ),
    ...renderGroup('event-handler'),
    // TD-0015 Decision: the use case publishes after the write.
    {
      filename: USE_CASE,
      code: `import { inject, injectable } from 'inversify';
${SHARED_BUS}import { OrderRepositoryPort } from '../ports/order-repository.port';
@injectable()
export class PlaceOrderUseCase {
  constructor(
    @inject(OrderRepositoryPort.$) private readonly repository: OrderRepositoryPort,
    @inject(EventBus.$) private readonly bus: EventBus<OrdersEvent>,
  ) {}
  async execute(command: PlaceOrder): Promise<void> {
    const order = Order.place(command);
    await this.repository.save(order);
    this.bus.publishAll(order.pullEvents());
  }
}`,
    },
    // TD-0015's outbox adapter: it drains the events into its store, it does not publish.
    {
      filename: STORED,
      code: `import { inject, injectable } from 'inversify';
@injectable()
export class StoredOrderRepository implements OrderRepositoryPort {
  constructor(
    @inject(OrderStorePort.$) private readonly store: OrderStorePort,
  ) {}
  async save(order: Order): Promise<void> {
    const events = order.pullEvents();
    await this.store.transaction(async (tx) => {
      await tx.put(order.id, toStored(order));
      await tx.appendToOutbox(events);
    });
  }
}`,
    },
    // The adapter template's shape.
    {
      filename: ADAPTER,
      code: `import { injectable } from 'inversify';
import type { OrderRepositoryPort } from '../../ports/order-repository.port';
@injectable()
export class OrderRepositoryAdapter implements OrderRepositoryPort {}`,
    },
    // The bullet names `save` only.
    {
      filename: ADAPTER,
      code: `export class OrderRepositoryAdapter implements OrderRepositoryPort {
  notify(order: Order): void { this.channel.publish(order.id); }
}`,
    },
    // A call in a class nested inside `save` belongs to that class.
    {
      filename: ADAPTER,
      code: `export class OrderRepositoryAdapter implements OrderRepositoryPort {
  save(order: Order) {
    return new (class Relay { run(): void { this.bus.publish(order); } })();
  }
}`,
    },
    // Not a repository.
    {
      filename: ADAPTER,
      code: `${SHARED_BUS}export class OrderNotifier {
  constructor(private readonly bus: EventBus) {}
  save(order: Order): void { this.bus.publish(order); }
}`,
    },
    // An EventBus that is not the kernel's port (syntax-only limit).
    {
      filename: ADAPTER,
      code: `import { EventBus } from './local-bus';
export class OrderRepositoryAdapter implements OrderRepositoryPort {
  constructor(private readonly bus: EventBus) {}
}`,
    },
    // A computed key is not resolved, even when it reads `save`.
    {
      filename: ADAPTER,
      code: `const save = 'save';
export class OrderRepositoryAdapter implements OrderRepositoryPort {
  [save]() { this.bus.publish(1); }
}`,
    },
    // The ESLint config is never checked.
    {
      filename: 'libs/orders/core/eslint.config.mjs',
      code: 'class OrderRepository { save() { this.bus.publish(1); } }',
    },
  ],
  invalid: [
    // Clause 1: the type.
    {
      filename: ADAPTER,
      code: `${SHARED_BUS}export class OrderRepositoryAdapter implements OrderRepositoryPort {
  constructor(private readonly bus: EventBus<OrdersEvent>) {}
}`,
      errors: [CONSTRUCTOR],
    },
    // Clause 1: the injection.
    {
      filename: ADAPTER,
      code: `${SHARED_BUS}export class OrderRepositoryAdapter implements OrderRepositoryPort {
  constructor(@inject(EventBus.$) private readonly bus: unknown) {}
}`,
      errors: [CONSTRUCTOR],
    },
    // Clause 1: both on one parameter is one report.
    {
      filename: ADAPTER,
      code: `${SHARED_BUS}export class OrderRepositoryAdapter implements OrderRepositoryPort {
  constructor(
    @inject(OrderStorePort.$) private readonly store: OrderStorePort,
    @inject(EventBus.$) private readonly bus: EventBus<OrdersEvent>,
  ) {}
}`,
      errors: [CONSTRUCTOR],
    },
    // Clause 2: publishAll in save, recognised by the class name.
    {
      filename: STORED,
      code: `export class StoredOrderRepository {
  async save(order: Order): Promise<void> {
    await this.store.put(order);
    this.bus.publishAll(order.pullEvents());
  }
}`,
      errors: [inSave('publishAll')],
    },
    // Clause 2: publish in a transaction callback, `implements Repository<…>`.
    {
      filename: WEB_ADAPTER,
      code: `import type { Repository } from '@tactical-ddd/core';
export class IndexedDbOrders implements Repository<Order> {
  save = async (order: Order): Promise<void> => {
    await this.db.transaction(async (tx) => {
      await tx.put(order);
      order.pullEvents().forEach((event) => this.bus.publish(event));
    });
  };
}`,
      errors: [inSave('publish')],
    },
    // Clause 1: a plain parameter injected with the bus token.
    {
      filename: ADAPTER,
      code: `${SHARED_BUS}export class OrderRepositoryAdapter implements OrderRepositoryPort {
  constructor(@inject(EventBus.$) bus: unknown) {}
}`,
      errors: [CONSTRUCTOR],
    },
    // Clause 1: a plain parameter typed as the bus.
    {
      filename: ADAPTER,
      code: `${SHARED_BUS}export class OrderRepositoryAdapter implements OrderRepositoryPort {
  constructor(bus: EventBus) {}
}`,
      errors: [CONSTRUCTOR],
    },
    // Clause 2: a string-literal `'save'` key holding an arrow.
    {
      filename: ADAPTER,
      code: `export class OrderRepositoryAdapter implements OrderRepositoryPort {
  'save' = async (event: OrderPlaced) => { this.bus.publish(event); };
}`,
      errors: [inSave('publish')],
    },
    // Clause 2: a `save` property holding a function expression.
    {
      filename: ADAPTER,
      code: `export class OrderRepositoryAdapter implements OrderRepositoryPort {
  save = function (order: Order) { this.bus.publishAll(order.pullEvents()); };
}`,
      errors: [inSave('publishAll')],
    },
    // Both clauses in a class expression named as a repository.
    {
      filename: ADAPTER,
      code: `${SHARED_BUS}export const R = class OrderRepository {
  constructor(bus: EventBus) {}
  save() { this.bus.publish(1); }
};`,
      errors: [CONSTRUCTOR, inSave('publish')],
    },
    // An aliased import of the port.
    {
      filename: ADAPTER,
      code: `import { EventBus as Bus } from '@tactical-ddd/core';
export class OrderRepositoryAdapter implements OrderRepositoryPort {
  constructor(private readonly bus: Bus) {}
}`,
      errors: [CONSTRUCTOR],
    },
    // A test double is a repository too.
    {
      filename: TESTING,
      code: `${KERNEL_BUS}export class InMemoryOrderRepository implements OrderRepositoryPort {
  constructor(private readonly bus: EventBus) {}
  async save(order: Order): Promise<void> {
    this.bus.publishAll(order.pullEvents());
  }
}`,
      errors: [CONSTRUCTOR, inSave('publishAll')],
    },
  ],
});
