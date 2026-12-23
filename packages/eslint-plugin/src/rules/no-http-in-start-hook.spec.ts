import {
  renderGroup,
  type InfrastructurePlatform,
} from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { noHttpInStartHook } from './no-http-in-start-hook.js';

const PLATFORMS: readonly InfrastructurePlatform[] = ['node', 'web', 'native'];

const CORE_MODULE = 'libs/orders/core/src/lib/orders-core.module.ts';

const DOMAIN_CORE = renderGroup('domain-core');

const name = (value: string, hook = 'startOrders') =>
  ({ messageId: 'httpNameInStartHook', data: { name: value, hook } }) as const;

const wiring = (call: string, hook = 'startOrders') =>
  ({
    messageId: 'interceptorWiringInStartHook',
    data: { call, hook },
  }) as const;

const IMPORTS = `import type { Container } from 'inversify';
import { HttpInterceptor, HttpTransport } from '@org/shared-contracts';
import { FetchHttpTransport } from '@org/shared-infrastructure';
`;

const HOOK_WITH_INTERCEPTOR = `${IMPORTS}
export const startOrders = (container: Container): (() => void) => {
  container.get(HttpInterceptor.$);
  return () => {};
};`;

describe('no-http-in-start-hook', () => {
  it('points its docs at TD-0017', () => {
    expect(noHttpInStartHook.meta.docs?.url).toBe(recordUrl('TD-0017'));
  });

  it('cites TD-0017 and TD-0027, one record per message', () => {
    const { httpNameInStartHook, interceptorWiringInStartHook } =
      noHttpInStartHook.meta.messages;
    expect(httpNameInStartHook.match(/TD-\d{4}/g)).toEqual(['TD-0017']);
    expect(httpNameInStartHook.startsWith('TD-0017: ')).toBe(true);
    expect(interceptorWiringInStartHook.startsWith('TD-0027: ')).toBe(true);
    expect(interceptorWiringInStartHook.match(/TD-\d{4}/g)).toEqual([
      'TD-0027',
    ]);
  });

  it('declares one message per bullet', () => {
    expect(Object.keys(noHttpInStartHook.meta.messages)).toEqual([
      'httpNameInStartHook',
      'interceptorWiringInStartHook',
    ]);
  });

  it('is checked against the core module that declares the start hook', () => {
    const module = DOMAIN_CORE.find((file) =>
      file.filename.endsWith('src/lib/orders-core.module.ts'),
    );
    expect(module?.code).toContain('export const startOrders = (');
  });
});

ruleTester.run('no-http-in-start-hook', noHttpInStartHook, {
  valid: [
    ...DOMAIN_CORE,
    ...renderGroup('domain-core', { esm: true }),
    ...renderGroup('domain-interceptor'),
    ...renderGroup('resolver'),
    ...renderGroup('shared-infrastructure'),
    ...PLATFORMS.flatMap((platform) =>
      renderGroup('domain-infrastructure', { platform }),
    ),
    ...renderGroup('composition-root'),
    // The interceptor is bound by the module, outside the hook.
    {
      filename: CORE_MODULE,
      code: `${IMPORTS}
import { AuthInterceptor } from './infrastructure/interceptors/auth.interceptor';
export const ordersCoreModule = new ContainerModule((options) => {
  options.bind(HttpInterceptor.$).to(AuthInterceptor).inSingletonScope();
});
export const startOrders = (container: Container): (() => void) => {
  return () => {};
};`,
    },
    // Not exported: not a start hook.
    {
      filename: CORE_MODULE,
      code: `${IMPORTS}
const startOrders = (container: Container) => {
  container.get(HttpInterceptor.$);
};`,
    },
    // `starter` is not `start<Name>`.
    {
      filename: CORE_MODULE,
      code: `${IMPORTS}
export const starter = (container: Container) => {
  container.get(HttpInterceptor.$);
};`,
    },
    // A disposer the hook does not return is not its disposer.
    {
      filename: CORE_MODULE,
      code: `${IMPORTS}
const unrelated = () => { interceptTransport(t, []); };
export const startOrders = (container: Container) => () => {};`,
    },
    // Not references: a namespace member in a type, a member property, an
    // object key and a class member key (documented misses and exclusions).
    {
      filename: CORE_MODULE,
      code: `import * as C from '@org/shared-contracts';
export const startOrders = (container: Container) => {
  const t: C.HttpInterceptor | undefined = undefined;
  const u = x.HttpTransport;
  const v = { HttpTransport: 1 };
  class W {
    FetchHttpTransport = 1;
    HttpInterceptor(): void {}
  }
  return () => {};
};`,
    },
    // Specs and testing files are not checked.
    {
      filename: 'libs/orders/core/src/lib/orders-core.module.spec.ts',
      code: HOOK_WITH_INTERCEPTOR,
    },
    {
      filename: 'libs/orders/core/src/lib/x.testing.ts',
      code: HOOK_WITH_INTERCEPTOR,
    },
    // Another layer.
    {
      filename: 'libs/orders/features/src/lib/x.ts',
      code: HOOK_WITH_INTERCEPTOR,
    },
  ],
  invalid: [
    {
      filename: CORE_MODULE,
      code: HOOK_WITH_INTERCEPTOR,
      errors: [name('HttpInterceptor')],
    },
    {
      filename: CORE_MODULE,
      code: `${IMPORTS}
export const startOrders = (container: Container): (() => void) => {
  const transport: HttpTransport = container.get(Symbol.for('x'));
  return () => {};
};`,
      errors: [name('HttpTransport')],
    },
    // In the disposer.
    {
      filename: CORE_MODULE,
      code: `${IMPORTS}
export const startOrders = (container: Container): (() => void) => {
  return () => {
    container.get(FetchHttpTransport);
  };
};`,
      errors: [name('FetchHttpTransport')],
    },
    // An aliased import is resolved.
    {
      filename: CORE_MODULE,
      code: `import { HttpTransport as T } from '@org/shared-contracts';
export const startOrders = (container: Container) => {
  container.get(T.$);
};`,
      errors: [name('HttpTransport')],
    },
    {
      filename: CORE_MODULE,
      code: `${IMPORTS}
export const startOrders = (container: Container) => {
  transport.addInterceptor(x);
};`,
      errors: [wiring('addInterceptor(')],
    },
    {
      filename: CORE_MODULE,
      code: `export const startOrders = (container: Container) => {
  return () => {
    chain.use(x);
  };
};`,
      errors: [wiring('.use(')],
    },
    // Precedence: one TD-0027 report, the HttpInterceptor inside it is not reported again.
    {
      filename: CORE_MODULE,
      code: `${IMPORTS}
export const startOrders = (container: Container) => {
  interceptTransport(t, [new HttpInterceptor()]);
};`,
      errors: [wiring('interceptTransport(')],
    },
    {
      filename: CORE_MODULE,
      code: `export function startOrders(container: Container) {
  app.use(x);
}`,
      errors: [wiring('.use(')],
    },
    // A top-level disposer returned by name.
    {
      filename: CORE_MODULE,
      code: `const stop = () => {
  interceptTransport(t, []);
};
export const startOrders = (container: Container) => {
  return stop;
};`,
      errors: [wiring('interceptTransport(')],
    },
    // An expression-bodied hook returning a top-level function declaration.
    {
      filename: CORE_MODULE,
      code: `function stop() {
  interceptTransport(t, []);
}
export const startOrders = (container: Container) => stop;`,
      errors: [wiring('interceptTransport(')],
    },
    // A hook written as a function expression.
    {
      filename: CORE_MODULE,
      code: `${IMPORTS}
export const startOrders = function (container: Container) {
  container.get(HttpInterceptor.$);
};`,
      errors: [name('HttpInterceptor')],
    },
    // Re-exported under a start<Name> name.
    {
      filename: CORE_MODULE,
      code: `${IMPORTS}
function begin(container: Container) {
  container.get(HttpInterceptor.$);
}
export { begin as startOrders };`,
      errors: [name('HttpInterceptor')],
    },
    // A platform core library.
    {
      filename: 'libs/orders/core-web/src/lib/x.ts',
      code: HOOK_WITH_INTERCEPTOR,
      errors: [name('HttpInterceptor')],
    },
  ],
});
