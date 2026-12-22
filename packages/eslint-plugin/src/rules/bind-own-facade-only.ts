/**
 * `@tactical-ddd/bind-own-facade-only`: a domain's module binds its own facade
 * and no other.
 *
 * It enforces one Signals bullet:
 *
 * - TD-0017 #4 — `bind(<Other>Facade.$)` in a module of a different domain.
 *   The `domain` generator binds `<Context>Facade.$` in
 *   `libs/<context>/core/src/lib/<context>-core.module.ts`; another domain's
 *   facade is reached through its contracts token, never bound again.
 *
 * "A module" is a non-spec, non-`*.testing.*` source file of a library: the
 * container lives only in the composition root (TD-0017 #1), so a `bind(`
 * call in a library is a module binding. A spec or a testing file binds
 * `toConstantValue` doubles for tokens the module does not bind (TD-0017,
 * Consequences) and is skipped, as are an `eslint.config.*`, a file outside
 * `src/`, an application and a library sitting directly under `libs/` (it has
 * no context to compare with). A `type:testing` library is a tag, which a
 * rule cannot read (TD-0028), so such a library gets no block for this key.
 *
 * The file's context is the directory above the library, which is the
 * domain's one name (TD-0019); its facade is that name in PascalCase plus
 * `Facade`, as the `domain` generator names it. A `shared` library belongs to
 * no domain and binds no facade at all.
 *
 * The reported construct is a call of `bind` or `<x>.bind` whose first
 * argument is `<Name>.$`, where `<Name>` — or the name it was imported under,
 * for an aliased import — ends in `Facade`. A token reached under another
 * local name without an import is not resolved (TD-0028: syntax only).
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';

type MessageId = 'foreignFacadeBound';

const BIND = 'bind';
const TOKEN = '$';
const FACADE = /^(.+)Facade$/;

/** `order-history`, `orderHistory` → `OrderHistory`, as `names().className`. */
function toPascalCase(name: string): string {
  return name
    .split(/[-_.\s]+/)
    .filter((part) => part !== '')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

/** Local name → imported name, for every named import of `program`. */
function importedNames(program: TSESTree.Program): ReadonlyMap<string, string> {
  const names = new Map<string, string>();
  for (const statement of program.body) {
    if (statement.type !== AST_NODE_TYPES.ImportDeclaration) continue;
    for (const specifier of statement.specifiers) {
      if (
        specifier.type === AST_NODE_TYPES.ImportSpecifier &&
        specifier.imported.type === AST_NODE_TYPES.Identifier
      ) {
        names.set(specifier.local.name, specifier.imported.name);
      }
    }
  }
  return names;
}

/** `<Name>` of a `bind(<Name>.$)` or `x.bind(<Name>.$)` call, else `undefined`. */
function boundTokenOwner(node: TSESTree.CallExpression): string | undefined {
  const { callee } = node;
  const isBind =
    (callee.type === AST_NODE_TYPES.Identifier && callee.name === BIND) ||
    (callee.type === AST_NODE_TYPES.MemberExpression &&
      !callee.computed &&
      callee.property.type === AST_NODE_TYPES.Identifier &&
      callee.property.name === BIND);
  const [token] = node.arguments;
  if (
    !isBind ||
    token === undefined ||
    token.type !== AST_NODE_TYPES.MemberExpression ||
    token.computed ||
    token.object.type !== AST_NODE_TYPES.Identifier ||
    token.property.type !== AST_NODE_TYPES.Identifier ||
    token.property.name !== TOKEN
  ) {
    return undefined;
  }
  return token.object.name;
}

export const bindOwnFacadeOnly = createRule<[], MessageId>({
  name: 'bind-own-facade-only',
  meta: {
    type: 'problem',
    docs: {
      description:
        "Disallow binding another domain's facade token in a library module; a shared library binds no facade.",
      record: 'TD-0017',
    },
    schema: [],
    messages: {
      foreignFacadeBound: {
        record: 'TD-0017',
        reason: '`bind({{facade}}.$)` in a module of another domain',
        destination:
          "bind a facade only in its own libs/<context>/core/src/lib/<context>-core.module.ts (domain generator); reach another domain's facade through its contracts token",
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
      file.scope === undefined
    ) {
      return {};
    }
    const ownFacade =
      file.scope === 'context' && file.context !== undefined
        ? toPascalCase(file.context)
        : undefined;
    let imports: ReadonlyMap<string, string> = new Map();
    return {
      Program(program) {
        imports = importedNames(program);
      },
      CallExpression(node) {
        const owner = boundTokenOwner(node);
        if (owner === undefined) return;
        const facade = imports.get(owner) ?? owner;
        const match = FACADE.exec(facade);
        if (match === null || match[1] === ownFacade) return;
        context.report({
          node,
          messageId: 'foreignFacadeBound',
          data: { facade },
        });
      },
    };
  },
});
