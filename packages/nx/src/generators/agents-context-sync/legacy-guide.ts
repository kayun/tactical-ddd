/**
 * Recognises an architecture guide written before the generated part carried
 * markers (releases 0.1.2 … 0.5.0), so a workspace that upgrades gets the
 * current guide without losing what its team added.
 *
 * The comparison is by section, against the guide templates those releases
 * shipped (`legacy-guides/<first version>/AGENTS.md`, rendered with the same
 * `prefix` substitution they used). The decision-record pointer is left out on
 * both sides: it was rewritten on every run and is written again afterwards.
 */

/** The heading every guide this plugin has ever generated starts with. */
export const GUIDE_HEADING = '# Architecture Guide for AI Agents';

export const POINTER_START = '<!-- tactical-ddd:adr-index:start -->';
export const POINTER_END = '<!-- tactical-ddd:adr-index:end -->';

/** A guide template an earlier release shipped, rendered for a prefix. */
export interface LegacyTemplate {
  /** The releases that shipped this text, e.g. `0.4.1–0.5.0`. */
  releases: string;
  render(prefix: string): string;
}

/** Reduces a section to what a formatter cannot change. */
export type Canonicalize = (section: string) => Promise<string>;

export type LegacyGuideMatch =
  /**
   * Every section of an earlier guide is there, unedited and in order.
   * `rest` is what follows it — the team's own sections, verbatim — and is
   * empty when the file is exactly a shipped guide.
   */
  | { kind: 'legacy'; releases: string; prefix: string; rest: string }
  /** It is an earlier guide, but edited where the boundary is not certain. */
  | { kind: 'edited'; detail: string };

/**
 * Matches `content` against the earlier guides, newest first. Returns `null`
 * when the file does not start with the guide heading — it is not one this
 * plugin wrote.
 */
export async function matchLegacyGuide(
  content: string,
  templates: readonly LegacyTemplate[],
  canonicalize: Canonicalize,
  preferredPrefix?: string,
): Promise<LegacyGuideMatch | null> {
  const file = splitSections(cutPointer(normalizeEol(content)));

  if (file[0]?.heading !== GUIDE_HEADING) {
    return null;
  }

  let closest: { matched: number; detail: string } | null = null;

  for (const template of templates) {
    for (const prefix of candidatePrefixes(
      content,
      template,
      preferredPrefix,
    )) {
      const expected = splitSections(
        cutPointer(normalizeEol(template.render(prefix))),
      );
      const result = await compare(file, expected, canonicalize);

      if (result.kind === 'match') {
        return {
          kind: 'legacy',
          releases: template.releases,
          prefix,
          rest: file
            .slice(expected.length)
            .map((section) => section.text)
            .join(''),
        };
      }

      if (!closest || result.matched > closest.matched) {
        closest = { matched: result.matched, detail: result.detail };
      }
    }
  }

  return {
    kind: 'edited',
    detail: closest?.detail ?? 'no earlier guide matches its first section',
  };
}

interface Section {
  /** The heading line, or `null` for text before the first heading. */
  heading: string | null;
  /** The raw text of the section, heading included, with its line breaks. */
  text: string;
}

async function compare(
  file: readonly Section[],
  expected: readonly Section[],
  canonicalize: Canonicalize,
): Promise<
  { kind: 'match' } | { kind: 'mismatch'; matched: number; detail: string }
> {
  for (let i = 0; i < expected.length; i++) {
    const actual = file[i];
    const wanted = expected[i];

    if (!actual) {
      return {
        kind: 'mismatch',
        matched: i,
        detail: `section "${wanted.heading}" is missing`,
      };
    }

    if (
      (await canonicalize(actual.text)) !== (await canonicalize(wanted.text))
    ) {
      return {
        kind: 'mismatch',
        matched: i,
        detail: `section "${wanted.heading}" differs from the generated text`,
      };
    }
  }

  const next = file[expected.length];

  if (next) {
    const ownHeadings = new Set(
      expected.map((section) => headingText(section.heading)),
    );

    if (ownHeadings.has(headingText(next.heading))) {
      return {
        kind: 'mismatch',
        matched: expected.length,
        detail: `section "${next.heading}" repeats a generated heading`,
      };
    }
  }

  return { kind: 'match' };
}

/**
 * The prefixes the file may have been rendered with: the one asked for, the
 * one read back from a line that carries it, and none.
 */
function candidatePrefixes(
  content: string,
  template: LegacyTemplate,
  preferred: string | undefined,
): string[] {
  const candidates = new Set<string>();

  if (preferred !== undefined) {
    candidates.add(preferred);
  }

  const inferred = inferPrefix(content, template);

  if (inferred !== null) {
    candidates.add(inferred);
  }

  candidates.add('');

  return [...candidates];
}

const SENTINEL = '\u0001';

/**
 * Reads the prefix back from the first template line that carries it: the
 * template is rendered with a sentinel, and the sentinel becomes a capture.
 */
function inferPrefix(content: string, template: LegacyTemplate): string | null {
  const marked = normalizeEol(template.render(SENTINEL))
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.includes(`${SENTINEL}/`));
  const lines = normalizeEol(content)
    .split('\n')
    .map((line) => line.trim());

  for (const line of marked) {
    const pattern = new RegExp(
      `^${line
        .split(`${SENTINEL}/`)
        .map(escapeRegExp)
        .join('((?:[^\\s`\'"/]+/)*)')}$`,
    );

    for (const candidate of lines) {
      const found = pattern.exec(candidate);

      if (found) {
        return found[1].replace(/\/$/, '');
      }
    }
  }

  return null;
}

/**
 * Removes the decision-record pointer and the rule (`---`) written right
 * before it. Every earlier release rewrote that block on each run, so it is not
 * evidence of an edit, and it is written again in its current form.
 */
function cutPointer(text: string): string {
  const start = text.indexOf(POINTER_START);
  const end = text.indexOf(POINTER_END, start);

  if (start === -1 || end === -1) {
    return text;
  }

  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const lineEnd = text.indexOf('\n', end + POINTER_END.length);
  const before = text
    .slice(0, lineStart)
    .replace(/(?:\n[ \t]*)*\n---[ \t]*\n(?:[ \t]*\n)*$/, '\n\n');
  const after = lineEnd === -1 ? '' : text.slice(lineEnd + 1);

  return `${before}${after.replace(/^(?:[ \t]*\n)+/, '')}`;
}

/** Splits markdown into sections at headings outside fenced code. */
function splitSections(text: string): Section[] {
  const sections: Section[] = [];
  let current: Section | null = null;
  let fence: string | null = null;

  for (const line of text.split(/(?<=\n)/)) {
    const bare = line.replace(/\n$/, '');
    const opener = /^\s*(`{3,}|~{3,})/.exec(bare)?.[1];

    if (fence) {
      if (opener && opener[0] === fence[0] && opener.length >= fence.length) {
        fence = null;
      }
    } else if (opener) {
      fence = opener;
    } else if (/^#{1,6}\s/.test(bare)) {
      current = { heading: bare.trim(), text: '' };
      sections.push(current);
    }

    if (!current) {
      if (bare.trim() === '') {
        continue;
      }

      current = { heading: null, text: '' };
      sections.push(current);
    }

    current.text += line;
  }

  return sections;
}

function headingText(heading: string | null): string {
  return (heading ?? '').replace(/^#+\s*/, '').trim();
}

function normalizeEol(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Trailing spaces and runs of blank lines are noise; with Prettier present
 * both sides go through it first, so a guide the workspace formatter rewrote
 * (`*x*` → `_x_`, re-padded tables, re-quoted code, prose re-wrapped) still
 * matches.
 */
export function createCanonicalize(
  format?: (text: string) => Promise<string>,
): Canonicalize {
  const cache = new Map<string, Promise<string>>();

  const tidy = (text: string) =>
    normalizeEol(text)
      .split('\n')
      .map((line) => line.trimEnd())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

  return (section) => {
    let result = cache.get(section);

    if (!result) {
      result = (async () => {
        if (format) {
          try {
            return tidy(await format(section));
          } catch {
            // A section Prettier cannot parse is compared as written.
          }
        }

        return tidy(section);
      })();
      cache.set(section, result);
    }

    return result;
  };
}
