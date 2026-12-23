/**
 * Keeps `README.md` in step with the rules the plugin exports: one section per
 * rule, each linking its records (the `RULE_TABLE` row, ADR-0025), showing a
 * failing and a passing example and saying how to opt out (TD-0028), and the
 * driver and HTTP client enumerations equal to their lists (ADR-0029). It reads
 * the README from disk, so it lives under `test/`, outside `src/**`, which
 * imports only `@typescript-eslint/utils`, `eslint` types and its own files
 * (ADR-0013).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import plugin from '../src/index.js';
import { RULE_TABLE } from '../src/rule-table.js';
import { HTTP_CLIENT_PACKAGES } from '../src/rules/no-http-error-in-application.js';
import { DRIVER_PACKAGES } from '../src/rules/platform-free-layers.js';

const README = readFileSync(join(__dirname, '../README.md'), 'utf-8');
const RULE_NAMES = Object.keys(plugin.rules).sort();
const RULE_HEADING = /^### `@tactical-ddd\/([a-z0-9-]+)`$/;

/** The text of a `## <title>` section, up to the next `## ` heading. */
function topSection(title: string): string {
  const parts = README.split(/^(?=## )/m);
  const found = parts.find((part) => part.startsWith(`## ${title}\n`));
  if (found === undefined) {
    throw new Error(`README.md has no "## ${title}" section`);
  }
  return found;
}

/** The `### ` sections under `## Rules`, as heading line and body. */
function ruleSections(): { heading: string; body: string }[] {
  return topSection('Rules')
    .split(/^(?=### )/m)
    .slice(1)
    .map((part) => {
      const newline = part.indexOf('\n');
      return {
        heading: part.slice(0, newline),
        body: part.slice(newline + 1),
      };
    });
}

const SECTIONS = ruleSections();

function sectionOf(rule: string): string {
  const found = SECTIONS.find(
    (section) => section.heading === `### \`@tactical-ddd/${rule}\``,
  );
  if (found === undefined) {
    throw new Error(`README.md has no section for @tactical-ddd/${rule}`);
  }
  return found.body;
}

describe('README.md rule sections', () => {
  it('has one rule heading per exported rule and nothing else under ## Rules', () => {
    const names = SECTIONS.map((section) => {
      const match = RULE_HEADING.exec(section.heading);
      if (match === null) {
        throw new Error(`not a rule heading: ${section.heading}`);
      }
      return match[1];
    });

    expect(new Set(names).size).toBe(names.length);
    expect([...names].sort()).toEqual(RULE_NAMES);
  });

  describe.each(RULE_NAMES)('@tactical-ddd/%s', (rule) => {
    it('links a TD record', () => {
      expect(sectionOf(rule)).toMatch(
        /\]\([^)]*packages\/nx\/adr\/TD-\d{4}-[^)]+\.md\)/,
      );
    });

    it('links every record its RULE_TABLE row cites', () => {
      const body = sectionOf(rule);
      const row = RULE_TABLE[rule];
      expect(row).toBeDefined();
      for (const { record } of row.cites) {
        expect(body).toMatch(
          new RegExp(`\\[${record}\\]\\([^)]*packages/nx/adr/${record}-`),
        );
      }
    });

    it('has a failing and a passing ts example', () => {
      const blocks = sectionOf(rule).match(/^```ts$/gm) ?? [];
      expect(blocks.length).toBeGreaterThanOrEqual(2);
      expect(sectionOf(rule)).toMatch(/\/\/ reported[^:\n]*: TD-\d{4}/);
      expect(sectionOf(rule)).toMatch(/\/\/ allowed/);
    });

    it('has an Opting out paragraph as TD-0028 says', () => {
      const paragraph = sectionOf(rule)
        .split(/\n{2,}/)
        .find((part) => part.startsWith('**Opting out:**'));
      expect(paragraph).toBeDefined();
      expect(paragraph).toContain(`'@tactical-ddd/${rule}': 'off'`);
      expect(paragraph).toContain('docs/adr/');
      expect(paragraph).toContain('eslint-disable');
    });
  });
});

describe('README.md package enumerations (ADR-0029)', () => {
  it.each(HTTP_CLIENT_PACKAGES)(
    'names the HTTP client `%s` in both sections that enumerate it',
    (name) => {
      expect(sectionOf('no-http-error-in-application')).toContain(
        `\`${name}\``,
      );
      expect(sectionOf('platform-free-layers')).toContain(`\`${name}\``);
    },
  );

  it.each(DRIVER_PACKAGES)(
    'names the driver `%s` in the platform-free-layers section',
    (name) => {
      expect(sectionOf('platform-free-layers')).toContain(`\`${name}\``);
    },
  );
});

describe('README.md Usage', () => {
  it('says what ships, in the present tense', () => {
    const usage = topSection('Usage');
    expect(usage).not.toMatch(/\bwill\b/);
    expect(usage).toContain('0-6-0-lint-rules');
    expect(usage).toContain('@tactical-ddd/eslint-plugin/rule-table');
  });
});
