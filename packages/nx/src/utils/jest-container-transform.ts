import {
  addDependenciesToPackageJson,
  type GeneratorCallback,
  type Tree,
} from '@nx/devkit';

import { CORE_PACKAGE } from './core-runtime';
import { declaredPackages } from './declared-packages';
import { warning } from './logger';

/** The packages jest must compile for its CommonJS runtime (TD-0017). */
const CONTAINER_PACKAGES_PATTERN = 'inversify|@inversifyjs';

/** The preset the babel-jest entry compiles the container with. */
export const BABEL_PRESET_ENV_PACKAGE = '@babel/preset-env';

/**
 * Range added to the *user's* workspace when it manages no preset yet — the
 * one `@nx/js` pins, so a workspace that already has it through `@nx/js` is
 * never asked for a second copy. A React workspace declares `@babel/core` and
 * `@babel/preset-react` of its own but not this preset, and `babel-jest`
 * resolves the entry's preset from the workspace root, where only a hoisting
 * package manager would find the transitive copy.
 */
export const BABEL_PRESET_ENV_VERSION = '^7.23.2';

/** The `transformIgnorePatterns` entry that lets the container through. */
export const CONTAINER_TRANSFORM_IGNORE_PATTERN = `node_modules/(?!(${CONTAINER_PACKAGES_PATTERN})/)`;

/** The `transform` key matching the container's own files. */
export const CONTAINER_TRANSFORM_PATTERN = `[\\\\/]node_modules[\\\\/](${CONTAINER_PACKAGES_PATTERN})[\\\\/].+\\\\.js$`;

/** The container's packages, one by one (see {@link CONTAINER_PACKAGES_PATTERN}). */
const CONTAINER_PACKAGES = ['inversify', '@inversifyjs'];

/**
 * The `transformIgnorePatterns` entry that lets the container and `extra`
 * through: a superset of {@link CONTAINER_TRANSFORM_IGNORE_PATTERN}, so a
 * config that carries it loses nothing the workspace preset lets through.
 */
export function transformIgnorePatternFor(extra: readonly string[]): string {
  return `node_modules/(?!(${[...CONTAINER_PACKAGES, ...extra].join('|')})/)`;
}

/**
 * The `transform` key matching the files of the container and of `extra`. A
 * package's scope separator is written as the path separators of the key.
 */
export function transformPatternFor(extra: readonly string[]): string {
  const names = [
    ...CONTAINER_PACKAGES,
    ...extra.map((name) => name.split('/').join('[\\\\/]')),
  ];
  return `[\\\\/]node_modules[\\\\/](${names.join('|')})[\\\\/].+\\\\.js$`;
}

/**
 * The container and the kernel: what an application's composition root
 * imports as values (TD-0017, TD-0022). Both ship ESM only.
 */
export const KERNEL_TRANSFORM_IGNORE_PATTERN = transformIgnorePatternFor([
  CORE_PACKAGE,
]);

/** The `transform` key matching the container's and the kernel's own files. */
export const KERNEL_TRANSFORM_PATTERN = transformPatternFor([CORE_PACKAGE]);

/**
 * Jest config file names: the ones `@nx/jest` writes, by jest major and
 * `--js`, and `jest.config.mjs`, which jest reads as well. The one list of
 * what counts as a jest configuration: whoever decides a project runs on jest
 * reads it from here, so every config found is one this file can edit.
 */
export const JEST_CONFIG_FILES = [
  'jest.config.cts',
  'jest.config.ts',
  'jest.config.cjs',
  'jest.config.js',
  'jest.config.mjs',
];

/** The workspace preset file names `@nx/jest` writes (`getPresetExt`). */
const JEST_PRESET_FILES = [
  'jest.preset.js',
  'jest.preset.cjs',
  'jest.preset.mjs',
];

/** A `preset:` that is the workspace's own `jest.preset.*`. */
const WORKSPACE_PRESET = /preset:\s*['"`][^'"`]*jest\.preset\.[cm]?[jt]s['"`]/;

/** The object a jest config or preset exports. */
const CONFIG_OBJECT = /(module\.exports\s*=\s*\{|export\s+default\s+\{)/;

const IGNORE_COMMENT = `// inversify 8 ships ESM only; jest runs CommonJS, so the container is compiled
  // by the transform instead of being skipped with the rest of node_modules.`;

const IGNORE_ENTRY = `
  ${IGNORE_COMMENT}
  transformIgnorePatterns: ['${CONTAINER_TRANSFORM_IGNORE_PATTERN}'],`;

/** `a`, `a and b`, `a, b and c`. */
const listed = (names: readonly string[]): string =>
  names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** The project's own list: the container and `extra`, compiled by jest. */
const ownIgnoreEntry = (extra: readonly string[]): string => `
  // ${listed(['inversify 8', ...extra])} ship ESM only; jest runs CommonJS, so the
  // packages this project loads as values are compiled by the transform
  // instead of being skipped with the rest of node_modules. The list replaces
  // the workspace preset's, which names the container only.
  transformIgnorePatterns: ['${transformIgnorePatternFor(extra)}'],`;

const babelEntry = (pattern: string): string => `
    // The container's modern syntax (private class members) is beyond the
    // framework babel preset; compile it for the current node instead. First
    // entry wins.
    '${pattern}': [
      'babel-jest',
      {
        babelrc: false,
        configFile: false,
        presets: [['${BABEL_PRESET_ENV_PACKAGE}', { targets: { node: 'current' } }]],
      },
    ],`;

/** What {@link applyContainerJestTransform} lets through besides the container. */
export interface ContainerJestTransformOptions {
  /**
   * Also lets `@tactical-ddd/core` through, for a project whose code may
   * load the kernel as a value: a domain's `core` (an entity, a resolver, an
   * `instanceof HttpError`), an infrastructure library (`HttpError`, a
   * `Loadable` constructor) and an application whose composition root
   * creates the `DomainEventBus` (TD-0022). The kernel ships ESM only, like
   * the container (ADR-0008).
   */
  kernel?: boolean;
  /**
   * Also lets a framework bindings package (`@tactical-ddd/react`, `vue`,
   * `lit`) through, for a `features` library whose hook, composable or
   * controller calls it as a value. The bindings ship ESM only and load the
   * kernel as a value themselves, so this implies `kernel` (ADR-0008).
   */
  bindings?: string;
}

/**
 * What the workspace's `jest.preset.*` says about the container after
 * {@link ensureContainerJestPreset}: it names the container (every library on
 * the preset inherits the pattern), there is no preset (each library carries
 * the pattern itself), or it has a `transformIgnorePatterns` of its own that
 * the generator does not rewrite (reported; nothing is written).
 */
export type ContainerJestPreset =
  | 'names-container'
  | 'no-preset'
  | 'own-patterns';

/**
 * Lets jest compile `inversify` for every library on the workspace preset
 * (TD-0017). inversify 8 ships ESM only; jest runs CommonJS and skips
 * `node_modules` by default, so the first spec that imports the facade or the
 * module fails with "Cannot use import statement outside a module". The
 * `transformIgnorePatterns` that lets the two packages through is written once,
 * into the `jest.preset.*` `@nx/jest` wrote for the workspace, as the last
 * entry of the exported object — after the `...nxPreset` spread, so it is
 * never overridden by it. Every library whose config runs on the preset
 * inherits the list; the per-library transform (`ts-jest`, `@swc/jest`)
 * already matches `.js` files and compiles the container from there.
 *
 * Idempotent: a preset that already names the container is left alone. A
 * preset with a `transformIgnorePatterns` of its own is reported, not
 * rewritten — the pattern it carries is the workspace's own choice.
 */
export function ensureContainerJestPreset(tree: Tree): ContainerJestPreset {
  const file = JEST_PRESET_FILES.find((name) => tree.exists(name));

  if (!file) {
    return 'no-preset';
  }

  const content = tree.read(file, 'utf-8') ?? '';

  if (content.includes(CONTAINER_PACKAGES_PATTERN)) {
    return 'names-container';
  }

  if (content.includes('transformIgnorePatterns')) {
    warning(
      `${file} sets transformIgnorePatterns without the container packages. Add \`${CONTAINER_PACKAGES_PATTERN}\` to its negative lookahead so jest compiles inversify (ESM only) for its CommonJS runtime.`,
    );
    return 'own-patterns';
  }

  const opening = CONFIG_OBJECT.exec(content);
  const closing = opening
    ? closingBraceIndex(content, opening.index + opening[0].length - 1)
    : undefined;

  if (!opening || closing === undefined) {
    warning(
      `${file} has no preset object the generator recognises. Add \`transformIgnorePatterns: ['${CONTAINER_TRANSFORM_IGNORE_PATTERN}']\` to it so jest compiles inversify (ESM only) for its CommonJS runtime.`,
    );
    return 'own-patterns';
  }

  // Appended as the last property: a spread earlier in the object (the Nx
  // preset) cannot override it, and a trailing comma is added when the entry
  // before it has none.
  const body = content.slice(opening.index + opening[0].length, closing);
  const trimmed = body.trimEnd();
  const separator = trimmed === '' || trimmed.endsWith(',') ? '' : ',';

  tree.write(
    file,
    `${content.slice(0, opening.index + opening[0].length)}${trimmed}${separator}
  ${IGNORE_COMMENT}
  transformIgnorePatterns: ['${CONTAINER_TRANSFORM_IGNORE_PATTERN}'],
${content.slice(closing)}`,
  );

  return 'names-container';
}

/**
 * Lets jest compile `inversify` for the generated library (TD-0017). The
 * workspace preset carries the `transformIgnorePatterns` entry
 * ({@link ensureContainerJestPreset}); a library whose config runs on that
 * preset needs nothing more for a `ts-jest`/`@swc/jest` transform. Only a
 * workspace without a preset gets the entry spliced into the library's own
 * `jest.config.{cts,ts,cjs,js,mjs}`.
 *
 * A `babel-jest` library (the React presets) also gets a transform entry of
 * its own for the container, because the framework preset cannot parse it;
 * the preset that entry names is declared in the workspace's `devDependencies`
 * when it manages none, and the install callback is returned.
 *
 * A config with a `transformIgnorePatterns` of its own — the one
 * `@nx/react-native` writes beside its `react-native` preset, or a
 * hand-written one — is extended when the list is one negative lookahead over
 * package names: the missing packages join its last group, and nothing the
 * list already lets through is lost. Any other list is reported, as is a
 * framework preset without a list of the config's own, which an override
 * would silently replace. Idempotent: a config that already names the
 * packages is left alone.
 *
 * With `kernel` the config also lets `@tactical-ddd/core` through, for the
 * spec of code that loads the kernel as a value: a domain's `core`, an
 * infrastructure library, an application's composition root. With
 * `bindings` it lets the kernel and that bindings package through, for a
 * `features` library (ADR-0008). The workspace preset keeps naming the
 * container only, so the entry — a superset of the preset's — is written into
 * that project's own config whatever the preset says.
 */
export function applyContainerJestTransform(
  tree: Tree,
  root: string,
  options: ContainerJestTransformOptions = {},
): GeneratorCallback | undefined {
  // Beyond the container: the kernel, and a bindings package with the kernel
  // it loads.
  const extra = [
    ...(options.kernel === true || options.bindings !== undefined
      ? [CORE_PACKAGE]
      : []),
    ...(options.bindings !== undefined ? [options.bindings] : []),
  ];
  const own = extra.length > 0;
  const packages = [...CONTAINER_PACKAGES, ...extra];
  const compiled = listed(['inversify', ...extra]);
  const file = JEST_CONFIG_FILES.map((name) => `${root}/${name}`).find((path) =>
    tree.exists(path),
  );

  if (!file) {
    return undefined;
  }

  const content = tree.read(file, 'utf-8') ?? '';

  if (
    content.includes(own ? extra[extra.length - 1] : CONTAINER_PACKAGES_PATTERN)
  ) {
    return undefined;
  }

  if (content.includes('transformIgnorePatterns')) {
    // A list of the config's own — the one a framework preset such as
    // `react-native` writes, or a hand-written one. A single negative
    // lookahead is extended with the missing packages; anything else is
    // reported, since rewriting it could change what the list means.
    const extended = extendOwnIgnorePattern(content, packages);

    if (extended === undefined) {
      warning(
        `${file} sets transformIgnorePatterns without the packages it needs. Add \`${packages.join('|')}\` to its negative lookahead so jest compiles ${compiled} (ESM only) for its CommonJS runtime.`,
      );
      return undefined;
    }

    if (extended === content) {
      return undefined;
    }

    return writeWithBabelEntry(tree, file, extended, extra, compiled);
  }

  const onWorkspacePreset = WORKSPACE_PRESET.test(content);

  if (/preset:/.test(content) && !onWorkspacePreset) {
    warning(
      `${file} uses a framework jest preset that brings its own transformIgnorePatterns. Extend it with \`${packages.join('|')}\` so jest compiles ${compiled} (ESM only) for its CommonJS runtime.`,
    );
    return undefined;
  }

  const preset = onWorkspacePreset
    ? ensureContainerJestPreset(tree)
    : 'no-preset';

  if (preset === 'own-patterns') {
    // Reported by `ensureContainerJestPreset`; a per-library override would
    // drop the workspace's own list for this library.
    if (own) {
      // That report names the container only, and this config needs the
      // other packages in the same list.
      warning(
        `${file} runs on that preset: add ${listed(extra.map((name) => `\`${name}\``))} to the same negative lookahead so jest compiles ${listed(extra)} (ESM only) too.`,
      );
    }
    return undefined;
  }

  const opening = CONFIG_OBJECT.exec(content);

  if (!opening) {
    warning(
      `${file} has no config object the generator recognises. Add \`transformIgnorePatterns: ['${own ? transformIgnorePatternFor(extra) : CONTAINER_TRANSFORM_IGNORE_PATTERN}']\` so jest compiles ${compiled} (ESM only) for its CommonJS runtime.`,
    );
    return undefined;
  }

  // The preset's list names the container only, so with any other package
  // the entry is this config's own even when the preset carries one.
  const ignoreEntry = own
    ? ownIgnoreEntry(extra)
    : preset === 'names-container'
      ? ''
      : IGNORE_ENTRY;

  return writeWithBabelEntry(
    tree,
    file,
    insertAt(content, opening.index + opening[0].length, ignoreEntry),
    extra,
    compiled,
    content,
  );
}

/**
 * Writes `next` into `file`, first giving a `babel-jest` config a transform
 * entry of its own for the container and `extra`: the framework babel preset
 * cannot parse the container's modern syntax. The preset that entry names is
 * declared in the workspace when it manages none, and the install callback is
 * returned. Nothing is written when `next` equals `original`.
 */
function writeWithBabelEntry(
  tree: Tree,
  file: string,
  next: string,
  extra: readonly string[],
  compiled: string,
  original?: string,
): GeneratorCallback | undefined {
  const babel = next.includes('babel-jest');

  if (babel) {
    const transform = /transform:\s*\{/.exec(next);

    if (!transform) {
      warning(
        `${file} transforms with babel-jest but declares no transform block. Add one with ${listed(['the container', ...extra])} compiled by ${BABEL_PRESET_ENV_PACKAGE} (see the generated React features library) so jest can load ${compiled}.`,
      );
      return undefined;
    }

    next = insertAt(
      next,
      transform.index + transform[0].length,
      babelEntry(
        extra.length > 0
          ? transformPatternFor(extra)
          : CONTAINER_TRANSFORM_PATTERN,
      ),
    );
  }

  if (next === original) {
    // The preset carries the pattern and the library's transform compiles the
    // container as it is: nothing to write.
    return undefined;
  }

  tree.write(file, next);

  // The entry names the preset by its package name, so the workspace has to
  // declare it — on the same terms as the container: only when it manages no
  // version yet, so a pin already in place is never bumped.
  if (
    !babel ||
    declaredPackages(tree)[BABEL_PRESET_ENV_PACKAGE] !== undefined
  ) {
    return undefined;
  }

  return addDependenciesToPackageJson(
    tree,
    {},
    { [BABEL_PRESET_ENV_PACKAGE]: BABEL_PRESET_ENV_VERSION },
  );
}

/**
 * Extends the config's own `transformIgnorePatterns` when it is one negative
 * lookahead over package names — `node_modules/(?!(a|b)/)`, the shape `@nx/jest`
 * and `@nx/react-native` write, optionally with a pnpm prefix group — by adding
 * the missing `packages` to its last group. Returns `undefined` when the list
 * holds anything else (several entries, a non-literal, another shape), which
 * the caller reports instead of rewriting.
 */
function extendOwnIgnorePattern(
  content: string,
  packages: readonly string[],
): string | undefined {
  const list =
    /transformIgnorePatterns:\s*\[\s*(['"`])(node_modules\/\(\?!.*\)\/\))\1\s*,?\s*\]/.exec(
      content,
    );

  if (!list || /transformIgnorePatterns/.test(content.slice(list.index + 1))) {
    return undefined;
  }

  const pattern = list[2];
  const missing = packages.filter(
    (name) =>
      !new RegExp(
        `[(|]${name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}[|)]`,
      ).test(pattern),
  );

  if (missing.length === 0) {
    return content;
  }

  // The last group closes right before the lookahead's `/)`.
  const extended = `${pattern.slice(0, -3)}|${missing.join('|')}${pattern.slice(-3)}`;
  const start = list.index + list[0].indexOf(pattern);

  return `${content.slice(0, start)}${extended}${content.slice(start + pattern.length)}`;
}

function insertAt(content: string, index: number, entry: string): string {
  return `${content.slice(0, index)}${entry}${content.slice(index)}`;
}

/** Index of the `}` closing the `{` at `open`, or `undefined` when unbalanced. */
function closingBraceIndex(content: string, open: number): number | undefined {
  let depth = 0;

  for (let index = open; index < content.length; index += 1) {
    const char = content[index];

    if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;

      if (depth === 0) {
        return index;
      }
    }
  }

  return undefined;
}
