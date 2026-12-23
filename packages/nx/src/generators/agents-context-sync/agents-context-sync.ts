import {
  formatFiles,
  generateFiles,
  logger,
  readJsonFile,
  readNxJson,
  updateNxJson,
  type NxJsonConfiguration,
  type Tree,
} from '@nx/devkit';
import { createHash } from 'crypto';
import { join, normalize, resolve } from 'path';

import { CONTEXT_MAP_PATH, ensureContextMap } from '../../utils/context-map';
import {
  GUIDE_HEADING,
  POINTER_END,
  POINTER_START,
  createCanonicalize,
  matchLegacyGuide,
  type LegacyTemplate,
} from './legacy-guide';
import type { AgentsContextSyncGeneratorSchema } from './schema';

const DEFAULT_ADR_DIRECTORY = 'docs/adr/td';

/** Where non-default choices are remembered, so a migration can repeat them. */
const COLLECTION = '@tactical-ddd/nx';
const GENERATOR = 'agents-context-sync';

/**
 * Guide files recognized as an existing architecture guide, in priority order.
 * `AGENTS.md` is what this generator writes; `CLAUDE.md` is accepted because
 * workspaces that predate the tool-neutral name renamed it, and creating a
 * second guide beside it would give agents two sources of truth.
 */
const GUIDE_CANDIDATES = ['AGENTS.md', 'CLAUDE.md'] as const;

const DEFAULT_GUIDE = GUIDE_CANDIDATES[0];

/**
 * The guide's generated part sits between these markers. The start marker is a
 * whole line that carries the plugin version, a digest of the rendered body and
 * the prefix it was rendered with, so a re-run (or the migration, which has no
 * `--prefix`) renders the same examples again.
 */
const GUIDE_START = '<!-- tactical-ddd:guide:start';
const GUIDE_END = '<!-- tactical-ddd:guide:end -->';

const PACKAGE_NAME = '@tactical-ddd/nx';

/**
 * Candidate locations of the ADR sources shipped with this package, relative to
 * the compiled/source location of this generator:
 *
 *   built  `<pkg>/generators/agents-context-sync` → `<pkg>/adr`
 *   source `packages/nx/src/generators/agents-context-sync` → `packages/nx/adr`
 *
 * Deliberately not resolved through `require.resolve('@tactical-ddd/nx')`: in
 * this plugin's own repository that finds the *installed* copy, which lags the
 * working tree, so unit tests would assert against stale records.
 */
const ADR_SOURCE_CANDIDATES = ['../../adr', '../../../adr'] as const;

/**
 * Owns everything this plugin writes for AI agents: the architecture guide, the
 * architecture decision records behind it, the pointer that ties the two
 * together, and the context map TD-0019 asks every workspace to keep.
 *
 * The records are copied into the repository rather than linked into
 * `node_modules`, because that is what makes them findable: agent search tools
 * honour `.gitignore`, and `node_modules` is absent from a fresh clone, missing
 * entirely under Yarn PnP, and laid out differently by pnpm.
 *
 * Ownership is split by markers. The **guide** file belongs to the workspace,
 * which extends it with its own rules; only its generated part, between the
 * `tactical-ddd:guide` markers, belongs to the plugin and is re-rendered on every
 * run, stamped like the records. A guide written before the markers existed is
 * brought under them once: replaced when it is exactly a guide an earlier
 * release shipped, or, when the team appended its own sections, only its
 * generated part is replaced and the team's sections are kept verbatim after
 * it. Any other guide without the markers is never rewritten. The
 * **records** belong to the plugin: each copy carries the plugin version and a
 * digest of its source, `{@link AgentsContextSyncGeneratorSchema.adrDirectory}`
 * is owned wholesale, and `check` mode turns both into a CI guard.
 *
 * The **context map** (`docs/context-map.md`) belongs to the workspace like the
 * guide: when it is missing it is created once with its header (a title, a
 * sentence linking TD-0019 in the ADR directory of this run, and the table
 * header), and a map that exists is never rewritten. `check` mode neither
 * creates nor reports it.
 *
 * The package's own files (records, guide template) are read through
 * `generateFiles` into a scratch tree, never with `fs`. `formatFiles` runs last,
 * as in every generator: a workspace formatter may reflow a record body, which is
 * why the stamps carry a digest of the source and `check` compares stamps
 * exactly and bodies only by their words.
 */
export async function agentsContextSyncGenerator(
  tree: Tree,
  options: AgentsContextSyncGeneratorSchema = {},
): Promise<void> {
  const directory = options.adrDirectory ?? DEFAULT_ADR_DIRECTORY;

  if (options.check) {
    reportDrift(tree, directory, options);
    return;
  }

  const { expected, stale, version } = shippedRecords(tree, directory);

  for (const [path, content] of expected) {
    tree.write(path, content);
  }

  for (const path of stale) {
    tree.delete(path);
  }

  const guide = await ensureGuide(tree, version, options);

  writePointer(tree, guide, directory);
  rememberChoices(tree, directory, guide);

  if (ensureContextMap(tree, directory)) {
    logger.info(
      `[tactical-ddd] created ${CONTEXT_MAP_PATH}; fill a row per bounded context (TD-0019).`,
    );
  }

  logger.info(
    `[tactical-ddd] synced ${expected.size} decision record(s) into ${directory} and pointed ${guide} at them (v${version}).`,
  );

  await formatFiles(tree);
}

/**
 * The stamped copies this release ships for `directory`, keyed by their path in
 * the workspace, the copies already there that it no longer ships, and the
 * plugin version that stamps them. Reads the tree and, through
 * {@link ScratchTree}, the package's own records; writes nothing.
 */
function shippedRecords(
  tree: Tree,
  directory: string,
): { expected: Map<string, string>; stale: string[]; version: string } {
  const { source, version } = resolveAdrSource();

  const records = [...readShippedFiles(source, {})]
    .filter(([file]) => file.endsWith('.md') && !file.includes('/'))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  if (records.length === 0) {
    throw new Error(
      `[tactical-ddd] no decision records found in ${source}. The plugin build is incomplete.`,
    );
  }

  const expected = new Map(
    records.map(([file, body]) => [
      join(directory, file),
      stampedRecord(body, file, version),
    ]),
  );

  const stale = existingRecords(tree, directory).filter(
    (path) => !expected.has(path),
  );

  return { expected, stale, version };
}

/**
 * Returns the guide to point at, creating `AGENTS.md` when the workspace has
 * none and re-rendering the generated part of one that carries the markers.
 * Text outside the markers is the workspace's and is kept as it is.
 */
async function ensureGuide(
  tree: Tree,
  version: string,
  options: AgentsContextSyncGeneratorSchema,
): Promise<string> {
  const existing = resolveGuide(tree, options);

  if (!existing) {
    if (options.guide) {
      throw new Error(
        `[tactical-ddd] guide '${options.guide}' does not exist. Omit --guide to have AGENTS.md generated, or point it at a file that is already there.`,
      );
    }

    tree.write(
      DEFAULT_GUIDE,
      `${guideSection(version, options.prefix ?? '')}\n`,
    );
    return DEFAULT_GUIDE;
  }

  const current = tree.read(existing, 'utf-8') ?? '';
  const section = findGuideSection(current);

  if (section) {
    const prefix = options.prefix ?? section.prefix;
    const next = guideSection(version, prefix);

    if (current.slice(section.start, section.end) !== next) {
      tree.write(
        existing,
        current.slice(0, section.start) + next + current.slice(section.end),
      );
    }
  } else if (current.includes(GUIDE_HEADING)) {
    await adoptLegacyGuide(tree, existing, current, version, options);
  }

  return existing;
}

/**
 * Brings a guide an earlier release wrote, without markers, under them. Only a
 * guide whose generated sections are all there, unedited and in order, is
 * rewritten; anything else gets the hint and stays as it is.
 */
async function adoptLegacyGuide(
  tree: Tree,
  guide: string,
  current: string,
  version: string,
  options: AgentsContextSyncGeneratorSchema,
): Promise<void> {
  const match = await matchLegacyGuide(
    current,
    legacyTemplates(),
    createCanonicalize(await loadMarkdownFormatter()),
    options.prefix,
  );

  if (match?.kind === 'legacy') {
    const section = guideSection(version, options.prefix ?? match.prefix);
    const rest = match.rest.trim();

    // The pointer goes right after the generated part, as in a new guide;
    // writePointer fills the empty block.
    tree.write(
      guide,
      rest === ''
        ? `${section}\n`
        : `${section}\n\n---\n\n${POINTER_START}\n${POINTER_END}\n\n${rest}\n`,
    );
    logger.info(
      rest === ''
        ? `[tactical-ddd] ${guide} was the guide @tactical-ddd/nx ${match.releases} wrote; replaced it with the current one between ${GUIDE_START} … ${GUIDE_END}.`
        : `[tactical-ddd] ${guide} held the guide @tactical-ddd/nx ${match.releases} wrote, followed by your own sections; replaced the generated part with the current one between ${GUIDE_START} … ${GUIDE_END} and kept your sections after it.`,
    );
    return;
  }

  logger.info(
    `[tactical-ddd] ${guide} has no generated section (${GUIDE_START} … ${GUIDE_END}) and was edited inside the generated text${match?.kind === 'edited' ? ` (${match.detail})` : ''}, so it is not refreshed. To receive the current guide, move your own rules out of it, delete it and run "nx g @tactical-ddd/nx:agents-context-sync" again (add them back outside the markers), or wrap the generated part in the two markers.`,
  );
}

/**
 * The guide templates earlier releases shipped, newest first, each kept under
 * the first version that shipped it and rendered with the one substitution
 * those releases used, `prefix`. `init` wrote the 0.1.2–0.1.5 guide; it is the
 * 0.2.0 text without the decision-record pointer, which the comparison leaves
 * out, so the 0.2.0 template stands for both.
 */
function legacyTemplates(): LegacyTemplate[] {
  const root = resolve(__dirname, 'legacy-guides');

  return LEGACY_GUIDES.map(({ directory, releases }) => ({
    releases,
    render: (prefix: string) =>
      readShippedFiles(resolve(root, directory), { prefix }).get('AGENTS.md') ??
      '',
  }));
}

const LEGACY_GUIDES = [
  { directory: '0.4.1', releases: '0.4.1–0.5.0' },
  { directory: '0.2.1', releases: '0.2.1–0.4.0' },
  { directory: '0.2.0', releases: '0.1.2–0.2.0' },
] as const;

/**
 * Prettier's markdown formatter when the workspace has Prettier, so a guide
 * its formatter rewrote is still recognised. Nothing reads the workspace's
 * Prettier config: both sides are formatted with the same options.
 */
async function loadMarkdownFormatter(): Promise<
  ((text: string) => Promise<string>) | undefined
> {
  try {
    const prettier = await import('prettier');

    // `proseWrap: 'never'` joins every paragraph into one line, so a guide a
    // workspace formatter re-wrapped compares equal to the template.
    return async (text) =>
      prettier.format(text, { parser: 'markdown', proseWrap: 'never' });
  } catch {
    return undefined;
  }
}

/** The guide template rendered for `prefix` and wrapped in stamped markers. */
function guideSection(version: string, prefix: string): string {
  const rendered = readShippedFiles(resolve(__dirname, 'files'), { prefix });
  const body = (rendered.get('AGENTS.md') ?? '').trim();

  return [
    `${GUIDE_START} v${version} ${digest(body)} prefix=${prefix} — generated by ${PACKAGE_NAME}; edit outside this block, refresh: nx g ${PACKAGE_NAME}:agents-context-sync -->`,
    body,
    GUIDE_END,
  ].join('\n');
}

/** Where the generated section of a guide starts and ends, with its prefix. */
function findGuideSection(
  content: string,
): { start: number; end: number; header: string; prefix: string } | null {
  const start = content.indexOf(GUIDE_START);
  const close = content.indexOf(GUIDE_END, start);

  if (start === -1 || close === -1) {
    return null;
  }

  const lineEnd = content.indexOf('\n', start);
  const header = content.slice(start, lineEnd === -1 ? close : lineEnd);
  const prefix = /\sprefix=(\S*)/.exec(header)?.[1] ?? '';

  return { start, end: close + GUIDE_END.length, header, prefix };
}

/**
 * Records choices that differ from the defaults in `nx.json`, so both a later
 * `nx g` and the version-upgrade migration repeat them. Without this a workspace
 * that synced to a custom directory would get a second copy under the default
 * one the next time the generator runs on its behalf.
 *
 * Only deviations are stored: a workspace on the defaults keeps a clean
 * `nx.json`, and switching back removes the entry.
 */
function rememberChoices(tree: Tree, directory: string, guide: string): void {
  const nxJson = readNxJson(tree);

  if (!nxJson) {
    return;
  }

  const generators = (nxJson.generators ??= {}) as Record<
    string,
    Record<string, Record<string, unknown>>
  >;
  const collection = (generators[COLLECTION] ??= {});
  const choices: Record<string, unknown> = { ...collection[GENERATOR] };

  setOrDelete(
    choices,
    'adrDirectory',
    directory,
    directory !== DEFAULT_ADR_DIRECTORY,
  );
  // A guide found by name needs no recording — auto-detection finds it again.
  setOrDelete(
    choices,
    'guide',
    guide,
    !GUIDE_CANDIDATES.includes(guide as (typeof GUIDE_CANDIDATES)[number]),
  );

  if (Object.keys(choices).length > 0) {
    collection[GENERATOR] = choices;
  } else {
    delete collection[GENERATOR];
  }

  updateNxJson(tree, nxJson as NxJsonConfiguration);
}

function setOrDelete(
  target: Record<string, unknown>,
  key: string,
  value: unknown,
  keep: boolean,
): void {
  if (keep) {
    target[key] = value;
  } else {
    delete target[key];
  }
}

/**
 * The choices a previous run recorded, for callers Nx does not inject defaults
 * into — notably the version-upgrade migration.
 */
export function readRecordedChoices(
  tree: Tree,
): Pick<AgentsContextSyncGeneratorSchema, 'adrDirectory' | 'guide'> {
  const recorded = readNxJson(tree)?.generators?.[COLLECTION] as
    | Record<string, Record<string, unknown>>
    | undefined;

  const choices = recorded?.[GENERATOR] ?? {};

  return {
    adrDirectory: choices.adrDirectory as string | undefined,
    guide: choices.guide as string | undefined,
  };
}

/**
 * Prepends the provenance header. The digest is what makes `check` mode survive
 * a workspace whose own formatter rewrites markdown: the body may be reflowed,
 * the header stays byte-identical, and it still identifies which source revision
 * the copy came from.
 */
function stampedRecord(body: string, file: string, version: string): string {
  return [
    `<!-- tactical-ddd:adr v${version} ${digest(body)} — generated, do not edit -->`,
    `<!-- source: @tactical-ddd/nx adr/${file} -->`,
    `<!-- refresh: nx g @tactical-ddd/nx:agents-context-sync -->`,
    '',
    body,
  ].join('\n');
}

function digest(body: string): string {
  return `sha256:${createHash('sha256').update(body).digest('hex').slice(0, 12)}`;
}

/**
 * The words of a markdown text, in order. A workspace formatter re-wraps lines,
 * pads tables, swaps emphasis and list markers and escapes characters, but never
 * changes a word, so two texts with the same words are the same rendering; a
 * rule a team wrote into generated text adds words.
 */
function wordsOf(text: string): string {
  return (text.match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');
}

/** First line of a stamped copy, or `null` when the file is absent/unstamped. */
function readStamp(tree: Tree, path: string): string | null {
  const content = tree.read(path, 'utf-8');
  const first = content?.split('\n', 1)[0] ?? '';

  return first.startsWith('<!-- tactical-ddd:adr ') ? first : null;
}

function existingRecords(tree: Tree, directory: string): string[] {
  if (!tree.exists(directory)) {
    return [];
  }

  return tree
    .children(directory)
    .filter((child) => child.endsWith('.md'))
    .map((child) => join(directory, child));
}

/**
 * Every way the workspace's generated agent context differs from what this
 * release renders, one line per problem, in a fixed order: the guide, its
 * decision pointer and the stamp of its generated section, then each shipped
 * record that is missing, unstamped, out of date or edited, then each copy no
 * longer shipped. A stamp that differs from the one this release writes is
 * "out of date"; a matching stamp over different words is "edited" (TD-0007:
 * the next sync replaces the edit). Bodies are compared by their words only
 * ({@link wordsOf}), so a workspace formatter that reflows, re-wraps or
 * re-punctuates a body is not drift. An empty list means in sync.
 *
 * Pure: it only reads the tree (and the package's own records through
 * {@link ScratchTree}) and never throws on drift, so `--check` and the
 * workspace check share one definition of "stale". The context map is neither
 * created nor reported.
 */
export function agentsContextDrift(
  tree: Tree,
  options: AgentsContextSyncGeneratorSchema = {},
): string[] {
  const directory = options.adrDirectory ?? DEFAULT_ADR_DIRECTORY;
  const { expected, stale, version } = shippedRecords(tree, directory);
  const problems: string[] = [];
  const guide = resolveGuide(tree, options);

  if (!guide) {
    problems.push(
      `missing guide: ${options.guide ?? GUIDE_CANDIDATES.join(' or ')}`,
    );
  } else {
    const content = tree.read(guide, 'utf-8') ?? '';
    const section = findGuideSection(content);

    if (!content.includes(POINTER_START)) {
      problems.push(`missing decision pointer: ${guide}`);
    }

    if (section) {
      const expectedSection = guideSection(version, section.prefix);
      const wanted = expectedSection.split('\n', 1)[0];

      if (section.header !== wanted) {
        problems.push(`out of date: generated section of ${guide}`);
      } else if (
        wordsOf(content.slice(section.start, section.end)) !==
        wordsOf(expectedSection)
      ) {
        problems.push(`edited: generated section of ${guide}`);
      }
    }
  }

  for (const [path, content] of expected) {
    const actual = readStamp(tree, path);

    if (actual === null) {
      problems.push(`missing or unstamped: ${path}`);
      continue;
    }

    const wanted = content.split('\n', 1)[0];

    if (actual !== wanted) {
      problems.push(`out of date: ${path}`);
    } else if (wordsOf(tree.read(path, 'utf-8') ?? '') !== wordsOf(content)) {
      problems.push(`edited: ${path}`);
    }
  }

  for (const path of stale) {
    problems.push(`no longer shipped: ${path}`);
  }

  return problems;
}

/**
 * Fails with every difference at once, so a CI run reports the whole gap rather
 * than the first file that happens to be sorted first.
 */
function reportDrift(
  tree: Tree,
  directory: string,
  options: AgentsContextSyncGeneratorSchema,
): void {
  const problems = agentsContextDrift(tree, options);

  if (problems.length > 0) {
    throw new Error(
      [
        `[tactical-ddd] ${directory} is out of sync with @tactical-ddd/nx:`,
        ...problems.map((problem) => `  - ${problem}`),
        'Run: nx g @tactical-ddd/nx:agents-context-sync',
      ].join('\n'),
    );
  }
}

/**
 * Writes the pointer block into the guide, between markers so a re-run replaces
 * it in place and never disturbs the rest of a file the workspace owns and
 * extends. Appended when the markers are absent — guides generated before this
 * generator existed have no place reserved for it.
 */
function writePointer(tree: Tree, guide: string, directory: string): void {
  const current = tree.read(guide, 'utf-8') ?? '';
  const block = pointerBlock(directory);

  const start = current.indexOf(POINTER_START);
  const end = current.indexOf(POINTER_END);

  if (start !== -1 && end > start) {
    tree.write(
      guide,
      current.slice(0, start) + block + current.slice(end + POINTER_END.length),
    );
    return;
  }

  tree.write(guide, `${current.trimEnd()}\n\n---\n\n${block}\n`);
}

/** The guide the workspace already has, or `null` when there is none yet. */
function resolveGuide(
  tree: Tree,
  options: AgentsContextSyncGeneratorSchema,
): string | null {
  if (options.guide) {
    return tree.exists(options.guide) ? options.guide : null;
  }

  return GUIDE_CANDIDATES.find((candidate) => tree.exists(candidate)) ?? null;
}

function pointerBlock(directory: string): string {
  return `${POINTER_START}
## Architecture decisions

The reasoning behind the rules above — the alternatives that were rejected, and
the signals that a rule has been broken — is recorded in
[\`${directory}\`](./${directory}/README.md).

Read the record that covers what you are about to change: what a layer may
import, what a facade exposes, where a shared module lives, or how boundaries are
enforced. Those files are generated from \`@tactical-ddd/nx\` and must not be
edited here; refresh them with \`nx g @tactical-ddd/nx:agents-context-sync\`.

Decisions specific to this product — which database is authoritative, how
sessions are secured, what the sync engine guarantees — belong in \`docs/adr/\`
without the \`TD-\` prefix, and may be revisited without touching the library.
${POINTER_END}`;
}

/**
 * The records shipped with this plugin and the version of the package that
 * ships them. A candidate counts when the manifest beside it is this package's,
 * so a stray `adr` folder elsewhere is never picked up.
 */
function resolveAdrSource(): { source: string; version: string } {
  for (const candidate of ADR_SOURCE_CANDIDATES) {
    const source = resolve(__dirname, candidate);
    const manifest = readManifest(resolve(source, '../package.json'));

    if (manifest?.name === PACKAGE_NAME && manifest.version) {
      return { source, version: manifest.version };
    }
  }

  throw new Error(
    `[tactical-ddd] cannot locate the decision records shipped with this plugin (looked in ${ADR_SOURCE_CANDIDATES.join(', ')} relative to ${__dirname}).`,
  );
}

function readManifest(
  path: string,
): { name?: string; version?: string } | null {
  try {
    return readJsonFile<{ name?: string; version?: string }>(path);
  } catch {
    return null;
  }
}

/**
 * Reads files shipped with this package through `generateFiles`, which renders
 * them with `substitutions`, into a scratch tree, and returns them by path
 * relative to `source`. A shipped file therefore must not contain an EJS tag it
 * does not mean; the records contain none, and the spec renders every one of
 * them.
 */
function readShippedFiles(
  source: string,
  substitutions: Record<string, unknown>,
): Map<string, string> {
  const scratch = new ScratchTree();

  generateFiles(scratch, source, '.', substitutions);

  return scratch.files;
}

/**
 * The smallest `Tree` `generateFiles` can write into: an empty, in-memory
 * folder. It never touches the workspace or the disk.
 */
class ScratchTree implements Tree {
  readonly root = '/';
  readonly files = new Map<string, string>();

  read(filePath: string): Buffer | null;
  read(filePath: string, encoding: BufferEncoding): string | null;
  read(filePath: string, encoding?: BufferEncoding): Buffer | string | null {
    const content = this.files.get(this.key(filePath));

    if (content === undefined) {
      return null;
    }

    return encoding ? content : Buffer.from(content);
  }

  write(filePath: string, content: Buffer | string): void {
    this.files.set(this.key(filePath), content.toString());
  }

  exists(filePath: string): boolean {
    return this.files.has(this.key(filePath));
  }

  delete(filePath: string): void {
    this.files.delete(this.key(filePath));
  }

  rename(from: string, to: string): void {
    const content = this.files.get(this.key(from));

    if (content !== undefined) {
      this.files.delete(this.key(from));
      this.files.set(this.key(to), content);
    }
  }

  isFile(filePath: string): boolean {
    return this.exists(filePath);
  }

  children(dirPath: string): string[] {
    const prefix = this.key(dirPath) === '' ? '' : `${this.key(dirPath)}/`;
    const names = new Set<string>();

    for (const path of this.files.keys()) {
      if (path.startsWith(prefix)) {
        names.add(path.slice(prefix.length).split('/')[0]);
      }
    }

    return [...names];
  }

  listChanges(): [] {
    return [];
  }

  changePermissions(): void {
    // Permissions mean nothing in a scratch tree.
  }

  private key(filePath: string): string {
    return normalize(filePath)
      .replace(/\\/g, '/')
      .replace(/^(\.\/|\/)+/, '')
      .replace(/^\.$/, '');
  }
}

export default agentsContextSyncGenerator;
