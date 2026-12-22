/**
 * `@tactical-ddd/facade-role-without-token`: a role of a facade carries no
 * token of its own.
 *
 * It enforces one clause of one Signals bullet, with one message citing one
 * record:
 *
 * - TD-0002 #6 (`roleWithOwnToken`), its role clause: "a role interface with
 *   its own token (`Symbol.for(` beside a role, or `<Role>.$`)". A role is a
 *   type that a `<Name>Facade` alias of the same file intersects and that the
 *   same file declares (`facadesOf`). In a file that declares at least one
 *   role, the rule reports a companion object `const <Role> = { $: … }` (on
 *   its `$` property), a member access `<Role>.$`, and every other
 *   `Symbol.for(…)` call — except the facade's own token, the `$` of a
 *   `const` named after a `<Name>Facade` of the file that is not itself a
 *   role. A `Symbol.for(` already reported as a role's `$` is not reported
 *   twice.
 *
 * The bullet's other clauses are not this rule's: a second facade token and a
 * second `Core*Facade` class are the workspace check's
 * (`one-facade-token-per-context`, `one-facade-class-per-context`), and
 * `interface <Name>Facade` is `@tactical-ddd/facade-is-a-type-alias`'s. A file
 * with no same-file role (the shared contracts, a facade without roles) is
 * not checked, and a role imported from another file is not followed. The
 * rule runs in the `contracts` layer only, so a port's `$` token in `core` or
 * `ports` is never seen; specs, `*.testing.*` files and ESLint configs are not
 * checked. It reads only the AST and the path (`filePathOf`).
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';
import { checksFacades, facadesOf } from './no-lifecycle-on-facade.js';
import { isSymbolForCall } from './token-typed-as-service-token.js';

type MessageId = 'roleWithOwnToken';

/** The expression under any cast or non-null assertion. */
function unwrap(node: TSESTree.Node): TSESTree.Node {
  let current = node;
  while (
    current.type === AST_NODE_TYPES.TSAsExpression ||
    current.type === AST_NODE_TYPES.TSSatisfiesExpression ||
    current.type === AST_NODE_TYPES.TSTypeAssertion ||
    current.type === AST_NODE_TYPES.TSNonNullExpression
  ) {
    current = current.expression;
  }
  return current;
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

/** The `$` properties of `const <name> = { $: … }`, through any cast. */
function dollarPropertiesOf(
  declarator: TSESTree.VariableDeclarator,
): TSESTree.Property[] {
  if (declarator.init === null) return [];
  const value = unwrap(declarator.init);
  if (value.type !== AST_NODE_TYPES.ObjectExpression) return [];
  return value.properties.filter(
    (property): property is TSESTree.Property =>
      property.type === AST_NODE_TYPES.Property && isDollarKey(property),
  );
}

function symbolForCallOf(
  property: TSESTree.Property,
): TSESTree.CallExpression | undefined {
  const value = unwrap(property.value);
  return value.type === AST_NODE_TYPES.CallExpression && isSymbolForCall(value)
    ? value
    : undefined;
}

function tokenText(node: TSESTree.CallExpression): string {
  const [key] = node.arguments;
  return key?.type === AST_NODE_TYPES.Literal && typeof key.value === 'string'
    ? `Symbol.for('${key.value}')`
    : 'Symbol.for(…)';
}

export const facadeRoleWithoutToken = createRule<[], MessageId>({
  name: 'facade-role-without-token',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow a token of its own on a role of a facade: only the facade carries $.',
      record: 'TD-0002',
    },
    schema: [],
    messages: {
      roleWithOwnToken: {
        record: 'TD-0002',
        reason:
          '{{token}} gives a role of {{facade}} a token of its own, so the role becomes a second entry point to resolve',
        destination:
          'drop it and inject {{facade}}.$ into a field typed by the role; only the facade carries $, as nx g @tactical-ddd/nx:domain writes it',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    if (!checksFacades(filePathOf(context))) return {};
    const program = context.sourceCode.ast;
    const facades = facadesOf(program);
    /** Each same-file role, with the facade it is a role of. */
    const roles = new Map<string, string>();
    for (const facade of facades) {
      for (const role of facade.roles) {
        if (!roles.has(role.name)) roles.set(role.name, facade.name);
      }
    }
    const [firstRoleFacade] = roles.values();
    if (firstRoleFacade === undefined) return {};
    const facadeNames = new Set(
      facades.map(({ name }) => name).filter((name) => !roles.has(name)),
    );
    /** `Symbol.for(` calls that are legal or already reported. */
    const settled = new Set<TSESTree.CallExpression>();

    return {
      VariableDeclarator(declarator) {
        if (declarator.id.type !== AST_NODE_TYPES.Identifier) return;
        const name = declarator.id.name;
        const roleOf = roles.get(name);
        if (roleOf === undefined && !facadeNames.has(name)) return;
        for (const property of dollarPropertiesOf(declarator)) {
          const call = symbolForCallOf(property);
          if (call !== undefined) settled.add(call);
          if (roleOf !== undefined) {
            context.report({
              node: property,
              messageId: 'roleWithOwnToken',
              data: { token: `${name}.$`, facade: roleOf },
            });
          }
        }
      },
      MemberExpression(node) {
        if (
          node.computed ||
          node.property.type !== AST_NODE_TYPES.Identifier ||
          node.property.name !== '$' ||
          node.object.type !== AST_NODE_TYPES.Identifier
        ) {
          return;
        }
        const roleOf = roles.get(node.object.name);
        if (roleOf === undefined) return;
        context.report({
          node,
          messageId: 'roleWithOwnToken',
          data: { token: `${node.object.name}.$`, facade: roleOf },
        });
      },
      CallExpression(node) {
        if (!isSymbolForCall(node) || settled.has(node)) return;
        context.report({
          node,
          messageId: 'roleWithOwnToken',
          data: { token: tokenText(node), facade: firstRoleFacade },
        });
      },
    };
  },
});
