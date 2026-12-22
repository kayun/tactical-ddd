import { renderGroup } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { domainThrowsDomainError } from './domain-throws-domain-error.js';

const ENTITY = 'libs/orders/core/src/lib/domain/order.entity.ts';
const WEB_ENTITY = 'libs/orders/core-web/src/lib/domain/order.entity.ts';

/** One report; the built text is checked to start with TD-0011. */
function error(): { messageId: 'genericErrorInDomain' } {
  const text = domainThrowsDomainError.meta.messages.genericErrorInDomain;
  expect(text.startsWith('TD-0011: ')).toBe(true);
  return { messageId: 'genericErrorInDomain' };
}

const THROWS_NEW = `throw new Error('x');`;
const THROWS_CALL = `throw Error('x');`;

describe('domain-throws-domain-error', () => {
  it('points its docs at TD-0011', () => {
    expect(domainThrowsDomainError.meta.docs?.url).toBe(recordUrl('TD-0011'));
  });

  it('cites TD-0011 and no other record, with a reason', () => {
    const built = domainThrowsDomainError.meta.messages.genericErrorInDomain;
    expect(built.match(/TD-\d{4}/g)).toEqual(['TD-0011']);
    expect(built.startsWith('TD-0011: ')).toBe(true);
    const [reason] = built.slice('TD-0011: '.length).split(' — ');
    expect(reason?.trim()).not.toBe('');
  });

  it('declares one message for its one bullet', () => {
    expect(Object.keys(domainThrowsDomainError.meta.messages)).toEqual([
      'genericErrorInDomain',
    ]);
  });
});

ruleTester.run('domain-throws-domain-error', domainThrowsDomainError, {
  valid: [
    // The facade template in application/ throws `new Error`: not domain/.
    ...renderGroup('domain-core'),
    ...renderGroup('use-case'),
    // A DomainError subclass thrown in domain/.
    {
      filename: ENTITY,
      code: `import { DomainError } from '@tactical-ddd/core';
export class OrderNotPlaced extends DomainError {}
export function place(): void {
  throw new OrderNotPlaced('the order has no lines');
}`,
    },
    // Exempt files and other folders.
    {
      filename: 'libs/orders/core/src/lib/domain/order.entity.spec.ts',
      code: THROWS_NEW,
    },
    {
      filename: 'libs/orders/core/src/lib/domain/order.testing.ts',
      code: THROWS_NEW,
    },
    {
      filename:
        'libs/orders/core/src/lib/application/use-cases/place-order.use-case.ts',
      code: THROWS_NEW,
    },
    {
      filename: 'libs/orders/core/src/lib/infrastructure/order.adapter.ts',
      code: THROWS_NEW,
    },
    // A local `Error` shadows the global.
    {
      filename: ENTITY,
      code: `class Error {}
throw new Error();`,
    },
    {
      filename: ENTITY,
      code: `import { Error } from './error';
export function fail(): never { throw Error('x'); }`,
    },
    // Built-ins the bullet does not name, `globalThis.Error`, an Error not thrown.
    { filename: ENTITY, code: `throw new TypeError('x');` },
    { filename: ENTITY, code: `throw new globalThis.Error('x');` },
    { filename: ENTITY, code: `const e = new Error('x');` },
    { filename: ENTITY, code: `export function f(e: unknown) { throw e; }` },
  ],
  invalid: [
    // TD-0011 #4: `throw new Error` and `throw Error` inside domain/.
    { filename: ENTITY, code: THROWS_NEW, errors: [error()] },
    { filename: ENTITY, code: THROWS_CALL, errors: [error()] },
    {
      filename: ENTITY,
      code: `export class Order {
  place(): void {
    if (this.lines.length === 0) throw new Error('no lines');
  }
  private readonly lines: string[] = [];
}`,
      errors: [error()],
    },
    // A platform core library.
    { filename: WEB_ENTITY, code: THROWS_NEW, errors: [error()] },
    { filename: WEB_ENTITY, code: THROWS_CALL, errors: [error()] },
  ],
});
