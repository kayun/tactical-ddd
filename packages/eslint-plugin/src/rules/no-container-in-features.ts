/**
 * `@tactical-ddd/no-container-in-features`: a `features` library neither
 * loads modules, nor binds dynamic values, nor resolves from the container.
 *
 * It enforces the lint clause of one Signals bullet:
 *
 * - TD-0017 #2 — `container.load(` or `toDynamicValue(` in a `features`
 *   library, `container.get(` there outside a `useContainer` selector — a
 *   `*.module.spec.ts` loading the module beside it excepted. The bullet's
 *   other clause, `new SomeCoreClass(` outside that class's `core` library, is
 *   an import across the module boundary, which `@nx/enforce-module-boundaries`
 *   already reports (TD-0006); this rule does not repeat it.
 *
 * The rule reads the path through `utils/file-path.ts` and checks only the
 * source files of a `features` library. Every spec and `*.testing.*` file is
 * skipped, not just the sibling `*.module.spec.ts`: TD-0017's Consequences let
 * a spec build its own container, and a spec loading a module other than its
 * sibling is `module-spec-loads-its-sibling`'s, not this rule's. Reporting
 * less than the bullet is what TD-0028 allows.
 *
 * The reported constructs are calls through a member callee:
 *
 * - `<anything>.toDynamicValue(…)`;
 * - `<container>.load(…)`;
 * - `<container>.get(…)`, unless the call is inside the function passed as
 *   the first argument of `useContainer(…)`.
 *
 * A container receiver is recognised by its syntax alone, since a rule has no
 * type information (TD-0028): an identifier named `container` or ending in
 * `Container`, `this.container`, or `useContainer()` called with no argument.
 * A container under any other name is not reported. Only `@tactical-ddd/react`
 * exports `useContainer`; the Vue and Lit bindings have no selector, so
 * `container.get(` there is always reported.
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';

type MessageId = 'containerCallInFeatures';

const USE_CONTAINER = 'useContainer';

/** `container`, `*Container`, `this.container` or `useContainer()`. */
function isContainerReceiver(node: TSESTree.Expression): boolean {
  switch (node.type) {
    case AST_NODE_TYPES.Identifier:
      return node.name === 'container' || node.name.endsWith('Container');
    case AST_NODE_TYPES.MemberExpression:
      return (
        !node.computed &&
        node.object.type === AST_NODE_TYPES.ThisExpression &&
        node.property.type === AST_NODE_TYPES.Identifier &&
        node.property.name === 'container'
      );
    case AST_NODE_TYPES.CallExpression:
      return isUseContainerCall(node) && node.arguments.length === 0;
    default:
      return false;
  }
}

function isUseContainerCall(node: TSESTree.CallExpression): boolean {
  return (
    node.callee.type === AST_NODE_TYPES.Identifier &&
    node.callee.name === USE_CONTAINER
  );
}

/** `node` sits inside a function passed as `useContainer`'s first argument. */
function isInSelector(node: TSESTree.Node): boolean {
  // The walk stops at `Program`, whose `parent` is not a node.
  for (
    let current: TSESTree.Node = node;
    current.type !== AST_NODE_TYPES.Program;
    current = current.parent
  ) {
    if (
      (current.type === AST_NODE_TYPES.ArrowFunctionExpression ||
        current.type === AST_NODE_TYPES.FunctionExpression) &&
      current.parent.type === AST_NODE_TYPES.CallExpression &&
      isUseContainerCall(current.parent) &&
      current.parent.arguments[0] === current
    ) {
      return true;
    }
  }
  return false;
}

/** The name of a non-computed member callee's property, if any. */
function memberCall(
  node: TSESTree.CallExpression,
):
  | { readonly name: string; readonly receiver: TSESTree.Expression }
  | undefined {
  const { callee } = node;
  if (
    callee.type !== AST_NODE_TYPES.MemberExpression ||
    callee.computed ||
    callee.property.type !== AST_NODE_TYPES.Identifier
  ) {
    return undefined;
  }
  return { name: callee.property.name, receiver: callee.object };
}

export const noContainerInFeatures = createRule<[], MessageId>({
  name: 'no-container-in-features',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow loading modules, binding dynamic values or resolving from the container in a features library.',
      record: 'TD-0017',
    },
    schema: [],
    messages: {
      containerCallInFeatures: {
        record: 'TD-0017',
        reason:
          'a features library loads modules, binds dynamic values or resolves from the container',
        destination:
          'bind in the features module with options.bind(...).to...; resolve the facade through useInjection/InjectionController or a useContainer selector; the composition root loads the modules',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (
      file.kind !== 'library' ||
      file.layer !== 'features' ||
      !file.isSource ||
      file.isSpec ||
      file.isTesting ||
      file.isEslintConfig
    ) {
      return {};
    }
    return {
      CallExpression(node) {
        const call = memberCall(node);
        if (call === undefined) return;
        const reported =
          call.name === 'toDynamicValue' ||
          (call.name === 'load' && isContainerReceiver(call.receiver)) ||
          (call.name === 'get' &&
            isContainerReceiver(call.receiver) &&
            !isInSelector(node));
        if (reported) {
          context.report({ node, messageId: 'containerCallInFeatures' });
        }
      },
    };
  },
});
