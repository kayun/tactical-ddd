/**
 * `@tactical-ddd/no-explicit-injection-type`: the facade is resolved through
 * its token alone, with no type argument.
 *
 * It enforces the lint clause of one Signals bullet:
 *
 * - TD-0017 #10 — `useInjection(` or `new InjectionController(` with an
 *   explicit type argument: the token already carries it. A token is
 *   `Symbol.for(…) as ServiceToken<X>`, so `useInjection(<Name>Facade.$)`
 *   infers `X`; a type argument restates it and can drift from it.
 *
 * The reported constructs:
 *
 * - a call `useInjection<…>(…)`, where `useInjection` is the identifier or
 *   the name it was imported under (`useInjection as inject`), or a
 *   namespace member `x.useInjection<…>(…)`;
 * - `new InjectionController<…>(…)`, under the same callee test.
 *
 * `class … extends InjectionController<X>` is legal: that type argument is
 * the superclass's (`superTypeArguments`), not a `new` expression's, and it
 * is what the Lit `features` template writes for `<Name>FacadeController`,
 * which then calls `super(host, <Name>Facade.$)`.
 *
 * The rule reads the path through `utils/file-path.ts` and runs in a
 * `features` or `ui` library and in an application. Specs are checked too,
 * since the bullet names no exception. It does not check which package a name
 * comes from: a rule has the file's syntax only (TD-0028), and a local
 * `useInjection` is reported as well.
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';
import { importedNames } from '../utils/module-syntax.js';

type MessageId = 'explicitInjectionType';

const USE_INJECTION = 'useInjection';
const INJECTION_CONTROLLER = 'InjectionController';

/**
 * The name `callee` stands for: an identifier resolved through its import
 * (its own name when it was not imported), or a non-computed member's
 * property. `undefined` for any other callee.
 */
function calleeName(
  callee: TSESTree.Expression,
  imports: ReadonlyMap<string, string>,
): string | undefined {
  if (callee.type === AST_NODE_TYPES.Identifier) {
    return imports.get(callee.name) ?? callee.name;
  }
  if (
    callee.type === AST_NODE_TYPES.MemberExpression &&
    !callee.computed &&
    callee.property.type === AST_NODE_TYPES.Identifier
  ) {
    return callee.property.name;
  }
  return undefined;
}

export const noExplicitInjectionType = createRule<[], MessageId>({
  name: 'no-explicit-injection-type',
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Disallow an explicit type argument on useInjection( and new InjectionController(.',
      record: 'TD-0017',
    },
    schema: [],
    messages: {
      explicitInjectionType: {
        record: 'TD-0017',
        reason: '`{{callee}}` is given an explicit type argument',
        destination:
          'drop it: the token `<Name>Facade.$` is a ServiceToken and carries the type; the features generator writes `useInjection(<Name>Facade.$)` and `super(host, <Name>Facade.$)`',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    const checked =
      (file.kind === 'library' &&
        (file.layer === 'features' || file.layer === 'ui')) ||
      file.kind === 'application';
    if (!checked) return {};
    let imports: ReadonlyMap<string, string> = new Map();
    const check = (
      node: TSESTree.CallExpression | TSESTree.NewExpression,
      expected: string,
    ): void => {
      if (node.typeArguments === undefined) return;
      const name = calleeName(node.callee, imports);
      if (name !== expected) return;
      context.report({
        node,
        messageId: 'explicitInjectionType',
        data: {
          callee:
            expected === USE_INJECTION
              ? `${USE_INJECTION}(`
              : `new ${INJECTION_CONTROLLER}(`,
        },
      });
    };
    return {
      Program(node) {
        imports = importedNames(node);
      },
      CallExpression(node) {
        check(node, USE_INJECTION);
      },
      NewExpression(node) {
        check(node, INJECTION_CONTROLLER);
      },
    };
  },
});
