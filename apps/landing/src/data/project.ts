/**
 * Facts about the published libraries, read from the workspace at build time.
 * The site is deployed by a library release (ADR-0010), so the version in
 * packages/nx/package.json is the one on npm.
 */
const versions = import.meta.glob<string>(
  '../../../../packages/nx/package.json',
  { eager: true, import: 'version' },
);

const records = import.meta.glob('../../../../packages/nx/adr/TD-*.md');

export const NX_VERSION: string = Object.values(versions)[0] ?? '';

/** How many TD-NNNN decision records ship in packages/nx/adr. */
export const RECORD_COUNT: number = Object.keys(records).length;

export const NPM_URL = 'https://www.npmjs.com/package/@tactical-ddd/nx';
export const REPO_URL = 'https://github.com/kayun/tactical-ddd';
