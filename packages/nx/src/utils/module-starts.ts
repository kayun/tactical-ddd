import {
  applyChangesToString,
  ChangeType,
  type StringChange,
  type Tree,
} from '@nx/devkit';

import {
  type BindingResult,
  importedNames,
  importInsertion,
  lineIndent,
  lineStart,
  loadEnsureTypescript,
  plannedValueImports,
  type SourceFile,
  type Ts,
} from './module-bindings';

/** The `stops` list a start hook collects its disposers in (TD-0017). */
const STOPS = 'stops';

export interface ModuleStart {
  /** The exported start hook, e.g. `startBilling`. */
  hook: string;
  /** Every identifier the statement names, with the specifier it is imported from. */
  imports: ReadonlyArray<{ name: string; from: string }>;
  /** The class resolved and started, e.g. `OrderPlacedEventHandler`. */
  target: string;
}

type Node = Parameters<Ts['forEachChild']>[0];
type Block = ReturnType<Ts['factory']['createBlock']>;
type Statement = Block['statements'][number];

/**
 * Appends `stops.push(<container>.get(<target>).start());` to the start hook
 * `hook` of `modulePath` (`export const start<Name> = (container) => { … }`,
 * TD-0017, TD-0022), through the TypeScript AST and with insertions only, as
 * `addBinding` edits the module (ADR-0014): after the last `stops.push(…)` of
 * the hook's body, else after the `stops` declaration. The imports and the
 * statement are written in one `tree.write`, or not at all. `present` when the
 * body already calls `.get(<target>)`; `unrecognised` — nothing written — when
 * the module is missing or the hook is not in that shape. Never throws and
 * never formats.
 */
export function addStart(
  tree: Tree,
  modulePath: string,
  start: ModuleStart,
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

  const hook = findHook(ts, sourceFile, start.hook);
  if (hook === undefined) {
    return 'unrecognised';
  }
  const { body, container } = hook;

  if (getsTarget(ts, sourceFile, body, start.target)) {
    return 'present';
  }

  const stopsIndex = body.statements.findIndex((statement) =>
    declaresStops(ts, statement),
  );
  if (stopsIndex === -1) {
    return 'unrecognised';
  }
  const anchor =
    body.statements
      .slice(stopsIndex + 1)
      .filter((statement) => pushesStop(ts, statement))
      .at(-1) ?? body.statements[stopsIndex];

  const importLines = plannedValueImports(
    importedNames(ts, sourceFile),
    start.imports,
  );
  if (importLines === undefined) {
    return 'unrecognised';
  }

  const changes: StringChange[] = [];
  const importChange = importInsertion(ts, sourceFile, importLines);
  if (importChange !== undefined) {
    changes.push(importChange);
  }
  changes.push(
    insertionAfter(
      sourceFile,
      body,
      anchor,
      `${STOPS}.push(${container}.get(${start.target}).start());`,
    ),
  );

  tree.write(modulePath, applyChangesToString(source, changes));
  return 'added';
}

/**
 * The block body and the container parameter's name of the exported
 * `const <name> = (<container>…) => { … }` (or a function expression);
 * `undefined` for any other shape.
 */
function findHook(
  ts: Ts,
  sourceFile: SourceFile,
  name: string,
): { body: Block; container: string } | undefined {
  for (const statement of sourceFile.statements) {
    if (
      !ts.isVariableStatement(statement) ||
      !(statement.modifiers ?? []).some(
        (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
      )
    ) {
      continue;
    }
    for (const declaration of statement.declarationList.declarations) {
      if (
        !ts.isIdentifier(declaration.name) ||
        declaration.name.text !== name
      ) {
        continue;
      }
      const initializer = declaration.initializer;
      if (
        initializer === undefined ||
        !(
          ts.isArrowFunction(initializer) ||
          ts.isFunctionExpression(initializer)
        )
      ) {
        return undefined;
      }
      const [parameter] = initializer.parameters;
      if (
        parameter === undefined ||
        !ts.isIdentifier(parameter.name) ||
        !ts.isBlock(initializer.body)
      ) {
        return undefined;
      }
      return { body: initializer.body, container: parameter.name.text };
    }
  }
  return undefined;
}

/** Whether the statement is `const stops… = …`. */
function declaresStops(ts: Ts, statement: Statement): boolean {
  return (
    ts.isVariableStatement(statement) &&
    statement.declarationList.declarations.some(
      (declaration) =>
        ts.isIdentifier(declaration.name) && declaration.name.text === STOPS,
    )
  );
}

/** Whether the statement is `stops.push(…);`. */
function pushesStop(ts: Ts, statement: Statement): boolean {
  if (
    !ts.isExpressionStatement(statement) ||
    !ts.isCallExpression(statement.expression)
  ) {
    return false;
  }
  const callee = statement.expression.expression;
  return (
    ts.isPropertyAccessExpression(callee) &&
    ts.isIdentifier(callee.expression) &&
    callee.expression.text === STOPS &&
    callee.name.text === 'push'
  );
}

/**
 * Whether the body holds a call `<x>.get(<target>)`. Comments are trivia, not
 * nodes, so a commented example never matches.
 */
function getsTarget(
  ts: Ts,
  sourceFile: SourceFile,
  body: Block,
  target: string,
): boolean {
  let found = false;
  const visit = (node: Node): void => {
    if (found) {
      return;
    }
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'get' &&
      node.arguments[0]?.getText(sourceFile) === target
    ) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(body);
  return found;
}

/**
 * The insertion of `statement` on its own line after `anchor`, with the
 * anchor's indentation; a trailing comment on the anchor's line stays with it,
 * unless the body closes on that line too.
 */
function insertionAfter(
  sourceFile: SourceFile,
  body: Block,
  anchor: Statement,
  statement: string,
): StringChange {
  const indent = lineIndent(
    sourceFile.text,
    lineStart(sourceFile, anchor.getStart()),
  );
  const lineEnd = sourceFile.getLineEndOfPosition(anchor.getEnd());
  const index = lineEnd <= body.getEnd() - 1 ? lineEnd : anchor.getEnd();
  return { type: ChangeType.Insert, index, text: `\n${indent}${statement}` };
}
