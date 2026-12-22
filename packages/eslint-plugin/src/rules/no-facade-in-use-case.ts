/**
 * `@tactical-ddd/no-facade-in-use-case`: a use case composes use cases and
 * ports, never the facade of its own domain.
 *
 * It enforces one Signals bullet, with one message citing one record:
 *
 * - TD-0002 #5 (`facadeInUseCase`): "A use case injects `<Name>Facade`". A
 *   use case is a class (declaration or expression) whose name ends
 *   `UseCase` and is longer than it (the name of a class expression is the
 *   variable it is bound to when it has none), or that implements or extends
 *   `UseCase` / `x.UseCase`, the kernel use-case type. A parameter of its
 *   constructor (a parameter property or one with a default included) is
 *   reported once when its type is `<Name>Facade` or `Core<Name>Facade`
 *   (`x.<Name>Facade` included) or when it is decorated with
 *   `@inject(<Name>Facade.$)` (or `x.inject(…)`), `<Name>` non-empty.
 *
 * It runs on the source files (`src/**`) of a library whose directory is
 * `core[-<platform>]`; specs, `*.testing.*` files and the ESLint config are
 * not checked. It reads only the AST and the path, no type information, and
 * decides from identifiers, never from the `use-cases/` folder name.
 *
 * It reports no more than that bullet (TD-0028): class properties,
 * `@multiInject`, `Symbol.for(…)` tokens, the kernel role helper `Facade<…>`,
 * role types whose name does not end `Facade`, classes that are not use
 * cases (a saga, the facade itself) and the folder a class sits in are left
 * alone.
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';

type MessageId = 'facadeInUseCase';

const USE_CASE = 'UseCase';
const FACADE = 'Facade';

/** `name` ends `suffix` and has something before it. */
function endsWithNamed(name: string, suffix: string): boolean {
  return name.length > suffix.length && name.endsWith(suffix);
}

/** `UseCase` or `x.UseCase` as an `implements`/`extends` expression. */
function isUseCaseExpression(expression: TSESTree.Expression): boolean {
  if (expression.type === AST_NODE_TYPES.Identifier) {
    return expression.name === USE_CASE;
  }
  return (
    expression.type === AST_NODE_TYPES.MemberExpression &&
    !expression.computed &&
    expression.property.type === AST_NODE_TYPES.Identifier &&
    expression.property.name === USE_CASE
  );
}

/** The class's own name, or the variable a nameless class expression is bound to. */
function classNameOf(
  node: TSESTree.ClassDeclaration | TSESTree.ClassExpression,
): string | undefined {
  if (node.id !== null) return node.id.name;
  const parent = node.parent;
  return parent.type === AST_NODE_TYPES.VariableDeclarator &&
    parent.id.type === AST_NODE_TYPES.Identifier
    ? parent.id.name
    : undefined;
}

function isUseCaseClass(
  node: TSESTree.ClassDeclaration | TSESTree.ClassExpression,
): boolean {
  const name = classNameOf(node);
  if (name !== undefined && endsWithNamed(name, USE_CASE)) return true;
  if (
    node.implements.some((clause) => isUseCaseExpression(clause.expression))
  ) {
    return true;
  }
  return node.superClass !== null && isUseCaseExpression(node.superClass);
}

/** The facade a parameter's type names (`<Name>Facade`, `x.<Name>Facade`). */
function facadeOfType(
  annotation: TSESTree.TSTypeAnnotation | undefined,
): string | undefined {
  const type = annotation?.typeAnnotation;
  if (type?.type !== AST_NODE_TYPES.TSTypeReference) return undefined;
  const name =
    type.typeName.type === AST_NODE_TYPES.Identifier
      ? type.typeName.name
      : type.typeName.type === AST_NODE_TYPES.TSQualifiedName
        ? type.typeName.right.name
        : undefined;
  return name !== undefined && endsWithNamed(name, FACADE) ? name : undefined;
}

/** `inject` or `x.inject` as a decorator callee. */
function isInjectCallee(callee: TSESTree.Expression): boolean {
  if (callee.type === AST_NODE_TYPES.Identifier)
    return callee.name === 'inject';
  return (
    callee.type === AST_NODE_TYPES.MemberExpression &&
    !callee.computed &&
    callee.property.type === AST_NODE_TYPES.Identifier &&
    callee.property.name === 'inject'
  );
}

/** The facade an `@inject(<Name>Facade.$)` decorator names. */
function facadeOfDecorator(decorator: TSESTree.Decorator): string | undefined {
  const call = decorator.expression;
  if (
    call.type !== AST_NODE_TYPES.CallExpression ||
    !isInjectCallee(call.callee)
  ) {
    return undefined;
  }
  const [token] = call.arguments;
  if (
    token?.type !== AST_NODE_TYPES.MemberExpression ||
    token.computed ||
    token.property.type !== AST_NODE_TYPES.Identifier ||
    token.property.name !== '$' ||
    token.object.type !== AST_NODE_TYPES.Identifier
  ) {
    return undefined;
  }
  return endsWithNamed(token.object.name, FACADE)
    ? token.object.name
    : undefined;
}

/** The binding of a parameter, unwrapped from a parameter property and a default. */
function bindingOf(parameter: TSESTree.Parameter): TSESTree.Parameter {
  const inner =
    parameter.type === AST_NODE_TYPES.TSParameterProperty
      ? parameter.parameter
      : parameter;
  return inner.type === AST_NODE_TYPES.AssignmentPattern ? inner.left : inner;
}

/** The facade a constructor parameter receives, by its type or its `@inject`. */
function facadeOfParameter(parameter: TSESTree.Parameter): string | undefined {
  const binding = bindingOf(parameter);
  const annotation =
    'typeAnnotation' in binding ? binding.typeAnnotation : undefined;
  const byType = facadeOfType(annotation);
  if (byType !== undefined) return byType;
  const decorators = [
    ...parameter.decorators,
    ...(binding === parameter ? [] : binding.decorators),
  ];
  for (const decorator of decorators) {
    const byToken = facadeOfDecorator(decorator);
    if (byToken !== undefined) return byToken;
  }
  return undefined;
}

export const noFacadeInUseCase = createRule<[], MessageId>({
  name: 'no-facade-in-use-case',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow a use case injecting the facade of its domain through its constructor.',
      record: 'TD-0002',
    },
    schema: [],
    messages: {
      facadeInUseCase: {
        record: 'TD-0002',
        reason:
          'a use case injects {{facade}}, which inverts the boundary of its own domain',
        destination:
          'inject the use cases and ports it needs by their tokens; only features and the composition root resolve the facade',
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

    function checkClass(
      node: TSESTree.ClassDeclaration | TSESTree.ClassExpression,
    ): void {
      if (!isUseCaseClass(node)) return;
      for (const member of node.body.body) {
        if (
          member.type !== AST_NODE_TYPES.MethodDefinition ||
          member.kind !== 'constructor'
        ) {
          continue;
        }
        for (const parameter of member.value.params) {
          const facade = facadeOfParameter(parameter);
          if (facade !== undefined) {
            context.report({
              node: parameter,
              messageId: 'facadeInUseCase',
              data: { facade },
            });
          }
        }
      }
    }

    return {
      ClassDeclaration: checkClass,
      ClassExpression: checkClass,
    };
  },
});
