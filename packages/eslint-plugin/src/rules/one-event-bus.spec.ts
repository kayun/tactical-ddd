import {
  renderGroup,
  type SharedLibraries,
} from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { oneEventBus } from './one-event-bus.js';

const SHARED_LIBRARIES: readonly SharedLibraries[] = [
  'contracts-and-infrastructure',
  'contracts',
  'none',
];

const ROOT = 'apps/web/src/composition-root.ts';
const USE_CASE = 'libs/orders/core/src/lib/application/place-order.use-case.ts';
const CORE_MODULE = 'libs/orders/core/src/lib/orders-core.module.ts';
const MODULE_SPEC = 'libs/orders/core/src/lib/orders-core.module.spec.ts';
const HANDLER_SPEC =
  'libs/billing/core/src/lib/application/order-placed.event-handler.spec.ts';
const TESTING = 'libs/orders/core/src/lib/orders.testing.ts';

const COMPOSITION_ROOT = renderGroup('composition-root');
const SHARED_CONTRACTS = renderGroup('shared-contracts');
const MODULE_SPECS = renderGroup('domain-core').filter((file) =>
  file.filename.endsWith('.module.spec.ts'),
);

const NEW_BUS = `import { DomainEventBus } from '@tactical-ddd/core';
const bus = new DomainEventBus({ onError: console.error });`;

const BUS_DOUBLE = `import { EventBus } from '@org/shared-contracts';
container.bind(EventBus.$).toConstantValue(bus);`;

const MESSAGE_IDS = [
  'busConstructedOutsideRoot',
  'secondBusToken',
  'busBoundOutsideRoot',
] as const;

const constructed = (where: string) =>
  ({ messageId: 'busConstructedOutsideRoot', data: { where } }) as const;
const IN_LIBRARY = constructed(
  'in a library file that is neither a spec nor a .testing file',
);
const IN_APPLICATION = constructed(
  'in an application file other than src/composition-root.ts, a spec or a .testing file',
);
const TWICE_IN_ROOT = constructed('a second time in one composition root');
const secondToken = (construct: string) =>
  ({ messageId: 'secondBusToken', data: { construct } }) as const;
const SHARED_KEY = secondToken("Symbol.for('shared/EventBus')");
const BOUND = { messageId: 'busBoundOutsideRoot' } as const;

describe('one-event-bus', () => {
  it('points its docs at TD-0022', () => {
    expect(oneEventBus.meta.docs?.url).toBe(recordUrl('TD-0022'));
  });

  it('declares one message per bullet', () => {
    expect(Object.keys(oneEventBus.meta.messages)).toEqual([...MESSAGE_IDS]);
  });

  it.each(MESSAGE_IDS)('cites TD-0022 and no other record in %s', (id) => {
    const message = oneEventBus.meta.messages[id];
    expect(message.startsWith('TD-0022: ')).toBe(true);
    expect(message.match(/TD-\d{4}/g)).toEqual(['TD-0022']);
  });

  it('is checked against the root that builds and binds the bus', () => {
    const root = COMPOSITION_ROOT.find((file) => file.filename === ROOT);
    expect(root?.code).toContain('new DomainEventBus');
    expect(root?.code).toContain('bind(EventBus.$).toConstantValue');
  });

  it('is checked against the root that comments the bus out', () => {
    const root = renderGroup('composition-root', {
      sharedLibraries: 'none',
    }).find((file) => file.filename === ROOT);
    expect(root?.code).toContain('// const bus = new DomainEventBus');
  });

  it('is checked against the file that declares the token', () => {
    const token = SHARED_CONTRACTS.find((file) =>
      file.filename.endsWith('/src/lib/interfaces/event-bus.interface.ts'),
    );
    expect(token?.code).toContain("Symbol.for('shared/EventBus')");
  });

  it('is checked against a handler spec that builds a bus', () => {
    const spec = renderGroup('event-handler-spec').find((file) =>
      file.filename.endsWith('.event-handler.spec.ts'),
    );
    expect(spec?.code).toContain('new DomainEventBus');
  });

  it('is checked against the module specs of domain-core', () => {
    expect(MODULE_SPECS).not.toHaveLength(0);
  });
});

ruleTester.run('one-event-bus', oneEventBus, {
  valid: [
    ...SHARED_LIBRARIES.flatMap((sharedLibraries) =>
      renderGroup('composition-root', { sharedLibraries }),
    ),
    ...renderGroup('composition-root-spec'),
    ...SHARED_CONTRACTS,
    ...MODULE_SPECS,
    ...renderGroup('event-handler-spec'),
    // A .testing file stands in for a type:testing library (#1).
    { filename: TESTING, code: NEW_BUS },
    { filename: 'libs/orders/core/src/lib/order.spec.ts', code: NEW_BUS },
    // A toConstantValue double in a module spec (#3, TD-0017).
    { filename: MODULE_SPEC, code: BUS_DOUBLE },
    // A DomainEventBus that is not the kernel's.
    {
      filename: USE_CASE,
      code: `import { DomainEventBus } from './local-bus';
const bus = new DomainEventBus();`,
    },
    // A type alias and an import alias declare no token.
    {
      filename: 'libs/orders/contracts/src/lib/events.ts',
      code: `import type { EventBus } from '@org/shared-contracts';
export type OrdersEventBus = EventBus<OrdersEvent>;`,
    },
    {
      filename: 'libs/orders/core/src/lib/x.ts',
      code: `import { EventBus as KernelEventBus } from '@tactical-ddd/core';
export const bus: KernelEventBus | undefined = undefined;`,
    },
    // A <Name>EventBus token in a shared library is neither an app nor a domain.
    {
      filename: 'libs/shared/infrastructure/src/lib/x.ts',
      code: "export const LoggingEventBus = { $: Symbol.for('shared/LoggingEventBus') };",
    },
    // A spec or a .testing file of an application may build its own bus.
    { filename: 'apps/web/src/main.spec.ts', code: NEW_BUS },
    { filename: 'apps/web/src/bus.testing.ts', code: NEW_BUS },
    // The ESLint config is never checked.
    { filename: 'libs/orders/core/eslint.config.mjs', code: NEW_BUS },
  ],
  invalid: [
    // #1
    { filename: USE_CASE, code: NEW_BUS, errors: [IN_LIBRARY] },
    {
      filename: USE_CASE,
      code: `import { DomainEventBus as Bus } from '@tactical-ddd/core';
const bus = new Bus({ onError: console.error });`,
      errors: [IN_LIBRARY],
    },
    {
      filename: ROOT,
      code: `import { DomainEventBus } from '@tactical-ddd/core';
const bus = new DomainEventBus({ onError: console.error });
const other = new DomainEventBus({ onError: console.error });`,
      errors: [{ ...TWICE_IN_ROOT, line: 3 }],
    },
    // An application file other than the root builds a second bus.
    {
      filename: 'apps/web/src/main.ts',
      code: NEW_BUS,
      errors: [IN_APPLICATION],
    },
    // #2
    {
      filename: USE_CASE,
      code: "const key = Symbol.for('shared/EventBus');",
      errors: [SHARED_KEY],
    },
    {
      filename: 'apps/web/src/main.ts',
      code: 'const key = Symbol.for(`shared/EventBus`);',
      errors: [SHARED_KEY],
    },
    {
      filename: 'apps/web/src/app-event-bus.ts',
      code: "export const AppEventBus = { $: Symbol.for('app/EventBus') };",
      errors: [secondToken('AppEventBus')],
    },
    {
      filename: 'libs/orders/contracts/src/lib/interfaces/orders-bus.ts',
      code: "export const OrdersEventBus = { $: Symbol.for('orders/EventBus') as ServiceToken<OrdersBus> };",
      errors: [secondToken('OrdersEventBus')],
    },
    {
      filename: 'apps/web/src/app-event-bus.ts',
      code: "export const AppEventBus = { $: Symbol.for('shared/EventBus') };",
      errors: [secondToken('AppEventBus')],
    },
    {
      filename: 'apps/web/src/app-event-bus.ts',
      code: "export const AppEventBus = Symbol('app/EventBus');",
      errors: [secondToken('AppEventBus')],
    },
    {
      filename: 'libs/orders/core/src/lib/orders-bus.ts',
      code: "export const OrdersEventBus = { '$': Symbol.for('o') } satisfies Token;",
      errors: [secondToken('OrdersEventBus')],
    },
    {
      filename: 'libs/orders/core/src/lib/orders-bus.ts',
      code: "export const OrdersEventBus = { $: Symbol.for('o') }!;",
      errors: [secondToken('OrdersEventBus')],
    },
    // The key outside the one token file of libs/shared/contracts.
    {
      filename: 'libs/shared/contracts/src/lib/other.ts',
      code: "export const EventBus = { $: Symbol.for('shared/EventBus') };",
      errors: [SHARED_KEY],
    },
    {
      filename: 'libs/shared/contracts/src/lib/event-bus.interface.ts',
      code: "export const EventBus = { $: Symbol.for('shared/EventBus') };",
      errors: [SHARED_KEY],
    },
    {
      filename:
        'libs/shared/contracts-web/src/lib/interfaces/event-bus.interface.ts',
      code: "export const EventBus = { $: Symbol.for('shared/EventBus') };",
      errors: [SHARED_KEY],
    },
    // #3
    {
      filename: CORE_MODULE,
      code: `import { EventBus } from '@org/shared-contracts';
options.bind(EventBus.$).to(LocalBus);`,
      errors: [BOUND],
    },
    { filename: HANDLER_SPEC, code: BUS_DOUBLE, errors: [BOUND] },
    {
      filename: MODULE_SPEC,
      code: `import { EventBus } from '@org/shared-contracts';
container.bind(EventBus.$).to(FakeBus);`,
      errors: [BOUND],
    },
    { filename: TESTING, code: BUS_DOUBLE, errors: [BOUND] },
    {
      filename: 'apps/web/src/main.ts',
      code: `import { EventBus as Bus } from '@org/shared-contracts';
container.bind(Bus.$).toConstantValue(bus);`,
      errors: [BOUND],
    },
  ],
});
