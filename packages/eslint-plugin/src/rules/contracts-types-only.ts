/**
 * `@tactical-ddd/contracts-types-only`: a `contracts` library holds types, DI
 * tokens and string enums only.
 *
 * It enforces these Signals bullets, one message each, every message citing
 * one record:
 *
 * - TD-0001 #1, its lint half only (`valueImportFromKernel`): a value import
 *   from `@tactical-ddd/core` (or a subpath of it). The other half, an import
 *   of a non-contracts library, is `@nx/enforce-module-boundaries`'s and is not
 *   re-implemented here (TD-0028 appendix). "Core" is read as the kernel
 *   package: a domain's `core` library is a non-contracts library, so it falls
 *   to the tags.
 * - TD-0001 #2 (`inversifyValueImport`): a value import of `inversify` (or a
 *   subpath of it).
 * - TD-0017 #6, its contracts clause (`inversifyTypeImport`): a type-only
 *   import from `inversify`. TD-0017's Consequences say that `contracts` import
 *   nothing from `inversify` and that a value import of it "is also a
 *   violation of TD-0001", so the two bullets are split by import kind: a value
 *   import reports TD-0001 #2 only, a type-only import reports TD-0017 #6 only,
 *   and no node gets both messages. The ports clause is `ports-types-only`'s.
 * - TD-0001 #3 (`classOrFunction`): the `class` or `function` keyword — a
 *   class declaration or expression (`declare class` included), a function
 *   declaration or `function` expression, a `declare function`. Arrow
 *   functions, class and object methods and method signatures carry no
 *   `function` keyword and are not reported.
 * - TD-0001 #4 (`numericOrHelperEnum`): an enum member without an initializer
 *   or with a numeric literal one (`1`, `-1`), and an enum merged with a
 *   `namespace` of the same name (an enum used as a namespace for helpers).
 *   An initializer that only types could decide (an identifier, an
 *   expression, a template literal) is left alone.
 * - TD-0011 #7, its lint half only (`valueObjectInContracts`): an exported
 *   class that `extends ValueObject` (or `x.ValueObject`), the kernel base
 *   every value object is built on; a static `create` alone marks entities
 *   too, so it is not the marker. Such a class gets this message instead of
 *   `classOrFunction`, never both. The review half, a DTO that grew methods,
 *   is left to review: an interface with methods is legal in contracts.
 *
 * It runs on the source files of a library whose directory is
 * `contracts[-<platform>]`, specs and ESLint configs excepted (a `*.testing.*`
 * file is checked: TD-0001 names no exemption for test doubles), and reads only the AST and the path (`filePathOf`). It reports no
 * more than the bullets above (TD-0028): a namespace not merged with an enum,
 * `import()` expressions, `import x = require()` and `@inversifyjs/*`
 * packages are not reported.
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';

type MessageId =
  | 'valueImportFromKernel'
  | 'inversifyValueImport'
  | 'inversifyTypeImport'
  | 'classOrFunction'
  | 'numericOrHelperEnum'
  | 'valueObjectInContracts';

const KERNEL = '@tactical-ddd/core';
const INVERSIFY = 'inversify';
const VALUE_OBJECT = 'ValueObject';

type ModuleNode =
  | TSESTree.ImportDeclaration
  | TSESTree.ExportNamedDeclaration
  | TSESTree.ExportAllDeclaration;

type ClassNode = TSESTree.ClassDeclaration | TSESTree.ClassExpression;

function isPackage(source: string, name: string): boolean {
  return source === name || source.startsWith(`${name}/`);
}

/**
 * True unless the declaration is `import type`/`export type`, or every one
 * of its (at least one) specifiers is an inline `type` specifier. A
 * side-effect import, `export *` and a value re-export are value imports.
 */
function isValueImport(node: ModuleNode): boolean {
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

function extendsValueObject(node: ClassNode): boolean {
  const { superClass } = node;
  if (superClass === null) return false;
  if (superClass.type === AST_NODE_TYPES.Identifier) {
    return superClass.name === VALUE_OBJECT;
  }
  return (
    superClass.type === AST_NODE_TYPES.MemberExpression &&
    !superClass.computed &&
    superClass.property.type === AST_NODE_TYPES.Identifier &&
    superClass.property.name === VALUE_OBJECT
  );
}

/** A class directly under an `export` / `export default`, or `export const X = class`. */
function isExportedInPlace(node: ClassNode): boolean {
  const { parent } = node;
  if (
    parent.type === AST_NODE_TYPES.ExportNamedDeclaration ||
    parent.type === AST_NODE_TYPES.ExportDefaultDeclaration
  ) {
    return true;
  }
  return (
    parent.type === AST_NODE_TYPES.VariableDeclarator &&
    parent.parent.parent.type === AST_NODE_TYPES.ExportNamedDeclaration
  );
}

/** The local name a class is bound to, for `export { Name }` / `export default Name`. */
function boundName(node: ClassNode): string | undefined {
  if (node.id) return node.id.name;
  const { parent } = node;
  return parent.type === AST_NODE_TYPES.VariableDeclarator &&
    parent.id.type === AST_NODE_TYPES.Identifier
    ? parent.id.name
    : undefined;
}

/** A numeric (or bigint) literal, possibly under a unary `-` or `+`. */
function isNumericLiteral(node: TSESTree.Expression): boolean {
  if (node.type === AST_NODE_TYPES.UnaryExpression) {
    return (
      (node.operator === '-' || node.operator === '+') &&
      isNumericLiteral(node.argument)
    );
  }
  return (
    node.type === AST_NODE_TYPES.Literal &&
    (typeof node.value === 'number' || typeof node.value === 'bigint')
  );
}

/** `function` written as such, not a class or object method. */
function hasFunctionKeyword(node: TSESTree.FunctionExpression): boolean {
  const { parent } = node;
  if (parent.type === AST_NODE_TYPES.MethodDefinition) return false;
  return !(
    parent.type === AST_NODE_TYPES.Property &&
    parent.value === node &&
    (parent.method || parent.kind !== 'init')
  );
}

export const contractsTypesOnly = createRule<[], MessageId>({
  name: 'contracts-types-only',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require a contracts library to hold types, DI tokens and string enums only.',
      record: 'TD-0001',
    },
    schema: [],
    messages: {
      valueImportFromKernel: {
        record: 'TD-0001',
        reason:
          'a value import from @tactical-ddd/core in a contracts library, which holds types, DI tokens and string enums only',
        destination:
          'import the kernel types with import type, and use the kernel values in the core library',
      },
      inversifyValueImport: {
        record: 'TD-0001',
        reason:
          'a value import of inversify in a contracts library, which declares no injectable and no binding',
        destination:
          "move the import to the core library, whose ContainerModule binds the contract's token",
      },
      inversifyTypeImport: {
        record: 'TD-0017',
        reason:
          'an import from inversify in a contracts library, which stays free of the container',
        destination:
          'type the token with ServiceToken from an import type of @tactical-ddd/core',
      },
      classOrFunction: {
        record: 'TD-0001',
        reason: 'a class or function in a contracts library',
        destination:
          'move it to core/src/lib/domain/ (or the use case it serves) and keep a type or interface here',
      },
      numericOrHelperEnum: {
        record: 'TD-0001',
        reason:
          'a numeric enum member, or an enum merged with a namespace of helpers, in a contracts library',
        destination:
          'give every member an explicit string initializer and move the helpers to the core library',
      },
      valueObjectInContracts: {
        record: 'TD-0011',
        reason: 'a value object exported from a contracts library',
        destination:
          'move it to core/src/lib/domain/ and export a type or interface of its shape from contracts',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (
      file.kind !== 'library' ||
      file.layer !== 'contracts' ||
      !file.isSource ||
      file.isSpec ||
      file.isEslintConfig
    ) {
      return {};
    }

    const enumNames = new Set<string>();
    const namespaces: TSESTree.TSModuleDeclaration[] = [];
    const valueObjects: ClassNode[] = [];
    const exportedNames = new Set<string>();

    function checkModule(node: ModuleNode): void {
      if (node.source === null) return;
      const source = node.source.value;
      if (isPackage(source, KERNEL)) {
        if (isValueImport(node)) {
          context.report({ node, messageId: 'valueImportFromKernel' });
        }
      } else if (isPackage(source, INVERSIFY)) {
        context.report({
          node,
          messageId: isValueImport(node)
            ? 'inversifyValueImport'
            : 'inversifyTypeImport',
        });
      }
    }

    function checkClass(node: ClassNode): void {
      if (extendsValueObject(node)) {
        // Decided on `Program:exit`, once every local `export { … }` is known.
        valueObjects.push(node);
      } else {
        context.report({ node, messageId: 'classOrFunction' });
      }
    }

    return {
      ImportDeclaration: checkModule,
      ExportAllDeclaration: checkModule,
      ExportNamedDeclaration(node) {
        if (node.source === null) {
          for (const specifier of node.specifiers) {
            if (specifier.local.type === AST_NODE_TYPES.Identifier) {
              exportedNames.add(specifier.local.name);
            }
          }
          return;
        }
        checkModule(node);
      },
      ExportDefaultDeclaration(node) {
        if (node.declaration.type === AST_NODE_TYPES.Identifier) {
          exportedNames.add(node.declaration.name);
        }
      },
      ClassDeclaration: checkClass,
      ClassExpression: checkClass,
      FunctionDeclaration(node) {
        context.report({ node, messageId: 'classOrFunction' });
      },
      TSDeclareFunction(node) {
        context.report({ node, messageId: 'classOrFunction' });
      },
      FunctionExpression(node) {
        if (hasFunctionKeyword(node)) {
          context.report({ node, messageId: 'classOrFunction' });
        }
      },
      TSEnumDeclaration(node) {
        enumNames.add(node.id.name);
      },
      TSEnumMember(node) {
        if (
          node.initializer === undefined ||
          isNumericLiteral(node.initializer)
        ) {
          context.report({ node, messageId: 'numericOrHelperEnum' });
        }
      },
      TSModuleDeclaration(node) {
        if (
          node.kind !== 'global' &&
          node.id.type === AST_NODE_TYPES.Identifier
        ) {
          namespaces.push(node);
        }
      },
      'Program:exit'() {
        for (const node of namespaces) {
          if (
            node.id.type === AST_NODE_TYPES.Identifier &&
            enumNames.has(node.id.name)
          ) {
            context.report({ node, messageId: 'numericOrHelperEnum' });
          }
        }
        for (const node of valueObjects) {
          const name = boundName(node);
          const exported =
            isExportedInPlace(node) ||
            (name !== undefined && exportedNames.has(name));
          context.report({
            node,
            messageId: exported ? 'valueObjectInContracts' : 'classOrFunction',
          });
        }
      },
    };
  },
});
