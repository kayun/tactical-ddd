/**
 * `@tactical-ddd/transport-bound-by-root`: the HTTP transport and its config
 * are bound by the application's composition root only.
 *
 * It enforces one Signals bullet:
 *
 * - TD-0026 #4 — "`bind(FetchHttpTransportConfigPort.$)` or
 *   `bind(HttpTransport.$)` outside an application's composition root — a
 *   `toConstantValue` double in a spec, which TD-0017 prescribes for a
 *   token the module does not bind, excepted." The root binds
 *   `HttpTransport.$` to `FetchHttpTransport` and
 *   `FetchHttpTransportConfigPort.$` to its config.
 *
 * TD-0017 Consequences say that a spec needing the container builds a fresh
 * one and binds constants, and the scaffolded
 * `fetch-http-transport.adapter.spec.ts` binds
 * `FetchHttpTransportConfigPort.$` that way. So a call inside a spec file
 * (`*.spec.*`, `*.test.*`) is excepted when it is the object of a called,
 * non-computed `.toConstantValue` member. A `.to(Fake)` in a spec and any
 * bind in a `*.testing.*` file are reported: the bullet names neither.
 *
 * It runs on every file of a library or an application except the
 * application's `src/composition-root.ts` and an `eslint.config.*`.
 *
 * Split with `config-port-bound-by-root`: that rule leaves
 * `FetchHttpTransportConfigPort` to this one, so one node is reported once.
 *
 * The reported construct is a call of `bind` or `<x>.bind` whose first
 * argument is `<Name>.$`, where `<Name>` — or the name it was imported under,
 * for an aliased named import — is `HttpTransport` or
 * `FetchHttpTransportConfigPort`. A token reached under another local name
 * without an import is not resolved (TD-0028: syntax only).
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';
import { boundTokenOwner, importedNames } from '../utils/module-syntax.js';

type MessageId = 'transportBoundOutsideRoot';

const TRANSPORT_TOKENS: ReadonlySet<string> = new Set([
  'HttpTransport',
  'FetchHttpTransportConfigPort',
]);
const TO_CONSTANT_VALUE = 'toConstantValue';

/** `bind(…).toConstantValue(…)`: `node` is the object of a called `.toConstantValue`. */
function isConstantDouble(node: TSESTree.CallExpression): boolean {
  const { parent } = node;
  return (
    parent.type === AST_NODE_TYPES.MemberExpression &&
    parent.object === node &&
    !parent.computed &&
    parent.property.type === AST_NODE_TYPES.Identifier &&
    parent.property.name === TO_CONSTANT_VALUE &&
    parent.parent.type === AST_NODE_TYPES.CallExpression &&
    parent.parent.callee === parent
  );
}

export const transportBoundByRoot = createRule<[], MessageId>({
  name: 'transport-bound-by-root',
  meta: {
    type: 'problem',
    docs: {
      description:
        "Disallow binding HttpTransport.$ or FetchHttpTransportConfigPort.$ outside the application's composition root, a spec's toConstantValue double excepted.",
      record: 'TD-0026',
    },
    schema: [],
    messages: {
      transportBoundOutsideRoot: {
        record: 'TD-0026',
        reason: "`bind({{token}}.$)` outside an application's composition root",
        destination:
          'bind HttpTransport.$ to FetchHttpTransport and FetchHttpTransportConfigPort.$ in apps/<app>/src/composition-root.ts (composition-root generator); a spec binds a `toConstantValue` double',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (
      file.kind === 'none' ||
      file.isEslintConfig ||
      (file.kind === 'application' && file.isCompositionRoot)
    ) {
      return {};
    }
    let imports: ReadonlyMap<string, string> = new Map();
    return {
      Program(program) {
        imports = importedNames(program);
      },
      CallExpression(node) {
        const owner = boundTokenOwner(node);
        if (owner === undefined) return;
        const token = imports.get(owner) ?? owner;
        if (!TRANSPORT_TOKENS.has(token)) return;
        if (file.isSpec && isConstantDouble(node)) return;
        context.report({
          node,
          messageId: 'transportBoundOutsideRoot',
          data: { token },
        });
      },
    };
  },
});
