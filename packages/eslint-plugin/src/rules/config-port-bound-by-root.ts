/**
 * `@tactical-ddd/config-port-bound-by-root`: a config port is bound by the
 * application in its composition root, never by a library's module.
 *
 * It enforces two Signals bullets, with one message per bullet, each citing
 * one record:
 *
 * - TD-0025 #6 (`configPortBoundByLibraryModule`): "`ConfigPort.$` in a
 *   `bind(` call of a `*.module.ts` under `libs/**`". A context's config port
 *   (`libs/<context>/ports`) is implemented and bound by the application.
 * - TD-0005 #6 (`configPortBoundBySharedModule`): "A config port bound by a
 *   library's module instead of the composition root", the shared-kernel
 *   record's bullet; a shared adapter's config port is bound by the
 *   application as well.
 *
 * Precedence: both bullets match one node, and each node is reported once.
 * The record is chosen by the binding file's scope: a module of a library
 * under `libs/shared/` gets TD-0005 #6, because TD-0005 is the record of the
 * shared kernel; any other library (a context's, or one directly under
 * `libs/`) gets TD-0025 #6, the placement table for context modules.
 * `FetchHttpTransportConfigPort` is left to `transport-bound-by-root`
 * (TD-0026 #4, the specific bullet for that token), so a `bind` of it is not
 * reported here.
 *
 * It runs on a library's source file whose name ends in `.module.ts`; a
 * `*.module.spec.ts`, a `*.testing.*` file, an application (its composition
 * root binds the port) and every other file are left alone (TD-0028: path
 * and syntax only).
 *
 * The reported construct is a call of `bind` or `<x>.bind` whose first
 * argument is `<Name>.$`, where `<Name>` — or the name it was imported under,
 * for an aliased named import — ends in `ConfigPort`. A namespace access
 * (`P.XConfigPort.$`) and a token reached under another local name without an
 * import are not resolved; `rebind(` is not in the bullet.
 */
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';
import { boundTokenOwner, importedNames } from '../utils/module-syntax.js';

type MessageId =
  | 'configPortBoundBySharedModule'
  | 'configPortBoundByLibraryModule';

const CONFIG_PORT = /ConfigPort$/;
const MODULE_FILE = /\.module\.ts$/;
/** Left to `transport-bound-by-root` (TD-0026 #4). */
const TRANSPORT_CONFIG_PORT = 'FetchHttpTransportConfigPort';

const DESTINATION =
  'the application implements the config port and binds it in apps/<app>/src/composition-root.ts (composition-root generator)';

export const configPortBoundByRoot = createRule<[], MessageId>({
  name: 'config-port-bound-by-root',
  meta: {
    type: 'problem',
    docs: {
      description:
        "Disallow binding a config port's token in a library's *.module.ts; the application binds it in its composition root.",
      record: 'TD-0025',
    },
    schema: [],
    messages: {
      configPortBoundBySharedModule: {
        record: 'TD-0005',
        reason: "`bind({{port}}.$)` in a shared library's module",
        destination: DESTINATION,
      },
      configPortBoundByLibraryModule: {
        record: 'TD-0025',
        reason: "`bind({{port}}.$)` in a library's module",
        destination: `${DESTINATION}; a module spec binds a \`toConstantValue\` double`,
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
      !MODULE_FILE.test(file.path)
    ) {
      return {};
    }
    const messageId: MessageId =
      file.scope === 'shared'
        ? 'configPortBoundBySharedModule'
        : 'configPortBoundByLibraryModule';
    let imports: ReadonlyMap<string, string> = new Map();
    return {
      Program(program) {
        imports = importedNames(program);
      },
      CallExpression(node) {
        const owner = boundTokenOwner(node);
        if (owner === undefined) return;
        const port = imports.get(owner) ?? owner;
        if (!CONFIG_PORT.test(port) || port === TRANSPORT_CONFIG_PORT) return;
        context.report({ node, messageId, data: { port } });
      },
    };
  },
});
