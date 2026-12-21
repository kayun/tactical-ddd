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

/**
 * The container and the kernel: what an application's composition root
 * imports as values (TD-0017, TD-0022). Both ship ESM only.
 */
const KERNEL_PACKAGES_PATTERN = `${CONTAINER_PACKAGES_PATTERN}|${CORE_PACKAGE}`;

/**
 * The `transformIgnorePatterns` entry that lets the container and the kernel
 * through: a superset of {@link CONTAINER_TRANSFORM_IGNORE_PATTERN}, so a
 * config that carries it loses nothing the workspace preset lets through.
 */
export const KERNEL_TRANSFORM_IGNORE_PATTERN = `node_modules/(?!(${KERNEL_PACKAGES_PATTERN})/)`;

/**
 * The `transform` key matching the container's and the kernel's own files.
 * The kernel's scope separator is written as the path separators of the key.
 */
export const KERNEL_TRANSFORM_PATTERN = `[\\\\/]node_modules[\\\\/](${CONTAINER_PACKAGES_PATTERN}|${CORE_PACKAGE.split('/').join('[\\\\/]')})[\\\\/].+\\\\.js$`;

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

const KERNEL_IGNORE_ENTRY = `
  // inversify 8 and ${CORE_PACKAGE} ship ESM only; jest runs CommonJS, so the
  // two packages the composition root imports are compiled by the transform
  // instead of being skipped with the rest of node_modules. The list replaces
  // the workspace preset's, which names the container only.
  transformIgnorePatterns: ['${KERNEL_TRANSFORM_IGNORE_PATTERN}'],`;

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
 * Written only into a config that has no `transformIgnorePatterns` and runs
 * on the workspace preset: a framework preset (`react-native`) brings its own
 * list, which an override would silently drop, so that case — and a
 * hand-written list without the container — is reported instead. Idempotent:
 * a config that already names the container is left alone.
 *
 * With `kernel` the config also lets `@tactical-ddd/core` through, for the
 * spec of code that loads the kernel as a value: a domain's `core`, an
 * infrastructure library, an application's composition root (ADR-0008).
 * The workspace preset keeps naming the container only, so the entry —
 * container and kernel, a superset of the preset's — is written into that
 * project's own config whatever the preset says. The cases reported without
 * `kernel` are reported with it, and a config
 * that already names the kernel is left alone.
 */
export function applyContainerJestTransform(
  tree: Tree,
  root: string,
  options: ContainerJestTransformOptions = {},
): GeneratorCallback | undefined {
  const kernel = options.kernel === true;
  const packages = kernel
    ? KERNEL_PACKAGES_PATTERN
    : CONTAINER_PACKAGES_PATTERN;
  const compiled = kernel ? `inversify and ${CORE_PACKAGE}` : 'inversify';
  const file = JEST_CONFIG_FILES.map((name) => `${root}/${name}`).find((path) =>
    tree.exists(path),
  );

  if (!file) {
    return undefined;
  }

  const content = tree.read(file, 'utf-8') ?? '';

  if (content.includes(kernel ? CORE_PACKAGE : CONTAINER_PACKAGES_PATTERN)) {
    return undefined;
  }

  if (content.includes('transformIgnorePatterns')) {
    warning(
      `${file} sets transformIgnorePatterns without the ${kernel ? 'container and kernel' : 'container'} packages. Add \`${packages}\` to its negative lookahead so jest compiles ${compiled} (ESM only) for its CommonJS runtime.`,
    );
    return undefined;
  }

  const onWorkspacePreset = WORKSPACE_PRESET.test(content);

  if (/preset:/.test(content) && !onWorkspacePreset) {
    warning(
      `${file} uses a framework jest preset that brings its own transformIgnorePatterns. Extend it with \`${packages}\` so jest compiles ${compiled} (ESM only) for its CommonJS runtime.`,
    );
    return undefined;
  }

  const preset = onWorkspacePreset
    ? ensureContainerJestPreset(tree)
    : 'no-preset';

  if (preset === 'own-patterns') {
    // Reported by `ensureContainerJestPreset`; a per-library override would
    // drop the workspace's own list for this library.
    if (kernel) {
      // That report names the container only, and this config needs the
      // kernel in the same list.
      warning(
        `${file} runs on that preset: add \`${CORE_PACKAGE}\` to the same negative lookahead so jest compiles the kernel (ESM only) too.`,
      );
    }
    return undefined;
  }

  const opening = CONFIG_OBJECT.exec(content);

  if (!opening) {
    warning(
      `${file} has no config object the generator recognises. Add \`transformIgnorePatterns: ['${kernel ? KERNEL_TRANSFORM_IGNORE_PATTERN : CONTAINER_TRANSFORM_IGNORE_PATTERN}']\` so jest compiles ${compiled} (ESM only) for its CommonJS runtime.`,
    );
    return undefined;
  }

  // The preset's list names the container only, so with `kernel` the entry is
  // this config's own even when the preset carries one.
  const ignoreEntry = kernel
    ? KERNEL_IGNORE_ENTRY
    : preset === 'names-container'
      ? ''
      : IGNORE_ENTRY;
  let next = insertAt(content, opening.index + opening[0].length, ignoreEntry);
  const babel = next.includes('babel-jest');

  if (babel) {
    const transform = /transform:\s*\{/.exec(next);

    if (!transform) {
      warning(
        `${file} transforms with babel-jest but declares no transform block. Add one with ${kernel ? `the container and ${CORE_PACKAGE}` : 'the container'} compiled by ${BABEL_PRESET_ENV_PACKAGE} (see the generated React features library) so jest can load ${compiled}.`,
      );
      return undefined;
    }

    next = insertAt(
      next,
      transform.index + transform[0].length,
      babelEntry(
        kernel ? KERNEL_TRANSFORM_PATTERN : CONTAINER_TRANSFORM_PATTERN,
      ),
    );
  }

  if (next === content) {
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
