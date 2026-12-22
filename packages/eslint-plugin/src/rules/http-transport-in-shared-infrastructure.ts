/**
 * `@tactical-ddd/http-transport-in-shared-infrastructure`: the workspace's
 * one HTTP transport lives in `libs/shared/infrastructure`; no `core` or
 * `infrastructure-<platform>` library implements another.
 *
 * It enforces one Signals bullet, its lint half:
 *
 * - TD-0026 #1 — "A second `implements HttpTransport` under
 *   `libs/shared/infrastructure/**`, or one under `libs/*\/core/**` or
 *   `libs/*\/infrastructure-*\/**`." The second clause is this rule's. The
 *   first, a second transport in `libs/shared/infrastructure`, needs to see
 *   more than one file and is the workspace check's (`one-http-transport`,
 *   TD-0028 appendix); plain `libs/shared/infrastructure` is never reported
 *   here.
 *
 * The glob `libs/*\/infrastructure-*\/**` also matches
 * `libs/shared/infrastructure-<platform>`, so a shared platform library is
 * reported too.
 *
 * It runs on the source files (`src/**`) of a `core[-<platform>]` library
 * and of an `infrastructure-<platform>` library. Specs and `*.testing.*`
 * files are not checked, though the bullet names no exception: TD-0017
 * Consequences have specs construct classes with hand-written doubles, and
 * the scaffolded resolver spec declares a `RecordingTransport implements
 * HttpTransport` under `libs/<context>/core/**`. ESLint configs are not
 * checked either.
 *
 * The reported construct is an `implements` entry of a class declaration or
 * class expression whose expression is the identifier `HttpTransport`, or a
 * local name imported as `HttpTransport`. Namespace access
 * (`implements C.HttpTransport`) is not resolved (TD-0028: syntax only).
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';
import { importedNames } from '../utils/module-syntax.js';

type MessageId = 'httpTransportOutsideSharedInfrastructure';

const HTTP_TRANSPORT = 'HttpTransport';

/** The class's own name, or the name of the `const` it is assigned to. */
function classNameOf(
  node: TSESTree.ClassDeclaration | TSESTree.ClassExpression,
): string {
  if (node.id) return node.id.name;
  const { parent } = node;
  if (
    parent.type === AST_NODE_TYPES.VariableDeclarator &&
    parent.id.type === AST_NODE_TYPES.Identifier
  ) {
    return parent.id.name;
  }
  return 'an anonymous class';
}

export const httpTransportInSharedInfrastructure = createRule<[], MessageId>({
  name: 'http-transport-in-shared-infrastructure',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow a class implementing HttpTransport in a core or infrastructure-<platform> library; the one transport lives in libs/shared/infrastructure.',
      record: 'TD-0026',
    },
    schema: [],
    messages: {
      httpTransportOutsideSharedInfrastructure: {
        record: 'TD-0026',
        reason: '`{{className}}` implements HttpTransport in `{{library}}`',
        destination:
          "the workspace's one transport is FetchHttpTransport in libs/shared/infrastructure (shared-kernel generator); change that class instead of adding another",
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (
      file.kind !== 'library' ||
      !file.isSource ||
      file.isSpec ||
      file.isTesting ||
      file.isEslintConfig ||
      !(
        file.layer === 'core' ||
        (file.layer === 'infrastructure' && file.platform !== undefined)
      )
    ) {
      return {};
    }
    const library = file.root;
    let imports: ReadonlyMap<string, string> = new Map();

    function check(
      node: TSESTree.ClassDeclaration | TSESTree.ClassExpression,
    ): void {
      for (const heritage of node.implements) {
        const { expression } = heritage;
        if (
          expression.type !== AST_NODE_TYPES.Identifier ||
          (imports.get(expression.name) ?? expression.name) !== HTTP_TRANSPORT
        ) {
          continue;
        }
        context.report({
          node: heritage,
          messageId: 'httpTransportOutsideSharedInfrastructure',
          data: { className: classNameOf(node), library },
        });
      }
    }

    return {
      Program(program) {
        imports = importedNames(program);
      },
      ClassDeclaration: check,
      ClassExpression: check,
    };
  },
});
