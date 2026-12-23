import {
  renderGroup,
  type FeaturesPreset,
} from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { noExplicitInjectionType } from './no-explicit-injection-type.js';

const PRESETS: readonly FeaturesPreset[] = ['react', 'vue', 'lit'];
const ESM = [false, true] as const;

const REACT_HOOK = 'libs/orders/features/src/lib/hooks/use-orders-facade.ts';
const VUE_COMPOSABLE =
  'libs/orders/features/src/lib/composables/use-orders-facade.ts';
const LIT_CONTROLLER =
  'libs/orders/features/src/lib/controllers/orders-facade.controller.ts';

/** One report; the built text is checked to cite TD-0017 alone. */
function error(callee: string): {
  messageId: 'explicitInjectionType';
  data: { callee: string };
} {
  const text = noExplicitInjectionType.meta.messages.explicitInjectionType;
  expect(text.startsWith('TD-0017: ')).toBe(true);
  return { messageId: 'explicitInjectionType', data: { callee } };
}

const USE_INJECTION = `import { useInjection } from '@tactical-ddd/react';
export const useOrdersFacade = () => useInjection<OrdersFacade>(OrdersFacade.$);`;

const NEW_CONTROLLER = `import { InjectionController } from '@tactical-ddd/lit';
export const make = (host: Host) => new InjectionController<OrdersFacade>(host, OrdersFacade.$);`;

describe('no-explicit-injection-type', () => {
  it('points its docs at TD-0017', () => {
    expect(noExplicitInjectionType.meta.docs?.url).toBe(recordUrl('TD-0017'));
  });

  it('cites TD-0017 and no other record', () => {
    const message = noExplicitInjectionType.meta.messages.explicitInjectionType;
    expect(message.startsWith('TD-0017: ')).toBe(true);
    expect(message.match(/TD-\d{4}/g)).toEqual(['TD-0017']);
  });

  it('declares one message for its one bullet', () => {
    expect(Object.keys(noExplicitInjectionType.meta.messages)).toEqual([
      'explicitInjectionType',
    ]);
  });

  it('is given a Lit controller that extends InjectionController<…>', () => {
    const lit = renderGroup('domain-features', { preset: 'lit' });
    expect(
      lit.some(({ code }) => code.includes('extends InjectionController<')),
    ).toBe(true);
  });
});

ruleTester.run('no-explicit-injection-type', noExplicitInjectionType, {
  valid: [
    // Every file of every features preset, CommonJS and ESM.
    ...PRESETS.flatMap((preset) =>
      ESM.flatMap((esm) => renderGroup('domain-features', { preset, esm })),
    ),
    // The composition root and its spec.
    ...renderGroup('composition-root'),
    ...renderGroup('composition-root-spec'),
    // The token carries the type.
    {
      filename: REACT_HOOK,
      code: `import { useInjection } from '@tactical-ddd/react';
export const useOrdersFacade = () => useInjection(OrdersFacade.$);`,
    },
    {
      filename: LIT_CONTROLLER,
      code: `import { InjectionController } from '@tactical-ddd/lit';
export const make = (host: Host) => new InjectionController(host, OrdersFacade.$);`,
    },
    // A superclass type argument is not a new expression's.
    {
      filename: LIT_CONTROLLER,
      code: `import { InjectionController } from '@tactical-ddd/lit';
export class OrdersFacadeController extends InjectionController<OrdersFacade> {
  constructor(host: Host) {
    super(host, OrdersFacade.$);
  }
}`,
    },
    // Another hook with a type argument.
    {
      filename: REACT_HOOK,
      code: `export const orders = useWatch<Order[]>(facade.orders);`,
    },
    // A computed member is not the call the bullet names.
    {
      filename: REACT_HOOK,
      code: `export const f = di['useInjection']<OrdersFacade>(OrdersFacade.$);`,
    },
    // Another layer.
    {
      filename: 'libs/orders/core/src/lib/orders.ts',
      code: USE_INJECTION,
    },
    {
      filename: 'libs/orders/infrastructure-web/src/lib/x.ts',
      code: NEW_CONTROLLER,
    },
    // Outside libs/ and apps/.
    { filename: 'tools/scripts/x.ts', code: USE_INJECTION },
  ],
  invalid: [
    {
      filename: REACT_HOOK,
      code: USE_INJECTION,
      errors: [error('useInjection(')],
    },
    {
      filename: VUE_COMPOSABLE,
      code: `import { useInjection } from '@tactical-ddd/vue';
export const useOrdersFacade = () => useInjection<OrdersFacade>(OrdersFacade.$);`,
      errors: [error('useInjection(')],
    },
    // An aliased import.
    {
      filename: REACT_HOOK,
      code: `import { useInjection as inject } from '@tactical-ddd/react';
export const useOrdersFacade = () => inject<OrdersFacade>(OrdersFacade.$);`,
      errors: [error('useInjection(')],
    },
    // A namespace import.
    {
      filename: REACT_HOOK,
      code: `import * as di from '@tactical-ddd/react';
export const useOrdersFacade = () => di.useInjection<OrdersFacade>(OrdersFacade.$);`,
      errors: [error('useInjection(')],
    },
    {
      filename: LIT_CONTROLLER,
      code: NEW_CONTROLLER,
      errors: [error('new InjectionController(')],
    },
    {
      filename: LIT_CONTROLLER,
      code: `import * as di from '@tactical-ddd/lit';
export const make = (host: Host) => new di.InjectionController<OrdersFacade>(host, OrdersFacade.$);`,
      errors: [error('new InjectionController(')],
    },
    // A ui library, an application and a features spec.
    {
      filename: 'libs/orders/ui/src/lib/x.ts',
      code: USE_INJECTION,
      errors: [error('useInjection(')],
    },
    {
      filename: 'apps/web/src/app.tsx',
      code: USE_INJECTION,
      errors: [error('useInjection(')],
    },
    {
      filename: 'apps/web/src/app.ts',
      code: NEW_CONTROLLER,
      errors: [error('new InjectionController(')],
    },
    {
      filename: 'libs/orders/features/src/lib/hooks/use-orders-facade.spec.ts',
      code: USE_INJECTION,
      errors: [error('useInjection(')],
    },
  ],
});
