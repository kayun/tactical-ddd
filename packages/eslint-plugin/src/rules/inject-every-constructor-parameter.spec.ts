import { renderGroup } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { injectEveryConstructorParameter } from './inject-every-constructor-parameter.js';

const USE_CASE =
  'libs/orders/core/src/lib/application/use-cases/place-order.use-case.ts';
const WEB_ADAPTER =
  'libs/orders/core-web/src/lib/infrastructure/order.adapter.ts';

/** One report; the built text is checked to start with TD-0017. */
function error(): { messageId: 'parameterWithoutInject' } {
  const text =
    injectEveryConstructorParameter.meta.messages.parameterWithoutInject;
  expect(text.startsWith('TD-0017: ')).toBe(true);
  return { messageId: 'parameterWithoutInject' };
}

const UNDECORATED = `import { injectable } from 'inversify';
@injectable()
export class PlaceOrder {
  constructor(repository: OrderRepository) {}
}`;

describe('inject-every-constructor-parameter', () => {
  it('points its docs at TD-0017', () => {
    expect(injectEveryConstructorParameter.meta.docs?.url).toBe(
      recordUrl('TD-0017'),
    );
  });

  it('cites TD-0017 and no other record, naming both @inject forms', () => {
    const built =
      injectEveryConstructorParameter.meta.messages.parameterWithoutInject;
    expect(built.match(/TD-\d{4}/g)).toEqual(['TD-0017']);
    expect(built).toContain('@inject(Token.$)');
    expect(built).toContain('@inject(Class)');
  });

  it('declares one message for its one bullet', () => {
    expect(Object.keys(injectEveryConstructorParameter.meta.messages)).toEqual([
      'parameterWithoutInject',
    ]);
  });
});

ruleTester.run(
  'inject-every-constructor-parameter',
  injectEveryConstructorParameter,
  {
    valid: [
      ...renderGroup('domain-core'),
      ...renderGroup('use-case'),
      ...renderGroup('resolver'),
      ...renderGroup('domain-interceptor'),
      // A parameter property with @inject(Token.$), and @inject(Class).
      {
        filename: USE_CASE,
        code: `import { inject, injectable } from 'inversify';
@injectable()
export class PlaceOrder {
  constructor(
    @inject(OrderRepository.$) private readonly repository: OrderRepository,
    @inject(Clock) clock: Clock,
  ) {}
}`,
      },
      // A multi-binding counts as @inject.
      {
        filename: USE_CASE,
        code: `@injectable()
export class Pipeline {
  constructor(@multiInject(Interceptor.$) readonly interceptors: Interceptor[]) {}
}`,
      },
      // An entity is built with new: no @injectable(), not checked.
      {
        filename: 'libs/orders/core/src/lib/domain/order.entity.ts',
        code: `import { Entity } from '@tactical-ddd/core';
export class Order extends Entity<OrderId> {
  constructor(id: OrderId, private readonly lines: OrderLine[]) {
    super(id);
  }
}`,
      },
      // An @injectable() class without a constructor, and an overload signature.
      {
        filename: USE_CASE,
        code: `@injectable()
export class Noop {}`,
      },
      {
        filename: USE_CASE,
        code: `@injectable()
export class PlaceOrder {
  constructor(repository: OrderRepository);
  constructor(@inject(OrderRepository.$) repository: OrderRepository) {}
}`,
      },
      // Exempt files and other layers.
      {
        filename:
          'libs/orders/core/src/lib/application/use-cases/place-order.use-case.spec.ts',
        code: UNDECORATED,
      },
      {
        filename: 'libs/orders/core/src/lib/application/place-order.testing.ts',
        code: UNDECORATED,
      },
      {
        filename: 'libs/orders/features/src/lib/order-list.ts',
        code: UNDECORATED,
      },
    ],
    invalid: [
      // A plain parameter.
      { filename: USE_CASE, code: UNDECORATED, errors: [error()] },
      // A parameter property.
      {
        filename: USE_CASE,
        code: `@injectable()
export class PlaceOrder {
  constructor(private readonly repository: OrderRepository) {}
}`,
        errors: [error()],
      },
      // @optional() alone is not @inject.
      {
        filename: USE_CASE,
        code: `@injectable()
export class PlaceOrder {
  constructor(@optional() repository?: OrderRepository) {}
}`,
        errors: [error()],
      },
      // Two bad parameters, one good one.
      {
        filename: USE_CASE,
        code: `@injectable()
export class PlaceOrder {
  constructor(
    a: A,
    @inject(B.$) b: B,
    private readonly c: C,
  ) {}
}`,
        errors: [error(), error()],
      },
      // A class expression.
      {
        filename: USE_CASE,
        code: `export const PlaceOrder = @injectable() class {
  constructor(repository: OrderRepository) {}
};`,
        errors: [error()],
      },
      // A core-<platform> library.
      { filename: WEB_ADAPTER, code: UNDECORATED, errors: [error()] },
    ],
  },
);
