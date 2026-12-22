/**
 * Syntax predicates the rules share, so that "a value import" and "the
 * `function` keyword" mean the same thing in every rule that reports them.
 *
 * They read the AST node alone: no type information, no path, no project
 * graph (TD-0028).
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';

/** A declaration with a module specifier: `import`, `export … from`, `export * from`. */
export type ModuleNode =
  | TSESTree.ImportDeclaration
  | TSESTree.ExportNamedDeclaration
  | TSESTree.ExportAllDeclaration;

/** `source` is the package `name` or a subpath of it (`name/…`). */
export function isPackage(source: string, name: string): boolean {
  return source === name || source.startsWith(`${name}/`);
}

/**
 * A bare module specifier (a package, a workspace alias, `node:*`): anything
 * but a relative (`./`, `../`) or absolute (`/`) path.
 */
export function isBareSpecifier(source: string): boolean {
  return !source.startsWith('.') && !source.startsWith('/');
}

/**
 * The package a bare specifier names: its first two `/`-separated segments
 * when it is scoped (`@s/p/src/x` gives `@s/p`), its first segment otherwise
 * (`p/x` gives `p`, `node:fs` gives `node:fs`); `undefined` for a relative or
 * absolute path.
 */
export function packageNameOf(specifier: string): string | undefined {
  if (!isBareSpecifier(specifier)) return undefined;
  const segments = specifier.split('/');
  return specifier.startsWith('@')
    ? segments.slice(0, 2).join('/')
    : segments[0];
}

/**
 * The text after the last `/` of a module specifier, or the whole specifier
 * when it has none (`./x/y.testing` gives `y.testing`, `pkg/` gives `''`).
 */
export function lastSegment(specifier: string): string {
  return specifier.slice(specifier.lastIndexOf('/') + 1);
}

/**
 * True unless the declaration is `import type`/`export type`, or every one
 * of its (at least one) specifiers is an inline `type` specifier. A
 * side-effect import, `export *` and a value re-export are value imports.
 */
export function isValueImport(node: ModuleNode): boolean {
  switch (node.type) {
    case AST_NODE_TYPES.ImportDeclaration: {
      if (node.importKind === 'type') return false;
      const { specifiers } = node;
      return !(
        specifiers.length > 0 &&
        specifiers.every(
          (specifier) =>
            specifier.type === AST_NODE_TYPES.ImportSpecifier &&
            specifier.importKind === 'type',
        )
      );
    }
    case AST_NODE_TYPES.ExportNamedDeclaration: {
      if (node.exportKind === 'type') return false;
      const { specifiers } = node;
      return !(
        specifiers.length > 0 &&
        specifiers.every((specifier) => specifier.exportKind === 'type')
      );
    }
    case AST_NODE_TYPES.ExportAllDeclaration:
      return node.exportKind !== 'type';
  }
}

/** `function` written as such, not a class or object method or accessor. */
export function hasFunctionKeyword(node: TSESTree.FunctionExpression): boolean {
  const { parent } = node;
  if (parent.type === AST_NODE_TYPES.MethodDefinition) return false;
  return !(
    parent.type === AST_NODE_TYPES.Property &&
    parent.value === node &&
    (parent.method || parent.kind !== 'init')
  );
}

/** Local name → imported name, for every named import of `program`. */
export function importedNames(
  program: TSESTree.Program,
): ReadonlyMap<string, string> {
  const names = new Map<string, string>();
  for (const statement of program.body) {
    if (statement.type !== AST_NODE_TYPES.ImportDeclaration) continue;
    for (const specifier of statement.specifiers) {
      if (
        specifier.type === AST_NODE_TYPES.ImportSpecifier &&
        specifier.imported.type === AST_NODE_TYPES.Identifier
      ) {
        names.set(specifier.local.name, specifier.imported.name);
      }
    }
  }
  return names;
}

/**
 * The local names `imported` is brought in under by a named import whose
 * source `fromSource` accepts (`import { A as B } from 'x'` gives `B`). Type-only
 * imports count: `implements` and `extends` may name a type. Default and
 * namespace imports are not read.
 */
export function localNamesOf(
  program: TSESTree.Program,
  imported: string,
  fromSource: (source: string) => boolean,
): ReadonlySet<string> {
  const names = new Set<string>();
  for (const statement of program.body) {
    if (
      statement.type !== AST_NODE_TYPES.ImportDeclaration ||
      !fromSource(statement.source.value)
    ) {
      continue;
    }
    for (const specifier of statement.specifiers) {
      if (
        specifier.type === AST_NODE_TYPES.ImportSpecifier &&
        specifier.imported.type === AST_NODE_TYPES.Identifier &&
        specifier.imported.name === imported
      ) {
        names.add(specifier.local.name);
      }
    }
  }
  return names;
}

/** `<Name>` of a `bind(<Name>.$)` or `x.bind(<Name>.$)` call, else `undefined`. */
export function boundTokenOwner(
  node: TSESTree.CallExpression,
): string | undefined {
  const { callee } = node;
  const isBind =
    (callee.type === AST_NODE_TYPES.Identifier && callee.name === 'bind') ||
    (callee.type === AST_NODE_TYPES.MemberExpression &&
      !callee.computed &&
      callee.property.type === AST_NODE_TYPES.Identifier &&
      callee.property.name === 'bind');
  const [token] = node.arguments;
  if (
    !isBind ||
    token === undefined ||
    token.type !== AST_NODE_TYPES.MemberExpression ||
    token.computed ||
    token.object.type !== AST_NODE_TYPES.Identifier ||
    token.property.type !== AST_NODE_TYPES.Identifier ||
    token.property.name !== '$'
  ) {
    return undefined;
  }
  return token.object.name;
}

/** `useContainer(…)` called by its bare name. */
export function isUseContainerCall(node: TSESTree.CallExpression): boolean {
  return (
    node.callee.type === AST_NODE_TYPES.Identifier &&
    node.callee.name === 'useContainer'
  );
}

/**
 * A container receiver, recognised by its syntax alone since a rule has no
 * type information (TD-0028): an identifier named `container` or ending in
 * `Container`, `this.container`, or `useContainer()` called with no argument.
 * A container under any other name is not one.
 */
export function isContainerReceiver(node: TSESTree.Expression): boolean {
  switch (node.type) {
    case AST_NODE_TYPES.Identifier:
      return node.name === 'container' || node.name.endsWith('Container');
    case AST_NODE_TYPES.MemberExpression:
      return (
        !node.computed &&
        node.object.type === AST_NODE_TYPES.ThisExpression &&
        node.property.type === AST_NODE_TYPES.Identifier &&
        node.property.name === 'container'
      );
    case AST_NODE_TYPES.CallExpression:
      return isUseContainerCall(node) && node.arguments.length === 0;
    default:
      return false;
  }
}
