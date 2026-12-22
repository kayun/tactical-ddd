/**
 * `@tactical-ddd/no-resolver-port-outside-core`: the port of a remote call is
 * declared in the context's `core`, not in its `ports` or `contracts`.
 *
 * It enforces one Signals bullet, with one message citing one record:
 *
 * - TD-0025 #3 (`resolverPortOutsideCore`): "`Resolver<` in a file under
 *   `libs/*\/ports/**` or `libs/*\/contracts/**`". `Resolver<` is the name
 *   `Resolver` with type arguments: a type reference (`Resolver<A, B>`,
 *   `core.Resolver<A, B>`), an `implements` or an interface `extends` of
 *   either. Each occurrence is reported on its node.
 *
 * It runs on every file of a library whose directory is
 * `ports[-<platform>]` or `contracts[-<platform>]` (`libs/shared/contracts`
 * included), `*.testing.*` files included; specs and the ESLint config are
 * not checked. It reads only the AST and the path (`filePathOf`).
 *
 * It reports no more than that bullet (TD-0028): a bare `Resolver` (an
 * `import type { Resolver }`), other names such as `HttpResolver<` or
 * `CachedResolver<`, and an import of `Resolver` under another name are left
 * alone, and so are file names (a `*.port.ts` under contracts is TD-0025 #2,
 * review; a `*.resolver.ts` outside core is TD-0025 #1) and which library an
 * import reaches (`@nx/enforce-module-boundaries`).
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';

type MessageId = 'resolverPortOutsideCore';

const RESOLVER = 'Resolver';

/** `Resolver` or `x.Resolver` as a type name. */
function isResolverTypeName(name: TSESTree.EntityName): boolean {
  if (name.type === AST_NODE_TYPES.Identifier) return name.name === RESOLVER;
  return (
    name.type === AST_NODE_TYPES.TSQualifiedName && name.right.name === RESOLVER
  );
}

/** `Resolver` or `x.Resolver` as an `implements`/`extends` expression. */
function isResolverExpression(expression: TSESTree.Expression): boolean {
  if (expression.type === AST_NODE_TYPES.Identifier) {
    return expression.name === RESOLVER;
  }
  return (
    expression.type === AST_NODE_TYPES.MemberExpression &&
    !expression.computed &&
    expression.property.type === AST_NODE_TYPES.Identifier &&
    expression.property.name === RESOLVER
  );
}

export const noResolverPortOutsideCore = createRule<[], MessageId>({
  name: 'no-resolver-port-outside-core',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow declaring the Resolver port of a remote call in a ports or contracts library.',
      record: 'TD-0025',
    },
    schema: [],
    messages: {
      resolverPortOutsideCore: {
        record: 'TD-0025',
        reason:
          'Resolver<…> in a {{layer}} library declares the port of a remote call outside core',
        destination:
          'declare type XPort = Resolver<In, Out> in libs/<context>/core/src/lib/application/ports/<x>.port.ts, which nx g @tactical-ddd/nx:resolver writes with its resolver',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (
      file.kind !== 'library' ||
      (file.layer !== 'ports' && file.layer !== 'contracts') ||
      file.isSpec ||
      file.isEslintConfig
    ) {
      return {};
    }
    const layer = file.layer;

    function report(node: TSESTree.Node): void {
      context.report({
        node,
        messageId: 'resolverPortOutsideCore',
        data: { layer },
      });
    }

    function checkHeritage(
      node: TSESTree.TSClassImplements | TSESTree.TSInterfaceHeritage,
    ): void {
      if (
        node.typeArguments !== undefined &&
        isResolverExpression(node.expression)
      ) {
        report(node);
      }
    }

    return {
      TSTypeReference(node) {
        if (
          node.typeArguments !== undefined &&
          isResolverTypeName(node.typeName)
        ) {
          report(node);
        }
      },
      TSClassImplements: checkHeritage,
      TSInterfaceHeritage: checkHeritage,
    };
  },
});
