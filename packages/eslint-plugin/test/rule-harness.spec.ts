/**
 * The checks of the rule harness that need more than the plugin's own files:
 * the record directory of `packages/nx` (read from disk) and the RuleTester
 * (`@typescript-eslint/parser`). They live under `test/`, outside `src/**`,
 * which imports only `@typescript-eslint/utils`, `eslint` types and its own
 * files (ADR-0013).
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { RECORD_SLUGS, createRule } from '../src/utils/create-rule.js';
import { ruleTester } from './rule-tester.js';

const RECORDS_DIRECTORY = join(__dirname, '../../nx/adr');

describe('RECORD_SLUGS', () => {
  const files = readdirSync(RECORDS_DIRECTORY).filter((file) =>
    /^TD-\d{4}-.+\.md$/.test(file),
  );

  it('names an existing record file for every entry', () => {
    for (const [record, slug] of Object.entries(RECORD_SLUGS)) {
      expect(files).toContain(`${record}-${slug}.md`);
    }
  });

  it('has an entry for every record file', () => {
    const fromEntries = Object.entries(RECORD_SLUGS).map(
      ([record, slug]) => `${record}-${slug}.md`,
    );
    expect(fromEntries.sort()).toEqual([...files].sort());
  });
});

const fixtureRule = createRule({
  name: 'fixture',
  meta: {
    type: 'problem',
    docs: {
      description: 'Reports an import of the module named "forbidden".',
      record: 'TD-0007',
    },
    schema: [],
    messages: {
      forbidden: {
        record: 'TD-0007',
        reason: 'an import of "forbidden"',
        destination: 'import it from a dev-time package',
      },
    },
  },
  create(context) {
    return {
      ImportDeclaration(node) {
        if (node.source.value === 'forbidden') {
          context.report({ node, messageId: 'forbidden' });
        }
      },
    };
  },
});

ruleTester.run('fixture', fixtureRule, {
  valid: ["import { a } from 'allowed';"],
  invalid: [
    {
      code: "import { a } from 'forbidden';",
      errors: [{ messageId: 'forbidden' }],
    },
  ],
});
