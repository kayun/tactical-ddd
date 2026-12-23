import {
  renderGroup,
  type SharedLibraries,
} from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { eventBusReportsErrors } from './event-bus-reports-errors.js';

const SHARED_LIBRARIES: readonly SharedLibraries[] = [
  'contracts-and-infrastructure',
  'contracts',
  'none',
];

const ROOT = 'apps/web/src/composition-root.ts';
const LIBRARY = 'libs/orders/core/src/lib/orders.bus.ts';
const SPEC = 'libs/orders/core/src/lib/orders.bus.spec.ts';
const TESTING = 'libs/orders/core/src/lib/orders.testing.ts';

const IMPORT = "import { DomainEventBus } from '@tactical-ddd/core';\n";
const bus = (args: string) =>
  `${IMPORT}const bus = new DomainEventBus<AppEvent>(${args});`;

const WITHOUT = {
  messageId: 'busWithoutEventTypeReport',
  data: { problem: 'without `onError`' },
} as const;
const DROPS = {
  messageId: 'busWithoutEventTypeReport',
  data: { problem: 'with an `onError` that drops `event.type`' },
} as const;

const EVENT_HANDLER_SPEC = renderGroup('event-handler-spec');

describe('event-bus-reports-errors', () => {
  it('points its docs at TD-0022', () => {
    expect(eventBusReportsErrors.meta.docs?.url).toBe(recordUrl('TD-0022'));
  });

  it('declares one message for its one bullet', () => {
    expect(Object.keys(eventBusReportsErrors.meta.messages)).toEqual([
      'busWithoutEventTypeReport',
    ]);
  });

  it('cites TD-0022 and no other record', () => {
    const message =
      eventBusReportsErrors.meta.messages.busWithoutEventTypeReport;
    expect(message.startsWith('TD-0022: ')).toBe(true);
    expect(message.match(/TD-\d{4}/g)).toEqual(['TD-0022']);
  });

  it('is checked against the root whose onError reads event.type', () => {
    const root = renderGroup('composition-root').find(
      (file) => file.filename === ROOT,
    );
    expect(root?.code).toContain('new DomainEventBus');
    expect(root?.code).toContain('eventType: event.type');
  });

  it('is checked against the handler spec that builds a bus', () => {
    const spec = EVENT_HANDLER_SPEC.find((file) =>
      file.filename.endsWith('.spec.ts'),
    );
    expect(spec?.code).toContain('new DomainEventBus');
  });
});

ruleTester.run('event-bus-reports-errors', eventBusReportsErrors, {
  valid: [
    ...SHARED_LIBRARIES.flatMap((sharedLibraries) =>
      renderGroup('composition-root', { sharedLibraries }),
    ),
    ...renderGroup('composition-root-spec'),
    ...renderGroup('shared-contracts'),
    ...renderGroup('event-handler'),
    ...EVENT_HANDLER_SPEC,
    // event.type read, directly or by destructuring.
    {
      filename: ROOT,
      code: bus('{ onError: (error, event) => log(error, event.type) }'),
    },
    {
      filename: ROOT,
      code: bus("{ onError: (error, event) => log(error, event['type']) }"),
    },
    {
      filename: ROOT,
      code: bus('{ onError: (error, { type }) => log(error, type) }'),
    },
    {
      filename: ROOT,
      code: bus(
        '{ onError(error: unknown, event: DomainEvent) { const { type } = event; log(error, type); } }',
      ),
    },
    {
      filename: ROOT,
      code: bus(
        '{ onError: function (error, event) { log(error, event?.type); } }',
      ),
    },
    // A default value on the event parameter, then event.type read.
    {
      filename: ROOT,
      code: bus(
        '{ onError: (error, event = fallback) => log(error, event.type) }',
      ),
    },
    // A `this` parameter is not the event parameter.
    {
      filename: ROOT,
      code: bus(
        '{ onError: function (this: void, error, event) { log(error, event.type); } }',
      ),
    },
    // A rest or computed key in the destructuring may keep `type`.
    {
      filename: ROOT,
      code: bus('{ onError: (error, { ...rest }) => log(error, rest) }'),
    },
    {
      filename: ROOT,
      code: bus('{ onError: (error, { [key]: value }) => log(error, value) }'),
    },
    // `as` and `satisfies` around options whose onError reads event.type.
    {
      filename: ROOT,
      code: bus(
        '{ onError: (error, event) => log(error, event.type) } satisfies Options',
      ),
    },
    // The whole event passed on.
    {
      filename: ROOT,
      code: bus('{ onError: (error, event) => logger.error(error, event) }'),
    },
    // Not decidable from one file: the review half.
    { filename: ROOT, code: bus('{ onError }') },
    { filename: ROOT, code: bus('{ onError: makeReporter() }') },
    { filename: ROOT, code: bus('{ onError: reportError }') },
    { filename: ROOT, code: bus('options') },
    { filename: ROOT, code: bus('{ ...options }') },
    { filename: ROOT, code: bus('{ onError: (...args) => log(args) }') },
    // A DomainEventBus that is not the kernel's.
    {
      filename: ROOT,
      code: "import { DomainEventBus } from 'other-bus';\nnew DomainEventBus();",
    },
    // A spec, a .testing file and an ESLint config are not checked.
    { filename: SPEC, code: bus('{ onError: (error) => errors.push(error) }') },
    { filename: TESTING, code: bus('') },
    {
      filename: 'libs/orders/core/eslint.config.mjs',
      code: `${IMPORT}const bus = new DomainEventBus();`,
    },
  ],
  invalid: [
    { filename: ROOT, code: bus(''), errors: [WITHOUT] },
    { filename: ROOT, code: bus('{}'), errors: [WITHOUT] },
    { filename: ROOT, code: bus('{ transport }'), errors: [WITHOUT] },
    { filename: LIBRARY, code: bus('{ transport }'), errors: [WITHOUT] },
    {
      filename: ROOT,
      code: bus('{ onError: (error) => console.error(error) }'),
      errors: [DROPS],
    },
    {
      filename: ROOT,
      code: bus('{ onError: (error, event) => console.error(error) }'),
      errors: [DROPS],
    },
    {
      filename: ROOT,
      code: bus('{ onError(error, event) { log(event.id, error); } }'),
      errors: [DROPS],
    },
    {
      filename: ROOT,
      code: bus('{ onError: (error, { id }) => log(id, error) }'),
      errors: [DROPS],
    },
    {
      filename: LIBRARY,
      code: bus('{ onError: function (error) { log(error); } }'),
      errors: [DROPS],
    },
    // A default value on the event parameter is not a read of event.type.
    {
      filename: ROOT,
      code: bus('{ onError: (error, event = fallback) => log(error) }'),
      errors: [DROPS],
    },
    {
      filename: ROOT,
      code: bus('{ onError: (error, event = fallback) => log(event.id) }'),
      errors: [DROPS],
    },
    {
      filename: ROOT,
      code: bus('{ onError: (error, { id } = fallback) => log(id, error) }'),
      errors: [DROPS],
    },
    // A `this` parameter does not count as the event parameter.
    {
      filename: ROOT,
      code: bus('{ onError: function (this: void, error) { log(error); } }'),
      errors: [DROPS],
    },
    {
      filename: ROOT,
      code: bus(
        '{ onError: function (this: void, error, event) { log(error); } }',
      ),
      errors: [DROPS],
    },
    // A string key.
    {
      filename: ROOT,
      code: bus("{ 'onError': (error) => log(error) }"),
      errors: [DROPS],
    },
    // A numeric key is not `onError`.
    { filename: ROOT, code: bus('{ 1: onError }'), errors: [WITHOUT] },
    // `as` and `satisfies` around the options.
    { filename: ROOT, code: bus('{} satisfies Options'), errors: [WITHOUT] },
    { filename: ROOT, code: bus('{} as Options'), errors: [WITHOUT] },
    {
      filename: ROOT,
      code: bus(
        '({ onError: (error) => log(error) } as Options) satisfies Options',
      ),
      errors: [DROPS],
    },
    // An aliased import.
    {
      filename: ROOT,
      code: "import { DomainEventBus as Bus } from '@tactical-ddd/core';\nconst bus = new Bus();",
      errors: [WITHOUT],
    },
  ],
});
