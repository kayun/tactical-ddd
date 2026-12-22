/**
 * `@tactical-ddd/facade-is-a-type-alias`: `<Name>Facade` is a `type` alias,
 * never an `interface`.
 *
 * It enforces one clause of one Signals bullet, with one message citing one
 * record:
 *
 * - TD-0002 #6 (`facadeIsAnInterface`), its last clause: "`interface
 *   <Name>Facade` instead of `type <Name>Facade =`". Every interface
 *   declaration whose name ends in `Facade` (bare `Facade` excepted) is
 *   reported on its name, `declare interface` and `interface … extends`
 *   included.
 *
 * The bullet's other clauses are not this rule's: a second facade token and a
 * second `Core*Facade` class are the workspace check's
 * (`one-facade-token-per-context`, `one-facade-class-per-context`), and a
 * role with its own token is `@tactical-ddd/facade-role-without-token`'s. A
 * role written as an `interface` is not the bullet and is left alone. The
 * rule runs in the `contracts` layer (any platform suffix,
 * `libs/shared/contracts` included); specs, `*.testing.*` files and ESLint
 * configs are not checked. It reads only the AST and the path (`filePathOf`).
 */
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';
import { checksFacades, isFacadeName } from './no-lifecycle-on-facade.js';

type MessageId = 'facadeIsAnInterface';

export const facadeIsATypeAlias = createRule<[], MessageId>({
  name: 'facade-is-a-type-alias',
  meta: {
    type: 'problem',
    docs: {
      description: 'Require <Name>Facade to be a type alias, not an interface.',
      record: 'TD-0002',
    },
    schema: [],
    messages: {
      facadeIsAnInterface: {
        record: 'TD-0002',
        reason:
          '{{name}} is an interface, whose body lets a member be declared on the facade outside a role',
        destination:
          'declare type {{name}} = Facade<{…}> or the intersection of its roles, as nx g @tactical-ddd/nx:domain writes it',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    if (!checksFacades(filePathOf(context))) return {};
    return {
      TSInterfaceDeclaration(node) {
        if (!isFacadeName(node.id.name)) return;
        context.report({
          node: node.id,
          messageId: 'facadeIsAnInterface',
          data: { name: node.id.name },
        });
      },
    };
  },
});
