/**
 * The rule table equals the TD-0028 appendix (the signal inventory). The
 * appendix is the rule list (TD-0028): every `@tactical-ddd/<rule>` paired with
 * a lint clause of a row (record, #) is a citation of `RULE_TABLE[<rule>]`, and
 * every `RULE_TABLE` citation is such a row. A mismatch is fixed in
 * `src/rule-table.ts`, the one text of the table (ADR-0025), never in the
 * record.
 *
 * How a row is read (TD-0028, "How the rows are read"): a compound bullet is
 * one row whose Class cell holds one class per clause joined by `+`, and whose
 * last cell holds one name per clause that is not review, in the same order;
 * `—` for a review-only row.
 *
 * Test-only: it reads the record file of `packages/nx` from disk, so it lives
 * under `test/`, outside `src/**` (ADR-0013); the record files are a `test`
 * input of the plugin's `project.json`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RULE_TABLE } from '../src/rule-table.js';
import { RECORD_SLUGS } from '../src/utils/create-rule.js';

const RECORD_FILE = join(
  __dirname,
  '../../nx/adr',
  `TD-0028-${RECORD_SLUGS['TD-0028']}.md`,
);

const APPENDIX_HEADING = '## Appendix — signal inventory';
const PLUGIN_PREFIX = '@tactical-ddd/';
const CONFIG_RULES: readonly string[] = [
  '@nx/enforce-module-boundaries',
  'no-restricted-imports',
];
const CLASSES: readonly string[] = ['lint', 'check', 'review'];

interface AppendixRow {
  readonly record: string;
  readonly signal: number;
  readonly clauses: readonly string[];
  readonly names: readonly string[];
}

interface Pair {
  readonly record: string;
  readonly signal: number;
  readonly clause: string;
  readonly name: string;
}

/**
 * The rows of the appendix table. Record and `#` are the first two cells,
 * Class and "Rule or finding" the last two, counted from the end so that a
 * `|` inside the Signal cell cannot shift them.
 */
function parseAppendix(text: string): AppendixRow[] {
  const start = text.indexOf(APPENDIX_HEADING);
  if (start < 0) {
    throw new Error(`${RECORD_FILE} has no "${APPENDIX_HEADING}" heading`);
  }
  return text
    .slice(start)
    .split('\n')
    .filter((line) => /^\| TD-\d{4} /.test(line))
    .map((line): AppendixRow => {
      const cells = line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim());
      const record = cells[0] ?? '';
      const signal = Number(cells[1]);
      const classCell = cells[cells.length - 2] ?? '';
      const nameCell = cells[cells.length - 1] ?? '';
      return {
        record,
        signal,
        clauses: classCell.split('+').map((clause) => clause.trim()),
        names: [...nameCell.matchAll(/`([^`]+)`/g)].map(
          (match) => match[1] ?? '',
        ),
      };
    });
}

/** Each non-review clause of a row with the name in the same position. */
function pairsOf(row: AppendixRow): Pair[] {
  return row.clauses
    .filter((clause) => clause !== 'review')
    .map((clause, index) => ({
      record: row.record,
      signal: row.signal,
      clause,
      name: row.names[index] ?? '',
    }));
}

const ROWS = parseAppendix(readFileSync(RECORD_FILE, 'utf8'));
const PAIRS = ROWS.flatMap(pairsOf);
const PLUGIN_PAIRS = PAIRS.filter((pair) =>
  pair.name.startsWith(PLUGIN_PREFIX),
);

const key = (rule: string, record: string, signal: number): string =>
  `${rule}|${record}|${signal}`;

/** `rule|record|#` for every `@tactical-ddd/<rule>` lint pair. */
const FROM_APPENDIX = new Set(
  PLUGIN_PAIRS.map((pair) =>
    key(pair.name.slice(PLUGIN_PREFIX.length), pair.record, pair.signal),
  ),
);

/** `rule|record|#` for every citation of `RULE_TABLE`. */
const FROM_TABLE = new Set(
  Object.entries(RULE_TABLE).flatMap(([rule, row]) =>
    row.cites.flatMap((cite) =>
      cite.signals.map((signal) => key(rule, cite.record, signal)),
    ),
  ),
);

describe('the TD-0028 appendix', () => {
  it('parses to rows whose clauses each have a class and a name', () => {
    expect(ROWS.length).toBeGreaterThan(0);
    for (const row of ROWS) {
      expect(row.record).toMatch(/^TD-\d{4}$/);
      expect(Number.isInteger(row.signal) && row.signal > 0).toBe(true);
      for (const clause of row.clauses) {
        expect(CLASSES).toContain(clause);
      }
      const decided = row.clauses.filter((clause) => clause !== 'review');
      expect({
        row: `${row.record} #${row.signal}`,
        names: row.names.length,
      }).toEqual({
        row: `${row.record} #${row.signal}`,
        names: decided.length,
      });
    }
  });

  it('names a plugin rule or a config rule for every lint clause, and a plugin rule only for a lint clause', () => {
    for (const pair of PAIRS) {
      const where = `${pair.record} #${pair.signal} ${pair.name}`;
      if (pair.clause === 'lint') {
        expect({
          where,
          known:
            /^@tactical-ddd\/[a-z]+(?:-[a-z]+)*$/.test(pair.name) ||
            CONFIG_RULES.includes(pair.name),
        }).toEqual({ where, known: true });
      } else {
        expect({ where, plugin: pair.name.startsWith(PLUGIN_PREFIX) }).toEqual({
          where,
          plugin: false,
        });
      }
    }
  });

  it('never names a finding after a rule of the plugin', () => {
    const findings = PAIRS.filter((pair) => pair.clause === 'check').map(
      (pair) => pair.name,
    );
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.filter((name) => Object.hasOwn(RULE_TABLE, name))).toEqual(
      [],
    );
  });
});

describe('RULE_TABLE against the TD-0028 appendix', () => {
  it('has every appendix lint row as a RULE_TABLE citation', () => {
    expect(
      [...FROM_APPENDIX].filter((entry) => !FROM_TABLE.has(entry)),
    ).toEqual([]);
  });

  it('has every RULE_TABLE citation as an appendix lint row', () => {
    expect(
      [...FROM_TABLE].filter((entry) => !FROM_APPENDIX.has(entry)),
    ).toEqual([]);
  });

  it('has the same rules as the appendix', () => {
    const fromAppendix = new Set(
      PLUGIN_PAIRS.map((pair) => pair.name.slice(PLUGIN_PREFIX.length)),
    );
    expect([...fromAppendix].sort()).toEqual(Object.keys(RULE_TABLE).sort());
  });

  it('cites each (record, #) of a rule once', () => {
    const cited = Object.entries(RULE_TABLE).flatMap(([rule, row]) =>
      row.cites.flatMap((cite) =>
        cite.signals.map((signal) => key(rule, cite.record, signal)),
      ),
    );
    expect(cited).toHaveLength(FROM_TABLE.size);
  });
});
