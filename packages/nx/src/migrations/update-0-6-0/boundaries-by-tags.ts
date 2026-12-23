import {
  formatFiles,
  getProjects,
  joinPathFragments,
  readNxJson,
  type ProjectConfiguration,
  type Tree,
} from '@nx/devkit';

import {
  APP_DEP_CONSTRAINT,
  applyPortsDepConstraints,
  DEP_CONSTRAINTS,
  PLATFORM_DEP_CONSTRAINTS,
} from '../../generators/init/module-boundaries';
import { LibraryPlatform, LibraryScope, LibraryType } from '../../types';
import { classifyAppPlatform } from '../../utils/classify-app-platform';
import { compositionRootPath } from '../../utils/composition-root-path';
import { declaredPackages } from '../../utils/declared-packages';
import {
  applyNodeBuiltinsBlock,
  updateDepConstraints,
  upgradeCoreLayerBlocks,
  type DepConstraint,
} from '../../utils/eslint-module-boundaries';
import { info, warning } from '../../utils/logger';
import { addProjectTags } from '../../utils/project-tags';
import { projectTypeOf } from '../../utils/project-type';

const TD_0018 = '[TD-0018]';

/** Tags each constraint list loses under TD-0018, keyed by its source tag. */
const TD_0018_REMOVED_TAGS: ReadonlyMap<string, readonly string[]> = new Map([
  [LibraryType.Features, [LibraryType.Core, LibraryType.Infrastructure]],
  [LibraryType.Core, [LibraryType.Infrastructure]],
]);

/** The source tags the generators write; `domain:<name>` comes from `domain`. */
const GENERATOR_SOURCE_TAGS: ReadonlySet<string> = new Set(
  [...DEP_CONSTRAINTS, APP_DEP_CONSTRAINT, ...PLATFORM_DEP_CONSTRAINTS].map(
    ({ sourceTag }) => sourceTag,
  ),
);

const isGeneratorSourceTag = (sourceTag: string): boolean =>
  GENERATOR_SOURCE_TAGS.has(sourceTag) || /^domain:/.test(sourceTag);

/**
 * The TD-0018 edit of one `depConstraints` list: the `type:features` and
 * `type:core` lists lose the tags TD-0018 removes, keeping every other tag and
 * key a workspace added; the `type:app` entry is appended only when the list
 * has none. Every other entry is returned as it is.
 */
function editTd0018Constraints(current: DepConstraint[]): DepConstraint[] {
  const edited = current.map((entry) => {
    const removed = TD_0018_REMOVED_TAGS.get(entry.sourceTag);
    if (!removed || !entry.onlyDependOnLibsWithTags) {
      return entry;
    }
    const kept = entry.onlyDependOnLibsWithTags.filter(
      (tag) => !removed.includes(tag),
    );
    return kept.length === entry.onlyDependOnLibsWithTags.length
      ? entry
      : { ...entry, onlyDependOnLibsWithTags: kept };
  });

  return edited.some(({ sourceTag }) => sourceTag === LibraryType.App)
    ? edited
    : [...edited, APP_DEP_CONSTRAINT];
}

/**
 * Tags `type:app` on every application that owns a composition root
 * (`composition-root.ts` in its source root)
 * and on no other project. An application that already carries the tag is in
 * neither returned list.
 */
function tagCompositionRootApps(tree: Tree): {
  tagged: string[];
  notTagged: string[];
} {
  const tagged: string[] = [];
  const notTagged: string[] = [];

  for (const [name, project] of getProjects(tree)) {
    if (projectTypeOf(tree, project) !== 'application') {
      continue;
    }
    if (!tree.exists(compositionRootPath(project))) {
      notTagged.push(name);
      continue;
    }
    if (addProjectTags(tree, project, [LibraryType.App]).length > 0) {
      tagged.push(name);
    }
  }

  return { tagged, notTagged };
}

/**
 * The TD-0018 step: only the composition root depends on `core` and
 * `infrastructure`. Edits the root `@nx/enforce-module-boundaries` lists in
 * place (never replacing whole entries), tags the applications that own a
 * composition root, and logs what it did and every hand-made constraint that
 * still lists `type:core`. A workspace without an ESLint config or the rule is
 * skipped with a warning and nothing is tagged. Returns whether the step ran.
 */
function applyCompositionRootBoundaries(tree: Tree): boolean {
  // The edit runs once per boundary block and again to detect a no-op; the map
  // keyed by source tag reports each hand-made constraint once.
  const handMade = new Map<string, DepConstraint>();

  const updated = updateDepConstraints(tree, (current) => {
    for (const entry of current) {
      if (
        !isGeneratorSourceTag(entry.sourceTag) &&
        entry.onlyDependOnLibsWithTags?.includes(LibraryType.Core)
      ) {
        handMade.set(entry.sourceTag, entry);
      }
    }
    return editTd0018Constraints(current);
  });

  if (!updated) {
    warning(
      `${TD_0018} No module boundary rule to update — skipped; no application was tagged ${LibraryType.App}.`,
    );
    return false;
  }

  for (const sourceTag of handMade.keys()) {
    info(
      `${TD_0018} The constraint for "${sourceTag}" lists ${LibraryType.Core} but is not written by the generators; retire it in favour of ${LibraryType.App}.`,
    );
  }

  const { tagged, notTagged } = tagCompositionRootApps(tree);
  info(
    `${TD_0018} Tagged ${LibraryType.App}: ${tagged.length > 0 ? tagged.join(', ') : 'none'}.`,
  );
  info(
    `${TD_0018} Not tagged (no composition-root.ts in the source root): ${notTagged.length > 0 ? notTagged.join(', ') : 'none'}.`,
  );

  return true;
}

const TD_0024 = '[TD-0024]';

/**
 * The TD-0024 step: a context's ports live in its `ports` library. Adds the
 * `type:ports` constraint when no entry has that source tag and appends
 * `type:ports` to the `type:core`, `type:infrastructure`, `type:testing` and
 * `type:app` lists that lack it, through the append-only
 * `applyPortsDepConstraints` (ADR-0007): no entry is replaced and no other
 * list is touched. It creates no library and moves no port; when it changed
 * the config it says once where TD-0024 puts the ports.
 *
 * `hasRule` is the outcome of the TD-0018 step, which is `false` only for a
 * workspace without an ESLint config or the boundary rule: the step is skipped
 * then, with one warning of its own. Returns whether the step ran.
 */
function applyPortsBoundaries(tree: Tree, hasRule: boolean): boolean {
  if (!hasRule) {
    warning(`${TD_0024} No module boundary rule to update — skipped.`);
    return false;
  }

  if (applyPortsDepConstraints(tree)) {
    info(
      `${TD_0024} ${LibraryType.Ports} constraints added. Platform and config ports are declared in libs/<context>/ports/src/lib/<x>.port.ts; "nx g @tactical-ddd/nx:domain <context> --layers=ports" creates the library. Moving a port there keeps its Symbol.for key, so no binding changes; this migration moved no file.`,
    );
  }

  return true;
}

const TD_0021 = '[TD-0021]';

/**
 * The library types that carry no platform tag and import no Node built-in
 * (TD-0021): each gets the `node:*` block in its own ESLint config.
 */
const PLATFORM_FREE_TYPES: readonly string[] = [
  LibraryType.Core,
  LibraryType.Contracts,
  LibraryType.Ports,
];

const PLATFORMS: readonly LibraryPlatform[] = [
  LibraryPlatform.Node,
  LibraryPlatform.Web,
  LibraryPlatform.Native,
];

const PLATFORM_CHOICES = `${LibraryPlatform.Node}, ${LibraryPlatform.Web} or ${LibraryPlatform.Native}`;

const PLATFORM_BY_SUFFIX: ReadonlyMap<string, LibraryPlatform> = new Map([
  ['node', LibraryPlatform.Node],
  ['web', LibraryPlatform.Web],
  ['native', LibraryPlatform.Native],
]);

const ESLINT_CONFIG_FILES = ['js', 'cjs', 'mjs', 'ts', 'cts', 'mts'].map(
  (ext) => `eslint.config.${ext}`,
);

/**
 * The TD-0021 edit of one `depConstraints` list: every platform entry whose
 * source tag has no entry yet is appended. An existing entry for that source
 * tag (e.g. one a workspace extended with `bannedExternalImports`) is never
 * replaced.
 */
function editTd0021Constraints(current: DepConstraint[]): DepConstraint[] {
  const missing = PLATFORM_DEP_CONSTRAINTS.filter(
    ({ sourceTag }) => !current.some((entry) => entry.sourceTag === sourceTag),
  );
  return missing.length > 0 ? [...current, ...missing] : current;
}

/** Reads `key` of a JSON value without trusting its shape. */
function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null
    ? Reflect.get(value, key)
    : undefined;
}

/** The stored `--preset`: `generators["@tactical-ddd/nx"].domain.preset`. */
function readDomainPreset(tree: Tree): string | undefined {
  const preset = field(
    field(field(readNxJson(tree)?.generators, '@tactical-ddd/nx'), 'domain'),
    'preset',
  );
  return typeof preset === 'string' ? preset : undefined;
}

/**
 * The platform the `domain` generator wrote `ui` and `features` for: the
 * `nx.json` default preset or, when it is absent, the workspace's framework
 * dependencies. Both kinds of framework, or neither, yield no platform.
 * TD-0021 allows the dependency fallback for these libraries only, never for
 * an application.
 */
function resolveWorkspacePlatform(
  tree: Tree,
  preset: string | undefined,
): {
  platform?: LibraryPlatform;
  reason: string;
} {
  if (preset !== undefined) {
    switch (preset) {
      case 'react-native':
        return { platform: LibraryPlatform.Native, reason: '' };
      case 'react':
      case 'vue':
      case 'lit':
        return { platform: LibraryPlatform.Web, reason: '' };
      default:
        return { reason: `nx.json preset '${preset}'` };
    }
  }

  const deps = tree.exists('package.json') ? declaredPackages(tree) : {};
  const native = ['react-native', 'expo'].filter((name) => name in deps);
  const web = ['react-dom', 'vue', 'lit'].filter((name) => name in deps);
  if (native.length > 0 && web.length > 0) {
    return {
      reason: `both native (${native.join(', ')}) and web (${web.join(', ')}) framework dependencies`,
    };
  }
  if (native.length > 0) {
    return { platform: LibraryPlatform.Native, reason: '' };
  }
  if (web.length > 0) {
    return { platform: LibraryPlatform.Web, reason: '' };
  }
  return { reason: 'no nx.json domain preset and no framework dependency' };
}

/** The platform a `-node`, `-web` or `-native` directory name declares. */
function platformFromDirectory(root: string): LibraryPlatform | undefined {
  const directory = root.split('/').pop() ?? '';
  const suffix = /-(node|web|native)$/.exec(directory)?.[1];
  return suffix === undefined ? undefined : PLATFORM_BY_SUFFIX.get(suffix);
}

const isPresetLayer = (tags: readonly string[]): boolean =>
  tags.includes(LibraryScope.Domain) &&
  tags.some((tag) => tag.startsWith('domain:')) &&
  (tags.includes(LibraryType.Ui) || tags.includes(LibraryType.Features));

/**
 * The platform TD-0021 gives one project that carries no `platform:*` tag:
 * a suffixed library with a `type:*` tag, a `ui`/`features` library of a
 * domain (the workspace platform), or an application that owns a composition
 * root (its config signs, else the stored `nx.json` preset; never the
 * framework dependencies, as TD-0021 says). `undefined` means the
 * project is not a candidate; `{ reason }` without a platform means it is a
 * candidate that could not be classified.
 */
function platformOf(
  tree: Tree,
  project: ProjectConfiguration,
  workspace: { platform?: LibraryPlatform; reason: string },
  preset: string | undefined,
): { platform?: LibraryPlatform; reason: string } | undefined {
  const tags = project.tags ?? [];

  if (projectTypeOf(tree, project) === 'application') {
    if (!tree.exists(compositionRootPath(project))) {
      return undefined;
    }
    const classified = classifyAppPlatform(tree, project, preset);
    return { platform: classified.platform, reason: classified.reason };
  }

  if (!tags.some((tag) => tag.startsWith('type:'))) {
    return undefined;
  }
  const suffixed = platformFromDirectory(project.root);
  if (suffixed !== undefined) {
    return { platform: suffixed, reason: 'directory suffix' };
  }
  return isPresetLayer(tags) ? workspace : undefined;
}

/**
 * Read-only scan of the root and per-project flat ESLint configs that use
 * `no-restricted-imports`: every quoted pattern naming a library that ends
 * `-node`, `-web` or `-native` (optionally followed by `/*` or `/**`). A bare
 * package name (`react-native`, `react-native/*`) or `node:*` is not one.
 */
function findLibraryNamePatterns(tree: Tree): Map<string, string[]> {
  const roots = new Set([
    '',
    ...[...getProjects(tree).values()].map(({ root }) => root),
  ]);
  const found = new Map<string, string[]>();

  for (const root of roots) {
    for (const file of ESLINT_CONFIG_FILES) {
      const path = root === '' ? file : joinPathFragments(root, file);
      const text = tree.exists(path) ? tree.read(path, 'utf-8') : null;
      if (text === null || !text.includes('no-restricted-imports')) {
        continue;
      }
      const patterns = [...text.matchAll(/(['"`])([^'"`\s]+)\1/g)]
        .map((match) => match[2])
        .filter((literal) => {
          const name = /^(.*-(?:node|web|native))(?:\/\*{1,2})?$/.exec(
            literal,
          )?.[1];
          return name !== undefined && /[/*]/.test(name);
        });
      if (patterns.length > 0) {
        found.set(path, [...new Set(patterns)]);
      }
    }
  }

  return found;
}

/** A project the `node:*` block of TD-0021 goes into. */
interface NodeBuiltinsProject {
  name: string;
  root: string;
}

/**
 * The outcome of the TD-0021 step, for the steps that build on it.
 * `nodeBuiltinsProjects` holds, once each, the name and root of every project
 * tagged `platform:web` or `platform:native` after the step (tagged now or
 * before) and of every `type:core`, `type:contracts` and `type:ports` project:
 * the projects the `node:*` block of TD-0021 goes into.
 */
interface PlatformBoundaries {
  nodeBuiltinsProjects: NodeBuiltinsProject[];
}

/**
 * The TD-0021 step: platform boundaries are tag rules. Adds the three
 * platform constraints whose source tag is missing (never replacing an
 * entry), tags `platform:<p>` on the projects TD-0021 classifies and that
 * carry no platform tag yet (never removing a tag), and logs the tagged and
 * unclassified projects and every hand-written `no-restricted-imports`
 * library-name pattern to retire. It also collects the projects the `node:*`
 * block goes into: the web and native ones and the platform-free `core`,
 * `contracts` and `ports` libraries, which get no platform tag. A workspace
 * without an ESLint config or the rule is skipped with a warning and nothing
 * is tagged; `undefined` is returned then.
 */
function applyPlatformBoundaries(tree: Tree): PlatformBoundaries | undefined {
  if (!updateDepConstraints(tree, editTd0021Constraints)) {
    warning(
      `${TD_0021} No module boundary rule to update — skipped; no project was tagged platform:*.`,
    );
    return undefined;
  }

  const preset = readDomainPreset(tree);
  const workspace = resolveWorkspacePlatform(tree, preset);
  const tagged = new Map<LibraryPlatform, string[]>(
    PLATFORMS.map((platform) => [platform, []]),
  );
  const notClassified: string[] = [];
  const nodeBuiltinsProjects: NodeBuiltinsProject[] = [];

  for (const [name, project] of getProjects(tree)) {
    const existing = (project.tags ?? []).filter((tag) =>
      tag.startsWith('platform:'),
    );
    let platforms: string[] = existing;
    if (existing.length === 0) {
      const result = platformOf(tree, project, workspace, preset);
      if (result?.platform !== undefined) {
        addProjectTags(tree, project, [result.platform]);
        tagged.get(result.platform)?.push(name);
        platforms = [result.platform];
      } else if (result !== undefined) {
        notClassified.push(`${name} (${result.reason})`);
      }
    }
    if (
      platforms.includes(LibraryPlatform.Web) ||
      platforms.includes(LibraryPlatform.Native) ||
      (project.tags ?? []).some((tag) => PLATFORM_FREE_TYPES.includes(tag))
    ) {
      nodeBuiltinsProjects.push({ name, root: project.root });
    }
  }

  for (const [platform, names] of tagged) {
    info(
      `${TD_0021} Tagged ${platform}: ${names.length > 0 ? names.join(', ') : 'none'}.`,
    );
  }
  info(
    `${TD_0021} Not classified (tag by hand with ${PLATFORM_CHOICES}): ${notClassified.length > 0 ? notClassified.join(', ') : 'none'}.`,
  );
  for (const [path, patterns] of findLibraryNamePatterns(tree)) {
    info(
      `${TD_0021} ${path} restricts imports by library name (${patterns.join(', ')}); retire it: platform boundaries are tag rules.`,
    );
  }

  return { nodeBuiltinsProjects };
}

/**
 * The texts of the ESLint config files in a project's own root, flat
 * (`eslint.config.*`) and legacy (`.eslintrc*`) alike: `applyNodeBuiltinsBlock`
 * edits whichever of them `@nx/eslint` supports.
 */
const ownEslintConfigs = (tree: Tree, root: string): (string | null)[] =>
  tree
    .children(root)
    .filter(
      (file) =>
        file.startsWith('eslint.config.') || file.startsWith('.eslintrc'),
    )
    .map((file) => tree.read(joinPathFragments(root, file), 'utf-8'));

/**
 * The last TD-0021 step: the `node:*` `no-restricted-imports` block goes into
 * the own ESLint config of every web and native project and of every
 * `type:core`, `type:contracts` and `type:ports` library (spec files left
 * out); a project's own `no-restricted-imports` — the TD-0004 layering blocks
 * of a `core` library among them — is kept, with `node:*` joined to it. Logs
 * the projects that got the block and those that have no ESLint config and so
 * got nothing; a project that already had it is in neither list.
 */
function addNodeBuiltinsBlock(
  tree: Tree,
  projects: readonly NodeBuiltinsProject[],
): void {
  const added: string[] = [];
  const skipped: string[] = [];

  for (const { name, root } of projects) {
    const before = ownEslintConfigs(tree, root);
    if (!applyNodeBuiltinsBlock(tree, root)) {
      skipped.push(name);
      continue;
    }
    const after = ownEslintConfigs(tree, root);
    if (
      before.length !== after.length ||
      before.some((text, index) => text !== after[index])
    ) {
      added.push(name);
    }
  }

  info(
    `${TD_0021} node:* block added: ${added.length > 0 ? added.join(', ') : 'none'}.`,
  );
  info(
    `${TD_0021} node:* block not added, no ESLint config: ${skipped.length > 0 ? skipped.join(', ') : 'none'}.`,
  );
}

const TD_0004 = '[TD-0004]';

/**
 * The TD-0004 step: the layering blocks of every `type:core` library's own
 * ESLint config get the shape the `domain` generator writes today — the
 * patterns that catch a nested folder (`../**\/<layer>`), no absolute-path
 * patterns, and specs and tests in a block of their own, so the `node:*`
 * pattern joined to the source blocks never reaches a spec (TD-0021). Runs
 * before the `node:*` step. Logs the libraries it changed. Returns whether
 * any changed.
 */
function upgradeCoreLayers(tree: Tree): boolean {
  const upgraded: string[] = [];

  for (const [name, project] of getProjects(tree)) {
    if (!(project.tags ?? []).includes(LibraryType.Core)) {
      continue;
    }
    const before = ownEslintConfigs(tree, project.root);
    upgradeCoreLayerBlocks(tree, project.root);
    const after = ownEslintConfigs(tree, project.root);
    if (
      before.length !== after.length ||
      before.some((text, index) => text !== after[index])
    ) {
      upgraded.push(name);
    }
  }

  if (upgraded.length > 0) {
    info(
      `${TD_0004} Layering blocks brought up to date: ${upgraded.join(', ')}.`,
    );
  }
  return upgraded.length > 0;
}

/**
 * Brings the module boundaries of a workspace initialised before 0.6.0 in line
 * with the tag-based records, one step per record:
 *
 * - TD-0018: only the application that owns the composition root (`type:app`)
 *   depends on `type:core` and `type:infrastructure`.
 * - TD-0024: the `type:ports` constraint is added when missing and
 *   `type:ports` is appended to the `type:core`, `type:infrastructure`,
 *   `type:testing` and `type:app` lists (`applyPortsBoundaries`); no list is
 *   replaced, no library is created and no port is moved — the log says where
 *   TD-0024 puts them.
 * - TD-0004: the layering blocks of every `core` library take the current
 *   shape (`upgradeCoreLayers`): nested-folder patterns, no absolute-path
 *   patterns, specs and tests in a block of their own.
 * - TD-0021: platform boundaries are tag rules (`applyPlatformBoundaries`),
 *   and every project in its `nodeBuiltinsProjects` — the web and native
 *   projects and the `type:core`, `type:contracts` and `type:ports` libraries
 *   — gets the `node:*` `no-restricted-imports` block in its own ESLint
 *   config, spec files left out, its own `no-restricted-imports` kept with
 *   `node:*` joined (`addNodeBuiltinsBlock`); a project without an ESLint
 *   config is logged.
 *
 * Each step decides on skipping by itself. The TD-0024 step runs after the
 * TD-0018 one, so the `type:app` entry that step adds is already there; the
 * TD-0004 step runs before the `node:*` block is joined to the layering
 * blocks; the TD-0021 step runs after the root-rule steps, so applications already carry `type:app`. The
 * lint hint is printed once, and only when a step ran.
 */
export default async function boundariesByTags(tree: Tree): Promise<void> {
  const compositionRoot = applyCompositionRootBoundaries(tree);
  const ports = applyPortsBoundaries(tree, compositionRoot);
  const layers = upgradeCoreLayers(tree);
  const platform = applyPlatformBoundaries(tree);
  if (platform !== undefined) {
    addNodeBuiltinsBlock(tree, platform.nodeBuiltinsProjects);
  }
  const ran = [compositionRoot, ports, layers, platform !== undefined];

  if (ran.some(Boolean)) {
    info(
      'Run "nx run-many -t lint" to list the imports the new constraints reject.',
    );
  }

  await formatFiles(tree);
}
