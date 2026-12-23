import { joinPathFragments, type Tree, visitNotIgnoredFiles } from '@nx/devkit';
import { posix } from 'path';

import {
  loadEnsureTypescript,
  type SourceFile,
  type Ts,
} from '../../utils/module-bindings';
import type { CheckContext, ProjectContext } from './context';

/**
 * TypeScript source reading shared by the check's finding modules. Every file
 * is parsed into an AST through `ensureTypescript()` (ADR-0014), never matched
 * with a regular expression over its text, so a commented-out declaration or
 * call is never read as code. Reads only.
 */

/** Any node of a parsed file. */
export type SourceNode = Parameters<Ts['forEachChild']>[0];

let typescript: Ts | undefined;

/** The TypeScript module, loaded once per process. */
export function ts(): Ts {
  typescript ??= loadEnsureTypescript()();
  return typescript;
}

/** The AST of `path`, or `undefined` when the tree has no such file. */
export function parseSource(tree: Tree, path: string): SourceFile | undefined {
  const text = tree.read(path, 'utf-8');

  return text === null
    ? undefined
    : ts().createSourceFile(path, text, ts().ScriptTarget.Latest, true);
}

/** Calls `visit` on every node of the file, depth first. */
export function forEachNode(
  sourceFile: SourceFile,
  visit: (node: SourceNode) => void,
): void {
  const walk = (node: SourceNode): void => {
    visit(node);
    ts().forEachChild(node, walk);
  };

  walk(sourceFile);
}

/** A library project: by its type, or by a root under `libs/`. */
export function isLibrary(project: ProjectContext): boolean {
  return (
    project.projectType === 'library' ||
    (project.projectType === undefined && project.root.startsWith('libs/'))
  );
}

/** The project's source folder: `sourceRoot`, else `<root>/src`. */
export function sourceRootOf(project: ProjectContext): string {
  return project.sourceRoot ?? joinPathFragments(project.root, 'src');
}

/** The project's barrel, `<sourceRoot>/index.ts`. */
export function barrelOf(project: ProjectContext): string {
  return joinPathFragments(sourceRootOf(project), 'index.ts');
}

const SOURCE = /\.tsx?$/;
const NOT_SOURCE = /\.(?:spec|test)\.tsx?$|\.d\.ts$/;

/**
 * The project's TypeScript sources under its source folder, specs and
 * declaration files left out, without those of a project nested inside it;
 * sorted, so findings come out in a stable order.
 */
export function projectSources(
  tree: Tree,
  project: ProjectContext,
  context: CheckContext,
): string[] {
  const root = sourceRootOf(project);
  if (!tree.exists(root)) {
    return [];
  }

  const nested = [...context.projects.values()]
    .map((other) => other.root)
    .filter((other) => other.startsWith(`${project.root}/`));
  const files: string[] = [];

  visitNotIgnoredFiles(tree, root, (path) => {
    if (
      SOURCE.test(path) &&
      !NOT_SOURCE.test(path) &&
      !nested.some((other) => path.startsWith(`${other}/`))
    ) {
      files.push(path);
    }
  });

  return files.sort();
}

/** The file a relative specifier of `from` names: `.ts`, `.tsx` or `/index.ts`. */
export function resolveRelative(
  tree: Tree,
  from: string,
  specifier: string,
): string | undefined {
  const base = posix.normalize(
    posix.join(posix.dirname(from), specifier.replace(/\.[mc]?js$/, '')),
  );

  return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find(
    (candidate) => SOURCE.test(candidate) && tree.isFile(candidate),
  );
}

/** What a barrel makes public: the files it reaches and the names it exports. */
export interface BarrelExports {
  files: ReadonlySet<string>;
  names: ReadonlySet<string>;
}

/** Whether the statement carries the `export` modifier. */
function isExported(node: SourceNode): boolean {
  return (
    ts().canHaveModifiers(node) &&
    (ts()
      .getModifiers(node)
      ?.some((modifier) => modifier.kind === ts().SyntaxKind.ExportKeyword) ??
      false)
  );
}

/** The names a file declares with `export` (types, values and classes). */
function exportedDeclarations(sourceFile: SourceFile): string[] {
  const names: string[] = [];

  for (const statement of sourceFile.statements) {
    if (!isExported(statement)) {
      continue;
    }
    if (ts().isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts().isIdentifier(declaration.name)) {
          names.push(declaration.name.text);
        }
      }
    } else if (
      (ts().isTypeAliasDeclaration(statement) ||
        ts().isInterfaceDeclaration(statement) ||
        ts().isClassDeclaration(statement) ||
        ts().isFunctionDeclaration(statement) ||
        ts().isEnumDeclaration(statement)) &&
      statement.name !== undefined
    ) {
      names.push(statement.name.text);
    }
  }

  return names;
}

/**
 * The files and names reachable from the barrel at `index`: it follows
 * `export *` and `export { … } from` with a relative specifier, through every
 * file they reach, and stops at a package specifier. `export *` makes every
 * exported name of its target public; `export { a as b }` makes `b` public.
 */
export function barrelExports(tree: Tree, index: string): BarrelExports {
  const files = new Set<string>();
  const names = new Set<string>();

  const exportsOf = (path: string, visiting: Set<string>): string[] => {
    files.add(path);
    if (visiting.has(path)) {
      return [];
    }
    visiting.add(path);

    const sourceFile = parseSource(tree, path);
    if (sourceFile === undefined) {
      return [];
    }

    const found = exportedDeclarations(sourceFile);
    for (const statement of sourceFile.statements) {
      if (!ts().isExportDeclaration(statement)) {
        continue;
      }
      const specifier =
        statement.moduleSpecifier !== undefined &&
        ts().isStringLiteral(statement.moduleSpecifier)
          ? statement.moduleSpecifier.text
          : undefined;
      const target =
        specifier?.startsWith('.') === true
          ? resolveRelative(tree, path, specifier)
          : undefined;
      const clause = statement.exportClause;

      if (clause === undefined) {
        if (target !== undefined) {
          found.push(...exportsOf(target, visiting));
        }
      } else if (ts().isNamedExports(clause)) {
        if (target !== undefined) {
          exportsOf(target, visiting);
        }
        found.push(...clause.elements.map((element) => element.name.text));
      } else {
        found.push(clause.name.text);
        if (target !== undefined) {
          exportsOf(target, visiting);
        }
      }
    }

    return found;
  };

  if (tree.isFile(index)) {
    for (const name of exportsOf(index, new Set())) {
      names.add(name);
    }
  }

  return { files, names };
}

/** A class declaration with the names its `implements` clause lists. */
export interface ClassInfo {
  name: string;
  implements: readonly string[];
  node: SourceNode;
}

/** The named classes of a file, with the last segment of each `implements` type. */
export function classesOf(sourceFile: SourceFile): ClassInfo[] {
  const classes: ClassInfo[] = [];

  forEachNode(sourceFile, (node) => {
    if (!ts().isClassDeclaration(node) || node.name === undefined) {
      return;
    }
    const implemented = (node.heritageClauses ?? [])
      .filter((clause) => clause.token === ts().SyntaxKind.ImplementsKeyword)
      .flatMap((clause) =>
        clause.types.map((type) =>
          ts().isPropertyAccessExpression(type.expression)
            ? type.expression.name.text
            : type.expression.getText(sourceFile),
        ),
      );

    classes.push({ name: node.name.text, implements: implemented, node });
  });

  return classes;
}

/** Whether `path` is `root` or lies under it. */
export function isUnder(path: string, root: string): boolean {
  return path === root || path.startsWith(`${root}/`);
}

/** The project whose root holds `path`; the deepest root wins. */
export function owningProject(
  path: string,
  context: CheckContext,
): ProjectContext | undefined {
  let owner: ProjectContext | undefined;

  for (const project of context.projects.values()) {
    if (
      isUnder(path, project.root) &&
      (owner === undefined || project.root.length > owner.root.length)
    ) {
      owner = project;
    }
  }

  return owner;
}

/**
 * The project an import specifier of `from` names: a relative path by the
 * project that holds its target, a root tsconfig alias by the project that
 * holds its barrel, else a `package.json` name.
 */
export function projectOfSpecifier(
  from: string,
  specifier: string,
  context: CheckContext,
): ProjectContext | undefined {
  if (specifier.startsWith('.')) {
    return owningProject(
      posix.normalize(posix.join(posix.dirname(from), specifier)),
      context,
    );
  }

  for (const [barrel, alias] of context.aliases) {
    if (alias === specifier) {
      return owningProject(barrel, context);
    }
  }

  return [...context.projects.values()].find(
    (project) => project.manifestName === specifier,
  );
}
