import {
  renderGroup,
  type SharedLibraries,
} from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { noBusSubclass } from './no-bus-subclass.js';

const SHARED_LIBRARIES: readonly SharedLibraries[] = [
  'contracts-and-infrastructure',
  'contracts',
  'none',
];

const MESSAGE_IDS = ['busSubclass', 'widenedBusPort'] as const;

const ROOT = 'apps/web/src/composition-root.ts';
const LIBRARY = 'libs/shared/infrastructure/src/lib/logging-event-bus.ts';
const TESTING = 'libs/orders/core/src/lib/orders.testing.ts';
const SPEC =
  'libs/orders/core/src/lib/application/place-order.use-case.spec.ts';

const KERNEL_BUS = "import { DomainEventBus } from '@tactical-ddd/core';\n";
const KERNEL_PORT = "import type { EventBus } from '@tactical-ddd/core';\n";
const SHARED_PORT = "import { EventBus } from '@org/shared-contracts';\n";

const FAKE_BUS = `${SHARED_PORT}export class FakeBus implements EventBus<OrderEvent> {
  readonly published: OrderEvent[] = [];
  constructor(private readonly delegate?: EventBus) {}
  publish(event: OrderEvent): void { this.published.push(event); }
  publishAll(events: readonly OrderEvent[]): void { events.forEach((event) => this.publish(event)); }
  on = (type: string, handler: () => void) => () => undefined;
  get count(): number { return this.published.length; }
  private reset(): void { this.published.length = 0; }
  static create(): FakeBus { return new FakeBus(); }
}`;

const SUBCLASS = { messageId: 'busSubclass' } as const;
const widened = (method: string) =>
  ({ messageId: 'widenedBusPort', data: { method } }) as const;

describe('no-bus-subclass', () => {
  it('points its docs at TD-0022', () => {
    expect(noBusSubclass.meta.docs?.url).toBe(recordUrl('TD-0022'));
  });

  it('declares one message per clause of its bullet', () => {
    expect(Object.keys(noBusSubclass.meta.messages)).toEqual([...MESSAGE_IDS]);
  });

  it.each(MESSAGE_IDS)('cites TD-0022 and no other record in %s', (id) => {
    const message = noBusSubclass.meta.messages[id];
    expect(message.startsWith('TD-0022: ')).toBe(true);
    expect(message.match(/TD-\d{4}/g)).toEqual(['TD-0022']);
  });
});

ruleTester.run('no-bus-subclass', noBusSubclass, {
  valid: [
    ...SHARED_LIBRARIES.flatMap((sharedLibraries) =>
      renderGroup('composition-root', { sharedLibraries }),
    ),
    ...renderGroup('composition-root-spec'),
    ...renderGroup('shared-contracts'),
    ...renderGroup('event-handler'),
    ...renderGroup('event-handler-spec'),
    // A test double with only the port's methods, in a spec and a .testing file.
    { filename: SPEC, code: FAKE_BUS },
    { filename: TESTING, code: FAKE_BUS },
    // An EventBus that is not the kernel's port.
    {
      filename: LIBRARY,
      code: "import { EventBus } from 'mitt-like';\nclass Bus implements EventBus { flush(): void {} }",
    },
    {
      filename: LIBRARY,
      code: 'interface EventBus { flush(): void }\nclass Bus implements EventBus { flush(): void {} }',
    },
    // A DomainEventBus that is not the kernel's.
    {
      filename: LIBRARY,
      code: "import { DomainEventBus } from 'other-bus';\nclass Bus extends DomainEventBus {}",
    },
    // The ESLint config is never checked.
    {
      filename: 'libs/shared/infrastructure/eslint.config.mjs',
      code: `${KERNEL_BUS}class Bus extends DomainEventBus {}`,
    },
  ],
  invalid: [
    {
      filename: LIBRARY,
      code: `${KERNEL_BUS}export class LoggingBus extends DomainEventBus<AppEvent> {}`,
      errors: [SUBCLASS],
    },
    {
      filename: ROOT,
      code: "import { DomainEventBus as Bus } from '@tactical-ddd/core';\nconst bus = new (class extends Bus {})();",
      errors: [SUBCLASS],
    },
    {
      filename: SPEC,
      code: `${KERNEL_BUS}class SpyBus extends DomainEventBus {}`,
      errors: [SUBCLASS],
    },
    {
      filename: LIBRARY,
      code: `${KERNEL_PORT}export class QueuedBus implements EventBus<AppEvent> {
  publish(event: AppEvent): void {}
  publishAll(events: readonly AppEvent[]): void {}
  on(type: string, handler: () => void) { return () => undefined; }
  publishLater(event: AppEvent): void {}
}`,
      errors: [widened('publishLater')],
    },
    {
      filename: TESTING,
      code: `${SHARED_PORT}export class FakeBus implements EventBus {
  publish(): void {}
  publishAll(): void {}
  on() { return () => undefined; }
  flush = () => undefined;
  public 'clear'(): void {}
}`,
      errors: [widened('flush'), widened('clear')],
    },
  ],
});
