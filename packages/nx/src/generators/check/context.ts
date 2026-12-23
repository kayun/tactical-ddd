import {
  getProjects,
  joinPathFragments,
  readJson,
  type Tree,
  visitNotIgnoredFiles,
} from '@nx/devkit';
import { posix } from 'path';

import { pathAliases, ROOT_TSCONFIG_FILES } from '../../utils/resolve-context';

/** What the check knows about one project, read once from its configuration. */
export interface ProjectContext {
  name: string;
  root: string;
  sourceRoot?: string;
  projectType?: 'application' | 'library';
  /** The raw tags, so a finding can count `scope:*` or `type:*` tags. */
  tags: readonly string[];
  /** The value of the first `scope:` tag, without the prefix. */
  scope?: string;
  /** The value of the first `type:` tag, without the prefix. */
  type?: string;
  /** The value of the first `platform:` tag, without the prefix. */
  platform?: string;
  /** The value of the first `domain:` tag, without the prefix. */
  domain?: string;
  /** The `implicitDependencies` of `project.json`, as Nx records them. */
  implicitDependencies: readonly string[];
  /** The `name` of the project's `package.json`, when it has one. */
  manifestName?: string;
  /** The package names its `package.json` lists in any dependency field. */
  manifestDependencies: readonly string[];
}

/** The workspace as every finding function sees it; built once per run. */
export interface CheckContext {
  projects: ReadonlyMap<string, ProjectContext>;
  /** The root tsconfig whose `paths` the generators write, when one exists. */
  rootTsconfig?: string;
  /** Barrel file → alias from {@link rootTsconfig}; empty when it does not parse. */
  aliases: ReadonlyMap<string, string>;
  /**
   * Files the check needed and could not parse → the parser's message. A
   * finding whose answer depends on one of them reports it instead of
   * guessing from an empty read.
   */
  unreadable: ReadonlyMap<string, string>;
}

/** The value of the first tag that starts with `<prefix>:`, without the prefix. */
function tagValue(tags: readonly string[], prefix: string): string | undefined {
  const tag = tags.find((candidate) => candidate.startsWith(`${prefix}:`));

  return tag === undefined ? undefined : tag.slice(prefix.length + 1);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The dependency fields of a manifest the project graph follows. */
const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
] as const;

interface Manifest {
  name?: string;
  dependencies: string[];
}

/** Reads a project's `package.json`; a parse failure goes to `unreadable`. */
function readManifest(
  tree: Tree,
  root: string,
  unreadable: Map<string, string>,
): Manifest | undefined {
  const file = joinPathFragments(root, 'package.json');
  if (!tree.exists(file)) {
    return undefined;
  }

  try {
    const json = readJson<Record<string, unknown>>(tree, file);
    const dependencies = DEPENDENCY_FIELDS.flatMap((field) => {
      const value = json[field];
      return typeof value === 'object' && value !== null
        ? Object.keys(value)
        : [];
    });

    return {
      name: typeof json['name'] === 'string' ? json['name'] : undefined,
      dependencies,
    };
  } catch (error) {
    unreadable.set(file, errorMessage(error));
    return undefined;
  }
}

/** Reads the root tsconfig aliases; a parse failure goes to `unreadable`. */
function readAliases(
  tree: Tree,
  rootTsconfig: string | undefined,
  unreadable: Map<string, string>,
): ReadonlyMap<string, string> {
  if (rootTsconfig === undefined) {
    return new Map();
  }

  try {
    return pathAliases(tree);
  } catch (error) {
    unreadable.set(rootTsconfig, errorMessage(error));
    return new Map();
  }
}

/**
 * Reads every project configuration, manifest and the root tsconfig once. It
 * never throws on a workspace the generators did not shape (missing tags, no
 * `core`, a file that does not parse): reporting that is the findings' job,
 * which is why it does not reuse `resolveContext`. A file that does not parse
 * is listed in `unreadable`, never silently read as empty.
 */
export function buildCheckContext(tree: Tree): CheckContext {
  const projects = new Map<string, ProjectContext>();
  const unreadable = new Map<string, string>();

  for (const [name, configuration] of getProjects(tree)) {
    const tags = [...(configuration.tags ?? [])];
    const manifest = readManifest(tree, configuration.root, unreadable);

    projects.set(name, {
      name,
      root: configuration.root,
      sourceRoot: configuration.sourceRoot,
      projectType: configuration.projectType,
      tags,
      scope: tagValue(tags, 'scope'),
      type: tagValue(tags, 'type'),
      platform: tagValue(tags, 'platform'),
      domain: tagValue(tags, 'domain'),
      implicitDependencies: [...(configuration.implicitDependencies ?? [])],
      manifestName: manifest?.name,
      manifestDependencies: manifest?.dependencies ?? [],
    });
  }

  const rootTsconfig = ROOT_TSCONFIG_FILES.find((file) => tree.exists(file));
  const aliases = readAliases(tree, rootTsconfig, unreadable);

  return { projects, rootTsconfig, aliases, unreadable };
}

/** The source files whose imports make a project a consumer of another. */
const SOURCE_FILE = /\.(?:[mc]?[jt]sx?|vue)$/;

/** `from '…'`, `import('…')` and `require('…')` specifiers. */
const IMPORT_SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)['"]([^'"\n]+)['"]/gm;

/** Block comments, and line comments not preceded by `:` (a URL's `://`). */
const COMMENT = /\/\*[\s\S]*?\*\/|(^|[^:\\])\/\/[^\n]*/g;

/** The source without its comments, so a commented-out import is no edge. */
function withoutComments(source: string): string {
  return source.replace(
    COMMENT,
    (_match, before: string | undefined) => before ?? '',
  );
}

/** Whether `path` is `root` or lies under it. */
function isUnder(path: string, root: string): boolean {
  return (
    root === '' || root === '.' || path === root || path.startsWith(`${root}/`)
  );
}

/** The project whose root holds `path`; the deepest root wins. */
function owningProject(
  path: string,
  projects: ReadonlyMap<string, ProjectContext>,
): string | undefined {
  let owner: ProjectContext | undefined;

  for (const project of projects.values()) {
    if (
      isUnder(path, project.root) &&
      (owner === undefined || project.root.length > owner.root.length)
    ) {
      owner = project;
    }
  }

  return owner?.name;
}

/** Import specifier (alias or manifest name) → the project it resolves to. */
function importTargets(context: CheckContext): Map<string, string> {
  const targets = new Map<string, string>();

  for (const [barrel, alias] of context.aliases) {
    const owner = owningProject(barrel, context.projects);
    if (owner !== undefined && !targets.has(alias)) {
      targets.set(alias, owner);
    }
  }

  for (const project of context.projects.values()) {
    const name = project.manifestName;
    if (name !== undefined && !targets.has(name)) {
      targets.set(name, project.name);
    }
  }

  return targets;
}

/**
 * The project `specifier` imports from `file`: a relative path by the project
 * that holds it, an alias or manifest name exactly or by `alias/…`.
 */
function resolveSpecifier(
  file: string,
  specifier: string,
  targets: ReadonlyMap<string, string>,
  projects: ReadonlyMap<string, ProjectContext>,
): string | undefined {
  if (specifier.startsWith('.')) {
    return owningProject(
      posix.normalize(posix.join(posix.dirname(file), specifier)),
      projects,
    );
  }

  const exact = targets.get(specifier);
  if (exact !== undefined) {
    return exact;
  }

  let match: { alias: string; project: string } | undefined;
  for (const [alias, project] of targets) {
    if (
      specifier.startsWith(`${alias}/`) &&
      (match === undefined || alias.length > match.alias.length)
    ) {
      match = { alias, project };
    }
  }

  return match?.project;
}

/**
 * The project graph read from the tree, with the edges Nx records: each
 * project → the other projects that depend on it through a source import (a
 * root tsconfig alias, deep `alias/…` imports included, a `package.json` name
 * or a relative path into another project; commented-out imports are not
 * edges), an `implicitDependencies` entry, or a `package.json` dependency on
 * its manifest name. It only reads the tree and never throws; when a root
 * tsconfig or manifest did not parse (`context.unreadable`), the edges it
 * would have given are missing, and the caller says so.
 */
export function projectConsumers(
  tree: Tree,
  context: CheckContext,
): ReadonlyMap<string, ReadonlySet<string>> {
  const targets = importTargets(context);
  const consumers = new Map<string, Set<string>>();
  const addEdge = (target: string | undefined, consumer: string): void => {
    if (
      target === undefined ||
      target === consumer ||
      !context.projects.has(target)
    ) {
      return;
    }

    const importers = consumers.get(target) ?? new Set<string>();
    importers.add(consumer);
    consumers.set(target, importers);
  };

  for (const project of context.projects.values()) {
    for (const dependency of project.implicitDependencies) {
      addEdge(dependency, project.name);
    }
    for (const dependency of project.manifestDependencies) {
      addEdge(targets.get(dependency), project.name);
    }

    if (!tree.exists(project.root)) {
      continue;
    }

    visitNotIgnoredFiles(tree, project.root, (path) => {
      if (
        !SOURCE_FILE.test(path) ||
        owningProject(path, context.projects) !== project.name
      ) {
        return;
      }

      const source = withoutComments(tree.read(path, 'utf-8') ?? '');
      for (const [, specifier] of source.matchAll(IMPORT_SPECIFIER)) {
        addEdge(
          resolveSpecifier(path, specifier, targets, context.projects),
          project.name,
        );
      }
    });
  }

  return consumers;
}
