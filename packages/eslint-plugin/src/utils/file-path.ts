/**
 * The one place a rule of this plugin reads a file's path from.
 *
 * A rule decides from the file it is linting — its AST and its path — and
 * nothing else (TD-0028). This helper turns the path ESLint gives
 * (`context.filename`, `context.cwd`) into typed facts: library or
 * application, layer and platform suffix, source or not, the folder inside
 * `src/lib/`, and the file roles a rule exempts (barrel, spec, testing file,
 * composition root, ESLint config). It reads no file, no tag, no
 * `project.json` and no project graph, and it builds no message: a rule may
 * read a path to know where it runs but never reports a file name (TD-0028,
 * TD-0023).
 *
 * The normalisation is plain string work on purpose: the plugin imports only
 * `@typescript-eslint/utils`, `eslint` types and its own files (ADR-0013), so
 * there is no `node:path` here.
 */

/** The library layers, the `type:*` names of CLAUDE §7. */
export const LAYERS = [
  'contracts',
  'ports',
  'core',
  'ui',
  'features',
  'infrastructure',
  'utils',
] as const;

export type Layer = (typeof LAYERS)[number];

/** The platform suffixes a library directory may carry (TD-0020). */
export const PLATFORMS = ['node', 'web', 'native'] as const;

export type Platform = (typeof PLATFORMS)[number];

/** Facts every path carries, whatever its kind. */
interface FileRoles {
  /** POSIX path relative to the workspace, or the normalised input for `none`. */
  readonly path: string;
  /** `*.spec.*` or `*.test.*` with a `[cm]?[jt]sx?` extension. */
  readonly isSpec: boolean;
  /** `*.module.spec.*` or `*.module.test.*` with a `[cm]?[jt]sx?` extension. */
  readonly isModuleSpec: boolean;
  /** `*.testing.*` with a `[cm]?[jt]sx?` extension. */
  readonly isTesting: boolean;
  /** `eslint.config.{js,mjs,cjs,ts,mts,cts}`, a project's or the root's. */
  readonly isEslintConfig: boolean;
}

export interface LibraryFilePath extends FileRoles {
  readonly kind: 'library';
  /** The library directory, e.g. `libs/orders/core-web`. */
  readonly root: string;
  /**
   * `shared` when the directory above the library is `shared`, `context`
   * under any other directory, `undefined` for a library sitting directly under `libs/`.
   */
  readonly scope: 'shared' | 'context' | undefined;
  /** The context name (the directory above the library) when `scope` is `context`. */
  readonly context: string | undefined;
  /** The directory holding the library, e.g. `libs/team/orders`. */
  readonly contextDirectory: string;
  /** `undefined` when the directory name is not `<layer>[-<platform>]`. */
  readonly layer: Layer | undefined;
  readonly platform: Platform | undefined;
  /** The file is under `<root>/src/`. */
  readonly isSource: boolean;
  /** The first directory under `<root>/src/lib/` (`domain`, `application`, …). */
  readonly libFolder: string | undefined;
  /** Every directory between `<root>/src/lib/` and the file. */
  readonly libSubpath: readonly string[];
  /** The file is `<root>/src/index.ts`. */
  readonly isBarrel: boolean;
}

export interface ApplicationFilePath extends FileRoles {
  readonly kind: 'application';
  /** The application directory, e.g. `apps/web`. */
  readonly root: string;
  /** The application directory's name. */
  readonly app: string;
  /** The file is under `<root>/src/`. */
  readonly isSource: boolean;
  /** The file is `<root>/src/composition-root.ts`. */
  readonly isCompositionRoot: boolean;
}

export interface OtherFilePath extends FileRoles {
  readonly kind: 'none';
}

export type FilePath = LibraryFilePath | ApplicationFilePath | OtherFilePath;

const DRIVE = /^([A-Za-z]):(?=\/|$)/;
const SPEC = /\.(?:spec|test)\.[cm]?[jt]sx?$/;
const MODULE_SPEC = /\.module\.(?:spec|test)\.[cm]?[jt]sx?$/;
const TESTING = /\.testing\.[cm]?[jt]sx?$/;
const ESLINT_CONFIG = /^eslint\.config\.(?:js|mjs|cjs|ts|mts|cts)$/;
const VIRTUAL = /^<[^>]*>$/;
const LIBRARY_DIRECTORY = new RegExp(
  `^(${LAYERS.join('|')})(?:-(${PLATFORMS.join('|')}))?$`,
);

/**
 * Normalises a path to POSIX: `\` becomes `/`, a drive letter is lower-cased
 * (`C:\ws` → `c:/ws`), empty and `.` segments go, `..` is resolved and a
 * trailing `/` is dropped (a root keeps its own).
 */
export function toPosixPath(input: string): string {
  const slashed = input.replace(/\\/g, '/');
  const drive = DRIVE.exec(slashed);
  let prefix = '';
  let rest = slashed;
  if (drive) {
    prefix = `${slashed.charAt(0).toLowerCase()}:/`;
    rest = slashed.slice(2);
  } else if (slashed.startsWith('/')) {
    prefix = '/';
  }
  const absolute = prefix !== '';
  const segments: string[] = [];
  for (const segment of rest.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      const last = segments[segments.length - 1];
      if (last !== undefined && last !== '..') segments.pop();
      else if (!absolute) segments.push('..');
      continue;
    }
    segments.push(segment);
  }
  return prefix + segments.join('/');
}

function isAbsolute(posixPath: string): boolean {
  return posixPath.startsWith('/') || /^[a-z]:\//.test(posixPath);
}

/** `path` relative to `root`, or `undefined` when it is not inside it. */
function relativeTo(posixPath: string, root: string): string | undefined {
  if (posixPath === root) return '';
  const prefix = root.endsWith('/') ? root : `${root}/`;
  return posixPath.startsWith(prefix)
    ? posixPath.slice(prefix.length)
    : undefined;
}

function isWorkspaceArea(relative: string): boolean {
  return relative.startsWith('libs/') || relative.startsWith('apps/');
}

function isProjectSource(relative: string): boolean {
  return relative.startsWith('src/');
}

/**
 * The workspace root when `cwd` is a project directory (`nx lint` runs ESLint
 * with `cwd: projectRoot`): the part before the last `libs` or `apps` segment.
 */
function rootAboveProject(cwd: string): string | undefined {
  const segments = cwd.split('/');
  for (let index = segments.length - 1; index > 0; index -= 1) {
    const segment = segments[index];
    if (segment === 'libs' || segment === 'apps') {
      const root = segments.slice(0, index).join('/');
      return root === '' || /^[a-z]:$/.test(root) ? `${root}/` : root;
    }
  }
  return undefined;
}

/**
 * The linted file's POSIX path relative to the workspace root, or `undefined`
 * for a virtual name (`<input>`, `<text>`), an empty name or a file outside
 * the workspace. `cwd` may be the workspace root (editors, `eslint .`) or a
 * project directory (`nx lint`); a relative `filename` (RuleTester) is read as
 * relative to the workspace already.
 */
export function workspaceRelativePath(
  filename: string,
  cwd: string,
): string | undefined {
  if (filename === '' || VIRTUAL.test(filename)) return undefined;
  const file = toPosixPath(filename);
  if (!isAbsolute(file)) {
    return file === '' || file === '..' || file.startsWith('../')
      ? undefined
      : file;
  }
  const directory = toPosixPath(cwd);
  if (!isAbsolute(directory)) return undefined;
  const underCwd = relativeTo(file, directory);
  if (underCwd !== undefined && isWorkspaceArea(underCwd)) return underCwd;
  // Only a file under `src/` is read as a project file of a project-root cwd:
  // a workspace checked out under a parent `apps`/`libs` directory keeps its
  // `tools/`, root configs and other files relative to `cwd`.
  if (underCwd !== undefined && !isProjectSource(underCwd)) {
    return underCwd || undefined;
  }
  const root = rootAboveProject(directory);
  const underRoot = root === undefined ? undefined : relativeTo(file, root);
  return underRoot || underCwd || undefined;
}

function rolesOf(path: string): FileRoles {
  const basename = path.slice(path.lastIndexOf('/') + 1);
  return {
    path,
    isSpec: SPEC.test(basename),
    isModuleSpec: MODULE_SPEC.test(basename),
    isTesting: TESTING.test(basename),
    isEslintConfig: ESLINT_CONFIG.test(basename),
  };
}

function parseLibraryDirectory(
  name: string,
): { layer: Layer; platform: Platform | undefined } | undefined {
  const match = LIBRARY_DIRECTORY.exec(name);
  if (!match) return undefined;
  const layer = LAYERS.find((candidate) => candidate === match[1]);
  const platform = PLATFORMS.find((candidate) => candidate === match[2]);
  return layer === undefined ? undefined : { layer, platform };
}

/** Index of the library directory among `segments`, or `undefined`. */
function libraryIndex(segments: readonly string[]): number | undefined {
  const directories = segments.length - 1;
  for (let index = 2; index < directories; index += 1) {
    if (segments[index] === 'src') return index - 1;
  }
  for (let index = directories - 1; index > 0; index -= 1) {
    const segment = segments[index];
    if (segment !== undefined && parseLibraryDirectory(segment)) return index;
  }
  return directories > 1 ? directories - 1 : undefined;
}

function classifyLibrary(
  path: string,
  segments: readonly string[],
  roles: FileRoles,
): FilePath {
  const index = libraryIndex(segments);
  const name = index === undefined ? undefined : segments[index];
  if (index === undefined || name === undefined)
    return { kind: 'none', ...roles };
  const root = segments.slice(0, index + 1).join('/');
  const above = index > 1 ? segments[index - 1] : undefined;
  const parsed = parseLibraryDirectory(name);
  const isSource = segments.length > index + 2 && segments[index + 1] === 'src';
  const libSubpath =
    isSource && segments[index + 2] === 'lib'
      ? segments.slice(index + 3, -1)
      : [];
  return {
    kind: 'library',
    ...roles,
    root,
    scope:
      above === undefined
        ? undefined
        : above === 'shared'
          ? 'shared'
          : 'context',
    context: above === undefined || above === 'shared' ? undefined : above,
    contextDirectory: segments.slice(0, index).join('/'),
    layer: parsed?.layer,
    platform: parsed?.platform,
    isSource,
    libFolder: libSubpath[0],
    libSubpath,
    isBarrel: path === `${root}/src/index.ts`,
  };
}

function classifyApplication(
  path: string,
  segments: readonly string[],
  roles: FileRoles,
): FilePath {
  const directories = segments.length - 1;
  if (directories < 2) return { kind: 'none', ...roles };
  let index = 1;
  for (let candidate = 2; candidate < directories; candidate += 1) {
    if (segments[candidate] === 'src') {
      index = candidate - 1;
      break;
    }
  }
  const app = segments[index];
  if (app === undefined) return { kind: 'none', ...roles };
  const root = segments.slice(0, index + 1).join('/');
  return {
    kind: 'application',
    ...roles,
    root,
    app,
    isSource: segments.length > index + 2 && segments[index + 1] === 'src',
    isCompositionRoot: path === `${root}/src/composition-root.ts`,
  };
}

/**
 * Classifies the linted file from its path alone: a library file
 * (`libs/<scope>/<layer>[-<platform>]/…`, nested context directories allowed
 * as ADR-0015 lets a context live outside `libs/<context>`), an application
 * file (`apps/<app>/…`) or neither (`kind: 'none'`).
 */
export function classifyFilePath(filename: string, cwd: string): FilePath {
  const path = workspaceRelativePath(filename, cwd);
  if (path === undefined) {
    return { kind: 'none', ...rolesOf(toPosixPath(filename)) };
  }
  const roles = rolesOf(path);
  const segments = path.split('/');
  if (segments[0] === 'libs') return classifyLibrary(path, segments, roles);
  if (segments[0] === 'apps') return classifyApplication(path, segments, roles);
  return { kind: 'none', ...roles };
}

/**
 * The path facts of the file a rule is linting. The parameter is structural,
 * so the contexts of ESLint 8.57 and 9 both fit; a rule calls it once in
 * `create`.
 */
export function filePathOf(
  context: Readonly<{ filename: string; cwd: string }>,
): FilePath {
  return classifyFilePath(context.filename, context.cwd);
}
