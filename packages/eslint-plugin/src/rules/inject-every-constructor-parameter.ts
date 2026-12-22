/**
 * `@tactical-ddd/inject-every-constructor-parameter`: every constructor
 * parameter of an `@injectable()` class in a `core` library carries
 * `@inject(Token.$)` (or `@inject(Class)`).
 *
 * It enforces one Signals bullet, with one message citing one record:
 *
 * - TD-0017 #5 (`parameterWithoutInject`): "A constructor parameter in `core`
 *   without `@inject` beside it", the lint side of the Decision "Classes in
 *   core carry `@injectable()`; every constructor parameter carries
 *   `@inject(Token.$)`".
 *
 * It runs on the source files (`src/**`) of a library whose directory is
 * `core[-<platform>]`; specs, `*.testing.*` files and the ESLint config are not
 * checked. It decides from the AST and the path alone (TD-0028).
 *
 * Only a class (declaration or expression) decorated `@injectable()` is
 * checked. Entities and value objects are built with `new`, never by the
 * container, so a class without `@injectable()` is not checked: its
 * constructor parameters need no `@inject`. In an `@injectable()` class, each
 * parameter of the implemented constructor, plain or parameter property, is
 * reported when none of its decorators is a call of `inject(…)` or
 * `multiInject(…)` (a multi-binding, TD-0027); `@optional()` or `@unmanaged()`
 * alone is reported. Reporting less than the bullet is allowed by TD-0028.
 *
 * It leaves alone: classes without `@injectable()`, aliased imports of
 * `inject`/`injectable`, the member form `inversify.inject(…)`, constructor
 * overload signatures and files outside `core`.
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';

type MessageId = 'parameterWithoutInject';

const INJECTABLE = 'injectable';
const INJECT_DECORATORS: readonly string[] = ['inject', 'multiInject'];

/** The decorator is a call of the bare identifier `name`, e.g. `@inject(X)`. */
function calls(
  decorator: TSESTree.Decorator,
  names: readonly string[],
): boolean {
  const { expression } = decorator;
  return (
    expression.type === AST_NODE_TYPES.CallExpression &&
    expression.callee.type === AST_NODE_TYPES.Identifier &&
    names.includes(expression.callee.name)
  );
}

/** The implemented constructor of a class body, skipping overload signatures. */
function constructorOf(
  body: TSESTree.ClassBody,
): TSESTree.FunctionExpression | undefined {
  for (const member of body.body) {
    if (
      member.type === AST_NODE_TYPES.MethodDefinition &&
      member.kind === 'constructor' &&
      member.value.body !== null
    ) {
      return member.value;
    }
  }
  return undefined;
}

export const injectEveryConstructorParameter = createRule<[], MessageId>({
  name: 'inject-every-constructor-parameter',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require @inject on every constructor parameter of an @injectable() class in a core library.',
      record: 'TD-0017',
    },
    schema: [],
    messages: {
      parameterWithoutInject: {
        record: 'TD-0017',
        reason:
          'a constructor parameter of an @injectable() class in a core library has no @inject',
        destination:
          'decorate it with @inject(Token.$), or @inject(Class) for a parameter typed by a class',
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
      file.isSpec ||
      file.isTesting ||
      file.isEslintConfig
    ) {
      return {};
    }

    function check(
      node: TSESTree.ClassDeclaration | TSESTree.ClassExpression,
    ): void {
      if (!node.decorators.some((d) => calls(d, [INJECTABLE]))) return;
      const constructor = constructorOf(node.body);
      if (constructor === undefined) return;
      for (const param of constructor.params) {
        if (param.decorators.some((d) => calls(d, INJECT_DECORATORS))) continue;
        context.report({ node: param, messageId: 'parameterWithoutInject' });
      }
    }

    return {
      ClassDeclaration: check,
      ClassExpression: check,
    };
  },
});
