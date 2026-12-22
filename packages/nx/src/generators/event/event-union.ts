import {
  applyChangesToString,
  ChangeType,
  type StringChange,
  type Tree,
} from '@nx/devkit';

import {
  importedNames,
  importInsertion,
  loadEnsureTypescript,
} from '../../utils/module-bindings';

/**
 * What {@link appendToUnion} did: `added` — the fact and its type import were
 * written; `present` — the union already names the fact; `unrecognised` — the
 * file is missing, declares no `export type <Union> = …;`, or already imports
 * the fact's name from elsewhere, and nothing was written (the caller logs
 * the lines instead).
 */
export type UnionResult = 'added' | 'present' | 'unrecognised';

/**
 * Appends ` | <fact>` to the publisher's union `export type <union> = …;` in
 * `unionFile` and `import type { <fact> } from '<specifier>';` after the file's
 * last import (TD-0022), through the TypeScript AST and with insertions only:
 * the team's members, comments and order are kept (ADR-0014, ADR-0023). Never
 * throws and never formats.
 */
export function appendToUnion(
  tree: Tree,
  unionFile: string,
  unionName: string,
  fact: string,
  specifier: string,
): UnionResult {
  const source = tree.read(unionFile, 'utf-8');
  if (source === null) {
    return 'unrecognised';
  }

  const ts = loadEnsureTypescript()();
  const sourceFile = ts.createSourceFile(
    unionFile,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );

  const union = sourceFile.statements.find(
    (statement) =>
      ts.isTypeAliasDeclaration(statement) &&
      statement.name.text === unionName &&
      (statement.modifiers ?? []).some(
        (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
      ),
  );
  if (union === undefined || !ts.isTypeAliasDeclaration(union)) {
    return 'unrecognised';
  }

  const members = ts.isUnionTypeNode(union.type)
    ? union.type.types
    : [union.type];
  if (
    members.some(
      (member) =>
        ts.isTypeReferenceNode(member) &&
        member.typeName.getText(sourceFile) === fact,
    )
  ) {
    return 'present';
  }

  const changes: StringChange[] = [];
  const importedFrom = importedNames(ts, sourceFile).get(fact);
  if (importedFrom === undefined) {
    const importChange = importInsertion(ts, sourceFile, [
      `import type { ${fact} } from '${specifier}';`,
    ]);
    if (importChange !== undefined) {
      changes.push(importChange);
    }
  } else if (!importedFrom.has(specifier)) {
    return 'unrecognised';
  }

  changes.push({
    type: ChangeType.Insert,
    index: union.type.getEnd(),
    text: ` | ${fact}`,
  });

  tree.write(unionFile, applyChangesToString(source, changes));
  return 'added';
}
