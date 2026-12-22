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
import { noInlineDisable } from './no-inline-disable.js';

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

const LIBRARY = 'libs/orders/core/src/lib/domain/order.ts';
const APP = 'apps/web/src/main.ts';
const RULE = '@tactical-ddd/contracts-types-only';

/**
 * The rules the directives below name, defined as no-ops: ESLint 8's Linter
 * reports a block directive naming a rule it does not know ("Definition for
 * rule … was not found"), and RuleTester knows only the rule under test.
 */
for (const name of [
  RULE,
  '@tactical-ddd/ports-types-only',
  '@tactical-ddd/no-inline-disable',
  '@tactical-ddd/x',
  '@typescript-eslint/no-explicit-any',
]) {
  ruleTester.defineRule(name, () => ({}));
}

const reported = (rule: string) =>
  ({ messageId: 'inlineDisable', data: { rule } }) as const;

/** The three directive kinds, in a line and a block comment. */
const FORMS: readonly string[] = [
  `// eslint-disable ${RULE}\nexport const x = 1;`,
  `/* eslint-disable ${RULE} */\nexport const x = 1;`,
  `export const x = 1; // eslint-disable-line ${RULE}`,
  `export const x = 1; /* eslint-disable-line ${RULE} */`,
  `// eslint-disable-next-line ${RULE}\nexport const x = 1;`,
  `/* eslint-disable-next-line ${RULE} */\nexport const x = 1;`,
];

describe('no-inline-disable', () => {
  it('points its docs at TD-0028', () => {
    expect(noInlineDisable.meta.docs.url).toBe(recordUrl('TD-0028'));
  });

  it('declares one message for its one bullet', () => {
    expect(Object.keys(noInlineDisable.meta.messages)).toEqual([
      'inlineDisable',
    ]);
  });

  it('cites TD-0028 and no other record', () => {
    const message = noInlineDisable.meta.messages.inlineDisable;
    expect(message.startsWith('TD-0028: ')).toBe(true);
    expect(message.match(/TD-\d{4}/g)).toEqual(['TD-0028']);
  });

  it('renders every template group', () => {
    expect(RENDERED.length).toBeGreaterThan(
      Object.keys(TEMPLATE_DIRECTORIES).length,
    );
  });
});

ruleTester.run('no-inline-disable', noInlineDisable, {
  valid: [
    ...RENDERED,
    // Another plugin's rule.
    {
      filename: LIBRARY,
      code: '// eslint-disable-next-line @typescript-eslint/no-explicit-any\nexport const x: any = 1;',
    },
    // The bare id RuleTester registers is not a `@tactical-ddd/` name.
    {
      filename: LIBRARY,
      code: '/* eslint-disable no-inline-disable */\nexport const x = 1;',
    },
    // A plain comment.
    {
      filename: LIBRARY,
      code: `// mentions ${RULE} but disables nothing\nexport const x = 1;`,
    },
    // A JSDoc block is not a directive.
    {
      filename: LIBRARY,
      code: `/** eslint-disable ${RULE} */\nexport const x = 1;`,
    },
    // A bare directive names no rule (the bullet names the rule).
    { filename: LIBRARY, code: '/* eslint-disable */\nexport const x = 1;' },
    // `eslint-enable` disables nothing.
    {
      filename: LIBRARY,
      code: `/* eslint-enable ${RULE} */\nexport const x = 1;`,
    },
    // Outside `libs/**` and `apps/**`.
    {
      filename: 'tools/scripts/x.ts',
      code: `/* eslint-disable ${RULE} */\nexport const x = 1;`,
    },
    {
      filename: 'eslint.config.mjs',
      code: `/* eslint-disable ${RULE} */\nexport default [];`,
    },
  ],
  invalid: [
    ...[LIBRARY, APP].flatMap((filename) =>
      FORMS.map((code) => ({ filename, code, errors: [reported(RULE)] })),
    ),
    // A spec, a testing file and a project's ESLint config are checked too.
    ...[
      'libs/orders/core/src/lib/domain/order.spec.ts',
      'libs/orders/core/src/lib/orders.testing.ts',
      'libs/orders/core/eslint.config.mjs',
      'apps/web/src/composition-root.ts',
    ].map((filename) => ({
      filename,
      code: `/* eslint-disable ${RULE} */\nexport const x = 1;`,
      errors: [reported(RULE)],
    })),
    // A comma list: one report per `@tactical-ddd/` name.
    {
      filename: LIBRARY,
      code: `/* eslint-disable ${RULE}, @typescript-eslint/no-explicit-any, @tactical-ddd/ports-types-only */\nexport const x = 1;`,
      errors: [reported(RULE), reported('@tactical-ddd/ports-types-only')],
    },
    // The `-- reason` suffix is not a rule name.
    {
      filename: LIBRARY,
      code: `// eslint-disable-next-line ${RULE} -- legacy, see @tactical-ddd/x\nexport const x = 1;`,
      errors: [reported(RULE)],
    },
    // An empty `--` description at the end of a block comment is not part of the name.
    {
      filename: LIBRARY,
      code: `/* eslint-disable ${RULE} -- */\nexport const x = 1;`,
      errors: [reported(RULE)],
    },
    // A disable naming the rule itself.
    {
      filename: LIBRARY,
      code: '// eslint-disable-next-line @tactical-ddd/no-inline-disable\nexport const x = 1;',
      errors: [reported('@tactical-ddd/no-inline-disable')],
    },
    // The report sits on the comment.
    {
      filename: APP,
      code: `export const x = 1;\n/* eslint-disable ${RULE} */`,
      errors: [
        {
          ...reported(RULE),
          line: 2,
          column: 1,
          endLine: 2,
          endColumn: 56,
        },
      ],
    },
  ],
});
