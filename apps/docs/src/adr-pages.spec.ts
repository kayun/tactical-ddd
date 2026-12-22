import { readdirSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { recordTitle } from './components/record-titles';

/**
 * Every record of packages/nx/adr has a page that explains it, in both
 * languages. The record is the reference: a page is named after it, lists
 * each of its violation signals and names every lint rule and every rule of
 * the workspace check the TD-0028 inventory assigns to it.
 */
const docsRoot = path.resolve(import.meta.dirname, '..');
const workspaceRoot = path.resolve(docsRoot, '../..');
const recordsDir = path.join(workspaceRoot, 'packages/nx/adr');
const pagesDir = {
  en: path.join(docsRoot, 'src/content/docs/adr'),
  ru: path.join(docsRoot, 'src/content/docs/ru/adr'),
};
const languages = ['en', 'ru'] as const;
type Check = 'compiler' | 'lint' | 'check' | 'review';

const records = readdirSync(recordsDir)
  .filter((file) => /^TD-\d{4}-.+\.md$/.test(file))
  .sort()
  .map((file) => ({
    id: file.slice(0, 7),
    file,
    slug: file.slice(0, -'.md'.length).toLowerCase(),
    text: readFileSync(path.join(recordsDir, file), 'utf-8'),
  }));

const page = (language: (typeof languages)[number], slug: string): string =>
  readFileSync(path.join(pagesDir[language], `${slug}.mdx`), 'utf-8');

/** Bullets under "Signals you are violating it" of a record. */
const signalBullets = (record: string): number => {
  const section = /^## Signals you are violating it\n([\s\S]*?)(?=^## )/m.exec(
    record,
  );
  return section ? (section[1].match(/^- /gm) ?? []).length : 0;
};

/** Rows of the TD-0028 signal inventory, by record. */
const inventory = new Map<string, { classes: Check[]; ids: string[] }>();
const td0028 = records.find((record) => record.id === 'TD-0028');
for (const row of (td0028?.text ?? '').matchAll(
  /^\| (TD-\d{4}) +\| \d+ +\|.*\| ([a-z+ ]+?) +\| (.*?) +\|$/gm,
)) {
  const entry = inventory.get(row[1]) ?? { classes: [], ids: [] };
  entry.classes.push(...(row[2].split(' + ') as Check[]));
  entry.ids.push(...[...row[3].matchAll(/`([^`]+)`/g)].map((id) => id[1]));
  inventory.set(row[1], entry);
}

/** The opening tags of a page's `<Signal>` cards, whitespace collapsed. */
const signalTags = (content: string): string[] =>
  // On one line, or on several with ">" alone on the last: a lint message
  // may hold ">".
  [...content.matchAll(/^<Signal(?: .*>|\n(?: +.*\n)+?>)$/gm)].map((tag) =>
    tag[0].replace(/\s+/g, ' '),
  );

const checksOf = (tag: string): Check[] =>
  [...(/\bby=(?:"([a-z]+)"|\{\[([^\]]*)\]\})/.exec(tag) ?? [])]
    .slice(1)
    .filter(Boolean)
    .flatMap((value) => value.match(/[a-z]+/g) ?? []) as Check[];

describe('pages of the architecture decision records', () => {
  it('reads the records and the signal inventory', () => {
    expect(records.length).toBeGreaterThanOrEqual(29);
    expect(inventory.size).toBeGreaterThanOrEqual(28);
  });

  it.each(languages)(
    'has one %s page per record, named after the record, and no other',
    (language) => {
      const pages = readdirSync(pagesDir[language])
        .filter((file) => file !== 'index.mdx')
        .sort();
      expect(pages).toEqual(records.map((record) => `${record.slug}.mdx`));

      for (const record of records) {
        const content = page(language, record.slug);
        // The id is not in the title: `record` puts it there as a tag that
        // links to the record, and the sidebar link starts with it.
        expect(content).not.toMatch(/^title: TD-/m);
        expect(content).toMatch(new RegExp(`^record: ${record.file}$`, 'm'));
        expect(content).toMatch(
          new RegExp(`^    data-record: ${record.id}$`, 'm'),
        );
        // The same title on the page and in the TD-0028 inventory table.
        const title = recordTitle[record.id]?.[language === 'ru' ? 1 : 0];
        expect(title, record.id).toBeDefined();
        // A title that holds ": " is quoted in the frontmatter.
        expect(
          /^title: (.*)$/m.exec(content)?.[1].replace(/^"(.*)"$/, '$1'),
          record.id,
        ).toBe(title);
      }
    },
  );

  it.each(languages)(
    'links every record page from the %s catalog and from the sidebar',
    (language) => {
      const catalog = readFileSync(
        path.join(pagesDir[language], 'index.mdx'),
        'utf-8',
      );
      const config = readFileSync(
        path.join(docsRoot, 'astro.config.mjs'),
        'utf-8',
      );
      // Each page sits in exactly one theme group, and the sidebar names no
      // page that does not exist.
      const listed = [...config.matchAll(/'adr\/(td-[^']+)'/g)].map(
        (item) => item[1],
      );
      expect([...listed].sort()).toEqual(records.map((record) => record.slug));
      for (const record of records) {
        expect(catalog).toContain(`[${record.id}](./${record.slug}/)`);
      }
    },
  );

  it('gives every signal of a record its card, in both languages alike', () => {
    for (const record of records) {
      const en = signalTags(page('en', record.slug));
      expect(en, record.id).toHaveLength(signalBullets(record.text));
      expect(signalTags(page('ru', record.slug)), record.id).toEqual(en);
      // The simplest check first: compiler, lint, workspace check, review.
      const rank = (tag: string): string =>
        checksOf(tag)
          .map((check) =>
            ['compiler', 'lint', 'check', 'review'].indexOf(check),
          )
          .join('');
      const ranks = en.map(rank);
      expect(ranks, record.id).toEqual([...ranks].sort());
    }
  });

  it('names every lint rule and workspace rule the TD-0028 inventory assigns to the record', () => {
    for (const record of records) {
      const content = page('en', record.slug);
      const expected = inventory.get(record.id);
      for (const id of expected?.ids ?? []) {
        expect(content, `${record.id} ${id}`).toContain(id);
      }

      // A page claims lint or the workspace check only where the inventory
      // does, and never leaves out a class the inventory lists.
      const claimed = new Set(signalTags(content).flatMap(checksOf));
      if (expected) {
        for (const check of ['lint', 'check'] as const) {
          expect(claimed.has(check), `${record.id} ${check}`).toBe(
            expected.classes.includes(check),
          );
        }
      }

      const enforced = /enforced=\{\[([^\]]*)\]\}/.exec(content)?.[1] ?? '';
      expect(new Set(enforced.match(/[a-z]+/g)), record.id).toEqual(claimed);
    }
  });

  it('links one record page to another by its full name', () => {
    const slugs = new Set(records.map((record) => record.slug));
    for (const language of languages) {
      for (const record of records) {
        const links = page(language, record.slug).matchAll(
          /(?:\]\(|href=")\.\.\/(td-[^/")]*)/g,
        );
        for (const link of links) {
          expect(slugs.has(link[1]), `${record.id} → ${link[1]}`).toBe(true);
        }
      }
    }
  });
});
