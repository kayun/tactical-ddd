/**
 * Every rendered generator template lints clean under the whole rule set of
 * its layer at once: every file `render-template.ts` renders is linted with
 * every rule whose `RULE_TABLE` row lists the file's layer, the way a
 * scaffolded workspace's `eslint.config` enables them, and must yield no
 * message. The groups are those of `TEMPLATE_DIRECTORIES`: the contracts and
 * ports groups (A4.2), the core groups `domain-core` (module, facade,
 * barrel), `use-case`, `resolver` and `domain-interceptor` (A4.3), the
 * A4.4 groups: the application groups `composition-root` and
 * `composition-root-spec`, the `domain-features` group under every preset
 * (react, vue, lit), the `domain-infrastructure` and
 * `shared-infrastructure-platform` groups under every platform (node, web,
 * native) and the `shared-infrastructure` group
 * (`fetch-http-transport.adapter.ts`, rendered since A4.2, now under the A4.4
 * infrastructure rules too); the A4.5 groups: `composition-root` under every
 * set of shared libraries (contracts and infrastructure, contracts alone,
 * none: the bus live with and without the transport, and commented out),
 * `event` with and without the publisher's union, `event-handler` and
 * `event-handler-spec` (`event-bus.interface.ts` is rendered by
 * `shared-contracts` since A4.2); the A4.6 rules (`platform-free-layers`,
 * `no-platform-reexport`, `no-runtime-platform-switch`,
 * `no-boundary-rule-disable`, `no-inline-disable`,
 * `no-testing-import-in-source`) join every group's set through `RULE_TABLE`,
 * with no new group; a later stage adds its groups there. The rule set of each
 * layer comes with a violation case, so that zero messages on a template means
 * the rules ran; the A4.6 rules have one per layer they cover.
 *
 * Test-only: under `test/`, outside `src/**` and the lib build (ADR-0013). The
 * generated code comes from `renderGroup` alone (ADR-0027); the layer → keys
 * mapping comes from `RULE_TABLE` alone (ADR-0025). The root runs ESLint 8.57,
 * whose `Linter` needs `configType: 'flat'` and a `files` glob for flat config
 * (ADR-0024); a missing match surfaces as a `ruleId: null` message, which the
 * zero-message assertion catches.
 */
import * as tsParser from '@typescript-eslint/parser';
import { TSESLint } from '@typescript-eslint/utils';
import plugin from '../src/index.js';
import { RULE_TABLE, type RuleLayer } from '../src/rule-table.js';
import { classifyFilePath } from '../src/utils/file-path.js';
import {
  TEMPLATE_DIRECTORIES,
  renderGroup,
  type FeaturesPreset,
  type InfrastructurePlatform,
  type RenderOptions,
  type RenderedTemplate,
  type SharedLibraries,
  type TemplateGroup,
} from './render-template.js';

const PREFIX = '@tactical-ddd';

const linter = new TSESLint.Linter({ configType: 'flat', cwd: process.cwd() });

/** The bare rule names whose row lists `layer`, in table order. */
function rulesOf(layer: RuleLayer): string[] {
  return Object.entries(RULE_TABLE)
    .filter(([, row]) => row.layers.includes(layer))
    .map(([name]) => name);
}

/** One flat-config block enabling `names` at `'error'` for every `.ts` file. */
function configOf(names: readonly string[]): TSESLint.FlatConfig.ConfigArray {
  const rules: TSESLint.FlatConfig.Rules = {};
  for (const name of names) {
    rules[`${PREFIX}/${name}`] = 'error';
  }
  return [
    {
      files: ['**/*.ts'],
      languageOptions: {
        parser: tsParser,
        ecmaVersion: 2022,
        sourceType: 'module',
      },
      plugins: { [PREFIX]: plugin },
      rules,
    },
  ];
}

/**
 * The layer of a rendered file, from its path (TD-0028): a library's layer, or
 * `application` for a file of an application; fails off both.
 */
function layerOf(filename: string): RuleLayer {
  const path = classifyFilePath(filename, process.cwd());
  if (path.kind === 'application') {
    return 'application';
  }
  if (path.kind !== 'library' || path.layer === undefined) {
    throw new Error(`${filename} is not a file of a library layer`);
  }
  return path.layer;
}

interface Case {
  readonly title: string;
  readonly group: TemplateGroup;
  readonly options: RenderOptions;
}

const PRESETS: readonly FeaturesPreset[] = ['react', 'vue', 'lit'];
const PLATFORMS: readonly InfrastructurePlatform[] = ['node', 'web', 'native'];
const SHARED_LIBRARIES: readonly SharedLibraries[] = [
  'contracts-and-infrastructure',
  'contracts',
  'none',
];

/**
 * Every group of `TEMPLATE_DIRECTORIES`; `port` in both placements,
 * `domain-features` under every preset, the infrastructure groups under
 * every platform, `composition-root` under every set of shared libraries,
 * `event` with and without the union.
 */
const CASES: readonly Case[] = (
  Object.keys(TEMPLATE_DIRECTORIES) as TemplateGroup[]
).flatMap((group): Case[] => {
  switch (group) {
    case 'port':
      return [
        {
          title: 'port, placement ports',
          group,
          options: { placement: 'ports' },
        },
        {
          title: 'port, placement core',
          group,
          options: { placement: 'core' },
        },
      ];
    case 'domain-features':
      return PRESETS.map((preset) => ({
        title: `${group}, preset ${preset}`,
        group,
        options: { preset },
      }));
    case 'domain-infrastructure':
    case 'shared-infrastructure-platform':
      return PLATFORMS.map((platform) => ({
        title: `${group}, platform ${platform}`,
        group,
        options: { platform },
      }));
    case 'composition-root':
      return SHARED_LIBRARIES.map((sharedLibraries) => ({
        title: `${group}, shared ${sharedLibraries}`,
        group,
        options: { sharedLibraries },
      }));
    case 'event':
      return [true, false].map((declareUnion) => ({
        title: `${group}, declareUnion ${declareUnion}`,
        group,
        options: { declareUnion },
      }));
    default:
      return [{ title: group, group, options: {} }];
  }
});

describe('the cases', () => {
  it('covers the A4.4 and A4.5 groups', () => {
    expect(CASES.map((c) => c.title)).toEqual(
      expect.arrayContaining([
        'composition-root, shared contracts-and-infrastructure',
        'composition-root, shared contracts',
        'composition-root, shared none',
        'composition-root-spec',
        'domain-features, preset react',
        'domain-features, preset vue',
        'domain-features, preset lit',
        'domain-infrastructure, platform web',
        'shared-infrastructure-platform, platform web',
        'shared-infrastructure',
        'shared-contracts',
        'event, declareUnion true',
        'event, declareUnion false',
        'event-handler',
        'event-handler-spec',
      ]),
    );
  });
});

describe.each(CASES)('$title templates', ({ group, options }) => {
  describe.each([false, true])('esm: %s', (esm) => {
    const rendered: readonly RenderedTemplate[] = renderGroup(group, {
      ...options,
      esm,
    });

    it('renders at least one file', () => {
      expect(rendered.length).toBeGreaterThan(0);
    });

    it.each(rendered.map((file) => [file.filename, file] as const))(
      '%s lints clean under every rule of its layer',
      (_filename, { code, filename }) => {
        const names = rulesOf(layerOf(filename));
        expect(names.length).toBeGreaterThan(0);
        expect(linter.verify(code, configOf(names), filename)).toEqual([]);
      },
    );
  });
});

describe('the core templates', () => {
  it.each([false, true])(
    'render the barrel, the module and the facade (esm: %s)',
    (esm) => {
      const filenames = renderGroup('domain-core', { esm }).map(
        (file) => file.filename,
      );
      expect(filenames).toEqual(
        expect.arrayContaining([
          'libs/orders/core/src/index.ts',
          'libs/orders/core/src/lib/orders-core.module.ts',
          'libs/orders/core/src/lib/application/orders.facade.ts',
        ]),
      );
    },
  );
});

describe('the rule set of a layer', () => {
  it('is every contracts rule for a contracts file', () => {
    const contracts = rulesOf('contracts');
    expect(contracts.length).toBeGreaterThan(0);
    expect(rulesOf(layerOf('libs/orders/contracts/src/index.ts'))).toEqual(
      contracts,
    );
    expect(rulesOf(layerOf('libs/shared/contracts/src/index.ts'))).toEqual(
      contracts,
    );
  });

  it('is every contracts rule for an event file', () => {
    const contracts = rulesOf('contracts');
    expect(contracts).toEqual(
      expect.arrayContaining([
        'one-event-bus',
        'event-bus-reports-errors',
        'no-bus-subclass',
        'event-type-prefixed',
        'no-foreign-event-emitter',
        'platform-free-layers',
        'no-boundary-rule-disable',
        'no-inline-disable',
        'no-testing-import-in-source',
      ]),
    );
    const filenames = renderGroup('event', {}).map((file) => file.filename);
    expect(filenames).toEqual([
      'libs/orders/contracts/src/lib/events/order-placed.event.ts',
    ]);
    for (const filename of filenames) {
      expect(rulesOf(layerOf(filename))).toEqual(contracts);
    }
  });

  it('is every ports rule for a ports file', () => {
    const ports = rulesOf('ports');
    expect(ports).toEqual(
      expect.arrayContaining([
        'platform-free-layers',
        'no-boundary-rule-disable',
        'no-inline-disable',
        'no-testing-import-in-source',
      ]),
    );
    expect(
      rulesOf(layerOf('libs/orders/ports/src/lib/payment-gateway.port.ts')),
    ).toEqual(ports);
  });

  it('is every core rule for a core file', () => {
    const core = rulesOf('core');
    expect(core).toEqual(
      expect.arrayContaining([
        'core-barrel-exports-the-module',
        'no-facade-in-use-case',
        'domain-imports-kernel-only',
        'no-use-case-in-adapter',
        'domain-throws-domain-error',
        'no-http-error-in-application',
        'inject-every-constructor-parameter',
        'loadable-by-constructors',
        'no-http-in-start-hook',
        'http-transport-in-shared-infrastructure',
        'one-event-bus',
        'event-bus-reports-errors',
        'no-bus-subclass',
        'no-foreign-event-emitter',
        'no-bus-in-repository',
        'platform-free-layers',
        'no-boundary-rule-disable',
        'no-inline-disable',
        'no-testing-import-in-source',
      ]),
    );
    expect(rulesOf(layerOf('libs/orders/core/src/lib/domain/x.ts'))).toEqual(
      core,
    );
    const handlers = [
      ...renderGroup('event-handler', {}),
      ...renderGroup('event-handler-spec', {}),
    ].map((file) => file.filename);
    expect(handlers).toHaveLength(2);
    for (const filename of handlers) {
      expect(filename).toMatch(
        /^libs\/billing\/core\/src\/lib\/application\/event-handlers\//,
      );
      expect(rulesOf(layerOf(filename))).toEqual(core);
    }
    expect(rulesOf(layerOf('libs/orders/core/src/index.ts'))).toEqual(core);
    expect(
      rulesOf(layerOf('libs/orders/core-web/src/lib/application/x.ts')),
    ).toEqual(core);
  });

  it('is every application rule for the composition root and its spec', () => {
    const application = rulesOf('application');
    expect(application).toEqual(
      expect.arrayContaining([
        'container-in-composition-root-only',
        'interceptors-bound-by-the-module',
        'no-explicit-injection-type',
        'transport-bound-by-root',
        'one-event-bus',
        'event-bus-reports-errors',
        'no-bus-subclass',
        'no-boundary-rule-disable',
        'no-inline-disable',
        'no-testing-import-in-source',
      ]),
    );
    expect(rulesOf(layerOf('apps/web/src/composition-root.ts'))).toEqual(
      application,
    );
    expect(rulesOf(layerOf('apps/web/src/composition-root.spec.ts'))).toEqual(
      application,
    );
  });

  it('is every features rule for a features file', () => {
    const features = rulesOf('features');
    expect(features).toEqual(
      expect.arrayContaining([
        'bind-own-facade-only',
        'config-port-bound-by-root',
        'container-in-composition-root-only',
        'interceptors-bound-by-the-module',
        'module-spec-loads-its-sibling',
        'no-container-in-features',
        'no-explicit-injection-type',
        'transport-bound-by-root',
        'one-event-bus',
        'event-bus-reports-errors',
        'no-bus-subclass',
        'no-runtime-platform-switch',
        'no-boundary-rule-disable',
        'no-inline-disable',
        'no-testing-import-in-source',
      ]),
    );
    expect(
      rulesOf(
        layerOf('libs/orders/features/src/lib/orders-features.module.ts'),
      ),
    ).toEqual(features);
  });

  it('is every infrastructure rule for a platform infrastructure file', () => {
    const infrastructure = rulesOf('infrastructure');
    expect(infrastructure).toEqual(
      expect.arrayContaining([
        'bind-own-facade-only',
        'config-port-bound-by-root',
        'container-in-composition-root-only',
        'interceptors-bound-by-the-module',
        'module-spec-loads-its-sibling',
        'transport-bound-by-root',
        'http-transport-in-shared-infrastructure',
        'one-event-bus',
        'event-bus-reports-errors',
        'no-bus-subclass',
        'no-bus-in-repository',
        'platform-free-layers',
        'no-platform-reexport',
        'no-boundary-rule-disable',
        'no-inline-disable',
        'no-testing-import-in-source',
      ]),
    );
    expect(
      rulesOf(layerOf('libs/orders/infrastructure-web/src/index.ts')),
    ).toEqual(infrastructure);
    expect(
      rulesOf(layerOf('libs/shared/infrastructure-node/src/index.ts')),
    ).toEqual(infrastructure);
  });

  it('fails off a library and an application', () => {
    expect(() => layerOf('tools/scripts/x.ts')).toThrow(
      'tools/scripts/x.ts is not a file of a library layer',
    );
  });

  it('reports a core violation, so zero messages means the core rules ran', () => {
    const filename = 'libs/orders/core/src/lib/domain/x.ts';
    const messages = linter.verify(
      "throw new Error('x');\n",
      configOf(rulesOf(layerOf(filename))),
      filename,
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      ruleId: `${PREFIX}/domain-throws-domain-error`,
      severity: 2,
    });
    expect(messages[0]?.message).toMatch(/^TD-0011: /);
  });

  it('reports a contracts violation, so zero messages means the contracts rules ran', () => {
    const filename = 'libs/orders/contracts/src/lib/x.ts';
    const messages = linter.verify(
      'export class X {}\n',
      configOf(rulesOf(layerOf(filename))),
      filename,
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      ruleId: `${PREFIX}/contracts-types-only`,
      severity: 2,
    });
    expect(messages[0]?.message).toMatch(/^TD-0001: /);
  });

  it('reports a features violation, so zero messages means the features rules ran', () => {
    const filename = 'libs/orders/features/src/lib/x.ts';
    const messages = linter.verify(
      "import { Container } from 'inversify';\nexport const c = new Container();\n",
      configOf(rulesOf(layerOf(filename))),
      filename,
    );
    expect(messages.map((m) => m.ruleId)).toEqual([
      `${PREFIX}/container-in-composition-root-only`,
    ]);
    expect(messages[0]).toMatchObject({ severity: 2 });
    expect(messages[0]?.message).toMatch(/^TD-0017: /);
  });

  it('reports an infrastructure violation, so zero messages means the infrastructure rules ran', () => {
    const filename = 'libs/orders/infrastructure-web/src/lib/x.ts';
    const messages = linter.verify(
      "import { Container } from 'inversify';\nexport const c = new Container();\n",
      configOf(rulesOf(layerOf(filename))),
      filename,
    );
    expect(messages.map((m) => m.ruleId)).toEqual([
      `${PREFIX}/container-in-composition-root-only`,
    ]);
    expect(messages[0]).toMatchObject({ severity: 2 });
    expect(messages[0]?.message).toMatch(/^TD-0017: /);
  });

  it('reports an application violation, so zero messages means the application rules ran', () => {
    const filename = 'apps/web/src/composition-root.ts';
    const messages = linter.verify(
      'useInjection<X>(X.$);\n',
      configOf(rulesOf(layerOf(filename))),
      filename,
    );
    expect(messages.map((m) => m.ruleId)).toEqual([
      `${PREFIX}/no-explicit-injection-type`,
    ]);
    expect(messages[0]).toMatchObject({ severity: 2 });
    expect(messages[0]?.message).toMatch(/^TD-0017: /);
  });

  it('reports an event type without its context prefix, so zero messages means the A4.5 contracts rules ran', () => {
    const filename = 'libs/orders/contracts/src/lib/events/x.event.ts';
    const messages = linter.verify(
      "import type { DomainEvent } from '@tactical-ddd/core';\nexport type X = DomainEvent<'payments.X', { readonly id: string }>;\n",
      configOf(rulesOf(layerOf(filename))),
      filename,
    );
    expect(messages.map((m) => m.ruleId)).toEqual([
      `${PREFIX}/event-type-prefixed`,
    ]);
    expect(messages[0]).toMatchObject({ severity: 2 });
    expect(messages[0]?.message).toMatch(/^TD-0022: /);
  });

  it('reports a foreign emitter in an event handler, so zero messages means the A4.5 core rules ran', () => {
    const filename =
      'libs/billing/core/src/lib/application/event-handlers/x.event-handler.ts';
    const messages = linter.verify(
      "import mitt from 'mitt';\nexport const emitter = mitt();\n",
      configOf(rulesOf(layerOf(filename))),
      filename,
    );
    expect(messages.map((m) => m.ruleId)).toEqual([
      `${PREFIX}/no-foreign-event-emitter`,
    ]);
    expect(messages[0]).toMatchObject({ severity: 2 });
    expect(messages[0]?.message).toMatch(/^TD-0022: /);
  });

  it('reports a second bus in the composition root, so zero messages means the A4.5 application rules ran', () => {
    const filename = 'apps/web/src/composition-root.ts';
    const messages = linter.verify(
      [
        "import { DomainEventBus } from '@tactical-ddd/core';",
        'export const bus = new DomainEventBus({',
        '  onError: (error, event) => console.error(event.type, error),',
        '});',
        'export const other = new DomainEventBus({',
        '  onError: (error, event) => console.error(event.type, error),',
        '});',
        '',
      ].join('\n'),
      configOf(rulesOf(layerOf(filename))),
      filename,
    );
    expect(messages.map((m) => m.ruleId)).toEqual([`${PREFIX}/one-event-bus`]);
    expect(messages[0]).toMatchObject({ severity: 2 });
    expect(messages[0]?.message).toMatch(/^TD-0022: /);
  });

  it('reports a bus in a repository, so zero messages means the A4.5 infrastructure rules ran', () => {
    const filename = 'libs/orders/infrastructure-web/src/lib/x.repository.ts';
    const messages = linter.verify(
      [
        "import type { EventBus } from '@tactical-ddd/core';",
        'export class XRepository {',
        '  constructor(private readonly bus: EventBus) {}',
        '}',
        '',
      ].join('\n'),
      configOf(rulesOf(layerOf(filename))),
      filename,
    );
    expect(messages.map((m) => m.ruleId)).toEqual([
      `${PREFIX}/no-bus-in-repository`,
    ]);
    expect(messages[0]).toMatchObject({ severity: 2 });
    expect(messages[0]?.message).toMatch(/^TD-0015: /);
  });
  it.each([
    {
      layer: 'contracts',
      filename: 'libs/orders/contracts/src/lib/x.ts',
      code: "import type { X } from './x.testing';\nexport type Y = X;\n",
      rule: 'no-testing-import-in-source',
      record: 'TD-0023',
    },
    {
      layer: 'ports',
      filename: 'libs/orders/ports/src/lib/x.port.ts',
      code: "import type { Root } from 'react-dom/client';\nexport type P = Readonly<{ root: Root }>;\n",
      rule: 'platform-free-layers',
      record: 'TD-0020',
    },
    {
      layer: 'core',
      filename: 'libs/orders/core/src/lib/application/x.ts',
      code: "import { Platform } from 'react-native';\nexport const os = Platform.OS;\n",
      rule: 'platform-free-layers',
      record: 'TD-0004',
    },
    {
      layer: 'features',
      filename: 'libs/orders/features/src/lib/orders.view.ts',
      code: "export async function f() { switch (Platform.OS) { case 'web': await import('./w'); } }\n",
      rule: 'no-runtime-platform-switch',
      record: 'TD-0020',
    },
    {
      layer: 'infrastructure',
      filename: 'libs/shared/infrastructure/src/index.ts',
      code: "export * from '@acme/shared-infrastructure-node';\n",
      rule: 'no-platform-reexport',
      record: 'TD-0020',
    },
    {
      layer: 'application',
      filename: 'apps/web/src/composition-root.ts',
      code: '// eslint-disable-next-line @tactical-ddd/one-event-bus\nexport const x = 1;\n',
      rule: 'no-inline-disable',
      record: 'TD-0028',
    },
  ])(
    'reports $rule in a $layer file, so zero messages means the A4.6 $layer rules ran',
    ({ filename, code, rule, record }) => {
      const messages = linter.verify(
        code,
        configOf(rulesOf(layerOf(filename))),
        filename,
      );
      expect(messages.map((m) => m.ruleId)).toEqual([`${PREFIX}/${rule}`]);
      expect(messages[0]).toMatchObject({ severity: 2 });
      expect(messages[0]?.message).toMatch(new RegExp(`^${record}: `));
    },
  );

  it('reports a disabled boundary rule in the composition root, so zero messages means no-boundary-rule-disable ran', () => {
    const filename = 'apps/web/src/composition-root.ts';
    const messages = linter.verify(
      '// eslint-disable-next-line @nx/enforce-module-boundaries\nexport const x = 1;\n',
      configOf(rulesOf(layerOf(filename))),
      filename,
    );
    // ESLint 8 also reports the directive's key, `@nx/...`, as a rule it has
    // no definition for (the config here registers only this plugin): that
    // message is the linter's, so only the plugin's messages are asserted.
    const ours = messages.filter((m) => m.ruleId?.startsWith(`${PREFIX}/`));
    expect(ours.map((m) => m.ruleId)).toEqual([
      `${PREFIX}/no-boundary-rule-disable`,
    ]);
    expect(ours[0]).toMatchObject({ severity: 2 });
    expect(ours[0]?.message).toMatch(/^TD-0006: /);
    expect(messages.filter((m) => !ours.includes(m))).toEqual([
      expect.objectContaining({
        ruleId: '@nx/enforce-module-boundaries',
        message: expect.stringContaining('was not found'),
      }),
    ]);
  });
});
