/**
 * `@tactical-ddd/domain-throws-domain-error`: the domain model of a `core`
 * library throws `DomainError` subclasses, never a plain `Error`.
 *
 * It enforces the lint clause of one Signals bullet, with one message citing
 * one record:
 *
 * - TD-0011 #4 (`genericErrorInDomain`): "`throw new Error` inside `domain`".
 *
 * TD-0011 #4 is a compound bullet ("lint + review", TD-0028 appendix): its
 * other clause, a `DomainError` used for an infrastructure failure, needs a
 * reader and stays with review.
 *
 * It runs on the source files (`src/**`) of a library whose directory is
 * `core[-<platform>]`, and only on those under `src/lib/domain/`; specs,
 * `*.testing.*` files and the ESLint config are not checked. It decides from
 * the AST and the path alone (TD-0028).
 *
 * A `throw` whose argument is `new Error(…)` or `Error(…)` is reported, unless
 * scope analysis finds a local binding named `Error` (an import or a local
 * class shadowing the global). It reports no more than that bullet:
 * `TypeError`, `RangeError` and the other built-ins the bullet does not name,
 * `globalThis.Error`, an `Error` that is created but not thrown, a rethrown
 * variable and files outside `domain/` are left alone.
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';

type MessageId = 'genericErrorInDomain';

const GLOBAL_ERROR = 'Error';

export const domainThrowsDomainError = createRule<[], MessageId>({
  name: 'domain-throws-domain-error',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow throwing a plain Error from a domain/ file of a core library.',
      record: 'TD-0011',
    },
    schema: [],
    messages: {
      genericErrorInDomain: {
        record: 'TD-0011',
        reason: 'a domain/ file throws a plain Error',
        destination:
          'declare a DomainError subclass (from @tactical-ddd/core) in domain/ and throw it',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (
      file.kind !== 'library' ||
      file.layer !== 'core' ||
      !file.isSource ||
      file.libFolder !== 'domain' ||
      file.isSpec ||
      file.isTesting ||
      file.isEslintConfig
    ) {
      return {};
    }

    /** `Error` at `node` resolves to no local binding. */
    function isGlobalError(node: TSESTree.Node): boolean {
      let scope: ReturnType<typeof context.sourceCode.getScope> | null =
        context.sourceCode.getScope(node);
      while (scope) {
        const variable = scope.set.get(GLOBAL_ERROR);
        if (variable && variable.defs.length > 0) return false;
        scope = scope.upper;
      }
      return true;
    }

    return {
      ThrowStatement(node) {
        const { argument } = node;
        if (
          (argument.type !== AST_NODE_TYPES.NewExpression &&
            argument.type !== AST_NODE_TYPES.CallExpression) ||
          argument.callee.type !== AST_NODE_TYPES.Identifier ||
          argument.callee.name !== GLOBAL_ERROR ||
          !isGlobalError(argument)
        ) {
          return;
        }
        context.report({ node: argument, messageId: 'genericErrorInDomain' });
      },
    };
  },
});
