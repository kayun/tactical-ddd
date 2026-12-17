import type { Tree } from '@nx/devkit';
import { posix } from 'path';

/** The context map TD-0019 asks every workspace to keep. */
export const CONTEXT_MAP_PATH = 'docs/context-map.md';

/** The four columns of the map, in order (TD-0019). */
export const CONTEXT_MAP_COLUMNS = [
  'Context',
  'Responsible for',
  'Libraries',
  'Consumers',
] as const;

/** The file name `agents-context-sync` copies TD-0019 under. */
const TD_0019_FILE = 'TD-0019-libraries-are-organised-by-bounded-context.md';

/**
 * Writes the empty `docs/context-map.md` template — a title, the sentence
 * linking TD-0019 in `adrDirectory` and the table header — when the file is
 * missing or holds only whitespace. The map belongs to the team: a file with
 * content is never touched, and no generator adds or edits its rows (TD-0019).
 *
 * @returns `true` when the file was written.
 */
export function ensureContextMap(tree: Tree, adrDirectory: string): boolean {
  if (
    tree.exists(CONTEXT_MAP_PATH) &&
    (tree.read(CONTEXT_MAP_PATH, 'utf-8') ?? '').trim() !== ''
  ) {
    return false;
  }

  tree.write(CONTEXT_MAP_PATH, contextMapTemplate(adrDirectory));

  return true;
}

function contextMapTemplate(adrDirectory: string): string {
  const directory = adrDirectory.replace(/^(\.\/)+/, '').replace(/\/+$/, '');
  const link = posix.join(
    posix.relative(posix.dirname(CONTEXT_MAP_PATH), directory),
    TD_0019_FILE,
  );

  return [
    '# Context map',
    '',
    `One row per bounded context (\`domain:<name>\` tag), as [TD-0019](${link}) requires. The team keeps it.`,
    '',
    `| ${CONTEXT_MAP_COLUMNS.join(' | ')} |`,
    `| ${CONTEXT_MAP_COLUMNS.map(() => '---').join(' | ')} |`,
    '',
  ].join('\n');
}
