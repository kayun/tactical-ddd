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
