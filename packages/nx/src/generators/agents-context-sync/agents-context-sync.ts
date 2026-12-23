import {
  formatFiles,
  getProjects,
  joinPathFragments,
  logger,
  readJsonFile,
  readNxJson,
  updateNxJson,
  type NxJsonConfiguration,
  type Tree,
} from '@nx/devkit';
import { join, posix, resolve } from 'path';

import { LibraryScope } from '../../types';
import { CONTEXT_MAP_PATH, ensureContextMap } from '../../utils/context-map';
import {
  GUIDE_HEADING,
  POINTER_END,
  POINTER_START,
  createCanonicalize,
  matchLegacyGuide,
  type LegacyTemplate,
} from './legacy-guide';
import {
  GUIDE_END,
  GUIDE_START,
  PACKAGE_NAME,
  SKILL_STAMP,
  digest,
  readShippedFiles,
  stampedSection,
  stampedSkill,
} from './guide-stamp';
import { libraryLayer, librarySection } from './library-guide';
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

/** Where the agent skills shipped with this package are, resolved like the records. */
const SKILLS_SOURCE_CANDIDATES = ['../../skills', '../../../skills'] as const;

/** A folder in the skills directory with this prefix belongs to the generator. */
const SKILL_PREFIX = 'tactical-ddd-';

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
 * **Library guides** follow the guide's ownership rule one level down: every
 * library whose tags give a layer gets a guide file at its root, named like the
 * root guide, whose generated part sits between the same `tactical-ddd:guide`
 * markers and is re-rendered on every run; text outside them is the team's and
 * is never rewritten (TD-0007). They are written only when the workspace has
 * agent context, i.e. its root guide carries the markers.
 *
 * **Agent skills** are written only when
 * {@link AgentsContextSyncGeneratorSchema.skillsDirectory} is set: each shipped
 * skill becomes a stamped `tactical-ddd-*` folder there, re-synced on every
 * run and removed when this release no longer ships it; every other folder and
 * file in that directory is the workspace's and is never read or written. The
 * directory must lie inside the workspace; when it changes, the `tactical-ddd-*`
 * folders under the previously recorded one are removed.
 *
 * The package's own files (records, guide template, skills) are read through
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
    // An explicit bad option is a usage error, not drift.
    normalizeSkillsDirectory(options.skillsDirectory);
    reportDrift(tree, directory, options);
    return;
  }

  const skillsDirectory = normalizeSkillsDirectory(options.skillsDirectory);
  const { expected, stale, version } = shippedRecords(tree, directory);

  for (const [path, content] of expected) {
    tree.write(path, content);
  }

  for (const path of stale) {
    tree.delete(path);
  }

  const guide = await ensureGuide(tree, version, options);

  writePointer(tree, guide, directory);

  const previousSkillsDirectory = readRecordedChoices(tree).skillsDirectory;

  if (skillsDirectory && previousSkillsDirectory) {
    // A recorded value that is not a workspace folder is never cleaned up.
    const previous = workspaceSubfolder(previousSkillsDirectory);

    if (previous && previous !== skillsDirectory) {
      removeOwnedSkills(tree, previous);
    }
  }

  rememberChoices(tree, directory, guide, skillsDirectory);

  const libraryGuides = syncLibraryGuides(tree, guide, version);

  if (ensureContextMap(tree, directory)) {
    logger.info(
      `[tactical-ddd] created ${CONTEXT_MAP_PATH}; fill a row per bounded context (TD-0019).`,
    );
  }

  logger.info(
    `[tactical-ddd] synced ${expected.size} decision record(s) into ${directory} and pointed ${guide} at them (v${version}).`,
  );

  if (libraryGuides.length > 0) {
    logger.info(
      `[tactical-ddd] wrote ${libraryGuides.length} library guide(s): ${libraryGuides.join(', ')}.`,
    );
  }

  if (skillsDirectory) {
    const skills = syncSkills(tree, skillsDirectory, version);

    logger.info(
      `[tactical-ddd] synced ${skills.length} skill(s) into ${skillsDirectory} (v${version}).`,
    );
  }

  await formatFiles(tree);
}

/**
 * The `skillsDirectory` option as a workspace-relative path, or `undefined`
 * when it is absent or blank. Throws before anything is written when the path
 * is absolute, is the workspace root, or leaves the workspace: the generator
 * writes and deletes `tactical-ddd-*` folders there, and the value is recorded
 * in `nx.json` for every later run.
 */
function normalizeSkillsDirectory(
  value: string | undefined,
): string | undefined {
  const trimmed = value?.trim();

  if (!trimmed) {
    return undefined;
  }

  const relative = workspaceSubfolder(trimmed);

  if (!relative) {
    throw new Error(
      `[tactical-ddd] skillsDirectory must be a folder inside the workspace, relative to its root (e.g. .claude/skills); got ${JSON.stringify(trimmed)}.`,
    );
  }

  return relative;
}

/**
 * `path` normalized to a folder strictly inside the workspace root, or
 * `undefined` when it is absolute, the root itself, or climbs out with `..`.
 */
function workspaceSubfolder(path: string): string | undefined {
  const normalized = posix.normalize(path.replace(/\\/g, '/'));

  if (
    posix.isAbsolute(normalized) ||
    /^[A-Za-z]:/.test(normalized) ||
    normalized === '.' ||
    normalized === './' ||
    normalized === '..' ||
    normalized.startsWith('../')
  ) {
    return undefined;
  }

  return joinPathFragments(normalized);
}

/**
 * Deletes every file the generator owns under `directory` (its `tactical-ddd-*`
 * children); used when the recorded `skillsDirectory` moves, so the copies left
 * at the old place do not stay frozen at an old version. Any other child of
 * `directory` is never read.
 */
function removeOwnedSkills(tree: Tree, directory: string): void {
  if (!tree.exists(directory) || tree.isFile(directory)) {
    return;
  }

  for (const child of tree.children(directory)) {
    if (child.startsWith(SKILL_PREFIX)) {
      for (const path of filesUnder(
        tree,
        joinPathFragments(directory, child),
      )) {
        tree.delete(path);
      }
    }
  }
}

/**
 * Writes every skill this release ships into `directory` and deletes what the
 * generator owns there but no longer ships. Returns the synced skill names.
 */
function syncSkills(tree: Tree, directory: string, version: string): string[] {
  const { expected, stale, skills } = shippedSkills(tree, directory, version);

  for (const [path, content] of expected) {
    tree.write(path, content);
  }

  for (const path of stale) {
    tree.delete(path);
  }

  return skills;
}

/**
 * The skills this release ships for `directory`, keyed by their path in the
 * workspace (each `SKILL.md` stamped by {@link stampedSkill}, any other shipped
 * file verbatim), the files the generator owns there but no longer ships, and
 * the skill names. Ownership (TD-0007): a `tactical-ddd-*` folder this release
 * does not ship is stale as a whole; inside a shipped folder every file the
 * release does not ship is stale; any other child of `directory` is never read.
 * Reads the tree and, through {@link readShippedFiles}, the package's own
 * skills; writes nothing.
 */
function shippedSkills(
  tree: Tree,
  directory: string,
  version: string,
): { expected: Map<string, string>; stale: string[]; skills: string[] } {
  const { source } = resolvePackageAsset(
    SKILLS_SOURCE_CANDIDATES,
    'agent skills',
  );

  const files = [...readShippedFiles(source, {})]
    .filter(([file]) => file.startsWith(SKILL_PREFIX) && file.includes('/'))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  const skills = [
    ...new Set(
      files
        .filter(([file]) => file.endsWith('/SKILL.md'))
        .map(([file]) => file.split('/')[0]),
    ),
  ];

  if (skills.length === 0) {
    throw new Error(
      `[tactical-ddd] no agent skills found in ${source}. The plugin build is incomplete.`,
    );
  }

  const expected = new Map(
    files.map(([file, body]) => {
      const skill = file.split('/')[0];

      return [
        joinPathFragments(directory, file),
        file === `${skill}/SKILL.md`
          ? stampedSkill(body, version, skill)
          : body,
      ];
    }),
  );

  const owned = tree.exists(directory)
    ? tree.children(directory).filter((child) => child.startsWith(SKILL_PREFIX))
    : [];

  const stale = owned
    .flatMap((child) => filesUnder(tree, joinPathFragments(directory, child)))
    .filter((path) => !expected.has(path));

  return { expected, stale, skills };
}

/**
 * Every file under `path` (or `path` itself when it is a file), walked through
 * `tree.children`, so gitignored folders are seen too.
 */
function filesUnder(tree: Tree, path: string): string[] {
  if (tree.isFile(path)) {
    return [path];
  }

  return tree
    .children(path)
    .flatMap((child) => filesUnder(tree, joinPathFragments(path, child)));
}

/**
 * The stamped copies this release ships for `directory`, keyed by their path in
 * the workspace, the copies already there that it no longer ships, and the
 * plugin version that stamps them. Reads the tree and, through
 * {@link readShippedFiles}, the package's own records; writes nothing.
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

  return stampedSection(body, version, `prefix=${prefix}`);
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
function rememberChoices(
  tree: Tree,
  directory: string,
  guide: string,
  skillsDirectory: string | undefined,
): void {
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

  // Kept when set: a run without it (e.g. from `init`) leaves a recorded
  // directory in place, so the migration keeps syncing the skills.
  if (skillsDirectory) {
    choices.skillsDirectory = skillsDirectory;
  }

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
): Pick<
  AgentsContextSyncGeneratorSchema,
  'adrDirectory' | 'guide' | 'skillsDirectory'
> {
  const recorded = readNxJson(tree)?.generators?.[COLLECTION] as
    | Record<string, Record<string, unknown>>
    | undefined;

  const choices = recorded?.[GENERATOR] ?? {};

  return {
    adrDirectory: choices.adrDirectory as string | undefined,
    guide: choices.guide as string | undefined,
    skillsDirectory: choices.skillsDirectory as string | undefined,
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
 * longer shipped, then each library guide whose section is missing, out of
 * date or edited (only under a root guide with the markers, ADR-0033; text
 * outside a library guide's markers is the team's and never drift), then, when
 * a `skillsDirectory` is given or recorded in `nx.json`, each shipped skill
 * file that is missing, unstamped, out of date or edited and each file of a
 * `tactical-ddd-*` folder this release no longer ships (other folders and files
 * there are the workspace's and never drift). A stamp that differs from the one this release writes is
 * "out of date"; a matching stamp over different words is "edited" (TD-0007:
 * the next sync replaces the edit). Bodies are compared by their words only
 * ({@link wordsOf}), so a workspace formatter that reflows, re-wraps or
 * re-punctuates a body is not drift. An empty list means in sync.
 *
 * Pure: it only reads the tree (and the package's own records and skills
 * through {@link readShippedFiles}) and never throws on drift, so `--check` and the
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
  let rootSection = false;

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
      rootSection = true;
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

  if (guide && rootSection) {
    problems.push(...libraryGuideDrift(tree, guide, version));
  }

  // Drift is reported, never thrown: a hand-edited `skillsDirectory` in
  // `nx.json` that is not a workspace folder becomes one problem line.
  const skillsChoice = (
    options.skillsDirectory ?? readRecordedChoices(tree).skillsDirectory
  )?.trim();

  if (skillsChoice) {
    const skillsDirectory = workspaceSubfolder(skillsChoice);

    if (skillsDirectory) {
      problems.push(...skillDrift(tree, skillsDirectory, version));
    } else {
      problems.push(
        `invalid skillsDirectory: ${JSON.stringify(skillsChoice)} is not a folder inside the workspace`,
      );
    }
  }

  return problems;
}

/**
 * How the `tactical-ddd-*` folders in `directory` differ from the skills this
 * release ships, one line per problem: a shipped file that is missing (or a
 * `SKILL.md` without its stamp), a stamp from another version or digest, a
 * body edited below a matching stamp (compared by {@link wordsOf}), then every
 * file inside a `tactical-ddd-*` folder this release does not ship. Any other
 * child of `directory` is never read (TD-0007). Reads only.
 */
function skillDrift(tree: Tree, directory: string, version: string): string[] {
  const { expected, stale } = shippedSkills(tree, directory, version);
  const problems: string[] = [];

  for (const [path, content] of expected) {
    const actual = tree.read(path, 'utf-8');

    if (path.endsWith('/SKILL.md')) {
      const stamp = actual === null ? null : readSkillStamp(actual);

      if (actual === null || stamp === null) {
        problems.push(`missing or unstamped: ${path}`);
        continue;
      }

      if (stamp !== readSkillStamp(content)) {
        problems.push(`out of date: ${path}`);
        continue;
      }
    } else if (actual === null) {
      problems.push(`missing or unstamped: ${path}`);
      continue;
    }

    if (wordsOf(actual) !== wordsOf(content)) {
      problems.push(`edited: ${path}`);
    }
  }

  for (const path of stale) {
    problems.push(`no longer shipped: ${path}`);
  }

  return problems;
}

/** How far below the frontmatter a skill's stamp line is still looked for. */
const SKILL_STAMP_WINDOW = 40;

/**
 * The stamp line of a synced `SKILL.md` ({@link stampedSkill} puts it right
 * after the frontmatter; a formatter may push it a few lines down), or `null`
 * when the file has no frontmatter or no stamp there.
 */
function readSkillStamp(content: string): string | null {
  const lines = content.split('\n');
  const close = lines[0] === '---' ? lines.indexOf('---', 1) : -1;

  if (close === -1) {
    return null;
  }

  return (
    lines
      .slice(close + 1, close + 1 + SKILL_STAMP_WINDOW)
      .find((line) => line.startsWith(SKILL_STAMP)) ?? null
  );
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

/**
 * The file name of a library guide: the root guide's own name when it is one of
 * {@link GUIDE_CANDIDATES}, so TD-0023 accepts it at a library root. A custom
 * `--guide` with any other name gives `AGENTS.md`, the name this generator
 * writes by default; there is deliberately no option to choose another one.
 */
function libraryGuideName(guide: string): (typeof GUIDE_CANDIDATES)[number] {
  const name = posix.basename(guide);

  return (
    GUIDE_CANDIDATES.find((candidate) => candidate === name) ?? DEFAULT_GUIDE
  );
}

/**
 * The context a domain library belongs to, from its one `domain:<name>` tag;
 * `undefined` when it has none or several.
 */
function domainOf(tags: readonly string[]): string | undefined {
  const domains = tags
    .filter((tag) => tag.startsWith('domain:'))
    .map((tag) => tag.slice('domain:'.length));

  return domains.length === 1 ? domains[0] : undefined;
}

/**
 * Writes the guide of every library whose tags give a layer (all of them, or
 * only `projects` when given) and returns the paths it created or changed. Does
 * nothing unless `guide` holds the `tactical-ddd:guide` markers. A missing file
 * gets the section alone; in an existing one only the text between the markers
 * is replaced, and a file without them gets the section appended after the
 * team's text, which is never rewritten (TD-0007).
 *
 * A domain library without exactly one `domain:<name>` tag is skipped with a
 * warning: its guide would name tags and import rules it does not have. The
 * generated section of the library guide under the other candidate name (left
 * by a run before the root guide was renamed) is removed, so no stamped copy is
 * left behind that no later run re-syncs.
 */
function syncLibraryGuides(
  tree: Tree,
  guide: string,
  version: string,
  projects?: readonly string[],
): string[] {
  if (!findGuideSection(tree.read(guide, 'utf-8') ?? '')) {
    return [];
  }

  const written: string[] = [];

  for (const target of libraryGuideTargets(tree, guide, version, projects)) {
    removeStaleLibraryGuide(tree, target.root, libraryGuideName(guide));

    if (target.section === null) {
      logger.warn(
        `[tactical-ddd] skipped the guide of ${target.name}: a domain library needs exactly one domain:<name> tag.`,
      );
      continue;
    }

    const next = mergeLibraryGuide(
      tree.read(target.path, 'utf-8'),
      target.section,
    );

    if (next !== null) {
      tree.write(target.path, next);
      written.push(target.path);
    }
  }

  return written;
}

/** A library whose guide this release writes, and what it writes there. */
interface LibraryGuideTarget {
  name: string;
  root: string;
  /** The library guide's path: its root plus {@link libraryGuideName}. */
  path: string;
  /** The stamped section, or `null` for a domain library sync skips. */
  section: string | null;
}

/**
 * The library guides of `projects` (every project when omitted), sorted by
 * project name: one per project whose tags give a layer, except one whose
 * guide would be the root guide itself. The writer and
 * {@link agentsContextDrift} both read this one list, so they never disagree on
 * which guides exist or what they hold; each calls it only under a root guide
 * with the `tactical-ddd:guide` markers (ADR-0033). Reads the tree only.
 */
function libraryGuideTargets(
  tree: Tree,
  guide: string,
  version: string,
  projects?: readonly string[],
): LibraryGuideTarget[] {
  const fileName = libraryGuideName(guide);
  const selected = projects ? new Set(projects) : null;
  const targets: LibraryGuideTarget[] = [];

  const entries = [...getProjects(tree)]
    .filter(([name]) => selected === null || selected.has(name))
    .sort(([a], [b]) => a.localeCompare(b));

  for (const [name, project] of entries) {
    const tags = project.tags ?? [];
    const layer = libraryLayer(tags);
    const path = joinPathFragments(project.root, fileName);

    if (layer === null || path === joinPathFragments(guide)) {
      continue;
    }

    const domain =
      layer.scope === LibraryScope.Domain ? domainOf(tags) : undefined;
    const section =
      layer.scope === LibraryScope.Domain && domain === undefined
        ? null
        : librarySection(layer, {
            version,
            guidePath: posix.relative(project.root, guide),
            ...(domain === undefined ? {} : { domain }),
          });

    targets.push({ name, root: project.root, path, section });
  }

  return targets;
}

/**
 * One problem line per library guide that differs from its target: the file is
 * absent, holds no generated section, carries another stamp, or has other words
 * between the markers. Text outside the markers is the team's and never drift.
 */
function libraryGuideDrift(
  tree: Tree,
  guide: string,
  version: string,
): string[] {
  const problems: string[] = [];

  for (const { path, section } of libraryGuideTargets(tree, guide, version)) {
    if (section === null) {
      continue;
    }

    const content = tree.read(path, 'utf-8');

    if (content === null) {
      problems.push(`missing library guide: ${path}`);
      continue;
    }

    const found = findGuideSection(content);

    if (found === null) {
      problems.push(`missing: generated section of ${path}`);
    } else if (found.header !== section.split('\n', 1)[0]) {
      problems.push(`out of date: generated section of ${path}`);
    } else if (
      wordsOf(content.slice(found.start, found.end)) !== wordsOf(section)
    ) {
      problems.push(`edited: generated section of ${path}`);
    }
  }

  return problems;
}

/**
 * Removes the generated section from the library guide at `root` named after
 * the other {@link GUIDE_CANDIDATES} entry than `fileName`, and the file itself
 * when nothing else is left in it; the team's text around the markers is kept.
 * Never touches a file at the workspace root, where the candidates are root
 * guides.
 */
function removeStaleLibraryGuide(
  tree: Tree,
  root: string,
  fileName: (typeof GUIDE_CANDIDATES)[number],
): void {
  const other = GUIDE_CANDIDATES.find((candidate) => candidate !== fileName);

  if (other === undefined) {
    return;
  }

  const path = joinPathFragments(root, other);

  if (posix.dirname(path) === '.') {
    return;
  }

  const current = tree.read(path, 'utf-8');
  const found = current === null ? null : findGuideSection(current);

  if (current === null || found === null) {
    return;
  }

  const rest = [
    current.slice(0, found.start).trimEnd(),
    current.slice(found.end).trim(),
  ]
    .filter((part) => part !== '')
    .join('\n\n');

  if (rest === '') {
    tree.delete(path);
    logger.info(
      `[tactical-ddd] removed ${path}; the library guide is now ${joinPathFragments(root, fileName)}.`,
    );
    return;
  }

  tree.write(path, `${rest}\n`);
  logger.info(
    `[tactical-ddd] removed the generated section from ${path}; the library guide is now ${joinPathFragments(root, fileName)}.`,
  );
}

/** The new content of a library guide, or `null` when it is already current. */
function mergeLibraryGuide(
  current: string | null,
  section: string,
): string | null {
  if (current === null) {
    return `${section}\n`;
  }

  const found = findGuideSection(current);

  if (!found) {
    return `${current.trimEnd()}\n\n${section}\n`;
  }

  if (current.slice(found.start, found.end) === section) {
    return null;
  }

  return current.slice(0, found.start) + section + current.slice(found.end);
}

/**
 * Writes the library guides of `projects` (every project when omitted) and
 * returns the paths it created or changed, for the generators that add
 * libraries. Writes nothing when the workspace has no agent context, i.e. no
 * root guide (the recorded custom `guide`, else `AGENTS.md` or `CLAUDE.md`)
 * holding the `tactical-ddd:guide` markers. Does not call `formatFiles`; the
 * calling generator does.
 */
export function writeLibraryGuides(tree: Tree, projects?: string[]): string[] {
  const guide = resolveGuide(tree, readRecordedChoices(tree));

  if (guide === null) {
    return [];
  }

  return syncLibraryGuides(tree, guide, resolveAdrSource().version, projects);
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
  return resolvePackageAsset(ADR_SOURCE_CANDIDATES, 'decision records');
}

/**
 * The first of `candidates` (relative to this generator) whose sibling
 * `package.json` is this package's, and that package's version. `what` names
 * the asset in the error thrown when no candidate matches.
 */
function resolvePackageAsset(
  candidates: readonly string[],
  what: string,
): { source: string; version: string } {
  for (const candidate of candidates) {
    const source = resolve(__dirname, candidate);
    const manifest = readManifest(resolve(source, '../package.json'));

    if (manifest?.name === PACKAGE_NAME && manifest.version) {
      return { source, version: manifest.version };
    }
  }

  throw new Error(
    `[tactical-ddd] cannot locate the ${what} shipped with this plugin (looked in ${candidates.join(', ')} relative to ${__dirname}).`,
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

export default agentsContextSyncGenerator;
