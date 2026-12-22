import { renderGroup } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { loadableByConstructors } from './loadable-by-constructors.js';

const CORE_ADAPTER = 'libs/orders/core/src/lib/infrastructure/order.adapter.ts';

/** One report; the built text is checked to start with TD-0008. */
function error(): { messageId: 'loadableLiteral' } {
  const text = loadableByConstructors.meta.messages.loadableLiteral;
  expect(text.startsWith('TD-0008: ')).toBe(true);
  return { messageId: 'loadableLiteral' };
}

const LITERAL = `import { LoadStatus } from '@tactical-ddd/core';
export const state = { status: LoadStatus.Loading };`;

describe('loadable-by-constructors', () => {
  it('points its docs at TD-0008', () => {
    expect(loadableByConstructors.meta.docs?.url).toBe(recordUrl('TD-0008'));
  });

  it('cites TD-0008 and no other record, naming the three constructors', () => {
    const built = loadableByConstructors.meta.messages.loadableLiteral;
    expect(built.match(/TD-\d{4}/g)).toEqual(['TD-0008']);
    expect(built).toContain('loading()');
    expect(built).toContain('ready()');
    expect(built).toContain('failed()');
  });

  it('declares one message for its one bullet', () => {
    expect(Object.keys(loadableByConstructors.meta.messages)).toEqual([
      'loadableLiteral',
    ]);
  });
});

ruleTester.run('loadable-by-constructors', loadableByConstructors, {
  valid: [
    ...renderGroup('domain-core'),
    ...renderGroup('use-case'),
    ...renderGroup('resolver'),
    ...renderGroup('domain-interceptor'),
    // The constructors.
    {
      filename: CORE_ADAPTER,
      code: `import { failed, loading, ready } from '@tactical-ddd/core';
export const a = loading();
export const b = ready(order);
export const c = failed(reason, last);`,
    },
    // A type position, a comparison, a switch case, a destructuring pattern.
    {
      filename: CORE_ADAPTER,
      code: `type S<T> = { status: LoadStatus.Ready; value: T };
export function f(s: S<number>): boolean {
  if (s.status === LoadStatus.Ready) return true;
  switch (s.status) {
    case LoadStatus.Failed:
      return false;
  }
  const { status = LoadStatus.Loading } = s;
  return status === LoadStatus.Loading;
}`,
    },
    // An assignment pattern whose property value is a LoadStatus member: the
    // Property sits in an ObjectPattern, not in an ObjectExpression.
    {
      filename: CORE_ADAPTER,
      code: `({ status: LoadStatus.Loading } = s);`,
    },
    // A string literal and a computed key are not the bullet.
    {
      filename: CORE_ADAPTER,
      code: `export const a = { status: 'ready' };
export const b = { [key]: LoadStatus.Ready };`,
    },
    // Exempt files and layers.
    {
      filename: 'libs/orders/core/src/lib/infrastructure/order.adapter.spec.ts',
      code: LITERAL,
    },
    {
      filename: 'libs/orders/core/src/lib/infrastructure/order.testing.ts',
      code: LITERAL,
    },
    {
      filename: 'libs/orders/contracts/src/lib/order.ts',
      code: LITERAL,
    },
    {
      filename: 'apps/web/src/app/order-page.ts',
      code: LITERAL,
    },
  ],
  invalid: [
    { filename: CORE_ADAPTER, code: LITERAL, errors: [error()] },
    {
      filename: 'libs/orders/features/src/lib/order-list.ts',
      code: `export const s = { status: LoadStatus.Ready, value, stale: false };`,
      errors: [error()],
    },
    {
      filename: 'libs/shared/infrastructure/src/lib/http.adapter.ts',
      code: `export const s = { 'status': LoadStatus.Failed, reason };`,
      errors: [error()],
    },
    {
      filename: 'libs/orders/ui/src/lib/order-card.ts',
      code: LITERAL,
      errors: [error()],
    },
    {
      filename: 'libs/shared/utils/src/lib/loadable.ts',
      code: LITERAL,
      errors: [error()],
    },
  ],
});
