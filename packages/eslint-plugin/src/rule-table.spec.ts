import plugin from './index.js';
import { RULE_LAYERS, RULE_TABLE } from './rule-table.js';
import { isRecordId, recordUrl } from './utils/create-rule.js';
import { LAYERS } from './utils/file-path.js';

/** What the audit reads of a rule: structural, so `plugin.rules` fits as is. */
interface AuditedRule {
  readonly meta: {
    readonly messages: Readonly<Record<string, string>>;
    readonly docs?: { readonly url?: string; readonly record?: string };
  };
}

/** What the audit reads of a row: looser than `RuleTableRow` on purpose. */
interface AuditedRow {
  readonly cites: readonly {
    readonly record: string;
    readonly signals: readonly number[];
  }[];
  readonly layers: readonly string[];
}

const MESSAGE_SHAPE = /^(TD-\d{4}): (\S.*) — (\S.*)$/;
const RECORD_IDS = /TD-\d{4}/g;
const KEBAB_CASE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const KNOWN_LAYERS: readonly string[] = RULE_LAYERS;

function auditRow(name: string, row: AuditedRow): string[] {
  const findings: string[] = [];
  if (!KEBAB_CASE.test(name)) {
    findings.push(`row "${name}": the rule name is not kebab-case`);
  }
  if (row.cites.length === 0) {
    findings.push(`row "${name}": cites no record`);
  }
  const records = new Set<string>();
  for (const { record, signals } of row.cites) {
    if (!isRecordId(record)) {
      findings.push(`row "${name}": "${record}" is not a known record`);
    }
    if (records.has(record)) {
      findings.push(`row "${name}": cites ${record} twice`);
    }
    records.add(record);
    if (signals.length === 0) {
      findings.push(`row "${name}": cites ${record} without a Signals bullet`);
    }
    if (new Set(signals).size !== signals.length) {
      findings.push(`row "${name}": repeats a Signals bullet of ${record}`);
    }
    for (const signal of signals) {
      if (!Number.isInteger(signal) || signal < 1) {
        findings.push(
          `row "${name}": ${signal} is not a Signals bullet of ${record}`,
        );
      }
    }
  }
  if (row.layers.length === 0) {
    findings.push(`row "${name}": enabled in no layer`);
  }
  if (new Set(row.layers).size !== row.layers.length) {
    findings.push(`row "${name}": repeats a layer`);
  }
  for (const layer of row.layers) {
    if (!KNOWN_LAYERS.includes(layer)) {
      findings.push(`row "${name}": "${layer}" is not a layer`);
    }
  }
  return findings;
}

function auditMessages(
  name: string,
  rule: AuditedRule,
  cited: ReadonlySet<string>,
  recordOfMessageId: Map<string, string>,
): string[] {
  const findings: string[] = [];
  for (const [messageId, message] of Object.entries(rule.meta.messages)) {
    const ids = message.match(RECORD_IDS) ?? [];
    const shape = MESSAGE_SHAPE.exec(message);
    const record = shape?.[1];
    if (record === undefined || ids.length !== 1) {
      findings.push(
        `rule "${name}", message "${messageId}": not "<one TD id>: <reason> — <destination>"`,
      );
      continue;
    }
    if (!cited.has(record)) {
      findings.push(
        `rule "${name}", message "${messageId}": cites ${record}, which its row does not`,
      );
    }
    const earlier = recordOfMessageId.get(messageId);
    if (earlier === undefined) {
      recordOfMessageId.set(messageId, record);
    } else if (earlier !== record) {
      findings.push(
        `rule "${name}", message "${messageId}": the messageId also cites ${earlier}`,
      );
    }
  }
  return findings;
}

function auditDocs(name: string, rule: AuditedRule, row: AuditedRow): string[] {
  const url = rule.meta.docs?.url;
  const urls = row.cites
    .map(({ record }) => record)
    .filter(isRecordId)
    .map(recordUrl);
  const findings: string[] = [];
  if (url === undefined || !urls.includes(url)) {
    findings.push(
      `rule "${name}": meta.docs.url names no record its row cites (${String(url)})`,
    );
  }
  const record = rule.meta.docs?.record;
  if (record !== undefined && record !== row.cites[0]?.record) {
    findings.push(
      `rule "${name}": meta.docs.record ${record} is not the first citation of its row`,
    );
  }
  return findings;
}

/** Every disagreement between the rules, their messages and the table. */
function auditRules(
  rules: Readonly<Record<string, AuditedRule>>,
  table: Readonly<Record<string, AuditedRow>>,
): string[] {
  const findings: string[] = [];
  const recordOfMessageId = new Map<string, string>();
  for (const [name, row] of Object.entries(table)) {
    findings.push(...auditRow(name, row));
    if (!Object.hasOwn(rules, name)) {
      findings.push(`row "${name}": no rule of that name`);
    }
  }
  for (const [name, rule] of Object.entries(rules)) {
    const row = Object.hasOwn(table, name) ? table[name] : undefined;
    if (row === undefined) {
      findings.push(`rule "${name}": no rule-table row`);
      continue;
    }
    const cited = new Set(row.cites.map(({ record }) => record));
    findings.push(...auditMessages(name, rule, cited, recordOfMessageId));
    findings.push(...auditDocs(name, rule, row));
  }
  return findings;
}

const GOOD_URL = recordUrl('TD-0007');

function rule(
  messages: Readonly<Record<string, string>>,
  url: string = GOOD_URL,
): AuditedRule {
  return { meta: { messages, docs: { url, record: 'TD-0007' } } };
}

const GOOD_ROW: AuditedRow = {
  cites: [{ record: 'TD-0007', signals: [1] }],
  layers: ['core'],
};
const GOOD_MESSAGE = 'TD-0007: a dev-time import — use a generator';

describe('RULE_LAYERS', () => {
  it('is the library layers of file-path.ts plus the application', () => {
    expect([...RULE_LAYERS]).toEqual([...LAYERS, 'application']);
  });
});

describe('the rule table', () => {
  it('agrees with the rules the plugin ships', () => {
    expect(auditRules(plugin.rules, RULE_TABLE)).toEqual([]);
  });
});

describe('auditRules', () => {
  it('passes a rule that agrees with its row', () => {
    expect(
      auditRules({ a: rule({ m: GOOD_MESSAGE }) }, { a: GOOD_ROW }),
    ).toEqual([]);
  });

  it('reports a rule without a row', () => {
    expect(auditRules({ a: rule({ m: GOOD_MESSAGE }) }, {})).toEqual([
      'rule "a": no rule-table row',
    ]);
  });

  it('reports a row without a rule', () => {
    expect(auditRules({}, { a: GOOD_ROW })).toEqual([
      'row "a": no rule of that name',
    ]);
  });

  it.each([
    ['two record ids', 'TD-0007: a TD-0001 thing — move it'],
    ['no record id', 'a dev-time import — use a generator'],
    ['no destination', 'TD-0007: a dev-time import'],
    ['an empty reason', 'TD-0007:  — use a generator'],
  ])('reports a message with %s', (_case, message) => {
    expect(auditRules({ a: rule({ m: message }) }, { a: GOOD_ROW })).toEqual([
      'rule "a", message "m": not "<one TD id>: <reason> — <destination>"',
    ]);
  });

  it('reports a message citing a record its row does not', () => {
    expect(
      auditRules(
        { a: rule({ m: 'TD-0001: a class — move it' }) },
        { a: GOOD_ROW },
      ),
    ).toEqual(['rule "a", message "m": cites TD-0001, which its row does not']);
  });

  it('reports one messageId used with two records across rules', () => {
    const row: AuditedRow = {
      cites: [
        { record: 'TD-0007', signals: [1] },
        { record: 'TD-0017', signals: [8] },
      ],
      layers: ['core'],
    };
    expect(
      auditRules(
        {
          a: rule({ shared: GOOD_MESSAGE }),
          b: rule({ shared: 'TD-0017: a metadata import — remove it' }),
        },
        { a: row, b: row },
      ),
    ).toEqual(['rule "b", message "shared": the messageId also cites TD-0007']);
  });

  it('accepts one messageId reused with the same record', () => {
    expect(
      auditRules(
        { a: rule({ m: GOOD_MESSAGE }), b: rule({ m: GOOD_MESSAGE }) },
        { a: GOOD_ROW, b: GOOD_ROW },
      ),
    ).toEqual([]);
  });

  it('reports a docs url of a record the row does not cite', () => {
    const foreign = recordUrl('TD-0001');
    expect(
      auditRules({ a: rule({ m: GOOD_MESSAGE }, foreign) }, { a: GOOD_ROW }),
    ).toEqual([
      `rule "a": meta.docs.url names no record its row cites (${foreign})`,
    ]);
  });

  it('reports a docs record other than the first citation', () => {
    const row: AuditedRow = {
      cites: [
        { record: 'TD-0028', signals: [8] },
        { record: 'TD-0007', signals: [1] },
      ],
      layers: ['core'],
    };
    expect(auditRules({ a: rule({ m: GOOD_MESSAGE }) }, { a: row })).toEqual([
      'rule "a": meta.docs.record TD-0007 is not the first citation of its row',
    ]);
  });

  it.each<[string, AuditedRow, string]>([
    [
      'a bad layer',
      { ...GOOD_ROW, layers: ['domain'] },
      '"domain" is not a layer',
    ],
    [
      'a repeated layer',
      { ...GOOD_ROW, layers: ['core', 'core'] },
      'repeats a layer',
    ],
    ['no layer', { ...GOOD_ROW, layers: [] }, 'enabled in no layer'],
    [
      'no Signals bullet',
      { ...GOOD_ROW, cites: [{ record: 'TD-0007', signals: [] }] },
      'cites TD-0007 without a Signals bullet',
    ],
    [
      'a bad Signals bullet',
      { ...GOOD_ROW, cites: [{ record: 'TD-0007', signals: [0] }] },
      '0 is not a Signals bullet of TD-0007',
    ],
    [
      'a repeated Signals bullet',
      { ...GOOD_ROW, cites: [{ record: 'TD-0007', signals: [1, 1] }] },
      'repeats a Signals bullet of TD-0007',
    ],
  ])('reports a row with %s', (_case, row, finding) => {
    expect(auditRules({ a: rule({ m: GOOD_MESSAGE }) }, { a: row })).toEqual([
      `row "a": ${finding}`,
    ]);
  });

  it('reports a row that cites no record', () => {
    expect(auditRules({}, { a: { cites: [], layers: ['core'] } })).toEqual([
      'row "a": cites no record',
      'row "a": no rule of that name',
    ]);
  });

  it('reports an unknown record and a non-kebab-case name', () => {
    expect(
      auditRules(
        {},
        {
          Bad_Name: {
            cites: [{ record: 'TD-9999', signals: [1] }],
            layers: ['core'],
          },
        },
      ),
    ).toEqual([
      'row "Bad_Name": the rule name is not kebab-case',
      'row "Bad_Name": "TD-9999" is not a known record',
      'row "Bad_Name": no rule of that name',
    ]);
  });
});
