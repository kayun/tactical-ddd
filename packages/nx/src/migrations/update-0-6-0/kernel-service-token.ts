import {
  applyChangesToString,
  ChangeType,
  formatFiles,
  getProjects,
  joinPathFragments,
  normalizePath,
  readJson,
  visitNotIgnoredFiles,
  type StringChange,
  type Tree,
} from '@nx/devkit';

import { CORE_PACKAGE, coreVersion } from '../../utils/core-runtime';
import { declarePackage } from '../../utils/declare-dependencies';
import { info, warning } from '../../utils/logger';
import { loadEnsureTypescript } from '../../utils/module-bindings';

// TypeScript is reached only through `ensureTypescript()` (ADR-0014,
// TD-0007); the node types are derived from what it returns.
type Ts = ReturnType<ReturnType<typeof loadEnsureTypescript>>;
type SourceFile = ReturnType<Ts['createSourceFile']>;
type Node = Parameters<Ts['forEachChild']>[0];
type Identifier = ReturnType<Ts['factory']['createIdentifier']>;
type ImportDeclaration = ReturnType<Ts['factory']['createImportDeclaration']>;
type ImportSpecifier = ReturnType<Ts['factory']['createImportSpecifier']>;

const TD_0017 = '[TD-0017]';
const INVERSIFY = 'inversify';
const IDENTIFIER = 'ServiceIdentifier';
const TOKEN = 'ServiceToken';

/**
 * The libraries whose tokens TD-0017 types with the kernel's `ServiceToken`:
 * every domain and shared library, so a port in `core` and the shared
 * infrastructure's config port move with `contracts` and `ports`.
 */
const TOKEN_LIBRARY_TAGS: readonly string[] = ['scope:domain', 'scope:shared'];

/** A module specifier naming the container package or one of its entry points. */
const CONTAINER_SPECIFIER = /['"]inversify(?:\/[^'"]*)?['"]/;

const SOURCE_EXTENSIONS = /\.(?:ts|tsx|mts|cts)$/;

const inNodeModules = (file: string): boolean =>
  file.split('/').includes('node_modules');

function parse(ts: Ts, path: string, source: string): SourceFile {
  return ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    /\.tsx$/.test(path) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
}

/** The module an import declaration names, or `undefined` for a computed one. */
function moduleOf(ts: Ts, declaration: ImportDeclaration): string | undefined {
  return ts.isStringLiteral(declaration.moduleSpecifier)
    ? declaration.moduleSpecifier.text
    : undefined;
}

/** The named imports of a declaration, or `undefined` for a default or namespace one. */
function namedImports(
  ts: Ts,
  declaration: ImportDeclaration,
): readonly ImportSpecifier[] | undefined {
  const bindings = declaration.importClause?.namedBindings;
  return bindings !== undefined && ts.isNamedImports(bindings)
    ? bindings.elements
    : undefined;
}

/** `Name` imported unaliased by `specifier`. */
const importsUnaliased = (specifier: ImportSpecifier, name: string): boolean =>
  specifier.propertyName === undefined && specifier.name.text === name;

/** Every identifier of a file named `name`, outside JSDoc. */
function identifiersNamed(
  ts: Ts,
  sourceFile: SourceFile,
  name: string,
): Identifier[] {
  const found: Identifier[] = [];
  const visit = (node: Node): void => {
    if (ts.isIdentifier(node) && node.text === name) {
      found.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

/** `ServiceIdentifier` as the type of an `… as ServiceIdentifier<…>` cast. */
function isTokenCast(ts: Ts, identifier: Identifier): boolean {
  const reference = identifier.parent;
  return (
    ts.isTypeReferenceNode(reference) &&
    reference.typeName === identifier &&
    ts.isAsExpression(reference.parent) &&
    reference.parent.type === reference
  );
}

/** The `import type { ServiceIdentifier } from 'inversify'` of a file, unaliased and type-only. */
function containerImport(
  ts: Ts,
  sourceFile: SourceFile,
): { declaration: ImportDeclaration; specifier: ImportSpecifier } | undefined {
  for (const statement of sourceFile.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      moduleOf(ts, statement) !== INVERSIFY
    ) {
      continue;
    }
    const specifier = namedImports(ts, statement)?.find((element) =>
      importsUnaliased(element, IDENTIFIER),
    );
    if (
      specifier !== undefined &&
      (statement.importClause?.isTypeOnly === true || specifier.isTypeOnly)
    ) {
      return { declaration: statement, specifier };
    }
  }
  return undefined;
}

/** The kernel imports of a file, the type-only ones first. */
function kernelImports(ts: Ts, sourceFile: SourceFile): ImportDeclaration[] {
  return sourceFile.statements
    .filter(
      (statement): statement is ImportDeclaration =>
        ts.isImportDeclaration(statement) &&
        moduleOf(ts, statement) === CORE_PACKAGE,
    )
    .sort(
      (a, b) =>
        Number(b.importClause?.isTypeOnly === true) -
        Number(a.importClause?.isTypeOnly === true),
    );
}

/** The span to delete for one line: through its line break, and a blank line it would leave at the top. */
function lineSpan(
  source: string,
  start: number,
  end: number,
): { start: number; end: number } {
  let to = end;
  const breakAt = /^\r?\n/.exec(source.slice(to));
  if (breakAt) {
    to += breakAt[0].length;
    const before = source.slice(0, start);
    if (before.trim() === '' || /\n\r?\n$/.test(before)) {
      const blank = /^[ \t]*\r?\n/.exec(source.slice(to));
      if (blank) {
        to += blank[0].length;
      }
    }
  }
  return { start, end: to };
}

const deletion = (start: number, end: number): StringChange => ({
  type: ChangeType.Delete,
  start,
  length: end - start,
});

const insertion = (index: number, text: string): StringChange => ({
  type: ChangeType.Insert,
  index,
  text,
});

/**
 * The file with its token casts typed by the kernel's `ServiceToken`, or
 * `undefined` when it uses `ServiceIdentifier` for anything else (or names a
 * `ServiceToken` of its own) and is left as it is.
 */
function retype(ts: Ts, path: string, source: string): string | undefined {
  const sourceFile = parse(ts, path, source);
  const imported = containerImport(ts, sourceFile);
  if (imported === undefined) {
    return undefined;
  }

  const casts = identifiersNamed(ts, sourceFile, IDENTIFIER).filter(
    (identifier) => identifier !== imported.specifier.name,
  );
  if (casts.length === 0 || !casts.every((cast) => isTokenCast(ts, cast))) {
    return undefined;
  }

  const kernel = kernelImports(ts, sourceFile);
  const kernelToken = kernel.some((declaration) =>
    (namedImports(ts, declaration) ?? []).some((element) =>
      importsUnaliased(element, TOKEN),
    ),
  );
  // A `ServiceToken` of the file's own, or the kernel's under another name:
  // a rename would change what the cast means.
  if (!kernelToken && identifiersNamed(ts, sourceFile, TOKEN).length > 0) {
    return undefined;
  }

  const changes: StringChange[] = [];
  const { declaration, specifier } = imported;
  const elements = namedImports(ts, declaration) ?? [];
  const onlySpecifier =
    elements.length === 1 && declaration.importClause?.name === undefined;

  // Where the kernel's `ServiceToken` comes from: already imported, merged
  // into a named kernel import, or a new import in place of the container's.
  const target = kernelToken
    ? undefined
    : kernel.find(
        (candidate) => (namedImports(ts, candidate) ?? []).length > 0,
      );
  const quote = declaration.moduleSpecifier.getText(sourceFile).charAt(0);
  const newImport = `import type { ${TOKEN} } from ${quote}${CORE_PACKAGE}${quote};`;
  const replaceDeclaration = !kernelToken && target === undefined;

  if (onlySpecifier) {
    const start = declaration.getStart(sourceFile);
    if (replaceDeclaration) {
      changes.push(
        deletion(start, declaration.getEnd()),
        insertion(start, newImport),
      );
    } else {
      const span = lineSpan(source, start, declaration.getEnd());
      changes.push(deletion(span.start, span.end));
    }
  } else {
    if (elements.length === 1) {
      // `import inversify, { type ServiceIdentifier }`: the default stays.
      const clause = declaration.importClause;
      const named = clause?.namedBindings;
      if (clause?.name !== undefined && named !== undefined) {
        changes.push(deletion(clause.name.getEnd(), named.getEnd()));
      }
    } else {
      const index = elements.indexOf(specifier);
      changes.push(
        index < elements.length - 1
          ? deletion(
              specifier.getStart(sourceFile),
              elements[index + 1].getStart(sourceFile),
            )
          : deletion(elements[index - 1].getEnd(), specifier.getEnd()),
      );
    }
    if (replaceDeclaration) {
      changes.push(
        insertion(declaration.getStart(sourceFile), `${newImport}\n`),
      );
    }
  }

  if (target !== undefined) {
    const targetElements = namedImports(ts, target) ?? [];
    const last = targetElements[targetElements.length - 1];
    const typeOnly = target.importClause?.isTypeOnly === true;
    changes.push(
      insertion(last.getEnd(), typeOnly ? `, ${TOKEN}` : `, type ${TOKEN}`),
    );
  }

  for (const cast of casts) {
    const start = cast.getStart(sourceFile);
    changes.push(deletion(start, cast.getEnd()), insertion(start, TOKEN));
  }

  return applyChangesToString(source, changes);
}

/** Whether a library's manifest declares the container package. */
function declaresContainer(tree: Tree, root: string): boolean {
  const manifest = joinPathFragments(root, 'package.json');
  if (!tree.exists(manifest)) {
    return false;
  }
  const pkg = readJson<{
    dependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
  }>(tree, manifest);
  return (
    pkg.dependencies?.[INVERSIFY] !== undefined ||
    pkg.peerDependencies?.[INVERSIFY] !== undefined
  );
}

/**
 * Types the DI tokens of the workspace's libraries with the kernel's
 * `ServiceToken<T>` (TD-0017, 0.6.0). In every file of a project tagged
 * `scope:domain` or `scope:shared` (its `contracts`, `ports`, a port in
 * `core`, the shared infrastructure's config port), an `import type {
 * ServiceIdentifier } from 'inversify'` used only as the type of `… as
 * ServiceIdentifier<…>` casts becomes `import type { ServiceToken } from
 * '@tactical-ddd/core'` (merged into a named import of the kernel the file
 * already has) and the casts `as ServiceToken<…>`. A file that uses
 * `ServiceIdentifier` otherwise is logged and left as it is. A project with a
 * rewritten file gets `@tactical-ddd/core` declared in its manifest when it
 * lacks it; `inversify` stays declared, as the generators keep it (TD-0017),
 * and a project none of whose files imports it any more is logged with the
 * `nx lint --fix` that removes it. Edits go through the TypeScript AST
 * (ADR-0014); a rewritten file no longer names `ServiceIdentifier`, so a
 * second run changes nothing.
 */
export default async function kernelServiceToken(tree: Tree): Promise<void> {
  const ts = loadEnsureTypescript()();
  const seen = new Set<string>();

  const projects = [...getProjects(tree)]
    .map(([name, project]) => ({ ...project, name }))
    .filter((project) =>
      (project.tags ?? []).some((tag) => TOKEN_LIBRARY_TAGS.includes(tag)),
    )
    .sort(
      (a, b) => b.root.length - a.root.length || a.root.localeCompare(b.root),
    );

  for (const project of projects) {
    let rewritten = false;
    let importsContainer = false;
    visitNotIgnoredFiles(tree, project.root, (path) => {
      const file = normalizePath(path);
      if (
        seen.has(file) ||
        !SOURCE_EXTENSIONS.test(file) ||
        inNodeModules(file)
      ) {
        return;
      }
      seen.add(file);

      const source = tree.read(file, 'utf-8');
      if (source === null || !source.includes(IDENTIFIER)) {
        importsContainer ||=
          source !== null && CONTAINER_SPECIFIER.test(source);
        return;
      }
      const next = retype(ts, file, source);
      importsContainer ||= CONTAINER_SPECIFIER.test(next ?? source);
      if (next === undefined) {
        // Only a comment names it: nothing to type.
        if (
          identifiersNamed(ts, parse(ts, file, source), IDENTIFIER).length > 0
        ) {
          warning(
            `${TD_0017} ${file} uses ${IDENTIFIER} outside a token cast; left as it is. Type its tokens \`as ${TOKEN}<…>\` from ${CORE_PACKAGE} by hand.`,
          );
        }
        return;
      }
      tree.write(file, next);
      rewritten = true;
      info(
        `${TD_0017} ${file}: typed its tokens with ${TOKEN} from ${CORE_PACKAGE}.`,
      );
    });

    if (rewritten) {
      const range = coreVersion(tree);
      if (declarePackage(tree, project.root, CORE_PACKAGE, range)) {
        info(
          `${TD_0017} Declared ${CORE_PACKAGE}@${range} in ${joinPathFragments(project.root, 'package.json')}.`,
        );
      }
      if (!importsContainer && declaresContainer(tree, project.root)) {
        info(
          `${TD_0017} No file of ${project.name} imports ${INVERSIFY} any more; its declaration in ${joinPathFragments(project.root, 'package.json')} is kept. \`nx lint ${project.name} --fix\` removes it.`,
        );
      }
    }
  }

  await formatFiles(tree);
}
