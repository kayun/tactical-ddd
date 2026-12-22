/**
 * `@tactical-ddd/no-config-port-in-contracts`: a config port is not declared
 * in a `contracts` library.
 *
 * It enforces one Signals bullet, with one message citing one record:
 *
 * - TD-0017 #7 (`configPortInContracts`): "A `*ConfigPort` declared in a
 *   `contracts` library". "Declared" is a declaration whose name ends in
 *   `ConfigPort`: an `interface`, a `type` alias, or a token (a variable
 *   declarator, `export const`, `const` and `declare const` alike). Each is
 *   reported on its name.
 *
 * It runs on every file of a library whose directory is
 * `contracts[-<platform>]` (`libs/shared/contracts` included), `*.testing.*`
 * files included: a testing file is consumed by other libraries, so a port
 * declared there is a declared port. Specs and the ESLint config are not
 * checked. It reads only the AST and the path (`filePathOf`).
 *
 * It reports no more than that bullet (TD-0028): an import of a config port,
 * `export { … } from`, `export * from` and a local `export { X }` list are
 * left alone (a `ConfigPort` exported from a contracts barrel is TD-0024 #4,
 * the workspace check's), and so are file names (`*.port.ts` and
 * `*-config.port.ts` under contracts are TD-0024 #3 and TD-0025 #2, review),
 * which library an import reaches (TD-0024 #2, `@nx/enforce-module-boundaries`)
 * and a class `XConfigPort` (a class in contracts is TD-0001 #3,
 * `contracts-types-only`'s).
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';

type MessageId = 'configPortInContracts';

const CONFIG_PORT_SUFFIX = 'ConfigPort';

type Kind = 'the interface' | 'the type' | 'the token';

export const noConfigPortInContracts = createRule<[], MessageId>({
  name: 'no-config-port-in-contracts',
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow declaring a *ConfigPort in a contracts library.',
      record: 'TD-0017',
    },
    schema: [],
    messages: {
      configPortInContracts: {
        record: 'TD-0017',
        reason:
          '{{kind}} {{name}} declares a config port in a contracts library, which only holds what other contexts may use',
        destination:
          'declare it in libs/<context>/ports/src/lib/<x>-config.port.ts, which nx g @tactical-ddd/nx:port --placement=config writes, or beside its shared adapter in libs/shared/infrastructure*/src/lib/',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (
      file.kind !== 'library' ||
      file.layer !== 'contracts' ||
      file.isSpec ||
      file.isEslintConfig
    ) {
      return {};
    }

    function check(id: TSESTree.Identifier, kind: Kind): void {
      if (!id.name.endsWith(CONFIG_PORT_SUFFIX)) return;
      context.report({
        node: id,
        messageId: 'configPortInContracts',
        data: { kind, name: id.name },
      });
    }

    return {
      TSInterfaceDeclaration(node) {
        check(node.id, 'the interface');
      },
      TSTypeAliasDeclaration(node) {
        check(node.id, 'the type');
      },
      VariableDeclarator(node) {
        if (node.id.type === AST_NODE_TYPES.Identifier) {
          check(node.id, 'the token');
        }
      },
    };
  },
});
