import { parse } from '@typescript-eslint/parser';
import { classifyFilePath } from '../src/utils/file-path.js';
import {
  TEMPLATE_DIRECTORIES,
  isTypeScriptTemplate,
  listTemplateFiles,
  renderAllGroups,
  renderGroup,
  type FeaturesPreset,
  type InfrastructurePlatform,
  type RenderOptions,
  type RenderedTemplate,
  type TemplateGroup,
} from './render-template.js';

interface CaseBase {
  readonly title: string;
  readonly group: TemplateGroup;
  readonly options: RenderOptions;
  readonly filenames: readonly string[];
}

/** A group written into a library. */
interface LibraryCase extends CaseBase {
  readonly kind?: 'library';
  readonly layer:
    | 'contracts'
    | 'ports'
    | 'core'
    | 'features'
    | 'infrastructure';
  readonly scope: 'context' | 'shared';
  readonly context: string | undefined;
  readonly libFolder?: string;
  readonly platform?: InfrastructurePlatform;
}

/** A group written into the sources of the application `apps/web`. */
interface ApplicationCase extends CaseBase {
  readonly kind: 'application';
  readonly app: 'web';
}

type Case = LibraryCase | ApplicationCase;

const PRESETS: readonly FeaturesPreset[] = ['react', 'vue', 'lit'];
const PLATFORMS: readonly InfrastructurePlatform[] = ['node', 'web', 'native'];

/** The file of a `features` library that hands the facade to the framework. */
const FEATURES_ENTRY: Readonly<Record<FeaturesPreset, string>> = {
  react: 'lib/hooks/use-orders-facade.ts',
  vue: 'lib/composables/use-orders-facade.ts',
  lit: 'lib/controllers/orders-facade.controller.ts',
};

const CASES: readonly Case[] = [
  {
    title: 'domain contracts',
    group: 'domain-contracts',
    options: {},
    filenames: [
      'libs/orders/contracts/src/index.ts',
      'libs/orders/contracts/src/lib/interfaces/orders-facade.interface.ts',
    ],
    layer: 'contracts',
    scope: 'context',
    context: 'orders',
  },
  {
    title: 'shared contracts',
    group: 'shared-contracts',
    options: {},
    filenames: [
      'libs/shared/contracts/src/index.ts',
      'libs/shared/contracts/src/lib/interfaces/event-bus.interface.ts',
      'libs/shared/contracts/src/lib/interfaces/http-transport.interface.ts',
    ],
    layer: 'contracts',
    scope: 'shared',
    context: undefined,
  },
  {
    title: 'port, placement ports',
    group: 'port',
    options: { placement: 'ports' },
    filenames: ['libs/orders/ports/src/lib/payment-gateway.port.ts'],
    layer: 'ports',
    scope: 'context',
    context: 'orders',
  },
  {
    title: 'port, placement core',
    group: 'port',
    options: { placement: 'core' },
    filenames: [
      'libs/orders/core/src/lib/application/ports/payment-gateway.port.ts',
    ],
    layer: 'core',
    scope: 'context',
    context: 'orders',
    libFolder: 'application',
  },
  {
    title: 'config port',
    group: 'config-port',
    options: {},
    filenames: ['libs/orders/ports/src/lib/payment-config.port.ts'],
    layer: 'ports',
    scope: 'context',
    context: 'orders',
  },
  {
    title: 'resolver port',
    group: 'resolver-port',
    options: {},
    filenames: ['libs/orders/core/src/lib/application/ports/sign-in.port.ts'],
    layer: 'core',
    scope: 'context',
    context: 'orders',
    libFolder: 'application',
  },
  {
    title: 'shared infrastructure',
    group: 'shared-infrastructure',
    options: {},
    filenames: [
      'libs/shared/infrastructure/src/index.ts',
      'libs/shared/infrastructure/src/lib/fetch-http-transport-config.port.ts',
      'libs/shared/infrastructure/src/lib/fetch-http-transport.adapter.spec.ts',
      'libs/shared/infrastructure/src/lib/fetch-http-transport.adapter.ts',
    ],
    layer: 'infrastructure',
    scope: 'shared',
    context: undefined,
  },
  {
    title: 'domain core',
    group: 'domain-core',
    options: {},
    filenames: [
      'libs/orders/core/src/index.ts',
      'libs/orders/core/src/lib/orders-core.module.ts',
      'libs/orders/core/src/lib/orders-core.module.spec.ts',
      'libs/orders/core/src/lib/application/orders.facade.ts',
    ],
    layer: 'core',
    scope: 'context',
    context: 'orders',
  },
  {
    title: 'use case',
    group: 'use-case',
    options: {},
    filenames: [
      'libs/orders/core/src/lib/application/use-cases/place-order.use-case.ts',
    ],
    layer: 'core',
    scope: 'context',
    context: 'orders',
    libFolder: 'application',
  },
  {
    title: 'resolver',
    group: 'resolver',
    options: {},
    filenames: [
      'libs/orders/core/src/lib/infrastructure/resolvers/sign-in.resolver.ts',
    ],
    layer: 'core',
    scope: 'context',
    context: 'orders',
    libFolder: 'infrastructure',
  },
  {
    title: 'domain interceptor',
    group: 'domain-interceptor',
    options: {},
    filenames: [
      'libs/orders/core/src/lib/infrastructure/interceptors/auth.interceptor.ts',
    ],
    layer: 'core',
    scope: 'context',
    context: 'orders',
    libFolder: 'infrastructure',
  },
  {
    title: 'composition root',
    group: 'composition-root',
    options: {},
    filenames: ['apps/web/src/composition-root.ts'],
    kind: 'application',
    app: 'web',
  },
  ...(['contracts', 'none'] as const).map(
    (sharedLibraries): ApplicationCase => ({
      title: `composition root, shared libraries ${sharedLibraries}`,
      group: 'composition-root',
      options: { sharedLibraries },
      filenames: ['apps/web/src/composition-root.ts'],
      kind: 'application',
      app: 'web',
    }),
  ),
  {
    title: 'composition root spec',
    group: 'composition-root-spec',
    options: {},
    filenames: ['apps/web/src/composition-root.spec.ts'],
    kind: 'application',
    app: 'web',
  },
  ...PRESETS.map(
    (preset): LibraryCase => ({
      title: `domain features, preset ${preset}`,
      group: 'domain-features',
      options: { preset },
      filenames: [
        'libs/orders/features/src/index.ts',
        'libs/orders/features/src/lib/orders-features.module.ts',
        'libs/orders/features/src/lib/orders-features.module.spec.ts',
        `libs/orders/features/src/${FEATURES_ENTRY[preset]}`,
      ],
      layer: 'features',
      scope: 'context',
      context: 'orders',
    }),
  ),
  ...PLATFORMS.map(
    (platform): LibraryCase => ({
      title: `domain infrastructure, platform ${platform}`,
      group: 'domain-infrastructure',
      options: { platform },
      filenames: [
        `libs/orders/infrastructure-${platform}/src/index.ts`,
        `libs/orders/infrastructure-${platform}/src/lib/orders-infrastructure-${platform}.module.ts`,
        `libs/orders/infrastructure-${platform}/src/lib/orders-infrastructure-${platform}.module.spec.ts`,
      ],
      layer: 'infrastructure',
      scope: 'context',
      context: 'orders',
      platform,
    }),
  ),
  ...PLATFORMS.map(
    (platform): LibraryCase => ({
      title: `shared infrastructure, platform ${platform}`,
      group: 'shared-infrastructure-platform',
      options: { platform },
      filenames: [
        `libs/shared/infrastructure-${platform}/src/index.ts`,
        `libs/shared/infrastructure-${platform}/src/lib/shared-infrastructure-${platform}.module.ts`,
        `libs/shared/infrastructure-${platform}/src/lib/shared-infrastructure-${platform}.module.spec.ts`,
      ],
      layer: 'infrastructure',
      scope: 'shared',
      context: undefined,
      platform,
    }),
  ),
  ...[true, false].map(
    (declareUnion): LibraryCase => ({
      title: `event, declareUnion ${declareUnion}`,
      group: 'event',
      options: { declareUnion },
      filenames: ['libs/orders/contracts/src/lib/events/order-placed.event.ts'],
      layer: 'contracts',
      scope: 'context',
      context: 'orders',
      libFolder: 'events',
    }),
  ),
  {
    title: 'event handler',
    group: 'event-handler',
    options: {},
    filenames: [
      'libs/billing/core/src/lib/application/event-handlers/order-placed.event-handler.ts',
    ],
    layer: 'core',
    scope: 'context',
    context: 'billing',
    libFolder: 'application',
  },
  {
    title: 'event handler spec',
    group: 'event-handler-spec',
    options: {},
    filenames: [
      'libs/billing/core/src/lib/application/event-handlers/order-placed.event-handler.spec.ts',
    ],
    layer: 'core',
    scope: 'context',
    context: 'billing',
    libFolder: 'application',
  },
];

/** The lines of `code` that are not `//` comments. */
function codeLines(code: string): string[] {
  return code.split('\n').filter((line) => !line.trimStart().startsWith('//'));
}

function byFilename(
  rendered: readonly RenderedTemplate[],
  filename: string,
): string {
  const found = rendered.find((file) => file.filename === filename);
  if (found === undefined) throw new Error(`${filename} was not rendered`);
  return found.code;
}

describe.each(CASES)('$title templates', (testCase) => {
  describe.each([false, true])('esm: %s', (esm) => {
    const rendered = renderGroup(testCase.group, {
      ...testCase.options,
      esm,
    });

    it('renders every template to the path the generator writes', () => {
      expect(rendered.map((file) => file.filename).sort()).toEqual(
        [...testCase.filenames].sort(),
      );
    });

    it('leaves no ejs tag and parses as TypeScript', () => {
      for (const { code, filename } of rendered) {
        expect(code.trim()).not.toBe('');
        expect(code).not.toContain('<%');
        expect(code).not.toContain('%>');
        expect(() =>
          parse(code, { filePath: filename, sourceType: 'module' }),
        ).not.toThrow();
      }
    });

    it('classifies every filename as the expected file', () => {
      for (const { filename } of rendered) {
        const path = classifyFilePath(filename, process.cwd());
        if (testCase.kind === 'application') {
          expect(path).toMatchObject({
            kind: 'application',
            path: filename,
            app: testCase.app,
            isSource: true,
            isCompositionRoot: filename === 'apps/web/src/composition-root.ts',
          });
          continue;
        }
        expect(path).toMatchObject({
          kind: 'library',
          path: filename,
          isSource: true,
          layer: testCase.layer,
          scope: testCase.scope,
          context: testCase.context,
          ...(testCase.libFolder === undefined
            ? {}
            : { libFolder: testCase.libFolder }),
          ...(testCase.platform === undefined
            ? {}
            : { platform: testCase.platform }),
        });
      }
    });
  });
});

describe('substitutions', () => {
  it('names the facade and scopes its token by the context', () => {
    const code = byFilename(
      renderGroup('domain-contracts'),
      'libs/orders/contracts/src/lib/interfaces/orders-facade.interface.ts',
    );
    expect(code).toContain('export type OrdersFacade');
    expect(code).toContain("Symbol.for('orders/OrdersFacade')");
  });

  it('names the port and scopes its token by the context', () => {
    const code = byFilename(
      renderGroup('port', { placement: 'ports' }),
      'libs/orders/ports/src/lib/payment-gateway.port.ts',
    );
    expect(code).toContain('export type PaymentGatewayPort');
    expect(code).toContain("Symbol.for('orders/PaymentGatewayPort')");
    expect(code).not.toContain('ordersCoreModule');
  });

  it('names the core module in a port placed in core', () => {
    const code = byFilename(
      renderGroup('port', { placement: 'core' }),
      'libs/orders/core/src/lib/application/ports/payment-gateway.port.ts',
    );
    expect(code).toContain('ordersCoreModule');
  });

  it('names the config port and its config type', () => {
    const code = byFilename(
      renderGroup('config-port'),
      'libs/orders/ports/src/lib/payment-config.port.ts',
    );
    expect(code).toContain('export type PaymentConfigPort');
    expect(code).toContain('export type PaymentConfig ');
    expect(code).toContain("Symbol.for('orders/PaymentConfigPort')");
  });

  it('names the resolver port and scopes its token by the context', () => {
    const code = byFilename(
      renderGroup('resolver-port'),
      'libs/orders/core/src/lib/application/ports/sign-in.port.ts',
    );
    expect(code).toContain(
      'export type SignInPort = Resolver<SignInInput, SignInOutput>;',
    );
    expect(code).toContain("Symbol.for('orders/SignInPort')");
    expect(code).toContain('ordersCoreModule');
  });

  it('declares the shared config port beside the adapter', () => {
    const code = byFilename(
      renderGroup('shared-infrastructure'),
      'libs/shared/infrastructure/src/lib/fetch-http-transport-config.port.ts',
    );
    expect(code).toContain('export type FetchHttpTransportConfigPort');
    expect(code).toContain("'shared/FetchHttpTransportConfigPort'");
  });

  it('names the core module, binds the facade and imports the contracts', () => {
    const code = byFilename(
      renderGroup('domain-core'),
      'libs/orders/core/src/lib/orders-core.module.ts',
    );
    expect(code).toContain(
      'export const ordersCoreModule = new ContainerModule(',
    );
    expect(code).toContain(
      'options.bind(OrdersFacade.$).to(CoreOrdersFacade).inSingletonScope()',
    );
    expect(code).toContain(
      'export const startOrders = (container: Container): (() => void) =>',
    );
    expect(code).toContain("from 'orders-contracts'");
    expect(code).toContain("from './application/orders.facade';");
  });

  it('names the core facade after the contracts facade', () => {
    const code = byFilename(
      renderGroup('domain-core'),
      'libs/orders/core/src/lib/application/orders.facade.ts',
    );
    expect(code).toContain(
      'export class CoreOrdersFacade implements OrdersFacade',
    );
    expect(code).toContain("from 'orders-contracts'");
  });

  it('renders the module spec without a runner import for jest globals', () => {
    const code = byFilename(
      renderGroup('domain-core'),
      'libs/orders/core/src/lib/orders-core.module.spec.ts',
    );
    expect(code).not.toMatch(/import \{ describe, expect, it \}/);
    expect(code).toContain("describe('ordersCoreModule'");
    expect(code).toContain(
      'expect(container.get(OrdersFacade.$)).toBeInstanceOf(CoreOrdersFacade);',
    );
  });

  it('exports the core module, not the facade, from the core barrel', () => {
    const barrel = 'libs/orders/core/src/index.ts';
    const esm = byFilename(renderGroup('domain-core', { esm: true }), barrel);
    const commonJs = byFilename(
      renderGroup('domain-core', { esm: false }),
      barrel,
    );
    expect(esm).toContain("export * from './lib/orders-core.module.js';");
    expect(commonJs).toContain("export * from './lib/orders-core.module';");
    expect(esm).not.toContain('orders.facade');
    expect(commonJs).not.toContain('orders.facade');
  });

  it('names the use case', () => {
    const code = byFilename(
      renderGroup('use-case'),
      'libs/orders/core/src/lib/application/use-cases/place-order.use-case.ts',
    );
    expect(code).toContain(
      'export class PlaceOrderUseCase implements UseCase<[], Promise<void>>',
    );
  });

  it.each([
    [false, "from '../../application/ports/sign-in.port';"],
    [true, "from '../../application/ports/sign-in.port.js';"],
  ] as const)(
    'names the resolver and imports its port (esm: %s)',
    (esm, portImport) => {
      const code = byFilename(
        renderGroup('resolver', { esm }),
        'libs/orders/core/src/lib/infrastructure/resolvers/sign-in.resolver.ts',
      );
      expect(code).toContain(
        'export class SignInResolver extends HttpResolver<',
      );
      expect(code).toContain(
        "import { HttpTransport } from 'shared-contracts';",
      );
      expect(code).toContain(portImport);
      expect(code).toContain("return '/sign-in';");
      expect(code).toContain('ordersCoreModule');
    },
  );

  it('names the domain interceptor and its core module', () => {
    const code = byFilename(
      renderGroup('domain-interceptor'),
      'libs/orders/core/src/lib/infrastructure/interceptors/auth.interceptor.ts',
    );
    expect(code).toContain(
      'export class AuthInterceptor implements HttpInterceptor {',
    );
    expect(code).toContain("from 'shared-contracts'");
    expect(code).toContain('ordersCoreModule');
  });

  it('loads the orders modules, starts orders and binds the transport in the root', () => {
    const code = byFilename(
      renderGroup('composition-root'),
      'apps/web/src/composition-root.ts',
    );
    expect(code).toContain(
      "import { ordersCoreModule, startOrders } from 'orders-core';",
    );
    expect(code).toContain(
      "import { ordersFeaturesModule } from 'orders-features';",
    );
    expect(code).toContain(
      "import { EventBus, HttpTransport } from 'shared-contracts';",
    );
    expect(code).toContain("} from 'shared-infrastructure';");
    expect(code).toMatch(
      /container\.load\(\s*ordersCoreModule,\s*ordersFeaturesModule,\s*\);/,
    );
    expect(code).toContain('startOrders(container),');
    expect(code).toContain(
      'container.bind(HttpTransport.$).to(FetchHttpTransport)',
    );
  });

  it('binds the bus live without the transport when only the shared contracts exist', () => {
    const code = byFilename(
      renderGroup('composition-root', { sharedLibraries: 'contracts' }),
      'apps/web/src/composition-root.ts',
    );
    expect(code).toContain("import { EventBus } from 'shared-contracts';");
    expect(code).toContain('const bus = new DomainEventBus<AppEvent>({');
    expect(code).toMatch(
      /^ {2}container\.bind\(EventBus\.\$\)\.toConstantValue\(bus\);$/m,
    );
    for (const line of codeLines(code)) {
      expect(line).not.toContain('FetchHttpTransport');
    }
    expect(code).not.toContain("'shared-infrastructure'");
  });

  it('comments the bus out when no shared contracts exist', () => {
    const code = byFilename(
      renderGroup('composition-root', { sharedLibraries: 'none' }),
      'apps/web/src/composition-root.ts',
    );
    expect(code).toContain('// const bus = new DomainEventBus<AppEvent>(');
    expect(code).toContain(
      '// container.bind(EventBus.$).toConstantValue(bus);',
    );
    for (const line of codeLines(code)) {
      expect(line).not.toContain('DomainEventBus');
      expect(line).not.toContain('EventBus.$');
    }
    expect(code).not.toContain("'shared-contracts'");
    expect(code).not.toContain("'shared-infrastructure'");
  });

  it.each([true, false])(
    'types the orders fact by its context (declareUnion: %s)',
    (declareUnion) => {
      const code = byFilename(
        renderGroup('event', { declareUnion }),
        'libs/orders/contracts/src/lib/events/order-placed.event.ts',
      );
      expect(code).toContain("'orders.OrderPlaced'");
      expect(code).toContain('export type OrderPlaced = DomainEvent<');
      if (declareUnion) {
        expect(code).toContain('export type OrdersEvent = OrderPlaced;');
      } else {
        expect(code).not.toContain('OrdersEvent');
      }
    },
  );

  it('names the billing handler of the orders fact', () => {
    const code = byFilename(
      renderGroup('event-handler'),
      'libs/billing/core/src/lib/application/event-handlers/order-placed.event-handler.ts',
    );
    expect(code).toContain('export class OrderPlacedEventHandler {');
    expect(code).toContain(
      '@inject(EventBus.$) private readonly bus: EventBus<OrdersEvent>',
    );
    expect(code).toContain("this.bus.on('orders.OrderPlaced',");
    expect(code).toContain("import { EventBus } from 'shared-contracts';");
    expect(code).toContain("from 'orders-contracts';");
    expect(code).toContain('billingCoreModule');
    expect(code).toContain('startBilling');
  });

  it.each([
    [
      false,
      "import { OrderPlacedEventHandler } from './order-placed.event-handler';",
    ],
    [
      true,
      "import { OrderPlacedEventHandler } from './order-placed.event-handler.js';",
    ],
  ] as const)(
    'tests the billing handler beside it (esm: %s)',
    (esm, siblingImport) => {
      const code = byFilename(
        renderGroup('event-handler-spec', { esm }),
        'libs/billing/core/src/lib/application/event-handlers/order-placed.event-handler.spec.ts',
      );
      expect(code).toContain("describe('OrderPlacedEventHandler'");
      expect(code).toContain(siblingImport);
      expect(code).toContain("type: 'orders.OrderPlaced',");
      expect(code).not.toMatch(/import \{ describe, expect, it \}/);
    },
  );

  it.each([
    [false, "import { initAppContainer } from './composition-root';"],
    [true, "import { initAppContainer } from './composition-root.js';"],
  ] as const)(
    'resolves the orders facade in the root spec (esm: %s)',
    (esm, rootImport) => {
      const code = byFilename(
        renderGroup('composition-root-spec', { esm }),
        'apps/web/src/composition-root.spec.ts',
      );
      expect(code).toContain(
        "import { OrdersFacade } from 'orders-contracts';",
      );
      expect(code).toContain(
        'expect(app.container.get(OrdersFacade.$)).toBeDefined();',
      );
      expect(code).toContain(rootImport);
      expect(code).not.toMatch(/import \{ describe, expect, it \}/);
    },
  );

  it.each([
    ['react', 'export const useOrdersFacade = (): OrdersFacade =>'],
    ['vue', 'useInjection(OrdersFacade.$)'],
    [
      'lit',
      'export class OrdersFacadeController extends InjectionController<OrdersFacade>',
    ],
  ] as const)(
    'names the features module and the %s facade entry',
    (preset, entry) => {
      const rendered = renderGroup('domain-features', { preset });
      expect(
        byFilename(
          rendered,
          'libs/orders/features/src/lib/orders-features.module.ts',
        ),
      ).toContain('export const ordersFeaturesModule = new ContainerModule(');
      const code = byFilename(
        rendered,
        `libs/orders/features/src/${FEATURES_ENTRY[preset]}`,
      );
      expect(code).toContain(entry);
      expect(code).toContain("from 'orders-contracts'");
    },
  );

  it.each([
    ['node', 'Node'],
    ['web', 'Web'],
    ['native', 'Native'],
  ] as const)(
    'names the %s infrastructure modules of the domain and the shared kernel',
    (platform, className) => {
      expect(
        byFilename(
          renderGroup('domain-infrastructure', { platform }),
          `libs/orders/infrastructure-${platform}/src/lib/orders-infrastructure-${platform}.module.ts`,
        ),
      ).toContain(
        `export const orders${className}InfrastructureModule = new ContainerModule(`,
      );
      expect(
        byFilename(
          renderGroup('shared-infrastructure-platform', { platform }),
          `libs/shared/infrastructure-${platform}/src/lib/shared-infrastructure-${platform}.module.ts`,
        ),
      ).toContain(
        `export const shared${className}InfrastructureModule = new ContainerModule(`,
      );
    },
  );

  it('writes no token in the core templates: they bind the contracts tokens', () => {
    for (const group of [
      'domain-core',
      'use-case',
      'resolver',
      'domain-interceptor',
    ] as const) {
      for (const { code } of renderGroup(group)) {
        expect(code).not.toContain('Symbol.for(');
      }
    }
  });

  it('writes no token in the root, features or infrastructure templates', () => {
    const rendered = [
      ...renderGroup('composition-root'),
      ...renderGroup('composition-root-spec'),
      ...PRESETS.flatMap((preset) =>
        renderGroup('domain-features', { preset }),
      ),
      ...PLATFORMS.flatMap((platform) => [
        ...renderGroup('domain-infrastructure', { platform }),
        ...renderGroup('shared-infrastructure-platform', { platform }),
      ]),
    ];
    for (const { code } of rendered) {
      expect(code).not.toContain('Symbol.for(');
    }
  });

  it.each([
    ['domain-contracts', 'libs/orders/contracts/src/index.ts'],
    ['shared-contracts', 'libs/shared/contracts/src/index.ts'],
  ] as const)(
    'ends the %s barrel specifiers in .js only for an ES module',
    (group, barrel) => {
      const esm = byFilename(renderGroup(group, { esm: true }), barrel);
      const commonJs = byFilename(renderGroup(group, { esm: false }), barrel);
      expect(esm).toMatch(/\.interface\.js';/);
      expect(commonJs).not.toContain('.js');
    },
  );

  it.each([
    ...PRESETS.map(
      (preset) =>
        [
          `domain-features (${preset})`,
          'domain-features',
          { preset },
          'libs/orders/features/src/index.ts',
        ] as const,
    ),
    ...PLATFORMS.flatMap((platform) => [
      [
        `domain-infrastructure (${platform})`,
        'domain-infrastructure',
        { platform },
        `libs/orders/infrastructure-${platform}/src/index.ts`,
      ] as const,
      [
        `shared-infrastructure-platform (${platform})`,
        'shared-infrastructure-platform',
        { platform },
        `libs/shared/infrastructure-${platform}/src/index.ts`,
      ] as const,
    ]),
  ])(
    'ends the %s barrel specifiers in .js only for an ES module',
    (_title, group, options, barrel) => {
      const esm = byFilename(
        renderGroup(group, { ...options, esm: true }),
        barrel,
      );
      const commonJs = byFilename(
        renderGroup(group, { ...options, esm: false }),
        barrel,
      );
      expect(esm).toMatch(/\.module\.js';/);
      expect(commonJs).toMatch(/\.module';/);
      expect(commonJs).not.toContain('.js');
    },
  );
});

describe('template directories', () => {
  it('holds only the files the cases above expect', () => {
    const onDisk = Object.values(TEMPLATE_DIRECTORIES).flatMap((directory) =>
      listTemplateFiles(directory)
        .filter(isTypeScriptTemplate)
        .map((file) => `${directory}/${file}`),
    );
    expect(onDisk.sort()).toEqual([
      'composition-root/files/spec/composition-root.spec.ts.template',
      'composition-root/files/src/composition-root.ts.template',
      'domain/files/contracts/src/index.ts',
      'domain/files/contracts/src/lib/interfaces/__name__-facade.interface.ts.template',
      'domain/files/core/src/index.ts',
      'domain/files/core/src/lib/__name__-core.module.spec.ts.template',
      'domain/files/core/src/lib/__name__-core.module.ts',
      'domain/files/core/src/lib/application/__name__.facade.ts.template',
      'domain/files/features/lit/src/index.ts',
      'domain/files/features/lit/src/lib/__name__-features.module.spec.ts.template',
      'domain/files/features/lit/src/lib/__name__-features.module.ts',
      'domain/files/features/lit/src/lib/controllers/__name__-facade.controller.ts.template',
      'domain/files/features/react/src/index.ts',
      'domain/files/features/react/src/lib/__name__-features.module.spec.ts.template',
      'domain/files/features/react/src/lib/__name__-features.module.ts',
      'domain/files/features/react/src/lib/hooks/use-__name__-facade.ts.template',
      'domain/files/features/vue/src/index.ts',
      'domain/files/features/vue/src/lib/__name__-features.module.spec.ts.template',
      'domain/files/features/vue/src/lib/__name__-features.module.ts',
      'domain/files/features/vue/src/lib/composables/use-__name__-facade.ts.template',
      'domain/files/infrastructure/src/index.ts',
      'domain/files/infrastructure/src/lib/__name__-infrastructure-__platform__.module.spec.ts.template',
      'domain/files/infrastructure/src/lib/__name__-infrastructure-__platform__.module.ts',
      'event/files/__fileName__.event.ts.template',
      'event/handler-files/handler/__handlerFileName__.event-handler.ts.template',
      'event/handler-files/spec/__handlerFileName__.event-handler.spec.ts.template',
      'interceptor/files/domain/__fileName__.interceptor.ts.template',
      'port/files/config-port/__fileName__.port.ts.template',
      'port/files/port/__fileName__.port.ts.template',
      'resolver/files/port/__fileName__.port.ts.template',
      'resolver/files/resolver/__fileName__.resolver.ts.template',
      'shared-kernel/files/contracts/src/index.ts',
      'shared-kernel/files/contracts/src/lib/interfaces/event-bus.interface.ts.template',
      'shared-kernel/files/contracts/src/lib/interfaces/http-transport.interface.ts.template',
      'shared-kernel/files/infrastructure-platform/src/index.ts',
      'shared-kernel/files/infrastructure-platform/src/lib/shared-infrastructure-__platform__.module.spec.ts.template',
      'shared-kernel/files/infrastructure-platform/src/lib/shared-infrastructure-__platform__.module.ts',
      'shared-kernel/files/infrastructure/src/index.ts',
      'shared-kernel/files/infrastructure/src/lib/fetch-http-transport-config.port.ts.template',
      'shared-kernel/files/infrastructure/src/lib/fetch-http-transport.adapter.spec.ts.template',
      'shared-kernel/files/infrastructure/src/lib/fetch-http-transport.adapter.ts.template',
      'use-case/files/use-case/__fileName__.use-case.ts.template',
    ]);
  });
});

describe('renderAllGroups', () => {
  const all = renderAllGroups();
  const filenames = new Set(all.map(({ filename }) => filename));

  it.each(Object.keys(TEMPLATE_DIRECTORIES) as TemplateGroup[])(
    'holds every file %s renders with its defaults',
    (group) => {
      const rendered = renderGroup(group);
      expect(rendered.length).toBeGreaterThan(0);
      for (const { filename } of rendered) {
        expect(filenames.has(filename)).toBe(true);
      }
    },
  );

  it('renders more files than there are groups', () => {
    expect(all.length).toBeGreaterThan(
      Object.keys(TEMPLATE_DIRECTORIES).length,
    );
  });
});
