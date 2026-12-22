/**
 * `@tactical-ddd/token-key-names-its-owner`: a token key starts with its
 * owner's prefix.
 *
 * It enforces one Signals bullet, with one message citing one record:
 *
 * - TD-0017 #14 (`tokenKeyWithoutOwner`): "A `Symbol.for('<Name>')` token key
 *   without its owner prefix (`<context>/` or `shared/`)". The key is the
 *   first argument of a `Symbol.for(…)` call that declares a token (the value
 *   of a `$` property or the initializer of an exported `const`, through any
 *   cast; `isTokenDeclaration`) when it is a string literal or a
 *   template literal with no `${}`; it is reported, on the argument, when it
 *   has no `<segment>/` prefix (no `/`, or nothing before the first one). The
 *   message suggests the owner's prefix, read from the path alone:
 *   `shared/` in `libs/shared/*`, `<context>/` in `libs/<…>/<context>/*`.
 *
 * It runs in the layers that declare tokens (`contracts`, `ports`, `core`,
 * `infrastructure`, any platform suffix) of a library under a context or
 * `shared` directory; specs, `*.testing.*` files and ESLint configs are not
 * checked (TD-0017 #1's exemption). It reads only the AST and the path
 * (`filePathOf`).
 *
 * It reports no more than that bullet (TD-0028): a key that already carries
 * a prefix is left alone even when the prefix names another owner (TD-0017
 * defines the owner by the `domain:` tag, which a rule cannot read, and lets a
 * file use another owner's key), and so are a non-literal key and the cast
 * (TD-0017 #9, `token-typed-as-service-token`'s), and so is a `Symbol.for(…)`
 * that declares no token (`[Symbol.for('nodejs.util.inspect.custom')]`, a key
 * passed to a call).
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';
import {
  declaresTokens,
  isSymbolForCall,
  isTokenDeclaration,
} from './token-typed-as-service-token.js';

type MessageId = 'tokenKeyWithoutOwner';

/** The literal key of a `Symbol.for(…)` call, or `undefined`. */
function literalKey(
  node: TSESTree.CallExpression,
): { readonly node: TSESTree.Node; readonly key: string } | undefined {
  const [argument] = node.arguments;
  if (argument === undefined) return undefined;
  if (
    argument.type === AST_NODE_TYPES.Literal &&
    typeof argument.value === 'string'
  ) {
    return { node: argument, key: argument.value };
  }
  if (
    argument.type === AST_NODE_TYPES.TemplateLiteral &&
    argument.expressions.length === 0
  ) {
    const [quasi] = argument.quasis;
    const key = quasi?.value.cooked;
    return key === undefined || key === null
      ? undefined
      : { node: argument, key };
  }
  return undefined;
}

function hasOwnerPrefix(key: string): boolean {
  return key.indexOf('/') > 0;
}

export const tokenKeyNamesItsOwner = createRule<[], MessageId>({
  name: 'token-key-names-its-owner',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require a Symbol.for( token key to start with its owner prefix (<context>/ or shared/).',
      record: 'TD-0017',
    },
    schema: [],
    messages: {
      tokenKeyWithoutOwner: {
        record: 'TD-0017',
        reason:
          "the token key '{{key}}' has no owner prefix, so another context's token of the same key gets the same Symbol.for symbol",
        destination:
          "key it '{{suggested}}', as the generators write it; the migration context-scoped-tokens prefixes the keys of an older workspace",
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (
      file.kind !== 'library' ||
      file.scope === undefined ||
      !declaresTokens(file)
    ) {
      return {};
    }
    const owner = file.scope === 'shared' ? 'shared' : file.context;
    if (owner === undefined) return {};
    const prefix = `${owner}/`;

    return {
      CallExpression(node) {
        if (!isSymbolForCall(node) || !isTokenDeclaration(node)) return;
        const found = literalKey(node);
        if (found === undefined || hasOwnerPrefix(found.key)) return;
        context.report({
          node: found.node,
          messageId: 'tokenKeyWithoutOwner',
          data: {
            key: found.key,
            suggested: `${prefix}${found.key.replace(/^\/+/, '')}`,
          },
        });
      },
    };
  },
});
