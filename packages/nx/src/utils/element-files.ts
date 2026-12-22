import {
  type Tree,
  generateFiles,
  joinPathFragments,
  names,
  OverwriteStrategy,
} from '@nx/devkit';
import { posix } from 'path';

import { ModuleFormat } from '../types';
import { libraryExists } from './library-exist';
import { info, warning } from './logger';
import { resolveLibraryModuleFormat } from './resolve-module-format';

/**
 * The options every element generator shares: the context it adds to and the
 * element's name. Each element generator's `schema.d.ts` extends it.
 */
export interface ElementGeneratorSchema {
  domain: string;
  name: string;
}

/** A kebab-case file name: no path separator, dot, quote or space. */
const ELEMENT_FILE_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/**
 * The file and class names of an element, from its `name` option. The file
 * name lands in a tree path and in generated import specifiers, so a name that
 * does not normalise to plain kebab-case (`../x`, `a/b`, `a'b`) is rejected
 * before anything is written.
 */
export function elementNames(name: string): {
  fileName: string;
  className: string;
} {
  const { fileName, className } = names(name);
  if (!ELEMENT_FILE_NAME.test(fileName)) {
    throw new Error(
      `"${name}" is not a valid element name: use letters and digits in ` +
        `kebab-case or PascalCase, e.g. place-order or PlaceOrder.`,
    );
  }

  return { fileName, className };
}

/** What {@link writeElementFile} did with the file. */
export type ElementFileResult = 'written' | 'kept';

/**
 * Writes an element's file unless one is already there: an element generator
 * only adds to a layer and never overwrites (TD-0007). A kept file is logged.
 */
export function writeElementFile(
  tree: Tree,
  path: string,
  content: string,
): ElementFileResult {
  if (tree.exists(path)) {
    logKept(path);
    return 'kept';
  }

  tree.write(path, content);
  return 'written';
}

/**
 * Renders the EJS templates of `templateDir` into `targetDir` with
 * `generateFiles`, never over an existing file: an element generator only adds
 * to a layer (TD-0007). `targets` are the tree paths the templates render to;
 * each one that exists is kept, logged and reported `kept`, the others
 * `written`.
 */
export function generateElementFiles(
  tree: Tree,
  templateDir: string,
  targetDir: string,
  substitutions: Record<string, unknown>,
  targets: readonly string[],
): Map<string, ElementFileResult> {
  const results = new Map<string, ElementFileResult>();
  for (const target of targets) {
    const kept = tree.exists(target);
    if (kept) {
      logKept(target);
    }
    results.set(target, kept ? 'kept' : 'written');
  }

  generateFiles(tree, templateDir, targetDir, substitutions, {
    overwriteStrategy: OverwriteStrategy.KeepExisting,
  });
  return results;
}

/** The one sentence both writers log for a file they leave as it is. */
function logKept(path: string): void {
  info(`${path} exists; kept as it is.`);
}

/** What {@link ensureBarrelExport} did with the barrel. */
export type BarrelExportResult = 'added' | 'present' | 'missing';

/**
 * Appends `export * from '<specifier>';` to a library's barrel unless the
 * barrel already exports that specifier. In an ESM library a specifier with no
 * extension gets the `.js` suffix. A missing barrel is not created: the line
 * to add is logged instead (TD-0007).
 */
export function ensureBarrelExport(
  tree: Tree,
  barrelPath: string,
  specifier: string,
): BarrelExportResult {
  const resolved = withModuleSuffix(tree, barrelPath, specifier);
  const line = `export * from '${resolved}';`;

  if (!tree.exists(barrelPath)) {
    warning(`${barrelPath} does not exist; add this line to it: ${line}`);
    return 'missing';
  }

  const text = tree.read(barrelPath, 'utf-8') ?? '';
  const bare = resolved.endsWith('.js') ? resolved.slice(0, -3) : resolved;
  const candidates = [bare, `${bare}.js`];
  const present = candidates.some(
    (candidate) =>
      text.includes(`from '${candidate}'`) ||
      text.includes(`from "${candidate}"`),
  );
  if (present) {
    return 'present';
  }

  const separator = text.length === 0 || text.endsWith('\n') ? '' : '\n';
  tree.write(barrelPath, `${text}${separator}${line}\n`);
  return 'added';
}

const MODULE_EXTENSION = /\.(?:[cm]?js|[cm]?ts|json)$/;

/** Adds `.js` to an extensionless relative specifier when the library is ESM. */
function withModuleSuffix(
  tree: Tree,
  barrelPath: string,
  specifier: string,
): string {
  // Element files carry dotted roles (`place-order.use-case`), so only a real
  // module extension counts as one.
  // A package specifier is resolved by its manifest and takes no suffix.
  if (!specifier.startsWith('.') || MODULE_EXTENSION.test(specifier)) {
    return specifier;
  }

  const root = projectRootOf(tree, barrelPath);
  if (
    root !== undefined &&
    resolveLibraryModuleFormat(tree, root) === ModuleFormat.EsModule
  ) {
    return `${specifier}.js`;
  }

  return specifier;
}

/** The nearest ancestor directory of `path` that holds a library manifest. */
function projectRootOf(tree: Tree, path: string): string | undefined {
  let directory = posix.dirname(joinPathFragments(path));

  while (directory !== '.' && directory !== '/' && directory !== '') {
    if (libraryExists(tree, directory)) {
      return directory;
    }
    directory = posix.dirname(directory);
  }

  return undefined;
}
