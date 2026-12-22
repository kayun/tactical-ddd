import { renderGroup } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { noFacadeInUseCase } from './no-facade-in-use-case.js';

const USE_CASE =
  'libs/orders/core/src/lib/application/use-cases/place-order.use-case.ts';

/** The built message of the rule, with its placeholders filled in. */
function message(facade: string): string {
  return noFacadeInUseCase.meta.messages.facadeInUseCase.replace(
    /\{\{\s*(\w+)\s*\}\}/g,
    () => facade,
  );
}

/** One report naming `facade`; its built text is checked to start with TD-0002. */
function error(facade: string): {
  messageId: 'facadeInUseCase';
  data: { facade: string };
} {
  const text = message(facade);
  expect(text.startsWith('TD-0002: ')).toBe(true);
  expect(text).toContain(facade);
  return { messageId: 'facadeInUseCase', data: { facade } };
}

const INJECTS_FACADE = `
export class PlaceOrderUseCase {
  constructor(private readonly orders: OrdersFacade) {}
}`;

describe('no-facade-in-use-case', () => {
  it('points its docs at TD-0002', () => {
    expect(noFacadeInUseCase.meta.docs?.url).toBe(recordUrl('TD-0002'));
  });

  it('cites TD-0002 and no other record, with a reason', () => {
    const built = noFacadeInUseCase.meta.messages.facadeInUseCase;
    expect(built.match(/TD-\d{4}/g)).toEqual(['TD-0002']);
    expect(built.startsWith('TD-0002: ')).toBe(true);
    const [reason] = built.slice('TD-0002: '.length).split(' — ');
    expect(reason?.trim()).not.toBe('');
  });

  it('declares one message for its one bullet', () => {
    expect(Object.keys(noFacadeInUseCase.meta.messages)).toEqual([
      'facadeInUseCase',
    ]);
  });
});

ruleTester.run('no-facade-in-use-case', noFacadeInUseCase, {
  valid: [
    ...renderGroup('use-case'),
    ...renderGroup('domain-core'),
    // A use case injecting a port by its token.
    {
      filename: USE_CASE,
      code: `
export class PlaceOrderUseCase implements UseCase<[], Promise<void>> {
  constructor(
    @inject(PaymentGatewayPort.$) private readonly payments: PaymentGatewayPort,
  ) {}
}`,
    },
    // Not a use case, even under use-cases/.
    {
      filename: USE_CASE,
      code: `
export class OrdersSaga {
  constructor(@inject(OrdersFacade.$) private readonly orders: OrdersFacade) {}
}`,
    },
    // The kernel role helper is not `<Name>Facade`.
    {
      filename: USE_CASE,
      code: `
export class PlaceOrderUseCase {
  constructor(private readonly role: Facade<{ place(): void }>) {}
}`,
    },
    // A class property, not a constructor parameter.
    {
      filename: USE_CASE,
      code: `
export class PlaceOrderUseCase {
  @inject(OrdersFacade.$) private readonly orders!: OrdersFacade;
}`,
    },
    // `@multiInject` and a `Symbol.for(…)` token are not `@inject(<Name>Facade.$)`.
    {
      filename: USE_CASE,
      code: `
export class PlaceOrderUseCase {
  constructor(@multiInject(OrdersFacade.$) f: unknown[]) {}
}`,
    },
    {
      filename: USE_CASE,
      code: `
export class PlaceOrderUseCase {
  constructor(@inject(Symbol.for('OrdersFacade')) f: unknown) {}
}`,
    },
    // Exempt files and other layers.
    {
      filename:
        'libs/orders/core/src/lib/application/use-cases/place-order.use-case.spec.ts',
      code: INJECTS_FACADE,
    },
    {
      filename: 'libs/orders/core/src/lib/orders.testing.ts',
      code: INJECTS_FACADE,
    },
    {
      filename: 'libs/orders/features/src/lib/place-order.ts',
      code: INJECTS_FACADE,
    },
  ],
  invalid: [
    // TD-0002 #5: a typed parameter.
    {
      filename: USE_CASE,
      code: `
export class PlaceOrderUseCase {
  constructor(orders: OrdersFacade) {}
}`,
      errors: [error('OrdersFacade')],
    },
    {
      filename: USE_CASE,
      code: `
export class PlaceOrderUseCase {
  constructor(orders: CoreOrdersFacade) {}
}`,
      errors: [error('CoreOrdersFacade')],
    },
    // A parameter property, typed and injected: one report.
    {
      filename: USE_CASE,
      code: `
export class PlaceOrderUseCase {
  constructor(@inject(OrdersFacade.$) private readonly f: OrdersFacade) {}
}`,
      errors: [error('OrdersFacade')],
    },
    {
      filename: USE_CASE,
      code: INJECTS_FACADE,
      errors: [error('OrdersFacade')],
    },
    // Injected by token, typed otherwise.
    {
      filename: USE_CASE,
      code: `
export class PlaceOrderUseCase {
  constructor(@inject(OrdersFacade.$) f: unknown) {}
}`,
      errors: [error('OrdersFacade')],
    },
    // A use case by its kernel type, not by its name.
    {
      filename: USE_CASE,
      code: `
export class PlaceOrder implements UseCase<[], void> {
  constructor(f: OrdersFacade) {}
  execute(): void {}
}`,
      errors: [error('OrdersFacade')],
    },
    // A use case by the kernel class it extends, with a defaulted parameter.
    {
      filename: USE_CASE,
      code: `
export class PlaceOrder extends UseCase {
  constructor(f: OrdersFacade = x) {
    super();
  }
}`,
      errors: [error('OrdersFacade')],
    },
    // A parameter property with a default.
    {
      filename: USE_CASE,
      code: `
export class PlaceOrderUseCase {
  constructor(private readonly f: OrdersFacade = x) {}
}`,
      errors: [error('OrdersFacade')],
    },
    // Injected through a namespaced `inject`.
    {
      filename: USE_CASE,
      code: `
export class PlaceOrderUseCase {
  constructor(@di.inject(OrdersFacade.$) f: unknown) {}
}`,
      errors: [error('OrdersFacade')],
    },
    // Decided from identifiers, not from the use-cases/ folder.
    {
      filename: 'libs/orders/core/src/lib/domain/x.ts',
      code: INJECTS_FACADE,
      errors: [error('OrdersFacade')],
    },
    // A class expression bound to a `*UseCase` variable, in a platform core.
    {
      filename: 'libs/orders/core-web/src/lib/x.ts',
      code: 'export const PlaceOrderUseCase = class { constructor(f: core.OrdersFacade) {} };',
      errors: [error('OrdersFacade')],
    },
  ],
});
