import { type Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';

import { loadEnsureTypescript, moduleBinds } from './module-bindings';
import {
  addResolution,
  moduleSpecPath,
  readModuleSpec,
  resolutionLines,
  resolveInModuleSpec,
  type SpecResolution,
} from './module-spec-resolutions';

const CORE_MODULE_PATH = 'libs/orders/core/src/lib/orders-core.module.ts';
const CORE_SPEC_PATH = 'libs/orders/core/src/lib/orders-core.module.spec.ts';
const INFRASTRUCTURE_MODULE_PATH =
  'libs/orders/infrastructure-web/src/lib/orders-infrastructure-web.module.ts';
const INFRASTRUCTURE_SPEC_PATH =
  'libs/orders/infrastructure-web/src/lib/orders-infrastructure-web.module.spec.ts';

const CORE_MODULE = `import { ContainerModule, type ContainerModuleLoadOptions } from 'inversify';

import { OrdersDomain } from '@proj/orders-contracts';

import { CoreOrdersDomain } from './application/orders.facade';

export const ordersCoreModule = new ContainerModule(
  (options: ContainerModuleLoadOptions) => {
    // Ports → adapters:
    //   options.bind(SomePort.$).to(SomeAdapter).inSingletonScope();
    options.bind(OrdersDomain.$).to(CoreOrdersDomain).inSingletonScope();
  },
);
`;

// `domain/files/core/src/lib/__name__-core.module.spec.ts.template` rendered
// for `name: orders` (CommonJS, jest globals).
const CORE_SPEC = `import { Container } from 'inversify';

import { OrdersDomain } from '@proj/orders-contracts';

import { CoreOrdersDomain } from './application/orders.facade';
import { ordersCoreModule } from './orders-core.module';

// A test fixture, not a second composition root: the application's one
// container lives in the app (TD-0017).
describe('ordersCoreModule', () => {
  it('loads into a container and binds the facade', () => {
    const container = new Container();

    container.load(ordersCoreModule);

    expect(container.get(OrdersDomain.$)).toBeInstanceOf(CoreOrdersDomain);
    // Each binding added to the module later gets a line here resolving it:
    //   expect(container.get(SomePort.$)).toBeInstanceOf(SomeAdapter);
  });
});
`;

// `domain/files/infrastructure/…/__name__-infrastructure-__platform__.module.spec.ts.template`
// rendered for `name: orders`, `platform: web`, vitest imports.
const INFRASTRUCTURE_SPEC = `import { describe, expect, it } from 'vitest';

import { Container } from 'inversify';

import { ordersWebInfrastructureModule } from './orders-infrastructure-web.module';

describe('ordersWebInfrastructureModule', () => {
  it('loads into a container', () => {
    const container = new Container();

    expect(() => container.load(ordersWebInfrastructureModule)).not.toThrow();
    // Each binding added to the module later gets a line here resolving it:
    //   expect(container.get(SomePort.$)).toBeInstanceOf(SomeAdapter);
  });
});
`;

const USE_CASE: SpecResolution = {
  imports: [
    { name: 'PlaceOrderUseCase', from: './application/place-order.use-case' },
  ],
  token: 'PlaceOrderUseCase',
  target: 'PlaceOrderUseCase',
};

const RESOLVER: SpecResolution = {
  imports: [
    { name: 'GetOrderPort', from: './application/ports/get-order.port' },
    {
      name: 'GetOrderResolver',
      from: './infrastructure/resolvers/get-order.resolver',
    },
  ],
  token: 'GetOrderPort.$',
  target: 'GetOrderResolver',
  doubles: [
    {
      token: 'HttpTransport.$',
      value: `{ send: () => Promise.reject(new Error('No HTTP transport in this spec.')) }`,
      imports: [{ name: 'HttpTransport', from: '@proj/shared-contracts' }],
    },
  ],
};

function interceptor(className: string): SpecResolution {
  return {
    imports: [
      { name: 'HttpInterceptor', from: '@proj/shared-contracts' },
      {
        name: className,
        from: `./infrastructure/interceptors/${className}`,
      },
    ],
    token: 'HttpInterceptor.$',
    target: className,
    multi: true,
  };
}

describe('moduleSpecPath', () => {
  it('names the spec after the module file', () => {
    expect(moduleSpecPath(CORE_MODULE_PATH)).toBe(CORE_SPEC_PATH);
  });
});

describe('moduleBinds', () => {
  let tree: Tree;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    tree.write(CORE_MODULE_PATH, CORE_MODULE);
  });

  it('is true for a token the module binds', () => {
    expect(moduleBinds(tree, CORE_MODULE_PATH, 'OrdersDomain.$')).toBe(true);
  });

  it('ignores the commented example and other tokens', () => {
    expect(moduleBinds(tree, CORE_MODULE_PATH, 'SomePort.$')).toBe(false);
    expect(moduleBinds(tree, CORE_MODULE_PATH, 'HttpTransport.$')).toBe(false);
  });

  it('is false for a missing module', () => {
    expect(moduleBinds(tree, 'libs/missing.module.ts', 'OrdersDomain.$')).toBe(
      false,
    );
  });
});

describe('addResolution', () => {
  let tree: Tree;
  const read = (path: string): string => tree.read(path, 'utf-8') ?? '';

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    tree.write(CORE_MODULE_PATH, CORE_MODULE);
    tree.write(CORE_SPEC_PATH, CORE_SPEC);
    tree.write(INFRASTRUCTURE_SPEC_PATH, INFRASTRUCTURE_SPEC);
  });

  it('resolves the binding after the facade line, before the comment', () => {
    expect(addResolution(tree, CORE_MODULE_PATH, USE_CASE)).toBe('added');

    expect(read(CORE_SPEC_PATH)).toBe(
      CORE_SPEC.replace(
        `import { ordersCoreModule } from './orders-core.module';`,
        `import { ordersCoreModule } from './orders-core.module';
import { PlaceOrderUseCase } from './application/place-order.use-case';`,
      ).replace(
        `toBeInstanceOf(CoreOrdersDomain);`,
        `toBeInstanceOf(CoreOrdersDomain);
    expect(container.get(PlaceOrderUseCase)).toBeInstanceOf(PlaceOrderUseCase);`,
      ),
    );
  });

  it('is present and byte-identical on a second run', () => {
    addResolution(tree, CORE_MODULE_PATH, USE_CASE);
    const once = read(CORE_SPEC_PATH);

    expect(addResolution(tree, CORE_MODULE_PATH, USE_CASE)).toBe('present');
    expect(read(CORE_SPEC_PATH)).toBe(once);
  });

  it('adds the double before a load inside expect(…) and the line after it', () => {
    const adapter: SpecResolution = {
      ...RESOLVER,
      token: 'GetOrderPort.$',
      target: 'GetOrderResolver',
    };
    expect(addResolution(tree, INFRASTRUCTURE_MODULE_PATH, adapter)).toBe(
      'added',
    );

    const spec = read(INFRASTRUCTURE_SPEC_PATH);
    expect(spec).toContain(
      `    const container = new Container();

    container.bind(HttpTransport.$).toConstantValue({ send: () => Promise.reject(new Error('No HTTP transport in this spec.')) });
    expect(() => container.load(ordersWebInfrastructureModule)).not.toThrow();
    expect(container.get(GetOrderPort.$)).toBeInstanceOf(GetOrderResolver);
    // Each binding added`,
    );
    expect(spec).toContain(
      `import { ordersWebInfrastructureModule } from './orders-infrastructure-web.module';
import { GetOrderPort } from './application/ports/get-order.port';
import { GetOrderResolver } from './infrastructure/resolvers/get-order.resolver';
import { HttpTransport } from '@proj/shared-contracts';`,
    );
  });

  it('adds one double for two resolutions that need it', () => {
    addResolution(tree, CORE_MODULE_PATH, RESOLVER);
    expect(
      addResolution(tree, CORE_MODULE_PATH, {
        ...RESOLVER,
        token: 'ListOrdersPort.$',
        target: 'ListOrdersResolver',
        imports: [
          { name: 'ListOrdersPort', from: './ports/list-orders.port' },
          { name: 'ListOrdersResolver', from: './list-orders.resolver' },
        ],
      }),
    ).toBe('added');

    const spec = read(CORE_SPEC_PATH);
    expect(spec.match(/toConstantValue/g)).toHaveLength(1);
    expect(spec.match(/import \{ HttpTransport \}/g)).toHaveLength(1);
    expect(spec).toContain(
      `    expect(container.get(GetOrderPort.$)).toBeInstanceOf(GetOrderResolver);
    expect(container.get(ListOrdersPort.$)).toBeInstanceOf(ListOrdersResolver);`,
    );
  });

  it('skips a double the module binds', () => {
    expect(
      addResolution(tree, CORE_MODULE_PATH, {
        ...RESOLVER,
        doubles: [
          {
            token: 'OrdersDomain.$',
            value: '{}',
            imports: [{ name: 'OrdersDomain', from: '@proj/orders-contracts' }],
          },
        ],
      }),
    ).toBe('added');
    expect(read(CORE_SPEC_PATH)).not.toContain('toConstantValue');
  });

  it('reuses an existing import', () => {
    expect(
      addResolution(tree, CORE_MODULE_PATH, {
        imports: [
          { name: 'OrdersDomain', from: '@proj/orders-contracts' },
          { name: 'CoreOrdersDomain', from: './application/orders.facade' },
        ],
        token: 'OrdersDomain.$',
        target: 'CoreOrdersDomain',
        multi: true,
      }),
    ).toBe('added');
    expect(
      read(CORE_SPEC_PATH).match(/import \{ OrdersDomain \}/g),
    ).toHaveLength(1);
  });

  it('follows a renamed container variable', () => {
    tree.write(
      CORE_SPEC_PATH,
      CORE_SPEC.replace(/container\./g, 'subject.').replace(
        'const container',
        'const subject',
      ),
    );
    expect(addResolution(tree, CORE_MODULE_PATH, RESOLVER)).toBe('added');

    const spec = read(CORE_SPEC_PATH);
    expect(spec).toContain(
      `    subject.bind(HttpTransport.$).toConstantValue(`,
    );
    expect(spec).toContain(
      `    expect(subject.get(GetOrderPort.$)).toBeInstanceOf(GetOrderResolver);`,
    );
  });

  it('asserts each class of a multi-bound token by getAll, once', () => {
    expect(addResolution(tree, CORE_MODULE_PATH, interceptor('Auth'))).toBe(
      'added',
    );
    expect(addResolution(tree, CORE_MODULE_PATH, interceptor('Retry'))).toBe(
      'added',
    );
    const twice = read(CORE_SPEC_PATH);

    expect(addResolution(tree, CORE_MODULE_PATH, interceptor('Auth'))).toBe(
      'present',
    );
    expect(addResolution(tree, CORE_MODULE_PATH, interceptor('Retry'))).toBe(
      'present',
    );
    expect(read(CORE_SPEC_PATH)).toBe(twice);
    expect(twice).toContain(
      `    expect(container.getAll(HttpInterceptor.$)).toContainEqual(expect.any(Auth));
    expect(container.getAll(HttpInterceptor.$)).toContainEqual(expect.any(Retry));`,
    );
    expect(twice.match(/import \{ HttpInterceptor \}/g)).toHaveLength(1);
  });

  it('leaves a parseable spec', () => {
    addResolution(tree, CORE_MODULE_PATH, RESOLVER);
    addResolution(tree, CORE_MODULE_PATH, interceptor('Auth'));
    addResolution(tree, INFRASTRUCTURE_MODULE_PATH, USE_CASE);
    const ts = loadEnsureTypescript()();

    for (const path of [CORE_SPEC_PATH, INFRASTRUCTURE_SPEC_PATH]) {
      const { diagnostics } = ts.transpileModule(read(path), {
        reportDiagnostics: true,
        fileName: path,
      });
      expect(diagnostics ?? []).toEqual([]);
    }
  });

  describe('unrecognised, nothing written', () => {
    it('reports a missing spec', () => {
      tree.delete(CORE_SPEC_PATH);
      expect(addResolution(tree, CORE_MODULE_PATH, USE_CASE)).toBe(
        'unrecognised',
      );
      expect(tree.exists(CORE_SPEC_PATH)).toBe(false);
    });

    it.each([
      [
        'no it loads the module',
        `describe('m', () => {\n  it('x', () => {\n    expect(1).toBe(1);\n  });\n});\n`,
      ],
      [
        'an expression-bodied callback',
        `import { Container } from 'inversify';\nimport { m } from './orders-core.module';\n\nit('loads', () => new Container().load(m));\n`,
      ],
      [
        'a conflicting import',
        CORE_SPEC.replace(
          `import { Container } from 'inversify';`,
          `import { Container } from 'inversify';\nimport { PlaceOrderUseCase } from './elsewhere';`,
        ),
      ],
      [
        'a type-only import of a name the line uses',
        CORE_SPEC.replace(
          `import { Container } from 'inversify';`,
          `import { Container } from 'inversify';\nimport type { PlaceOrderUseCase } from './application/place-order.use-case';`,
        ),
      ],
    ])('reports %s', (_label, spec) => {
      tree.write(CORE_SPEC_PATH, spec);
      expect(addResolution(tree, CORE_MODULE_PATH, USE_CASE)).toBe(
        'unrecognised',
      );
      expect(read(CORE_SPEC_PATH)).toBe(spec);
    });

    it('reports a load that does not open its line when a double is due', () => {
      const spec = CORE_SPEC.replace(
        `const container = new Container();\n\n    container.load`,
        `const container = new Container(); container.load`,
      );
      tree.write(CORE_SPEC_PATH, spec);
      expect(addResolution(tree, CORE_MODULE_PATH, RESOLVER)).toBe(
        'unrecognised',
      );
      expect(read(CORE_SPEC_PATH)).toBe(spec);
    });
  });
});

describe('resolutionLines', () => {
  it('lists the imports, the doubles and the assertion', () => {
    expect(resolutionLines(RESOLVER)).toBe(
      [
        `import { GetOrderPort } from './application/ports/get-order.port';`,
        `import { GetOrderResolver } from './infrastructure/resolvers/get-order.resolver';`,
        `import { HttpTransport } from '@proj/shared-contracts';`,
        `container.bind(HttpTransport.$).toConstantValue({ send: () => Promise.reject(new Error('No HTTP transport in this spec.')) }); // before the load`,
        `expect(container.get(GetOrderPort.$)).toBeInstanceOf(GetOrderResolver);`,
      ].join('\n  '),
    );
  });
});

describe('resolveInModuleSpec', () => {
  let tree: Tree;
  let log: jest.SpyInstance;
  let warn: jest.SpyInstance;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    tree.write(CORE_MODULE_PATH, CORE_MODULE);
    log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('logs what it added, and nothing when present', () => {
    tree.write(CORE_SPEC_PATH, CORE_SPEC);

    expect(resolveInModuleSpec(tree, CORE_MODULE_PATH, USE_CASE)).toBe('added');
    expect(String(log.mock.calls[0]?.[0])).toContain(
      `Resolved PlaceOrderUseCase in ${CORE_SPEC_PATH}.`,
    );

    log.mockClear();
    expect(resolveInModuleSpec(tree, CORE_MODULE_PATH, USE_CASE)).toBe(
      'present',
    );
    expect(log).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('warns with the spec path and the lines when the spec is missing', () => {
    expect(resolveInModuleSpec(tree, CORE_MODULE_PATH, RESOLVER)).toBe(
      'unrecognised',
    );
    const warned = String(warn.mock.calls[0]?.[0]);
    expect(warned).toContain(CORE_SPEC_PATH);
    expect(warned).toContain(resolutionLines(RESOLVER));
  });
});

describe('readModuleSpec', () => {
  let tree: Tree;

  const read = (text: string) => {
    tree.write(CORE_SPEC_PATH, text);
    return readModuleSpec(tree, CORE_SPEC_PATH);
  };

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  it('reads the core spec template: loads, expects, resolves the facade only', () => {
    const reading = read(CORE_SPEC);

    expect(reading?.loads).toBe(true);
    expect(reading?.expects).toBe(true);
    expect([...(reading?.resolved ?? [])]).toEqual(['OrdersDomain.$']);
  });

  it('follows a renamed container variable and counts getAll', () => {
    const reading = read(
      CORE_SPEC.replaceAll('container', 'c').replace(
        '// Each binding',
        'expect(c.getAll(HttpInterceptor.$)).toHaveLength(1);\n    // Each binding',
      ),
    );

    expect([...(reading?.resolved ?? [])]).toEqual([
      'OrdersDomain.$',
      'HttpInterceptor.$',
    ]);
  });

  it('ignores get on a receiver that loads nothing', () => {
    const reading = read(
      CORE_SPEC.replace('container.load(ordersCoreModule);', '').replace(
        'container.get(',
        'other.get(',
      ),
    );

    expect(reading).toEqual({
      loads: false,
      expects: true,
      resolved: new Set(),
    });
  });

  it('reads a spec without expect', () => {
    const reading = read(
      `describe('m', () => {\n  it('x', () => {\n    container.load(m);\n  });\n});\n`,
    );

    expect(reading?.loads).toBe(true);
    expect(reading?.expects).toBe(false);
  });

  it('is undefined for a missing spec, and writes nothing', () => {
    const before = tree.listChanges().length;

    expect(readModuleSpec(tree, CORE_SPEC_PATH)).toBeUndefined();
    expect(tree.listChanges()).toHaveLength(before);
  });
});
