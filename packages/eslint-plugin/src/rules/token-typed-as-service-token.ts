/**
 * `@tactical-ddd/token-typed-as-service-token`: a DI token is cast
 * `as ServiceToken<X>`.
 *
 * It enforces one Signals bullet, with one message citing one record:
 *
 * - TD-0017 #9 (`tokenNotServiceToken`): "A `Symbol.for(` token without
 *   `as ServiceToken<`". Every `Symbol.for(…)` call that declares a token
 *   (`isTokenDeclaration`: the value of a `$` property or the initializer of
 *   an exported `const`, through any cast) and whose parent is not
 *   `as ServiceToken<…>` (a type reference named `ServiceToken` with type
 *   arguments) is reported on the call: a bare call, `as ServiceIdentifier<X>`,
 *   `satisfies ServiceToken<X>`, the angle-bracket assertion and
 *   `as unknown as ServiceToken<X>` alike. The key is not read, so a
 *   non-literal key without the cast is reported too.
 *
 * It runs where TD-0017 says a token is declared — the `contracts`, `ports`,
 * `core` and `infrastructure` layers (any platform suffix, `libs/shared/*`
 * included; the migration `kernel-service-token` lists the same files). Specs
 * and `*.testing.*` files hold doubles and uses of a key, not its declaration
 * (TD-0017 #1's exemption), and are not checked; neither is the ESLint config.
 * It reads only the AST and the path (`filePathOf`).
 *
 * It reports no more than that bullet (TD-0028): the key's owner prefix is
 * TD-0017 #14, `token-key-names-its-owner`'s; the `ServiceToken` import,
 * `Symbol(…)`, `Symbol.iterator` and a `Symbol.for(…)` that declares no token
 * (`[Symbol.for('nodejs.util.inspect.custom')]`, a key passed to a call) are
 * left alone.
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf, type FilePath, type Layer } from '../utils/file-path.js';

type MessageId = 'tokenNotServiceToken';

/** The library layers TD-0017 declares a token in. */
export const TOKEN_LAYERS: readonly Layer[] = [
  'contracts',
  'ports',
  'core',
  'infrastructure',
];

/**
 * Whether a file may declare a token: a library source of a token layer,
 * neither a spec, a testing file nor an ESLint config.
 */
export function declaresTokens(file: FilePath): boolean {
  return (
    file.kind === 'library' &&
    file.layer !== undefined &&
    TOKEN_LAYERS.includes(file.layer) &&
    !file.isSpec &&
    !file.isTesting &&
    !file.isEslintConfig
  );
}

/** `Symbol.for(…)`: a non-computed `for` member of the identifier `Symbol`. */
export function isSymbolForCall(node: TSESTree.CallExpression): boolean {
  const callee = node.callee;
  return (
    callee.type === AST_NODE_TYPES.MemberExpression &&
    !callee.computed &&
    callee.object.type === AST_NODE_TYPES.Identifier &&
    callee.object.name === 'Symbol' &&
    callee.property.type === AST_NODE_TYPES.Identifier &&
    callee.property.name === 'for'
  );
}

/** The expression a cast or a non-null assertion wraps, read from inside. */
function isTransparentWrapper(
  parent: TSESTree.Node,
  child: TSESTree.Node,
): boolean {
  switch (parent.type) {
    case AST_NODE_TYPES.TSAsExpression:
    case AST_NODE_TYPES.TSSatisfiesExpression:
    case AST_NODE_TYPES.TSTypeAssertion:
    case AST_NODE_TYPES.TSNonNullExpression:
      return parent.expression === child;
    default:
      return false;
  }
}

function isDollarKey(property: TSESTree.Property): boolean {
  const key = property.key;
  return (
    (!property.computed &&
      key.type === AST_NODE_TYPES.Identifier &&
      key.name === '$') ||
    (key.type === AST_NODE_TYPES.Literal && key.value === '$')
  );
}

/**
 * Whether a `Symbol.for(…)` call declares a token as the generators write
 * it: through any casts, the value of a `$` property
 * (`{ $: Symbol.for(…) as ServiceToken<X> }`) or the initializer of an
 * exported `const`. A key used elsewhere (a computed member name, a call
 * argument) declares no token.
 */
export function isTokenDeclaration(node: TSESTree.CallExpression): boolean {
  let current: TSESTree.Node = node;
  let parent: TSESTree.Node | undefined = node.parent;
  while (parent !== undefined && isTransparentWrapper(parent, current)) {
    current = parent;
    parent = parent.parent;
  }
  if (parent === undefined) return false;
  if (parent.type === AST_NODE_TYPES.Property) {
    return parent.value === current && isDollarKey(parent);
  }
  if (parent.type === AST_NODE_TYPES.VariableDeclarator) {
    const declaration = parent.parent;
    return (
      parent.init === current &&
      declaration.kind === 'const' &&
      declaration.parent?.type === AST_NODE_TYPES.ExportNamedDeclaration
    );
  }
  return false;
}

function isServiceTokenCast(node: TSESTree.CallExpression): boolean {
  const parent = node.parent;
  if (parent.type !== AST_NODE_TYPES.TSAsExpression) return false;
  const type = parent.typeAnnotation;
  return (
    type.type === AST_NODE_TYPES.TSTypeReference &&
    type.typeName.type === AST_NODE_TYPES.Identifier &&
    type.typeName.name === 'ServiceToken' &&
    type.typeArguments !== undefined
  );
}

function tokenText(node: TSESTree.CallExpression): string {
  const [key] = node.arguments;
  return key?.type === AST_NODE_TYPES.Literal && typeof key.value === 'string'
    ? `Symbol.for('${key.value}')`
    : 'Symbol.for(…)';
}

export const tokenTypedAsServiceToken = createRule<[], MessageId>({
  name: 'token-typed-as-service-token',
  meta: {
    type: 'problem',
    docs: {
      description: 'Require a Symbol.for( token to be cast as ServiceToken<T>.',
      record: 'TD-0017',
    },
    schema: [],
    messages: {
      tokenNotServiceToken: {
        record: 'TD-0017',
        reason:
          'the token {{token}} is not cast as ServiceToken<T>, so bind, get and @inject cannot infer what it resolves to',
        destination:
          "cast it as ServiceToken<X> with import type { ServiceToken } from '@tactical-ddd/core', as nx g @tactical-ddd/nx:domain and nx g @tactical-ddd/nx:port write it",
      },
    },
  },
  defaultOptions: [],
  create(context) {
    if (!declaresTokens(filePathOf(context))) return {};
    return {
      CallExpression(node) {
        if (
          !isSymbolForCall(node) ||
          !isTokenDeclaration(node) ||
          isServiceTokenCast(node)
        ) {
          return;
        }
        context.report({
          node,
          messageId: 'tokenNotServiceToken',
          data: { token: tokenText(node) },
        });
      },
    };
  },
});
