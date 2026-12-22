import {
  createRule,
  isRecordId,
  recordUrl,
  ruleMessage,
} from './create-rule.js';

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

describe('isRecordId', () => {
  it('accepts a known record and rejects anything else', () => {
    expect(isRecordId('TD-0001')).toBe(true);
    expect(isRecordId('TD-9999')).toBe(false);
    expect(isRecordId('toString')).toBe(false);
  });
});

describe('recordUrl', () => {
  it('points at the record file on the main branch', () => {
    expect(recordUrl('TD-0007')).toBe(
      'https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr/TD-0007-generators-own-scaffolding.md',
    );
  });
});

describe('ruleMessage', () => {
  it('produces the TD-0028 shape', () => {
    expect(
      ruleMessage(
        'TD-0001',
        'a class in a contracts library',
        'move it to core/src/lib/domain/',
      ),
    ).toBe(
      'TD-0001: a class in a contracts library — move it to core/src/lib/domain/',
    );
  });

  it('trims the reason and the destination', () => {
    expect(ruleMessage('TD-0001', '  a class ', ' move it ')).toBe(
      'TD-0001: a class — move it',
    );
  });

  it.each([
    ['no record id', ''],
    ['two record ids', 'TD-0001 TD-0002'],
    ['a malformed id', 'TD-1'],
    ['a lower-case id', 'td-0001'],
    ['an id with a suffix', 'TD-0001: x'],
  ])('rejects %s', (_case, record) => {
    expect(() => ruleMessage(record, 'reason', 'destination')).toThrow(
      /exactly one record id/,
    );
  });

  it('rejects an unknown record', () => {
    expect(() => ruleMessage('TD-9999', 'reason', 'destination')).toThrow(
      /"TD-9999" is not one/,
    );
  });

  it.each([
    ['an empty reason', '', 'destination', /non-empty reason/],
    ['a blank reason', '   ', 'destination', /non-empty reason/],
    ['an empty destination', 'reason', '', /non-empty destination/],
    ['a blank destination', 'reason', ' \t', /non-empty destination/],
    ['a reason citing a record', 'see TD-0002', 'destination', /its reason/],
    [
      'a destination citing a record',
      'reason',
      'as TD-0002 says',
      /its destination/,
    ],
    ['a reason with the separator', 'a — b', 'destination', /separates/],
    ['a destination with the separator', 'reason', 'a — b', /separates/],
  ])('rejects %s', (_case, reason, destination, error) => {
    expect(() => ruleMessage('TD-0001', reason, destination)).toThrow(error);
  });
});

describe('createRule', () => {
  it('builds every message in the TD-0028 shape', () => {
    expect(fixtureRule.meta.messages.forbidden).toBe(
      'TD-0007: an import of "forbidden" — import it from a dev-time package',
    );
    expect(fixtureRule.meta.messages.forbidden.startsWith('TD-0007: ')).toBe(
      true,
    );
  });

  it('points meta.docs.url at the record of meta.docs.record', () => {
    expect(fixtureRule.meta.docs?.url).toBe(recordUrl('TD-0007'));
    expect(fixtureRule.meta.docs?.record).toBe('TD-0007');
    expect(fixtureRule.name).toBe('fixture');
  });

  it('rejects a rule whose message breaks the shape, naming the rule and message', () => {
    expect(() =>
      createRule({
        name: 'broken',
        meta: {
          type: 'problem',
          docs: { description: 'Broken.', record: 'TD-0007' },
          schema: [],
          messages: {
            empty: { record: 'TD-0007', reason: '', destination: 'there' },
          },
        },
        create: () => ({}),
      }),
    ).toThrow(/Rule "broken", message "empty": .*non-empty reason/);
  });
});
