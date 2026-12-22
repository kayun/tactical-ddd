import { renderGroup } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { noHttpErrorInApplication } from './no-http-error-in-application.js';

const USE_CASE =
  'libs/orders/core/src/lib/application/use-cases/place-order.use-case.ts';
const ENTITY = 'libs/orders/core/src/lib/domain/order.entity.ts';
const RESOLVER =
  'libs/orders/core/src/lib/infrastructure/resolvers/sign-in.resolver.ts';
const INTERCEPTOR =
  'libs/orders/core/src/lib/infrastructure/interceptors/auth.interceptor.ts';

type MessageId = keyof typeof noHttpErrorInApplication.meta.messages;

const RECORD_OF: Readonly<Record<MessageId, string>> = {
  httpErrorInApplication: 'TD-0027',
  httpOutsideInfrastructure: 'TD-0016',
};

/** One report; its built text is checked to start with the bullet's record. */
function error(messageId: MessageId): { messageId: MessageId } {
  const text = noHttpErrorInApplication.meta.messages[messageId];
  expect(text.startsWith(`${RECORD_OF[messageId]}: `)).toBe(true);
  return { messageId };
}

const TD_0027 = (): { messageId: MessageId } => error('httpErrorInApplication');
const TD_0016 = (): { messageId: MessageId } =>
  error('httpOutsideInfrastructure');

const INFRASTRUCTURE_HTTP = `import { HttpError } from '@org/shared-infrastructure';
import axios from 'axios';
export function map(error: unknown): string {
  if (error instanceof HttpError && error.status === 401) return 'unauthorized';
  if (error instanceof HttpError && error.status >= 500) return 'unavailable';
  return axios.name;
}`;

describe('no-http-error-in-application', () => {
  it('points its docs at TD-0027', () => {
    expect(noHttpErrorInApplication.meta.docs?.url).toBe(recordUrl('TD-0027'));
  });

  it.each(Object.entries(RECORD_OF))(
    '%s cites %s and no other record, with a reason',
    (messageId, record) => {
      const built =
        noHttpErrorInApplication.meta.messages[messageId as MessageId];
      expect(built.match(/TD-\d{4}/g)).toEqual([record]);
      const [reason] = built.slice(`${record}: `.length).split(' — ');
      expect(reason?.trim()).not.toBe('');
    },
  );

  it('declares one message per bullet', () => {
    expect(Object.keys(noHttpErrorInApplication.meta.messages)).toEqual([
      'httpErrorInApplication',
      'httpOutsideInfrastructure',
    ]);
  });
});

ruleTester.run('no-http-error-in-application', noHttpErrorInApplication, {
  valid: [
    ...renderGroup('resolver'),
    ...renderGroup('domain-interceptor'),
    ...renderGroup('domain-core'),
    ...renderGroup('use-case'),
    ...renderGroup('resolver-port'),
    // `fetch`, `HttpError` and status checks in the shared infrastructure.
    ...renderGroup('shared-infrastructure'),
    // Real HTTP handling under infrastructure/ is left alone.
    { filename: RESOLVER, code: INFRASTRUCTURE_HTTP },
    { filename: INTERCEPTOR, code: INFRASTRUCTURE_HTTP },
    // A DomainError subclass thrown in domain/.
    {
      filename: ENTITY,
      code: `import { DomainError } from '@tactical-ddd/core';
export class OrderNotPlaced extends DomainError {}
export function place(): void { throw new OrderNotPlaced('no lines'); }`,
    },
    // A relational comparison with a literal and no `status` operand.
    {
      filename: USE_CASE,
      code: `export const tooMany = (items: string[]) => items.length > 100;`,
    },
    // `HttpError` in domain/: TD-0016 #4 names no error class.
    {
      filename: ENTITY,
      code: `export type Failure = { kind: 'HttpError' }; declare const HttpError: unknown;`,
    },
    // An entity's own status field and a quantity limit in domain/.
    {
      filename: ENTITY,
      code: `export class Order { private status = 'placed'; shipped() { return this.status === 'shipped'; } }`,
    },
    {
      filename: ENTITY,
      code: `export const full = (lines: string[]) => lines.length === 100;`,
    },
    {
      filename: ENTITY,
      code: `export function label(order: { status: string }): string { switch (order.status) { case 'placed': return 'p'; default: return ''; } }`,
    },
    {
      filename: ENTITY,
      code: `export function limit(n: number): boolean { switch (n) { case 500: return true; default: return false; } }`,
    },
    // Specs and testing files.
    {
      filename:
        'libs/orders/core/src/lib/application/use-cases/place-order.use-case.spec.ts',
      code: `if (e.status === 401) throw e;`,
    },
    {
      filename: 'libs/orders/core/src/lib/application/orders.testing.ts',
      code: `import axios from 'axios';`,
    },
    // A local `fetch`.
    {
      filename: ENTITY,
      code: `function fetch(id: string): string { return id; }
export const order = fetch('1');`,
    },
    // Another layer.
    {
      filename: 'libs/orders/features/src/lib/application/orders.ts',
      code: `if (e.status === 401) throw e;`,
    },
  ],
  invalid: [
    // TD-0027 #5 under application/.
    {
      filename: USE_CASE,
      code: `import { HttpError } from '@org/shared-infrastructure';`,
      errors: [TD_0027()],
    },
    {
      filename: USE_CASE,
      code: `export const isHttp = (e: unknown) => e instanceof HttpError;`,
      errors: [TD_0027()],
    },
    {
      filename: USE_CASE,
      code: `export function f(e: HttpError) { return e; }`,
      errors: [TD_0027()],
    },
    {
      filename: USE_CASE,
      code: `if (e.status === 401) throw e;`,
      errors: [TD_0027()],
    },
    {
      filename: USE_CASE,
      code: `if (res.status >= 500) retry();`,
      errors: [TD_0027()],
    },
    {
      filename: USE_CASE,
      code: `if (status < 400) ok();`,
      errors: [TD_0027()],
    },
    {
      filename: USE_CASE,
      code: `if (code === 404) missing();`,
      errors: [TD_0027()],
    },
    {
      filename: USE_CASE,
      code: `switch (code) { case 503: retry(); }`,
      errors: [TD_0027()],
    },
    {
      filename: USE_CASE,
      code: `switch (res.status) { case 'ok': break; }`,
      errors: [TD_0027()],
    },
    {
      filename: 'libs/orders/core-web/src/lib/application/orders.facade.ts',
      code: `if (e?.status !== 200) fail();`,
      errors: [TD_0027()],
    },
    // One report for a name given twice in the AST.
    {
      filename: USE_CASE,
      code: `export { HttpError } from 'x';`,
      errors: [TD_0027()],
    },
    {
      filename: USE_CASE,
      code: `declare const HttpError: unknown; export { HttpError };`,
      errors: [TD_0027(), TD_0027()],
    },
    {
      filename: USE_CASE,
      code: `declare const HttpError: unknown; export const o = { HttpError };`,
      errors: [TD_0027(), TD_0027()],
    },
    {
      filename: USE_CASE,
      code: `import { HttpError as E } from '@org/shared-infrastructure';`,
      errors: [TD_0027()],
    },
    // Precedence: a status check in application/ is reported once, TD-0027.
    {
      filename: USE_CASE,
      code: `if (e.status === 404) missing();`,
      errors: [TD_0027()],
    },
    // TD-0016 #4 under application/: an HTTP client or a global fetch.
    {
      filename: USE_CASE,
      code: `import axios from 'axios';`,
      errors: [TD_0016()],
    },
    {
      filename: USE_CASE,
      code: `export const load = () => fetch('/x');`,
      errors: [TD_0016()],
    },
    {
      filename: USE_CASE,
      code: `export const load = () => globalThis.fetch('/x');`,
      errors: [TD_0016()],
    },
    {
      filename: USE_CASE,
      code: `export { get } from 'axios';`,
      errors: [TD_0016()],
    },
    {
      filename: USE_CASE,
      code: `import x from 'axios/unsafe';`,
      errors: [TD_0016()],
    },
    // TD-0016 #4 under domain/.
    {
      filename: ENTITY,
      code: `export const failed = (res: { status: number }) => res.status >= 500;`,
      errors: [TD_0016()],
    },
    {
      filename: ENTITY,
      code: `export function f(status: number): void { switch (status) { case 404: break; } }`,
      errors: [TD_0016()],
    },
    {
      filename: ENTITY,
      code: `export class Order { private status = 0; missing() { return this.status === 404; } }`,
      errors: [TD_0016()],
    },
    {
      filename: ENTITY,
      code: `import ky from 'ky';`,
      errors: [TD_0016()],
    },
    {
      filename: ENTITY,
      code: `import type { HttpHeaders } from '@angular/common/http';`,
      errors: [TD_0016()],
    },
    {
      filename: ENTITY,
      code: `export * from 'undici';`,
      errors: [TD_0016()],
    },
    {
      filename: ENTITY,
      code: `const got = await import('got');`,
      errors: [TD_0016()],
    },
    {
      filename: ENTITY,
      code: `export const load = () => fetch('/x');`,
      errors: [TD_0016()],
    },
  ],
});
