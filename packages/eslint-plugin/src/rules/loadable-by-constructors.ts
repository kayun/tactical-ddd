/**
 * `@tactical-ddd/loadable-by-constructors`: a `Loadable` is built with
 * `loading()`, `ready()` or `failed()` of `@tactical-ddd/core`, never written
 * as an object literal.
 *
 * It enforces one Signals bullet, with one message citing one record:
 *
 * - TD-0008 #4 (`loadableLiteral`): "A `{ status: LoadStatus.… }` object
 *   literal where `loading()`, `ready()` or `failed()` fits".
 *
 * It runs on the source files (`src/**`) of a library of every layer that
 * holds code: `core`, `features`, `ui`, `infrastructure` and `utils`
 * (`contracts` and `ports` hold types only and their own rules guard them);
 * specs, `*.testing.*` files and the ESLint config are not checked. It decides
 * from the AST and the path alone (TD-0028).
 *
 * A property of an object literal whose key is `status` (identifier or string)
 * and whose value is a non-computed `LoadStatus.<member>` member expression is
 * reported. Type literals (`{ status: LoadStatus.Ready }` in a type position),
 * destructuring patterns, comparisons and `case LoadStatus.Ready:` never match.
 *
 * It leaves alone: `status: 'ready'` string literals (the bullet names
 * `LoadStatus.…`), an aliased `LoadStatus` import, computed keys,
 * `contracts`/`ports` files and the application.
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf, type Layer } from '../utils/file-path.js';

type MessageId = 'loadableLiteral';

const CODE_LAYERS = [
  'core',
  'ui',
  'features',
  'infrastructure',
  'utils',
] as const satisfies readonly Layer[];

const LOAD_STATUS = 'LoadStatus';
const STATUS = 'status';

function isCodeLayer(layer: Layer | undefined): boolean {
  return CODE_LAYERS.some((candidate) => candidate === layer);
}

/** The key is `status` or `'status'`, not computed. */
function isStatusKey(property: TSESTree.Property): boolean {
  if (property.computed) return false;
  const { key } = property;
  return (
    (key.type === AST_NODE_TYPES.Identifier && key.name === STATUS) ||
    (key.type === AST_NODE_TYPES.Literal && key.value === STATUS)
  );
}

/** The value is `LoadStatus.<member>`. */
function isLoadStatusMember(value: TSESTree.Property['value']): boolean {
  return (
    value.type === AST_NODE_TYPES.MemberExpression &&
    !value.computed &&
    value.object.type === AST_NODE_TYPES.Identifier &&
    value.object.name === LOAD_STATUS
  );
}

export const loadableByConstructors = createRule<[], MessageId>({
  name: 'loadable-by-constructors',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow writing a Loadable as a { status: LoadStatus.… } object literal.',
      record: 'TD-0008',
    },
    schema: [],
    messages: {
      loadableLiteral: {
        record: 'TD-0008',
        reason:
          'a Loadable is written as an object literal with status: LoadStatus.<member>',
        destination:
          'build it with loading(), ready() or failed() of @tactical-ddd/core',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (
      file.kind !== 'library' ||
      !isCodeLayer(file.layer) ||
      !file.isSource ||
      file.isSpec ||
      file.isTesting ||
      file.isEslintConfig
    ) {
      return {};
    }

    return {
      Property(node) {
        if (
          node.parent.type !== AST_NODE_TYPES.ObjectExpression ||
          !isStatusKey(node) ||
          !isLoadStatusMember(node.value)
        ) {
          return;
        }
        context.report({ node, messageId: 'loadableLiteral' });
      },
    };
  },
});
