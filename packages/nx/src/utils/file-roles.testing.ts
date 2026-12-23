import type { Tree } from '@nx/devkit';

/**
 * The default table of file-role suffixes of TD-0023 ("A file's role is in its
 * name"), binding for the files generators write: the last dotted segment
 * before `.ts`. Spec-only helper — imported by
 * specs and other `.testing.ts` files, never shipped.
 */
export const TD0023_ROLE_SUFFIXES = [
  'interface',
  'dto',
  'event',
  'enum',
  'type',
  'token',
  'entity',
  'aggregate',
  'value-object',
  'error',
  'service',
  'facade',
  'use-case',
  'port',
  'event-handler',
  'machine',
  'factory',
  'resolver',
  'repository',
  'interceptor',
  'adapter',
  'module',
  'controller',
  'testing',
] as const;

export type FileRoleSuffix = (typeof TD0023_ROLE_SUFFIXES)[number];

const ROLE_FILE = new RegExp(
  `^[a-z0-9]+(?:-[a-z0-9]+)*\\.(?:${TD0023_ROLE_SUFFIXES.join('|')})\\.ts$`,
);
const HOOK_FILE = /^use-[a-z0-9]+(?:-[a-z0-9]+)*\.ts$/;

/** Project configuration and tooling a generator writes beside `src/`. */
const TOOLING_FILE =
  /^(?:project\.json|package\.json|tsconfig.*\.json|(?:eslint|jest|vite|vitest)\.config\.[a-z]+|README\.md)$/;

const basename = (path: string): string =>
  path.slice(path.lastIndexOf('/') + 1);

/**
 * Whether a file's name carries a TD-0023 role: a listed suffix then `.ts`
 * (kebab-case base name, one role segment), or one of the names the record
 * keeps outside the table — `index.ts`, a `use-*.ts` hook or composable,
 * `.gitkeep`, a `*.spec.ts`.
 */
export function hasFileRole(path: string): boolean {
  const name = basename(path);
  return (
    name === 'index.ts' ||
    name === '.gitkeep' ||
    name.endsWith('.spec.ts') ||
    HOOK_FILE.test(name) ||
    ROLE_FILE.test(name)
  );
}

/**
 * The files written (created or updated, not deleted) under `libs/**\/src`
 * since the tree was created whose name carries no TD-0023 role, sorted.
 * Project configuration and tooling files and `docs/**` are not source files
 * and are left out. The library guide (`AGENTS.md` or `CLAUDE.md`) sits at the
 * library's root, outside `src/`, so it is never reported; a guide written
 * inside `src/` is (TD-0023).
 */
export function filesWithoutRole(tree: Tree): string[] {
  return tree
    .listChanges()
    .filter((change) => change.type !== 'DELETE')
    .map((change) => change.path)
    .filter(
      (path) =>
        path.startsWith('libs/') &&
        path.includes('/src/') &&
        !TOOLING_FILE.test(basename(path)) &&
        !hasFileRole(path),
    )
    .sort();
}
