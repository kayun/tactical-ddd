import { type Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';

import { loadEnsureTypescript } from './module-bindings';
import { addStart, type ModuleStart } from './module-starts';

const ts = loadEnsureTypescript()();

// `domain/files/core/src/lib/__name__-core.module.ts` rendered for
// `name: billing` (CommonJS), comments shortened.
const CORE_MODULE = `import {
  type Container,
  ContainerModule,
  type ContainerModuleLoadOptions,
} from 'inversify';

import { BillingDomain } from '@proj/billing-contracts';

import { CoreBillingDomain } from './application/billing.facade';

export const billingCoreModule = new ContainerModule(
  (options: ContainerModuleLoadOptions) => {
    options.bind(BillingDomain.$).to(CoreBillingDomain).inSingletonScope();
  },
);

export const startBilling = (container: Container): (() => void) => {
  // Resolving the facade here makes a missing binding fail at start-up.
  container.get(BillingDomain.$);

  const stops: Array<() => void> = [];

  return () => {
    stops
      .splice(0)
      .reverse()
      .forEach((stop) => stop());
  };
};
`;

const MODULE_PATH = 'libs/billing/core/src/lib/billing-core.module.ts';

const PLACED: ModuleStart = {
  hook: 'startBilling',
  imports: [
    {
      name: 'OrderPlacedEventHandler',
      from: './application/event-handlers/order-placed.event-handler',
    },
  ],
  target: 'OrderPlacedEventHandler',
};

const SHIPPED: ModuleStart = {
  hook: 'startBilling',
  imports: [
    {
      name: 'OrderShippedEventHandler',
      from: './application/event-handlers/order-shipped.event-handler',
    },
  ],
  target: 'OrderShippedEventHandler',
};

describe('addStart', () => {
  let tree: Tree;

  const read = (): string => tree.read(MODULE_PATH, 'utf-8') ?? '';

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    tree.write(MODULE_PATH, CORE_MODULE);
  });

  it('pushes the started handler onto stops after the declaration, with its import', () => {
    expect(addStart(tree, MODULE_PATH, PLACED)).toBe('added');

    expect(read()).toBe(
      CORE_MODULE.replace(
        "import { CoreBillingDomain } from './application/billing.facade';",
        "import { CoreBillingDomain } from './application/billing.facade';\n" +
          "import { OrderPlacedEventHandler } from './application/event-handlers/order-placed.event-handler';",
      ).replace(
        '  const stops: Array<() => void> = [];\n',
        '  const stops: Array<() => void> = [];\n' +
          '  stops.push(container.get(OrderPlacedEventHandler).start());\n',
      ),
    );
  });

  it('is present, and leaves the module byte-identical, on a second run', () => {
    addStart(tree, MODULE_PATH, PLACED);
    const once = read();

    expect(addStart(tree, MODULE_PATH, PLACED)).toBe('present');
    expect(read()).toBe(once);
  });

  it('puts a second handler after the first', () => {
    addStart(tree, MODULE_PATH, PLACED);

    expect(addStart(tree, MODULE_PATH, SHIPPED)).toBe('added');

    expect(read()).toContain(
      '  const stops: Array<() => void> = [];\n' +
        '  stops.push(container.get(OrderPlacedEventHandler).start());\n' +
        '  stops.push(container.get(OrderShippedEventHandler).start());\n',
    );
  });

  it("uses the hook's own parameter name", () => {
    tree.write(
      MODULE_PATH,
      CORE_MODULE.replace(
        '(container: Container)',
        '(appContainer: Container)',
      ).replace(
        'container.get(BillingDomain.$);',
        'appContainer.get(BillingDomain.$);',
      ),
    );

    expect(addStart(tree, MODULE_PATH, PLACED)).toBe('added');
    expect(read()).toContain(
      'stops.push(appContainer.get(OrderPlacedEventHandler).start());',
    );
  });

  it('keeps a handler the team started by hand as present', () => {
    tree.write(
      MODULE_PATH,
      CORE_MODULE.replace(
        '  return () => {',
        '  const stop = container.get(OrderPlacedEventHandler).start();\n\n  return () => {',
      ),
    );
    const before = read();

    expect(addStart(tree, MODULE_PATH, PLACED)).toBe('present');
    expect(read()).toBe(before);
  });

  it.each([
    ['a missing module', (): void => tree.delete(MODULE_PATH)],
    [
      'another hook name',
      (): void =>
        tree.write(
          MODULE_PATH,
          CORE_MODULE.replace('startBilling', 'bootBilling'),
        ),
    ],
    [
      'a hook without a stops list',
      (): void =>
        tree.write(
          MODULE_PATH,
          CORE_MODULE.replace('  const stops: Array<() => void> = [];\n', ''),
        ),
    ],
    [
      'a hook with an expression body',
      (): void =>
        tree.write(
          MODULE_PATH,
          `import type { Container } from 'inversify';\n\nexport const startBilling = (container: Container) => () => undefined;\n`,
        ),
    ],
    [
      'a target imported only as a type',
      (): void =>
        tree.write(
          MODULE_PATH,
          `import type { OrderPlacedEventHandler } from './application/event-handlers/order-placed.event-handler';\n${CORE_MODULE}`,
        ),
    ],
  ])('is unrecognised, writing nothing, for %s', (_, arrange) => {
    arrange();
    const before = tree.exists(MODULE_PATH) ? read() : null;

    expect(addStart(tree, MODULE_PATH, PLACED)).toBe('unrecognised');
    expect(tree.exists(MODULE_PATH) ? read() : null).toBe(before);
  });

  it('type-checks afterwards', () => {
    const lib = 'libs/billing/core/src/lib';
    tree.write(
      MODULE_PATH,
      `interface Container {
  get<T>(id: new (...args: never[]) => T): T;
}

export const startBilling = (container: Container): (() => void) => {
  const stops: Array<() => void> = [];

  return () => {
    stops
      .splice(0)
      .reverse()
      .forEach((stop) => stop());
  };
};
`,
    );
    tree.write(
      `${lib}/application/event-handlers/order-placed.event-handler.ts`,
      `export class OrderPlacedEventHandler {
  start(): () => void {
    return () => undefined;
  }
}
`,
    );

    expect(addStart(tree, MODULE_PATH, PLACED)).toBe('added');

    const inTree = (path: string): string | undefined =>
      path.startsWith(`${tree.root}/`)
        ? path.slice(tree.root.length + 1)
        : undefined;
    const options = {
      strict: true,
      noEmit: true,
      types: [],
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      moduleResolution: ts.ModuleResolutionKind.Node10,
    };
    const host = ts.createCompilerHost(options);
    const fileExists = host.fileExists.bind(host);
    const readFile = host.readFile.bind(host);
    const getSourceFile = host.getSourceFile.bind(host);
    host.fileExists = (path) => {
      const relative = inTree(path);
      return relative === undefined ? fileExists(path) : tree.exists(relative);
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
      const text = relative === undefined ? null : tree.read(relative, 'utf-8');
      return text === null
        ? getSourceFile(path, languageVersion)
        : ts.createSourceFile(path, text, languageVersion, true);
    };
    const program = ts.createProgram({
      rootNames: [`${tree.root}/${MODULE_PATH}`],
      options,
      host,
    });

    expect(
      [
        ...program.getSyntacticDiagnostics(),
        ...program.getSemanticDiagnostics(),
      ].map((d) => ts.flattenDiagnosticMessageText(d.messageText, ' ')),
    ).toEqual([]);
  });
});
