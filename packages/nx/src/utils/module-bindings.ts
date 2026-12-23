import {
  applyChangesToString,
  ChangeType,
  type StringChange,
  type Tree,
} from '@nx/devkit';

/**
 * What {@link addBinding} did to a module: `added` — the imports and the
 * `bind` statement were written; `present` — a binding for the token is
 * already there and nothing was written; `unrecognised` — the module is
 * missing or not in the one shape the helper edits, and nothing was written
 * (ADR-0014).
 */
export type BindingResult = 'added' | 'present' | 'unrecognised';

export interface ModuleBinding {
  /** Every identifier `call` names, with the specifier it is imported from. */
  imports: ReadonlyArray<{ name: string; from: string }>;
  /** The statement from `bind` on, e.g. `bind(Foo.$).to(Bar).inSingletonScope();`. */
  call: string;
  /** The first argument of the `bind` call, e.g. `Foo.$` or `FooUseCase`. */
  token: string;
  /**
   * The class of `.to(<Target>)`, e.g. `AuthInterceptor`. When it is set,
   * `present` requires the same `.to(<target>)` in the chain of the matching
   * `bind(<token>)`, so a second class on a multi-bound token such as
   * `HttpInterceptor.$` (TD-0027) is added; without it, the token alone
   * decides (ADR-0014).
   */
  target?: string;
}

type EnsureTypescript = (typeof import('@nx/js/internal'))['ensureTypescript'];

/**
 * Loads `@nx/js`'s `ensureTypescript` across Nx major versions (ADR-0004).
 *
 * Nx >= 23 exposes it through the curated `@nx/js/internal` subpath. Nx 22
 * has no such subpath, but ships no `package.json` `exports` map either, so
 * it is required from its module path instead.
 */
export function loadEnsureTypescript(
  load: (id: string) => { ensureTypescript: EnsureTypescript } = require,
): EnsureTypescript {
  try {
    return load('@nx/js/internal').ensureTypescript;
  } catch {
    return load('@nx/js/src/utils/typescript/ensure-typescript')
      .ensureTypescript;
  }
}

// TypeScript is reached only through `ensureTypescript()` (ADR-0014,
// TD-0007); the node types are derived from what it returns.
export type Ts = ReturnType<EnsureTypescript>;
export type SourceFile = ReturnType<Ts['createSourceFile']>;
type Node = Parameters<Ts['forEachChild']>[0];
type Block = ReturnType<Ts['factory']['createBlock']>;
type NewExpression = ReturnType<Ts['factory']['createNewExpression']>;
type Callback =
  | ReturnType<Ts['factory']['createArrowFunction']>
  | ReturnType<Ts['factory']['createFunctionExpression']>;

const LOAD_OPTIONS = 'ContainerModuleLoadOptions';
const INVERSIFY = 'inversify';
const DEFAULT_PARAMETER = 'options';

/**
 * Appends one binding to the `ContainerModule` of `modulePath`, through the
 * TypeScript AST and with insertions only: the team's statements, imports and
 * comments are never removed, replaced or reordered. The imports, the
 * callback parameter (and its type import) and the statement are written
 * together in one `tree.write`, or not at all. Never formats the file: the
 * calling generator formats the tree last.
 */
export function addBinding(
  tree: Tree,
  modulePath: string,
  binding: ModuleBinding,
): BindingResult {
  const source = tree.read(modulePath, 'utf-8');
  if (source === null) {
    return 'unrecognised';
  }

  const ts = loadEnsureTypescript()();
  const sourceFile = ts.createSourceFile(
    modulePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );

  const callback = findCallback(ts, sourceFile);
  if (callback === undefined) {
    return 'unrecognised';
  }
  const body = callback.body;
  if (!ts.isBlock(body)) {
    return 'unrecognised';
  }

  if (hasBinding(ts, sourceFile, body, binding.token, binding.target)) {
    return 'present';
  }

  const imported = importedNames(ts, sourceFile);
  const importLines: string[] = [];
  const changes: StringChange[] = [];

  const [firstParameter] = callback.parameters;
  let parameterName = DEFAULT_PARAMETER;
  if (firstParameter === undefined) {
    const openParen = callback
      .getChildren(sourceFile)
      .find((child) => child.kind === ts.SyntaxKind.OpenParenToken);
    if (openParen === undefined) {
      return 'unrecognised';
    }
    const loadOptionsFrom = imported.get(LOAD_OPTIONS);
    if (loadOptionsFrom !== undefined && !loadOptionsFrom.has(INVERSIFY)) {
      return 'unrecognised';
    }
    if (loadOptionsFrom === undefined) {
      importLines.push(`import type { ${LOAD_OPTIONS} } from '${INVERSIFY}';`);
    }
    changes.push({
      type: ChangeType.Insert,
      index: openParen.getEnd(),
      text: `${DEFAULT_PARAMETER}: ${LOAD_OPTIONS}`,
    });
  } else if (ts.isIdentifier(firstParameter.name)) {
    parameterName = firstParameter.name.text;
  } else {
    return 'unrecognised';
  }

  const valueImports = plannedValueImports(imported, binding.imports);
  if (valueImports === undefined) {
    return 'unrecognised';
  }
  importLines.push(...valueImports);
  const importChange = importInsertion(ts, sourceFile, importLines);
  if (importChange !== undefined) {
    changes.push(importChange);
  }

  changes.push(
    statementInsertion(sourceFile, body, `${parameterName}.${binding.call}`),
  );

  tree.write(modulePath, applyChangesToString(source, changes));
  return 'added';
}

/**
 * Whether the `ContainerModule` of `modulePath` binds `token` (and, when
 * `target` is given, binds it `.to(<target>)`); `false` for a missing module
 * or one not in the shape {@link addBinding} edits. The module spec helper
 * asks it, so only this file parses a `*.module.ts` (ADR-0014).
 */
export function moduleBinds(
  tree: Tree,
  modulePath: string,
  token: string,
  target?: string,
): boolean {
  const source = tree.read(modulePath, 'utf-8');
  if (source === null) {
    return false;
  }
  const ts = loadEnsureTypescript()();
  const sourceFile = ts.createSourceFile(
    modulePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const callback = findCallback(ts, sourceFile);
  if (callback === undefined || !ts.isBlock(callback.body)) {
    return false;
  }
  return hasBinding(ts, sourceFile, callback.body, token, target);
}

/**
 * The first argument of every `bind(…)` / `<x>.bind(…)` call in the callback
 * of the `ContainerModule` of `modulePath`, as written, in source order and
 * each once (a multi-bound token such as `HttpInterceptor.$` is listed once);
 * `undefined` for a missing module or one not in the shape {@link addBinding}
 * edits. Comments are trivia, so the commented examples of the templates are
 * not listed. The workspace check reads a module's tokens through it, so only
 * this file parses a `*.module.ts` (ADR-0014). Reads only.
 */
export function moduleBoundTokens(
  tree: Tree,
  modulePath: string,
): string[] | undefined {
  const source = tree.read(modulePath, 'utf-8');
  if (source === null) {
    return undefined;
  }
  const ts = loadEnsureTypescript()();
  const sourceFile = ts.createSourceFile(
    modulePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const callback = findCallback(ts, sourceFile);
  if (callback === undefined || !ts.isBlock(callback.body)) {
    return undefined;
  }
  const tokens = new Set<string>();
  const visit = (node: Node): void => {
    if (ts.isCallExpression(node)) {
      const isBind = isBindCall(ts, node);
      const [first] = node.arguments;
      if (isBind && first !== undefined) {
        tokens.add(first.getText(sourceFile));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(callback.body);
  return [...tokens];
}

/**
 * The `import { <name> } from '<from>';` lines `imports` still need, every name
 * being used as a value; `undefined` when a name is already imported only as a
 * type or from another specifier, or planned twice from two specifiers: the
 * caller then reports `unrecognised` and writes nothing (ADR-0014).
 */
export function plannedValueImports(
  imported: ReadonlyMap<string, ReadonlyMap<string, boolean>>,
  imports: ReadonlyArray<{ name: string; from: string }>,
): string[] | undefined {
  const lines: string[] = [];
  const planned = new Map<string, string>();
  for (const { name, from } of imports) {
    const already = imported.get(name);
    if (already !== undefined) {
      // The statement uses every name as a value: a type-only import of it
      // would leave a module that does not compile (TS1361), and upgrading the
      // team's import would replace a line, not insert one.
      if (already.get(from) !== true) {
        return undefined;
      }
      continue;
    }
    const plannedFrom = planned.get(name);
    if (plannedFrom !== undefined) {
      if (plannedFrom !== from) {
        return undefined;
      }
      continue;
    }
    planned.set(name, from);
    lines.push(`import { ${name} } from '${from}';`);
  }
  return lines;
}

/**
 * The insertion of `lines` after the file's last import, or at its top when it
 * has none; `undefined` when there is nothing to insert.
 */
export function importInsertion(
  ts: Ts,
  sourceFile: SourceFile,
  lines: readonly string[],
): StringChange | undefined {
  if (lines.length === 0) {
    return undefined;
  }
  const lastImport = sourceFile.statements
    .filter((statement) => ts.isImportDeclaration(statement))
    .at(-1);
  return lastImport === undefined
    ? { type: ChangeType.Insert, index: 0, text: `${lines.join('\n')}\n\n` }
    : {
        type: ChangeType.Insert,
        index: lastImport.getEnd(),
        text: `\n${lines.join('\n')}`,
      };
}

/**
 * The callback of the file's one `new ContainerModule(…)`, when it is an
 * arrow function or a function expression; `undefined` for zero or several
 * modules or a callback of another kind (passed by reference, missing).
 */
function findCallback(ts: Ts, sourceFile: SourceFile): Callback | undefined {
  const modules: NewExpression[] = [];
  const visit = (node: Node): void => {
    if (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'ContainerModule'
    ) {
      modules.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);

  if (modules.length !== 1) {
    return undefined;
  }
  const argument = modules[0].arguments?.[0];
  if (
    argument !== undefined &&
    (ts.isArrowFunction(argument) || ts.isFunctionExpression(argument))
  ) {
    return argument;
  }
  return undefined;
}

/** A call `bind(…)` or `<x>.bind(…)`. */
function isBindCall(
  ts: Ts,
  call: ReturnType<Ts['factory']['createCallExpression']>,
): boolean {
  const callee = call.expression;
  return (
    (ts.isIdentifier(callee) && callee.text === 'bind') ||
    (ts.isPropertyAccessExpression(callee) && callee.name.text === 'bind')
  );
}

/**
 * Whether the callback body holds a call `bind(<token>…)` or
 * `<x>.bind(<token>…)` and, when `target` is given, a `.to(<target>)` in the
 * chain of that call. Comments are trivia, not nodes, so the commented
 * examples of the templates never match.
 */
function hasBinding(
  ts: Ts,
  sourceFile: SourceFile,
  body: Block,
  token: string,
  target?: string,
): boolean {
  let found = false;
  const visit = (node: Node): void => {
    if (found) {
      return;
    }
    if (ts.isCallExpression(node)) {
      const isBind = isBindCall(ts, node);
      const [first] = node.arguments;
      if (
        isBind &&
        first !== undefined &&
        first.getText(sourceFile) === token &&
        (target === undefined || chainBindsTo(ts, sourceFile, node, target))
      ) {
        found = true;
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(body);
  return found;
}

/**
 * Whether the method chain that starts at the `bind(…)` call `bind` holds a
 * call `.to(<target>)`: each step is a property access on the previous call,
 * itself called.
 */
function chainBindsTo(
  ts: Ts,
  sourceFile: SourceFile,
  bind: Node,
  target: string,
): boolean {
  let current: Node = bind;
  for (;;) {
    const access = current.parent;
    if (
      access === undefined ||
      !ts.isPropertyAccessExpression(access) ||
      access.expression !== current
    ) {
      return false;
    }
    const call = access.parent;
    if (
      call === undefined ||
      !ts.isCallExpression(call) ||
      call.expression !== access
    ) {
      return false;
    }
    const [first] = call.arguments;
    if (
      access.name.text === 'to' &&
      first !== undefined &&
      first.getText(sourceFile) === target
    ) {
      return true;
    }
    current = call;
  }
}

/**
 * Every local name the file imports (named, default or namespace, type-only
 * included), with the specifiers it is imported from; a specifier maps to
 * `true` when the name is imported from it as a value, `false` when only by
 * `import type` or `{ type X }`.
 */
export function importedNames(
  ts: Ts,
  sourceFile: SourceFile,
): Map<string, Map<string, boolean>> {
  const names = new Map<string, Map<string, boolean>>();
  const add = (name: string, from: string, typeOnly: boolean): void => {
    const specifiers = names.get(name) ?? new Map<string, boolean>();
    specifiers.set(from, specifiers.get(from) === true || !typeOnly);
    names.set(name, specifiers);
  };

  for (const statement of sourceFile.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      statement.importClause === undefined
    ) {
      continue;
    }
    const from = statement.moduleSpecifier.text;
    const { name, namedBindings, isTypeOnly } = statement.importClause;
    if (name !== undefined) {
      add(name.text, from, isTypeOnly);
    }
    if (namedBindings === undefined) {
      continue;
    }
    if (ts.isNamespaceImport(namedBindings)) {
      add(namedBindings.name.text, from, isTypeOnly);
    } else {
      for (const element of namedBindings.elements) {
        add(element.name.text, from, isTypeOnly || element.isTypeOnly);
      }
    }
  }
  return names;
}

/**
 * The insertion of `statement` on its own line after the last statement of
 * the body, with that statement's indentation; in an empty body, before the
 * closing brace with the indentation of the body's first non-blank line (a
 * template comment) or one level deeper than the brace.
 */
function statementInsertion(
  sourceFile: SourceFile,
  body: Block,
  statement: string,
): StringChange {
  const text = sourceFile.text;
  const closeBrace = body.getEnd() - 1;
  const last = body.statements.at(-1);

  if (last !== undefined) {
    const indent = lineIndent(text, lineStart(sourceFile, last.getStart()));
    const lineEnd = sourceFile.getLineEndOfPosition(last.getEnd());
    // A trailing comment on the statement's line stays with it, unless the
    // body closes on that line too.
    const index = lineEnd <= closeBrace ? lineEnd : last.getEnd();
    return { type: ChangeType.Insert, index, text: `\n${indent}${statement}` };
  }

  const openLine = sourceFile.getLineAndCharacterOfPosition(
    body.getStart(),
  ).line;
  const closeLine = sourceFile.getLineAndCharacterOfPosition(closeBrace).line;
  const closeIndent = lineIndent(text, lineStart(sourceFile, closeBrace));

  if (openLine === closeLine) {
    const outer = lineIndent(text, lineStart(sourceFile, body.getStart()));
    return {
      type: ChangeType.Insert,
      index: closeBrace,
      text: `\n${outer}  ${statement}\n${outer}`,
    };
  }

  const lineStarts = sourceFile.getLineStarts();
  let indent = `${closeIndent}  `;
  for (let line = openLine + 1; line < closeLine; line++) {
    const start = lineStarts[line];
    const lineIndentText = lineIndent(text, start);
    const end = sourceFile.getLineEndOfPosition(start);
    if (start + lineIndentText.length < end) {
      indent = lineIndentText;
      break;
    }
  }
  return {
    type: ChangeType.Insert,
    index: lineStart(sourceFile, closeBrace),
    text: `${indent}${statement}\n`,
  };
}

export function lineStart(sourceFile: SourceFile, position: number): number {
  const { line } = sourceFile.getLineAndCharacterOfPosition(position);
  return sourceFile.getLineStarts()[line];
}

/** The spaces and tabs at the start of the line beginning at `start`. */
export function lineIndent(text: string, start: number): string {
  let end = start;
  while (end < text.length && (text[end] === ' ' || text[end] === '\t')) {
    end++;
  }
  return text.slice(start, end);
}
