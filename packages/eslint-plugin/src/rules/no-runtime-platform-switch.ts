/**
 * `@tactical-ddd/no-runtime-platform-switch`: a `ui` or `features` library
 * does not choose at run time which module to load for its platform.
 *
 * Signals:
 * - TD-0020 #9 (`runtimePlatformSwitch`): "`Platform.OS`, `typeof window` or
 *   `typeof process` choosing an import in a `ui` or `features` library."
 *
 * It runs on the `src/` files of a `ui` or `features` library (any platform
 * suffix), specs included: the bullet exempts none.
 *
 * A probe is `Platform.OS` (non-computed, on the identifier `Platform`) or
 * `typeof window` / `typeof process`. A probe chooses when it sits in the test
 * of an `if`, of a conditional expression, or in the discriminant or a case
 * test of a `switch`. A load is an `import()` or a `require()` called by that
 * bare name. Each load in a branch of such a statement (anywhere inside it,
 * nested functions included) is reported once, on the load, naming the
 * statement's first probe.
 *
 * Not read (syntax only, TD-0028): `Platform.select`, `.native.tsx` files,
 * `typeof globalThis.window`, `Platform['OS']`, `require` reached under
 * another name, and a probe whose branch loads nothing.
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';

type MessageId = 'runtimePlatformSwitch';

/** A statement or expression whose test chooses a branch. */
type Switch =
  | TSESTree.IfStatement
  | TSESTree.ConditionalExpression
  | TSESTree.SwitchStatement;

const TYPEOF_PROBES: ReadonlySet<string> = new Set(['window', 'process']);

/** The probe's text, or `undefined` when `node` is not one. */
function probeOf(node: TSESTree.Node): string | undefined {
  if (
    node.type === AST_NODE_TYPES.MemberExpression &&
    !node.computed &&
    node.object.type === AST_NODE_TYPES.Identifier &&
    node.object.name === 'Platform' &&
    node.property.type === AST_NODE_TYPES.Identifier &&
    node.property.name === 'OS'
  ) {
    return 'Platform.OS';
  }
  if (
    node.type === AST_NODE_TYPES.UnaryExpression &&
    node.operator === 'typeof' &&
    node.argument.type === AST_NODE_TYPES.Identifier &&
    TYPEOF_PROBES.has(node.argument.name)
  ) {
    return `typeof ${node.argument.name}`;
  }
  return undefined;
}

/** The switch whose test `child` is, given `child`'s parent. */
function switchTestedBy(
  child: TSESTree.Node,
  parent: TSESTree.Node,
): Switch | undefined {
  switch (parent.type) {
    case AST_NODE_TYPES.IfStatement:
    case AST_NODE_TYPES.ConditionalExpression:
      return parent.test === child ? parent : undefined;
    case AST_NODE_TYPES.SwitchStatement:
      return parent.discriminant === child ? parent : undefined;
    case AST_NODE_TYPES.SwitchCase:
      return parent.test === child ? parent.parent : undefined;
    default:
      return undefined;
  }
}

/** The switch one of whose branches `child` is, given `child`'s parent. */
function switchBranchedBy(
  child: TSESTree.Node,
  parent: TSESTree.Node,
): Switch | undefined {
  switch (parent.type) {
    case AST_NODE_TYPES.IfStatement:
    case AST_NODE_TYPES.ConditionalExpression:
      return parent.consequent === child || parent.alternate === child
        ? parent
        : undefined;
    case AST_NODE_TYPES.SwitchCase:
      return parent.test === child ? undefined : parent.parent;
    default:
      return undefined;
  }
}

/** `node` and its ancestors as `[child, parent]` pairs, up to `Program`. */
function* ancestry(
  node: TSESTree.Node,
): Generator<readonly [TSESTree.Node, TSESTree.Node]> {
  // The walk stops at `Program`, whose `parent` is not a node.
  for (
    let child: TSESTree.Node = node;
    child.type !== AST_NODE_TYPES.Program;
    child = child.parent
  ) {
    yield [child, child.parent];
  }
}

/** `require(…)` called by that bare name. */
function isRequireCall(node: TSESTree.CallExpression): boolean {
  return (
    node.callee.type === AST_NODE_TYPES.Identifier &&
    node.callee.name === 'require'
  );
}

export const noRuntimePlatformSwitch = createRule<[], MessageId>({
  name: 'no-runtime-platform-switch',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow choosing a module to load by Platform.OS, typeof window or typeof process in a ui or features library.',
      record: 'TD-0020',
    },
    schema: [],
    messages: {
      runtimePlatformSwitch: {
        record: 'TD-0020',
        reason:
          "'{{probe}}' chooses at run time which module this ui or features library loads",
        destination:
          'put each variant in its own ui-<platform> or features-<platform> library and let the application on that platform load it',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (
      file.kind !== 'library' ||
      !file.isSource ||
      (file.layer !== 'ui' && file.layer !== 'features')
    ) {
      return {};
    }

    /**
     * Each switch tested by a probe → its first probe in source order. ESLint
     * enters nodes in source order, so the first probe recorded is the first.
     */
    const probed = new Map<Switch, string>();
    const loads: TSESTree.Node[] = [];

    const recordProbe = (node: TSESTree.Node): void => {
      const probe = probeOf(node);
      if (probe === undefined) return;
      for (const [child, parent] of ancestry(node)) {
        const tested = switchTestedBy(child, parent);
        if (tested === undefined) continue;
        if (!probed.has(tested)) probed.set(tested, probe);
        return;
      }
    };

    return {
      MemberExpression: recordProbe,
      UnaryExpression: recordProbe,
      ImportExpression(node) {
        loads.push(node);
      },
      CallExpression(node) {
        if (isRequireCall(node)) loads.push(node);
      },
      'Program:exit'() {
        for (const load of loads) {
          for (const [child, parent] of ancestry(load)) {
            const branched = switchBranchedBy(child, parent);
            const probe =
              branched === undefined ? undefined : probed.get(branched);
            if (probe === undefined) continue;
            context.report({
              node: load,
              messageId: 'runtimePlatformSwitch',
              data: { probe },
            });
            break;
          }
        }
      },
    };
  },
});
