import { type Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';

import {
  addBinding,
  loadEnsureTypescript,
  type ModuleBinding,
  moduleBinds,
  moduleBoundTokens,
} from './module-bindings';

// `domain/files/core/src/lib/__name__-core.module.ts.template` rendered for
// `name: orders` (CommonJS).
const CORE_MODULE = `import {
  type Container,
  ContainerModule,
  type ContainerModuleLoadOptions,
} from 'inversify';

import { OrdersDomain } from '@proj/orders-contracts';

import { CoreOrdersDomain } from './application/orders.facade';

/**
 * Bindings of the orders domain (TD-0017).
 */
export const ordersCoreModule = new ContainerModule(
  (options: ContainerModuleLoadOptions) => {
    // Ports → adapters:
    //   options.bind(SomePort.$).to(SomeAdapter).inSingletonScope();
    // Use cases and application services bind to themselves:
    //   options.bind(SomeUseCase).toSelf().inSingletonScope();

    options.bind(OrdersDomain.$).to(CoreOrdersDomain).inSingletonScope();
  },
);

export const startOrders = (container: Container): (() => void) => {
  container.get(OrdersDomain.$);

  const stops: Array<() => void> = [];

  return () => {
    stops
      .splice(0)
      .reverse()
      .forEach((stop) => stop());
  };
};
`;

// `domain/files/infrastructure/src/lib/__name__-infrastructure-__platform__.module.ts`
// rendered for `name: orders`, `platform: web`.
const INFRASTRUCTURE_MODULE = `import { ContainerModule } from 'inversify';

/**
 * Platform adapters of the orders context for web (TD-0020).
 * Adapters are bound here:
 *
 *   new ContainerModule((options: ContainerModuleLoadOptions) => {
 *     options.bind(SomePort.$).to(SomeAdapter).inSingletonScope();
 *   });
 *
 * Only the composition root of a web application loads this module into its
 * one container (TD-0017).
 */
export const ordersWebInfrastructureModule = new ContainerModule(() => {
  // Adapters go here, bound to the ports \`@proj/orders-ports\` declares.
});
`;

const CORE_PATH = 'libs/orders/core/src/lib/orders-core.module.ts';
const INFRASTRUCTURE_PATH =
  'libs/orders/infrastructure-web/src/lib/orders-infrastructure-web.module.ts';

const USE_CASE: ModuleBinding = {
  imports: [
    { name: 'PlaceOrderUseCase', from: './application/place-order.use-case' },
  ],
  call: 'bind(PlaceOrderUseCase).toSelf().inSingletonScope();',
  token: 'PlaceOrderUseCase',
};

const PORT_TO_ADAPTER: ModuleBinding = {
  imports: [
    { name: 'OrderRepository', from: '@proj/orders-ports' },
    { name: 'HttpOrderRepository', from: './http-order-repository.adapter' },
  ],
  call: 'bind(OrderRepository.$).to(HttpOrderRepository).inSingletonScope();',
  token: 'OrderRepository.$',
};

const interceptor = (name: string): ModuleBinding => ({
  imports: [
    { name: 'HttpInterceptor', from: '@tactical-ddd/core' },
    { name, from: `./${name}` },
  ],
  call: `bind(HttpInterceptor.$).to(${name}).inSingletonScope();`,
  token: 'HttpInterceptor.$',
  target: name,
});

const AUTH_INTERCEPTOR = interceptor('AuthInterceptor');
const TRACE_INTERCEPTOR = interceptor('TraceInterceptor');

const ensureTypescript = loadEnsureTypescript();
const ts = ensureTypescript();

const parse = (text: string) =>
  ts.createSourceFile('module.ts', text, ts.ScriptTarget.Latest, true);

/** Every `bind` call of the module, as `<callee>(<first argument>)`. */
const bindCalls = (text: string): string[] => {
  const sourceFile = parse(text);
  const calls: string[] = [];
  const visit = (node: Parameters<typeof ts.forEachChild>[0]): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'bind'
    ) {
      calls.push(
        `${node.expression.getText(sourceFile)}(${node.arguments[0].getText(sourceFile)})`,
      );
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return calls;
};

/** Every import of the module, as `<name> from <specifier>`. */
const importsOf = (text: string): string[] =>
  parse(text)
    .statements.filter((statement) => ts.isImportDeclaration(statement))
    .flatMap((declaration) => {
      const from = ts.isStringLiteral(declaration.moduleSpecifier)
        ? declaration.moduleSpecifier.text
        : '';
      const bindings = declaration.importClause?.namedBindings;
      return bindings !== undefined && ts.isNamedImports(bindings)
        ? bindings.elements.map(
            (element) => `${element.name.text} from ${from}`,
          )
        : [];
    });

/** Whether every line of `before` appears in `after`, in the same order. */
const keepsInOrder = (before: string, after: string): boolean => {
  const lines = after.split('\n');
  let cursor = 0;
  return before.split('\n').every((line) => {
    while (cursor < lines.length && lines[cursor] !== line) {
      cursor++;
    }
    return cursor++ < lines.length;
  });
};

describe('loadEnsureTypescript', () => {
  it('takes ensureTypescript from @nx/js/internal (Nx >= 23)', () => {
    const requested: string[] = [];
    const loaded = loadEnsureTypescript((id) => {
      requested.push(id);
      return { ensureTypescript };
    });

    expect(loaded).toBe(ensureTypescript);
    expect(requested).toEqual(['@nx/js/internal']);
  });

  it('falls back to its module path when the subpath is missing (Nx 22)', () => {
    const requested: string[] = [];
    const loaded = loadEnsureTypescript((id) => {
      requested.push(id);
      if (id === '@nx/js/internal') {
        throw new Error("Cannot find module '@nx/js/internal'");
      }
      return { ensureTypescript };
    });

    expect(loaded).toBe(ensureTypescript);
    expect(requested).toEqual([
      '@nx/js/internal',
      '@nx/js/src/utils/typescript/ensure-typescript',
    ]);
  });

  it('resolves TypeScript with the installed Nx', () => {
    expect(typeof loadEnsureTypescript()().createSourceFile).toBe('function');
  });
});

describe('addBinding', () => {
  let tree: Tree;

  const read = (path: string): string => tree.read(path, 'utf-8') ?? '';

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    tree.write(CORE_PATH, CORE_MODULE);
    tree.write(INFRASTRUCTURE_PATH, INFRASTRUCTURE_MODULE);
  });

  describe('added', () => {
    it('adds the import and one bind on the callback parameter of the core module', () => {
      expect(addBinding(tree, CORE_PATH, USE_CASE)).toBe('added');

      const after = read(CORE_PATH);
      expect(importsOf(after)).toContain(
        'PlaceOrderUseCase from ./application/place-order.use-case',
      );
      expect(bindCalls(after)).toEqual([
        'options.bind(OrdersDomain.$)',
        'options.bind(PlaceOrderUseCase)',
      ]);
      expect(after).toContain(
        "import { CoreOrdersDomain } from './application/orders.facade';\nimport { PlaceOrderUseCase } from './application/place-order.use-case';\n",
      );
      expect(after).toContain(
        '    options.bind(OrdersDomain.$).to(CoreOrdersDomain).inSingletonScope();\n    options.bind(PlaceOrderUseCase).toSelf().inSingletonScope();\n  },\n',
      );
    });

    it('keeps every earlier line and the template comments in order', () => {
      addBinding(tree, CORE_PATH, PORT_TO_ADAPTER);

      const after = read(CORE_PATH);
      expect(keepsInOrder(CORE_MODULE, after)).toBe(true);
      expect(after).toContain(
        '    //   options.bind(SomePort.$).to(SomeAdapter).inSingletonScope();\n',
      );
    });

    it('adds a port-to-adapter binding with two imports from two specifiers', () => {
      expect(addBinding(tree, CORE_PATH, PORT_TO_ADAPTER)).toBe('added');

      const after = read(CORE_PATH);
      expect(importsOf(after)).toEqual(
        expect.arrayContaining([
          'OrderRepository from @proj/orders-ports',
          'HttpOrderRepository from ./http-order-repository.adapter',
        ]),
      );
      expect(bindCalls(after)).toContain('options.bind(OrderRepository.$)');
    });

    it('does not match the commented example of the template', () => {
      const commented: ModuleBinding = {
        imports: [
          { name: 'SomePort', from: '@proj/orders-ports' },
          { name: 'SomeAdapter', from: './some.adapter' },
        ],
        call: 'bind(SomePort.$).to(SomeAdapter).inSingletonScope();',
        token: 'SomePort.$',
      };

      expect(addBinding(tree, CORE_PATH, commented)).toBe('added');
      expect(bindCalls(read(CORE_PATH))).toContain('options.bind(SomePort.$)');
    });

    it('builds the statement on a callback parameter with another name', () => {
      tree.write(
        CORE_PATH,
        `import { ContainerModule } from 'inversify';

export const m = new ContainerModule(function (bindings) {
  bindings.bind(A).toSelf();
});
`,
      );

      expect(addBinding(tree, CORE_PATH, USE_CASE)).toBe('added');
      expect(bindCalls(read(CORE_PATH))).toEqual([
        'bindings.bind(A)',
        'bindings.bind(PlaceOrderUseCase)',
      ]);
    });

    it('does not duplicate an import that is already there', () => {
      tree.write(
        CORE_PATH,
        CORE_MODULE.replace(
          "import { CoreOrdersDomain } from './application/orders.facade';",
          "import { CoreOrdersDomain } from './application/orders.facade';\nimport { PlaceOrderUseCase } from './application/place-order.use-case';",
        ),
      );

      expect(addBinding(tree, CORE_PATH, USE_CASE)).toBe('added');
      expect(
        importsOf(read(CORE_PATH)).filter((line) =>
          line.startsWith('PlaceOrderUseCase '),
        ),
      ).toHaveLength(1);
    });

    it('writes one import for a name listed twice with the same specifier', () => {
      const twice: ModuleBinding = {
        ...USE_CASE,
        imports: [...USE_CASE.imports, ...USE_CASE.imports],
      };

      expect(addBinding(tree, CORE_PATH, twice)).toBe('added');
      expect(
        importsOf(read(CORE_PATH)).filter((line) =>
          line.startsWith('PlaceOrderUseCase '),
        ),
      ).toEqual(['PlaceOrderUseCase from ./application/place-order.use-case']);
    });

    it('appends after a body that closes on the line of its last statement', () => {
      tree.write(
        CORE_PATH,
        `export const m = new ContainerModule((options) => { options.bind(A).toSelf(); });\n`,
      );

      expect(addBinding(tree, CORE_PATH, { ...USE_CASE, imports: [] })).toBe(
        'added',
      );
      expect(read(CORE_PATH)).toBe(
        `export const m = new ContainerModule((options) => { options.bind(A).toSelf();
options.bind(PlaceOrderUseCase).toSelf().inSingletonScope(); });\n`,
      );
    });

    it('keeps a trailing comment on the line of the last statement', () => {
      tree.write(
        CORE_PATH,
        `export const m = new ContainerModule((options) => {
  options.bind(A).toSelf(); // note
});
`,
      );

      expect(addBinding(tree, CORE_PATH, { ...USE_CASE, imports: [] })).toBe(
        'added',
      );
      expect(read(CORE_PATH)).toBe(
        `export const m = new ContainerModule((options) => {
  options.bind(A).toSelf(); // note
  options.bind(PlaceOrderUseCase).toSelf().inSingletonScope();
});
`,
      );
    });

    it('writes the imports first in a module without imports', () => {
      tree.write(
        CORE_PATH,
        `export const m = new ContainerModule((options) => {});\n`,
      );

      expect(addBinding(tree, CORE_PATH, USE_CASE)).toBe('added');
      expect(read(CORE_PATH)).toBe(
        `import { PlaceOrderUseCase } from './application/place-order.use-case';

export const m = new ContainerModule((options) => {
  options.bind(PlaceOrderUseCase).toSelf().inSingletonScope();
});\n`,
      );
    });
  });

  describe('a parameterless callback (the infrastructure template)', () => {
    it('receives the options parameter, its type import and the statement', () => {
      expect(addBinding(tree, INFRASTRUCTURE_PATH, PORT_TO_ADAPTER)).toBe(
        'added',
      );

      expect(read(INFRASTRUCTURE_PATH)).toBe(
        `import { ContainerModule } from 'inversify';
import type { ContainerModuleLoadOptions } from 'inversify';
import { OrderRepository } from '@proj/orders-ports';
import { HttpOrderRepository } from './http-order-repository.adapter';

/**
 * Platform adapters of the orders context for web (TD-0020).
 * Adapters are bound here:
 *
 *   new ContainerModule((options: ContainerModuleLoadOptions) => {
 *     options.bind(SomePort.$).to(SomeAdapter).inSingletonScope();
 *   });
 *
 * Only the composition root of a web application loads this module into its
 * one container (TD-0017).
 */
export const ordersWebInfrastructureModule = new ContainerModule((options: ContainerModuleLoadOptions) => {
  // Adapters go here, bound to the ports \`@proj/orders-ports\` declares.
  options.bind(OrderRepository.$).to(HttpOrderRepository).inSingletonScope();
});
`,
      );
    });

    it('type-checks afterwards', () => {
      addBinding(tree, INFRASTRUCTURE_PATH, PORT_TO_ADAPTER);
      const libRoot = 'libs/orders/infrastructure-web/src/lib';
      tree.write(
        'libs/orders/ports/src/index.ts',
        `export interface OrderRepository {
  load(id: string): Promise<string>;
}
export const OrderRepository = { $: Symbol('OrderRepository') };
`,
      );
      tree.write(
        `${libRoot}/http-order-repository.adapter.ts`,
        `import type { OrderRepository } from '@proj/orders-ports';

export class HttpOrderRepository implements OrderRepository {
  load(id: string): Promise<string> {
    return Promise.resolve(id);
  }
}
`,
      );

      const inTree = (path: string): string | undefined =>
        path.startsWith(`${tree.root}/`)
          ? path.slice(tree.root.length + 1)
          : undefined;
      // inversify's declarations, resolved from this repository's
      // node_modules the way a bundler-resolution workspace finds them.
      const inversifyTypes = ts.resolveModuleName(
        'inversify',
        __filename,
        {
          module: ts.ModuleKind.ESNext,
          moduleResolution: ts.ModuleResolutionKind.Bundler,
        },
        ts.sys,
      ).resolvedModule?.resolvedFileName;
      expect(inversifyTypes).toBeDefined();
      const options = {
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        moduleResolution: ts.ModuleResolutionKind.Node10,
        types: [],
        paths: {
          '@proj/orders-ports': [`${tree.root}/libs/orders/ports/src/index.ts`],
          inversify: [inversifyTypes ?? ''],
        },
      };
      const host = ts.createCompilerHost(options);
      const fileExists = host.fileExists.bind(host);
      const readFile = host.readFile.bind(host);
      const getSourceFile = host.getSourceFile.bind(host);
      host.fileExists = (path) => {
        const relative = inTree(path);
        return relative === undefined
          ? fileExists(path)
          : tree.exists(relative);
      };
      // The tree's directories exist only in memory.
      host.directoryExists = (path) =>
        inTree(`${path}/`) !== undefined || ts.sys.directoryExists(path);
      host.readFile = (path) => {
        const relative = inTree(path);
        return relative === undefined
          ? readFile(path)
          : (tree.read(relative, 'utf-8') ?? undefined);
      };
      host.getSourceFile = (path, languageVersion) => {
        const relative = inTree(path);
        const text =
          relative === undefined ? undefined : tree.read(relative, 'utf-8');
        return text === undefined || text === null
          ? getSourceFile(path, languageVersion)
          : ts.createSourceFile(path, text, languageVersion, true);
      };

      const program = ts.createProgram({
        rootNames: [`${tree.root}/${INFRASTRUCTURE_PATH}`],
        options,
        host,
      });
      const diagnostics = [
        ...program.getSyntacticDiagnostics(),
        ...program.getSemanticDiagnostics(),
      ].map((d) => ts.flattenDiagnosticMessageText(d.messageText, ' '));

      expect(diagnostics).toEqual([]);
    });

    it('reuses a ContainerModuleLoadOptions import from inversify', () => {
      tree.write(
        INFRASTRUCTURE_PATH,
        `import { ContainerModule, type ContainerModuleLoadOptions } from 'inversify';

export const m = new ContainerModule(() => {
});
`,
      );

      expect(addBinding(tree, INFRASTRUCTURE_PATH, USE_CASE)).toBe('added');
      expect(read(INFRASTRUCTURE_PATH)).toBe(
        `import { ContainerModule, type ContainerModuleLoadOptions } from 'inversify';
import { PlaceOrderUseCase } from './application/place-order.use-case';

export const m = new ContainerModule((options: ContainerModuleLoadOptions) => {
  options.bind(PlaceOrderUseCase).toSelf().inSingletonScope();
});
`,
      );
    });
  });

  describe('present', () => {
    it('leaves the module byte-identical on a second run', () => {
      expect(addBinding(tree, CORE_PATH, PORT_TO_ADAPTER)).toBe('added');
      const once = read(CORE_PATH);

      expect(addBinding(tree, CORE_PATH, PORT_TO_ADAPTER)).toBe('present');
      expect(read(CORE_PATH)).toBe(once);
    });

    it('leaves a parameterless module byte-identical on a second run', () => {
      expect(addBinding(tree, INFRASTRUCTURE_PATH, PORT_TO_ADAPTER)).toBe(
        'added',
      );
      const once = read(INFRASTRUCTURE_PATH);

      expect(addBinding(tree, INFRASTRUCTURE_PATH, PORT_TO_ADAPTER)).toBe(
        'present',
      );
      expect(read(INFRASTRUCTURE_PATH)).toBe(once);
    });

    it('finds a binding the template wrote', () => {
      expect(
        addBinding(tree, CORE_PATH, {
          imports: [{ name: 'OrdersDomain', from: '@proj/orders-contracts' }],
          call: 'bind(OrdersDomain.$).to(CoreOrdersDomain).inSingletonScope();',
          token: 'OrdersDomain.$',
        }),
      ).toBe('present');
      expect(read(CORE_PATH)).toBe(CORE_MODULE);
    });

    it('finds a bare bind nested in a block', () => {
      const module = `import { ContainerModule } from 'inversify';

export const m = new ContainerModule((options) => {
  const { bind } = options;
  if (process.env['X']) {
    bind(PlaceOrderUseCase).toSelf();
  }
});
`;
      tree.write(CORE_PATH, module);

      expect(addBinding(tree, CORE_PATH, USE_CASE)).toBe('present');
      expect(read(CORE_PATH)).toBe(module);
    });
  });

  describe('target (a multi-bound token, TD-0027)', () => {
    it('adds two interceptors on HttpInterceptor.$, in order, importing the token once', () => {
      expect(addBinding(tree, CORE_PATH, AUTH_INTERCEPTOR)).toBe('added');
      expect(addBinding(tree, CORE_PATH, TRACE_INTERCEPTOR)).toBe('added');

      const after = read(CORE_PATH);
      expect(bindCalls(after)).toEqual([
        'options.bind(OrdersDomain.$)',
        'options.bind(HttpInterceptor.$)',
        'options.bind(HttpInterceptor.$)',
      ]);
      expect(after.indexOf('.to(AuthInterceptor)')).toBeLessThan(
        after.indexOf('.to(TraceInterceptor)'),
      );
      expect(
        importsOf(after).filter(
          (line) => line === 'HttpInterceptor from @tactical-ddd/core',
        ),
      ).toHaveLength(1);
      expect(importsOf(after)).toEqual(
        expect.arrayContaining([
          'AuthInterceptor from ./AuthInterceptor',
          'TraceInterceptor from ./TraceInterceptor',
        ]),
      );
    });

    it('finds the same interceptor twice and leaves the module byte-identical', () => {
      expect(addBinding(tree, CORE_PATH, AUTH_INTERCEPTOR)).toBe('added');
      expect(addBinding(tree, CORE_PATH, TRACE_INTERCEPTOR)).toBe('added');
      const once = read(CORE_PATH);

      expect(addBinding(tree, CORE_PATH, AUTH_INTERCEPTOR)).toBe('present');
      expect(addBinding(tree, CORE_PATH, TRACE_INTERCEPTOR)).toBe('present');
      expect(read(CORE_PATH)).toBe(once);
    });

    it('adds when the token is chained to another class or to itself', () => {
      const module = `import { ContainerModule } from 'inversify';
import { HttpInterceptor } from '@tactical-ddd/core';

export const m = new ContainerModule((options) => {
  options.bind(HttpInterceptor.$).to(TraceInterceptor).inSingletonScope();
  options.bind(HttpInterceptor.$).toSelf();
});
`;
      tree.write(CORE_PATH, module);

      expect(addBinding(tree, CORE_PATH, AUTH_INTERCEPTOR)).toBe('added');
      expect(bindCalls(read(CORE_PATH))).toHaveLength(3);
    });

    it('matches a nested bind chained to the target inside a block', () => {
      const module = `import { ContainerModule } from 'inversify';

export const m = new ContainerModule((options) => {
  if (process.env['X']) {
    options.bind(HttpInterceptor.$).to(AuthInterceptor).inSingletonScope();
  }
});
`;
      tree.write(CORE_PATH, module);

      expect(addBinding(tree, CORE_PATH, AUTH_INTERCEPTOR)).toBe('present');
      expect(read(CORE_PATH)).toBe(module);
    });

    it('keeps the token-only match when no target is given', () => {
      const tokenOnly: ModuleBinding = {
        imports: TRACE_INTERCEPTOR.imports,
        call: TRACE_INTERCEPTOR.call,
        token: TRACE_INTERCEPTOR.token,
      };
      expect(addBinding(tree, CORE_PATH, AUTH_INTERCEPTOR)).toBe('added');
      const once = read(CORE_PATH);

      expect(addBinding(tree, CORE_PATH, tokenOnly)).toBe('present');
      expect(read(CORE_PATH)).toBe(once);
    });
  });

  describe('unrecognised', () => {
    const unchanged = (text: string, binding: ModuleBinding = USE_CASE) => {
      tree.write(CORE_PATH, text);
      expect(addBinding(tree, CORE_PATH, binding)).toBe('unrecognised');
      expect(read(CORE_PATH)).toBe(text);
    };

    it('a missing module file', () => {
      expect(addBinding(tree, 'libs/missing.module.ts', USE_CASE)).toBe(
        'unrecognised',
      );
      expect(tree.exists('libs/missing.module.ts')).toBe(false);
    });

    it('no ContainerModule', () => {
      unchanged(`export const m = 1;\n`);
    });

    it('two ContainerModules', () => {
      unchanged(`import { ContainerModule } from 'inversify';

export const a = new ContainerModule((options) => {});
export const b = new ContainerModule((options) => {});
`);
    });

    it('an expression-bodied callback', () => {
      unchanged(`import { ContainerModule } from 'inversify';

export const m = new ContainerModule(() => undefined);
`);
    });

    it('a callback passed by reference', () => {
      unchanged(`import { ContainerModule, type ContainerModuleLoadOptions } from 'inversify';

const load = (options: ContainerModuleLoadOptions) => {};
export const m = new ContainerModule(load);
`);
    });

    it('a destructured first parameter', () => {
      unchanged(`import { ContainerModule } from 'inversify';

export const m = new ContainerModule(({ bind }) => {
  bind(A).toSelf();
});
`);
    });

    it('a name already imported from another specifier', () => {
      unchanged(
        CORE_MODULE.replace(
          "import { CoreOrdersDomain } from './application/orders.facade';",
          "import { CoreOrdersDomain } from './application/orders.facade';\nimport { OrderRepository } from '@acme/other';",
        ),
        PORT_TO_ADAPTER,
      );
    });

    it('a name listed twice with two specifiers', () => {
      unchanged(CORE_MODULE, {
        ...USE_CASE,
        imports: [
          ...USE_CASE.imports,
          { name: 'PlaceOrderUseCase', from: './elsewhere' },
        ],
      });
    });

    it('a value name imported by `import type`', () => {
      unchanged(
        CORE_MODULE.replace(
          "import { CoreOrdersDomain } from './application/orders.facade';",
          "import { CoreOrdersDomain } from './application/orders.facade';\nimport type { OrderRepository } from '@proj/orders-ports';",
        ),
        PORT_TO_ADAPTER,
      );
    });

    it('a value name imported by `{ type X }`', () => {
      unchanged(
        CORE_MODULE.replace(
          "import { CoreOrdersDomain } from './application/orders.facade';",
          "import { CoreOrdersDomain } from './application/orders.facade';\nimport { type OrderRepository } from '@proj/orders-ports';",
        ),
        PORT_TO_ADAPTER,
      );
    });

    it('ContainerModuleLoadOptions imported from another specifier on a parameterless callback', () => {
      unchanged(`import { ContainerModule } from 'inversify';
import type { ContainerModuleLoadOptions } from './local-types';

export const m = new ContainerModule(() => {
});
`);
    });
  });
});

describe('moduleBoundTokens', () => {
  let tree: Tree;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    tree.write(CORE_PATH, CORE_MODULE);
    tree.write(INFRASTRUCTURE_PATH, INFRASTRUCTURE_MODULE);
  });

  it('lists the facade token of the core template, not the commented examples', () => {
    expect(moduleBoundTokens(tree, CORE_PATH)).toEqual(['OrdersDomain.$']);
  });

  it('lists nothing for the infrastructure template', () => {
    expect(moduleBoundTokens(tree, INFRASTRUCTURE_PATH)).toEqual([]);
  });

  it('appends a binding added later, and a multi-bound token once', () => {
    expect(addBinding(tree, CORE_PATH, PORT_TO_ADAPTER)).toBe('added');
    expect(addBinding(tree, CORE_PATH, AUTH_INTERCEPTOR)).toBe('added');
    expect(addBinding(tree, CORE_PATH, TRACE_INTERCEPTOR)).toBe('added');

    const tokens = moduleBoundTokens(tree, CORE_PATH);

    expect(tokens).toEqual([
      'OrdersDomain.$',
      'OrderRepository.$',
      'HttpInterceptor.$',
    ]);
    for (const token of tokens ?? []) {
      expect(moduleBinds(tree, CORE_PATH, token)).toBe(true);
    }
  });

  it('is undefined for a missing module or two modules', () => {
    expect(moduleBoundTokens(tree, 'libs/missing.module.ts')).toBeUndefined();

    tree.write(
      CORE_PATH,
      `import { ContainerModule } from 'inversify';

export const a = new ContainerModule((options) => {});
export const b = new ContainerModule((options) => {});
`,
    );

    expect(moduleBoundTokens(tree, CORE_PATH)).toBeUndefined();
  });

  it('writes nothing', () => {
    const before = tree.read(CORE_PATH, 'utf-8');

    moduleBoundTokens(tree, CORE_PATH);

    expect(tree.read(CORE_PATH, 'utf-8')).toBe(before);
  });
});
