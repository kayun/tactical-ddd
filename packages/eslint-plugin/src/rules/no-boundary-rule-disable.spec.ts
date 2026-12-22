import {
  renderGroup,
  TEMPLATE_DIRECTORIES,
  type FeaturesPreset,
  type InfrastructurePlatform,
  type RenderedTemplate,
  type SharedLibraries,
  type TemplateGroup,
} from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { noBoundaryRuleDisable } from './no-boundary-rule-disable.js';

const PRESETS: readonly FeaturesPreset[] = ['react', 'vue', 'lit'];
const PLATFORMS: readonly InfrastructurePlatform[] = ['node', 'web', 'native'];
const SHARED_LIBRARIES: readonly SharedLibraries[] = [
  'contracts-and-infrastructure',
  'contracts',
  'none',
];

/** Every rendered template group, with the option variants of `test/templates.spec.ts` (ADR-0027). */
const RENDERED: readonly RenderedTemplate[] = (
  Object.keys(TEMPLATE_DIRECTORIES) as TemplateGroup[]
).flatMap((group): RenderedTemplate[] => {
  switch (group) {
    case 'port':
      return [
        ...renderGroup(group, { placement: 'ports' }),
        ...renderGroup(group, { placement: 'core' }),
      ];
    case 'domain-features':
      return PRESETS.flatMap((preset) => renderGroup(group, { preset }));
    case 'domain-infrastructure':
    case 'shared-infrastructure-platform':
      return PLATFORMS.flatMap((platform) => renderGroup(group, { platform }));
    case 'composition-root':
      return SHARED_LIBRARIES.flatMap((sharedLibraries) =>
        renderGroup(group, { sharedLibraries }),
      );
    case 'event':
      return [true, false].flatMap((declareUnion) =>
        renderGroup(group, { declareUnion }),
      );
    default:
      return renderGroup(group);
  }
});

const BOUNDARIES = '@nx/enforce-module-boundaries';
const RESTRICTED = 'no-restricted-imports';
const FILE = 'libs/orders/features/src/lib/orders-page.ts';

/**
 * The plugin rules the directives below name, defined as no-ops: ESLint 8's
 * Linter reports a block directive naming a rule it does not know
 * ("Definition for rule … was not found"), and RuleTester knows only the rule
 * under test and ESLint's core rules.
 */
for (const name of [
  BOUNDARIES,
  '@tactical-ddd/no-boundary-rule-disable',
  '@typescript-eslint/no-explicit-any',
]) {
  ruleTester.defineRule(name, () => ({}));
}

const boundary = (rule: string) =>
  ({ messageId: 'boundaryRuleDisabled', data: { rule } }) as const;
const nodeImport = { messageId: 'nodeImportRuleDisabled' } as const;

/** The three directive kinds, in a line and a block comment. */
const formsOf = (rule: string): readonly string[] => [
  `// eslint-disable ${rule}\nexport const x = 1;`,
  `/* eslint-disable ${rule} */\nexport const x = 1;`,
  `export const x = 1; // eslint-disable-line ${rule}`,
  `export const x = 1; /* eslint-disable-line ${rule} */`,
  `// eslint-disable-next-line ${rule}\nexport const x = 1;`,
  `/* eslint-disable-next-line ${rule} */\nexport const x = 1;`,
];

/** Libraries TD-0021 keeps free of Node built-ins. */
const NODE_FREE = [
  'libs/orders/core/src/lib/domain/order.ts',
  'libs/orders/core-node/src/lib/application/x.ts',
  'libs/orders/contracts/src/index.ts',
  'libs/shared/contracts/src/lib/x.ts',
  'libs/orders/ports/src/lib/payment-gateway.port.ts',
  'libs/orders/features-web/src/lib/orders-page.ts',
  'libs/shared/infrastructure-native/src/lib/x.ts',
];

/** Files where a disable of no-restricted-imports cites TD-0006. */
const ELSEWHERE = [
  'libs/orders/infrastructure-node/src/lib/x.ts',
  'libs/orders/features/src/lib/orders-page.ts',
  'libs/shared/utils/src/lib/x.ts',
  'apps/web/src/main.ts',
  'tools/scripts/x.ts',
];

describe('no-boundary-rule-disable', () => {
  it('points its docs at TD-0006', () => {
    expect(noBoundaryRuleDisable.meta.docs.url).toBe(recordUrl('TD-0006'));
  });

  it('declares one message per bullet, under distinct ids', () => {
    expect(Object.keys(noBoundaryRuleDisable.meta.messages)).toEqual([
      'boundaryRuleDisabled',
      'nodeImportRuleDisabled',
    ]);
  });

  it.each([
    ['boundaryRuleDisabled', 'TD-0006'],
    ['nodeImportRuleDisabled', 'TD-0021'],
  ] as const)('%s cites %s and no other record', (messageId, record) => {
    const message = noBoundaryRuleDisable.meta.messages[messageId];
    expect(message.startsWith(`${record}: `)).toBe(true);
    expect(message.match(/TD-\d{4}/g)).toEqual([record]);
  });

  it('renders every template group', () => {
    expect(RENDERED.length).toBeGreaterThan(
      Object.keys(TEMPLATE_DIRECTORIES).length,
    );
  });
});

ruleTester.run('no-boundary-rule-disable', noBoundaryRuleDisable, {
  valid: [
    ...RENDERED,
    // A disable naming the rule itself, under its id and its bare name.
    {
      filename: FILE,
      code: '/* eslint-disable @tactical-ddd/no-boundary-rule-disable */\nexport const x = 1;',
    },
    {
      filename: FILE,
      code: '/* eslint-disable no-boundary-rule-disable */\nexport const x = 1;',
    },
    // Another plugin's rule.
    {
      filename: FILE,
      code: '// eslint-disable-next-line @typescript-eslint/no-explicit-any\nexport const x: any = 1;',
    },
    // A plain comment.
    {
      filename: FILE,
      code: `// ${BOUNDARIES} keeps this library apart\nexport const x = 1;`,
    },
    // A bare directive names no rule (the bullets name the rules).
    { filename: FILE, code: '/* eslint-disable */\nexport const x = 1;' },
    // `eslint-enable` disables nothing.
    {
      filename: FILE,
      code: `/* eslint-enable ${BOUNDARIES} */\nexport const x = 1;`,
    },
  ],
  invalid: [
    // TD-0006 #2: every directive form, wherever the file is.
    ...[FILE, 'apps/web/src/main.ts', 'tools/scripts/x.ts'].flatMap(
      (filename) =>
        formsOf(BOUNDARIES).map((code) => ({
          filename,
          code,
          errors: [boundary(BOUNDARIES)],
        })),
    ),
    ...formsOf(RESTRICTED).map((code) => ({
      filename: FILE,
      code,
      errors: [boundary(RESTRICTED)],
    })),
    ...ELSEWHERE.map((filename) => ({
      filename,
      code: `/* eslint-disable ${RESTRICTED} */\nexport const x = 1;`,
      errors: [boundary(RESTRICTED)],
    })),
    // TD-0021 #3: no-restricted-imports in a library kept free of Node built-ins.
    ...NODE_FREE.map((filename) => ({
      filename,
      code: `// eslint-disable-next-line ${RESTRICTED}\nimport { readFile } from 'node:fs';`,
      errors: [nodeImport],
    })),
    ...formsOf(RESTRICTED).map((code) => ({
      filename: 'libs/orders/core/src/lib/domain/order.ts',
      code,
      errors: [nodeImport],
    })),
    // The boundary rule in a Node-free library still cites TD-0006.
    {
      filename: 'libs/orders/core/src/lib/domain/order.ts',
      code: `/* eslint-disable ${BOUNDARIES} */\nexport const x = 1;`,
      errors: [boundary(BOUNDARIES)],
    },
    // A comma list naming both rules: one report per rule, one record each.
    {
      filename: 'libs/orders/core/src/lib/domain/order.ts',
      code: `/* eslint-disable ${BOUNDARIES}, ${RESTRICTED} -- legacy */\nexport const x = 1;`,
      errors: [boundary(BOUNDARIES), nodeImport],
    },
    {
      filename: FILE,
      code: `/* eslint-disable ${RESTRICTED}, @typescript-eslint/no-explicit-any, ${BOUNDARIES} */\nexport const x = 1;`,
      errors: [boundary(RESTRICTED), boundary(BOUNDARIES)],
    },
    // An empty `--` description still names the rule (ESLint cuts it off).
    {
      filename: FILE,
      code: `/* eslint-disable ${BOUNDARIES} -- */\nexport const x = 1;`,
      errors: [boundary(BOUNDARIES)],
    },
    // The report sits on the comment.
    {
      filename: FILE,
      code: `export const x = 1;\n/* eslint-disable ${BOUNDARIES} */`,
      errors: [
        {
          ...boundary(BOUNDARIES),
          line: 2,
          column: 1,
          endLine: 2,
          endColumn: 51,
        },
      ],
    },
  ],
});
