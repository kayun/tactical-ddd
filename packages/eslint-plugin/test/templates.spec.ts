/**
 * Every rendered generator template lints clean under the whole rule set of
 * its layer at once: every file `render-template.ts` renders is linted with
 * every rule whose `RULE_TABLE` row lists the file's layer, the way a
 * scaffolded workspace's `eslint.config` enables them, and must yield no
 * message. The groups are those of `TEMPLATE_DIRECTORIES`: the contracts and
 * ports groups (A4.2), the core groups `domain-core` (module, facade,
 * barrel), `use-case`, `resolver` and `domain-interceptor` (A4.3); a later
 * stage adds its groups there.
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
  type RenderOptions,
  type RenderedTemplate,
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

/** The layer of a rendered file, from its path (TD-0028); fails off a library. */
function layerOf(filename: string): RuleLayer {
  const path = classifyFilePath(filename, process.cwd());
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

/** Every group of `TEMPLATE_DIRECTORIES`; `port` in both placements. */
const CASES: readonly Case[] = (
  Object.keys(TEMPLATE_DIRECTORIES) as TemplateGroup[]
).flatMap((group): Case[] =>
  group === 'port'
    ? [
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
      ]
    : [{ title: group, group, options: {} }],
);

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

  it('is every ports rule for a ports file', () => {
    const ports = rulesOf('ports');
    expect(ports.length).toBeGreaterThan(0);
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
      ]),
    );
    expect(rulesOf(layerOf('libs/orders/core/src/lib/domain/x.ts'))).toEqual(
      core,
    );
    expect(rulesOf(layerOf('libs/orders/core/src/index.ts'))).toEqual(core);
    expect(
      rulesOf(layerOf('libs/orders/core-web/src/lib/application/x.ts')),
    ).toEqual(core);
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
});
