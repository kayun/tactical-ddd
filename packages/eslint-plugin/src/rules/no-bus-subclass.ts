/**
 * `@tactical-ddd/no-bus-subclass`: the kernel's event bus is used as it is,
 * behind the port it implements.
 *
 * It enforces TD-0022 Signals #5 — "`extends DomainEventBus`, or a class
 * implementing `EventBus` with a method the kernel port does not have" — with
 * one message per clause:
 *
 * - `busSubclass` — a class declaration or expression whose superclass is
 *   `DomainEventBus`, or the name it was imported under, from
 *   `@tactical-ddd/core`;
 * - `widenedBusPort` — a class whose `implements` names `EventBus`, or the
 *   name it was imported under, from `@tactical-ddd/core` or a contracts
 *   package (a bare specifier whose last segment ends in `contracts`, such as
 *   `@org/shared-contracts`), that declares a public method — a method, or a
 *   property holding an arrow or function expression — the port does not
 *   have. Each such member is reported.
 *
 * Constructors, accessors, static members, `private`/`protected`/`#private`
 * members, computed keys and data properties are not methods of the port's
 * surface and are not reported, so a test double that implements the port
 * with only its methods is allowed in a spec or a `*.testing.*` file.
 *
 * Syntax only (TD-0028): a name reached without a named import, a namespace
 * (`core.EventBus`) or an `implements` of an interface that extends `EventBus`
 * is not resolved. It runs on every file of a library or an application
 * except an `eslint.config.*`.
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';
import {
  isBareSpecifier,
  isPackage,
  localNamesOf,
} from '../utils/module-syntax.js';

type MessageId = 'busSubclass' | 'widenedBusPort';

/**
 * The methods of the `EventBus` port, a mirror of the interface in
 * packages/core/src/lib/event-bus.ts: the plugin imports no `@tactical-ddd/*`
 * package (ADR-0013), so a method added to the port is added here too.
 */
const EVENT_BUS_PORT_METHODS: ReadonlySet<string> = new Set([
  'publish',
  'publishAll',
  'on',
]);

const KERNEL = '@tactical-ddd/core';
const BUS_CLASS = 'DomainEventBus';
const BUS_PORT = 'EventBus';
const CONTRACTS_SUFFIX = 'contracts';

type ClassNode = TSESTree.ClassDeclaration | TSESTree.ClassExpression;

/** The last `/`-separated segment of a specifier. */
function lastSegment(specifier: string): string {
  return specifier.slice(specifier.lastIndexOf('/') + 1);
}

/** The kernel, or a contracts package that re-exports its port. */
function isPortSource(source: string): boolean {
  return (
    isPackage(source, KERNEL) ||
    (isBareSpecifier(source) && lastSegment(source).endsWith(CONTRACTS_SUFFIX))
  );
}

/** The name of a public, non-static, non-computed member, else `undefined`. */
function publicName(
  member: TSESTree.MethodDefinition | TSESTree.PropertyDefinition,
): string | undefined {
  if (
    member.static ||
    member.computed ||
    member.accessibility === 'private' ||
    member.accessibility === 'protected'
  ) {
    return undefined;
  }
  const { key } = member;
  if (key.type === AST_NODE_TYPES.Identifier) return key.name;
  if (key.type === AST_NODE_TYPES.Literal && typeof key.value === 'string') {
    return key.value;
  }
  return undefined;
}

/** A public method of the class body: its name, else `undefined`. */
function publicMethodName(member: TSESTree.ClassElement): string | undefined {
  if (member.type === AST_NODE_TYPES.MethodDefinition) {
    return member.kind === 'method' ? publicName(member) : undefined;
  }
  if (
    member.type === AST_NODE_TYPES.PropertyDefinition &&
    member.value !== null &&
    (member.value.type === AST_NODE_TYPES.ArrowFunctionExpression ||
      member.value.type === AST_NODE_TYPES.FunctionExpression)
  ) {
    return publicName(member);
  }
  return undefined;
}

export const noBusSubclass = createRule<[], MessageId>({
  name: 'no-bus-subclass',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow extending DomainEventBus and widening the EventBus port with methods it does not have.',
      record: 'TD-0022',
    },
    schema: [],
    messages: {
      busSubclass: {
        record: 'TD-0022',
        reason: 'a class `extends DomainEventBus`',
        destination:
          'use the kernel bus as it is, built once in apps/<app>/src/composition-root.ts (composition-root generator); behaviour around it goes in an event handler or in `onError`',
      },
      widenedBusPort: {
        record: 'TD-0022',
        reason:
          'a class implementing `EventBus` declares `{{method}}`, a method the kernel port does not have',
        destination:
          'keep to `publish`, `publishAll` and `on` of `EventBus` from @tactical-ddd/core; anything else is a facade or a port of its own',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (file.kind === 'none' || file.isEslintConfig) return {};
    let busNames: ReadonlySet<string> = new Set();
    let portNames: ReadonlySet<string> = new Set();

    function implementsPort(node: ClassNode): boolean {
      return node.implements.some(
        (clause) =>
          clause.expression.type === AST_NODE_TYPES.Identifier &&
          portNames.has(clause.expression.name),
      );
    }

    function checkClass(node: ClassNode): void {
      const { superClass } = node;
      if (
        superClass !== null &&
        superClass.type === AST_NODE_TYPES.Identifier &&
        busNames.has(superClass.name)
      ) {
        context.report({ node: superClass, messageId: 'busSubclass' });
      }
      if (!implementsPort(node)) return;
      for (const member of node.body.body) {
        const method = publicMethodName(member);
        if (method === undefined || EVENT_BUS_PORT_METHODS.has(method)) {
          continue;
        }
        context.report({
          node: member,
          messageId: 'widenedBusPort',
          data: { method },
        });
      }
    }

    return {
      Program(program) {
        busNames = localNamesOf(program, BUS_CLASS, (source) =>
          isPackage(source, KERNEL),
        );
        portNames = localNamesOf(program, BUS_PORT, isPortSource);
      },
      ClassDeclaration: checkClass,
      ClassExpression: checkClass,
    };
  },
});
