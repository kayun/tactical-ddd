/**
 * `@tactical-ddd/event-bus-reports-errors`: the application's event bus
 * reports a failed handler with the type of the event it failed on.
 *
 * It enforces the lint half of TD-0022 Signals #4 — "`new DomainEventBus(`
 * without `onError`, or an `onError` that drops `event.type`" — with one
 * message:
 *
 * - `new DomainEventBus()` with no argument;
 * - `new DomainEventBus({ … })` whose object literal has no `onError` key and
 *   no spread;
 * - an inline `onError` (arrow function, function expression or method
 *   shorthand) with no second parameter, with a second parameter that is
 *   never used, that is only read for fields other than `type`
 *   (`event.id`), or that is destructured without a `type` key
 *   (`(error, { id }) => …`).
 *
 * A second parameter read as `.type` or `['type']`, destructured with
 * `type`, or used in any other way — passed on whole to a logger, for
 * instance — counts as reporting `event.type`.
 *
 * The review half: an `onError` that is an identifier (`{ onError }`), a call
 * result (`makeReporter()`) or any other expression, options that are not an
 * object literal (`new DomainEventBus(options)`), an object literal with a
 * spread and no `onError` key, and a rest parameter are not decidable from one
 * file (TD-0028) and are not reported.
 *
 * `new DomainEventBus(` is recognised when `DomainEventBus` — or the name it
 * was imported under — comes from `@tactical-ddd/core`. It runs on every file
 * of a library or an application except an `eslint.config.*`, a spec and a
 * `*.testing.*` file: a bus a spec builds is a test fixture, not the
 * application's error reporting (TD-0022, Consequences).
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';
import { isPackage, localNamesOf } from '../utils/module-syntax.js';

type MessageId = 'busWithoutEventTypeReport';

type FunctionNode =
  | TSESTree.ArrowFunctionExpression
  | TSESTree.FunctionExpression;

const KERNEL = '@tactical-ddd/core';
const BUS_CLASS = 'DomainEventBus';
const ON_ERROR = 'onError';
const TYPE = 'type';

const WITHOUT_ON_ERROR = 'without `onError`';
const DROPS_TYPE = 'with an `onError` that drops `event.type`';

/** `expr as T` and `expr satisfies T` read as `expr`. */
function unwrapped(
  node: TSESTree.CallExpressionArgument,
): TSESTree.CallExpressionArgument {
  let current = node;
  while (
    current.type === AST_NODE_TYPES.TSAsExpression ||
    current.type === AST_NODE_TYPES.TSSatisfiesExpression
  ) {
    current = current.expression;
  }
  return current;
}

/** The name of a non-computed identifier or string key, else `undefined`. */
function keyName(
  key: TSESTree.Expression | TSESTree.PrivateIdentifier,
  computed: boolean,
): string | undefined {
  if (computed) return undefined;
  if (key.type === AST_NODE_TYPES.Identifier) return key.name;
  if (key.type === AST_NODE_TYPES.Literal && typeof key.value === 'string') {
    return key.value;
  }
  return undefined;
}

/** The last `onError` property of an object literal, if any. */
function onErrorProperty(
  options: TSESTree.ObjectExpression,
): TSESTree.Property | undefined {
  let found: TSESTree.Property | undefined;
  for (const property of options.properties) {
    if (
      property.type === AST_NODE_TYPES.Property &&
      keyName(property.key, property.computed) === ON_ERROR
    ) {
      found = property;
    }
  }
  return found;
}

function isFunction(node: TSESTree.Node): node is FunctionNode {
  return (
    node.type === AST_NODE_TYPES.ArrowFunctionExpression ||
    node.type === AST_NODE_TYPES.FunctionExpression
  );
}

/** A destructuring pattern names `type`, or keeps the rest of the object. */
function patternKeepsType(pattern: TSESTree.ObjectPattern): boolean {
  return pattern.properties.some(
    (property) =>
      property.type === AST_NODE_TYPES.RestElement ||
      property.computed ||
      keyName(property.key, property.computed) === TYPE,
  );
}

/** A reference to the event that reads a field other than `type`. */
function readsOtherField(
  identifier: TSESTree.Identifier | TSESTree.JSXIdentifier,
): boolean {
  const { parent } = identifier;
  return (
    parent.type === AST_NODE_TYPES.MemberExpression &&
    parent.object === identifier &&
    !parent.computed &&
    parent.property.type === AST_NODE_TYPES.Identifier &&
    parent.property.name !== TYPE
  );
}

export const eventBusReportsErrors = createRule<[], MessageId>({
  name: 'event-bus-reports-errors',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require `new DomainEventBus(` to pass an `onError` that reports `event.type` with the error.',
      record: 'TD-0022',
    },
    schema: [],
    messages: {
      busWithoutEventTypeReport: {
        record: 'TD-0022',
        reason: '`new DomainEventBus(` {{problem}}',
        destination:
          'pass `onError: (error, event) => …` reporting `event.type` and the error, as the composition-root generator writes it in apps/<app>/src/composition-root.ts',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (
      file.kind === 'none' ||
      file.isEslintConfig ||
      file.isSpec ||
      file.isTesting
    ) {
      return {};
    }
    let busNames: ReadonlySet<string> = new Set();

    /** The event parameter of `handler` is missing, unused or read without `type`. */
    function dropsEventType(handler: FunctionNode): boolean {
      const params = handler.params.filter(
        (param) =>
          !(param.type === AST_NODE_TYPES.Identifier && param.name === 'this'),
      );
      if (
        params
          .slice(0, 2)
          .some((param) => param.type === AST_NODE_TYPES.RestElement)
      ) {
        return false;
      }
      const [, second] = params;
      if (second === undefined) return true;
      const pattern =
        second.type === AST_NODE_TYPES.AssignmentPattern ? second.left : second;
      if (pattern.type === AST_NODE_TYPES.ObjectPattern) {
        return !patternKeepsType(pattern);
      }
      if (pattern.type !== AST_NODE_TYPES.Identifier) return false;
      const variable = context.sourceCode
        .getDeclaredVariables(handler)
        .find((candidate) => candidate.name === pattern.name);
      if (variable === undefined) return false;
      return variable.references
        .filter((reference) => reference.isRead())
        .every((reference) => readsOtherField(reference.identifier));
    }

    return {
      Program(program) {
        busNames = localNamesOf(program, BUS_CLASS, (source) =>
          isPackage(source, KERNEL),
        );
      },
      NewExpression(node) {
        if (
          node.callee.type !== AST_NODE_TYPES.Identifier ||
          !busNames.has(node.callee.name)
        ) {
          return;
        }
        const [argument] = node.arguments;
        if (argument === undefined) {
          context.report({
            node,
            messageId: 'busWithoutEventTypeReport',
            data: { problem: WITHOUT_ON_ERROR },
          });
          return;
        }
        const options = unwrapped(argument);
        if (options.type !== AST_NODE_TYPES.ObjectExpression) return;
        const property = onErrorProperty(options);
        if (property === undefined) {
          if (
            options.properties.some(
              (candidate) => candidate.type === AST_NODE_TYPES.SpreadElement,
            )
          ) {
            return;
          }
          context.report({
            node,
            messageId: 'busWithoutEventTypeReport',
            data: { problem: WITHOUT_ON_ERROR },
          });
          return;
        }
        const { value } = property;
        if (!isFunction(value) || !dropsEventType(value)) return;
        context.report({
          node: property,
          messageId: 'busWithoutEventTypeReport',
          data: { problem: DROPS_TYPE },
        });
      },
    };
  },
});
