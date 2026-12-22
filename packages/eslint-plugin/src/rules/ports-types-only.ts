/**
 * `@tactical-ddd/ports-types-only`: a `ports` library holds port types and
 * their `$` tokens only.
 *
 * It enforces these Signals bullets, one message each, every message citing
 * one record:
 *
 * - TD-0024 #6 (`codeInPorts`): `class`, `function`, `@injectable` or an
 *   import without `type` from a package in a file under
 *   `libs/*\/ports/src/**`. "`class`" and "`function`" are the keywords: a
 *   class declaration or expression, a function declaration, a `function`
 *   expression, a `declare function`. `@injectable` is a decorator, which
 *   only ever sits on a class or its members, so it is reported through its
 *   class: one report per class, whose data says `an @injectable class`. "A
 *   package" is a bare specifier (anything but `./`, `../` or `/`); an
 *   `import`, `export … from` or `export * from` of one that is not type-only
 *   is reported.
 * - TD-0017 #6, its ports clause (`inversifyImport`): any import from
 *   `inversify` (or a subpath of it), value or type-only. A value import of
 *   `inversify` also fits TD-0024 #6 ("a package"), but TD-0017 #6 is the
 *   bullet that names `inversify` for a ports library, so it is reported
 *   there once and never also as `codeInPorts`. The contracts clause is
 *   `contracts-types-only`'s.
 *
 * It runs on every source file under `src/` of a library whose directory is
 * `ports[-<platform>]`, specs and `*.testing.*` files included (the bullet
 * names no exemption, and TD-0024 says the library has no `*.spec.ts`); the
 * ESLint config is not checked. It reads only the AST and the path
 * (`filePathOf`). It reports no more than the bullets above (TD-0028): the
 * `$` token object (`{ $: Symbol.for(…) as ServiceToken<…> }`), arrow
 * functions, method signatures, type-only and relative imports,
 * `import x = require()`, `import()` and `@inversifyjs/*` type imports are
 * left alone, and so are a file's name (TD-0024 #3 is review) and which
 * library an import reaches (TD-0024 #1 and #2 are
 * `@nx/enforce-module-boundaries`'s).
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';
import {
  hasFunctionKeyword,
  isBareSpecifier,
  isPackage,
  isValueImport,
  type ModuleNode,
} from '../utils/module-syntax.js';

type MessageId = 'codeInPorts' | 'inversifyImport';

const INVERSIFY = 'inversify';
const INJECTABLE = 'injectable';

type ClassNode = TSESTree.ClassDeclaration | TSESTree.ClassExpression;

/** `injectable`, `x.injectable`, or a call of either. */
function isInjectable(decorator: TSESTree.Decorator): boolean {
  const target =
    decorator.expression.type === AST_NODE_TYPES.CallExpression
      ? decorator.expression.callee
      : decorator.expression;
  if (target.type === AST_NODE_TYPES.Identifier) {
    return target.name === INJECTABLE;
  }
  return (
    target.type === AST_NODE_TYPES.MemberExpression &&
    !target.computed &&
    target.property.type === AST_NODE_TYPES.Identifier &&
    target.property.name === INJECTABLE
  );
}

export const portsTypesOnly = createRule<[], MessageId>({
  name: 'ports-types-only',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require a ports library to hold port types and their $ tokens only.',
      record: 'TD-0024',
    },
    schema: [],
    messages: {
      codeInPorts: {
        record: 'TD-0024',
        reason:
          '{{construct}} in a ports library, which holds port types and their $ tokens only',
        destination:
          'move classes and functions to the core or infrastructure library that implements the port, and import packages with import type',
      },
      inversifyImport: {
        record: 'TD-0017',
        reason:
          'an import from inversify in a ports library, which stays free of the container',
        destination:
          'type the token with ServiceToken from an import type of @tactical-ddd/core',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (
      file.kind !== 'library' ||
      file.layer !== 'ports' ||
      !file.isSource ||
      file.isEslintConfig
    ) {
      return {};
    }

    function checkModule(node: ModuleNode): void {
      if (node.source === null) return;
      const source = node.source.value;
      if (isPackage(source, INVERSIFY)) {
        context.report({ node, messageId: 'inversifyImport' });
      } else if (isBareSpecifier(source) && isValueImport(node)) {
        context.report({
          node,
          messageId: 'codeInPorts',
          data: { construct: `a value import of '${source}'` },
        });
      }
    }

    function checkClass(node: ClassNode): void {
      context.report({
        node,
        messageId: 'codeInPorts',
        data: {
          construct: node.decorators.some(isInjectable)
            ? 'an @injectable class'
            : 'a class',
        },
      });
    }

    function reportFunction(
      node:
        | TSESTree.FunctionDeclaration
        | TSESTree.TSDeclareFunction
        | TSESTree.FunctionExpression,
    ): void {
      context.report({
        node,
        messageId: 'codeInPorts',
        data: { construct: 'a function' },
      });
    }

    return {
      ImportDeclaration: checkModule,
      ExportAllDeclaration: checkModule,
      ExportNamedDeclaration: checkModule,
      ClassDeclaration: checkClass,
      ClassExpression: checkClass,
      FunctionDeclaration: reportFunction,
      TSDeclareFunction: reportFunction,
      FunctionExpression(node) {
        if (hasFunctionKeyword(node)) reportFunction(node);
      },
    };
  },
});
