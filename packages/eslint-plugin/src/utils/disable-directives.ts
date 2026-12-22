/**
 * The inline `eslint-disable` directives of a file, read from its comments.
 *
 * The rules that report a disable directive (`no-inline-disable`,
 * `no-boundary-rule-disable`) read the directives through this helper, so no
 * rule writes its own comment regex. A directive is a comment whose trimmed
 * text starts with `eslint-disable`, `eslint-disable-line` or
 * `eslint-disable-next-line`, followed by whitespace or the end of the
 * comment, in a line comment or a block comment alike (TD-0028, Signals #1
 * names the three forms; the record's own grep reads both comment kinds). The
 * rules it names are the comma-separated list after the keyword, each one
 * trimmed. The ESLint description (`-- reason`, a run of two or more dashes
 * between whitespace) is cut off the raw comment text before it is trimmed,
 * as ESLint does, so an empty `--` at the end of a block comment is cut off
 * too. A bare directive names no rule.
 *
 * `eslint-enable`, `eslint-disabled` and a JSDoc block (whose trimmed text
 * starts with `*`) are not directives.
 *
 * The file imports only `@typescript-eslint/utils` types (ADR-0013).
 */
import type { TSESTree } from '@typescript-eslint/utils';

export type DisableDirectiveKind =
  | 'eslint-disable'
  | 'eslint-disable-line'
  | 'eslint-disable-next-line';

export interface DisableDirective {
  readonly kind: DisableDirectiveKind;
  /** The comment that holds the directive; a report goes on it. */
  readonly comment: TSESTree.Comment;
  /** The rule names the directive lists, in order; empty for a bare directive. */
  readonly rules: readonly string[];
}

const KIND = /^eslint-disable(?:-next-line|-line)?(?=\s|$)/;
const DESCRIPTION = /\s-{2,}\s/;

function kindOf(keyword: string): DisableDirectiveKind | undefined {
  switch (keyword) {
    case 'eslint-disable':
    case 'eslint-disable-line':
    case 'eslint-disable-next-line':
      return keyword;
    default:
      return undefined;
  }
}

/** The directive `comment` holds, or `undefined` when it holds none. */
export function parseDisableDirective(
  comment: TSESTree.Comment,
): DisableDirective | undefined {
  const description = DESCRIPTION.exec(comment.value);
  const text = (
    description === null
      ? comment.value
      : comment.value.slice(0, description.index)
  ).trim();
  const match = KIND.exec(text);
  const kind = match === null ? undefined : kindOf(match[0]);
  if (match === null || kind === undefined) return undefined;
  const rules = text
    .slice(match[0].length)
    .split(',')
    .map((rule) => rule.trim())
    .filter((rule) => rule !== '');
  return { kind, comment, rules };
}

/**
 * Every disable directive of a file, in source order. The parameter is
 * structural, so the `SourceCode` of ESLint 8.57, 9 and 10 fits.
 */
export function disableDirectivesOf(
  sourceCode: Readonly<{ getAllComments(): TSESTree.Comment[] }>,
): DisableDirective[] {
  const directives: DisableDirective[] = [];
  for (const comment of sourceCode.getAllComments()) {
    const directive = parseDisableDirective(comment);
    if (directive !== undefined) directives.push(directive);
  }
  return directives;
}
