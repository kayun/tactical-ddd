/**
 * `@tactical-ddd/no-bus-in-repository`: a repository writes; announcing the
 * write is the use case's job.
 *
 * It enforces TD-0015 Signals #1 — "`EventBus` in a repository's constructor,
 * or `publish` inside `save`" — with one message, `busInRepository`, for
 * either clause, in a repository class:
 *
 * - a constructor parameter (a parameter property included) whose type is
 *   `EventBus` or `EventBus<…>`, or that is injected with
 *   `@inject(EventBus.$)`. Reported once per parameter;
 * - a `.publish(…)` or `.publishAll(…)` call anywhere inside its `save`
 *   method, a transaction callback included. Each call is reported.
 *
 * A class is a repository when its name ends in `Repository` or
 * `RepositoryAdapter`, or when it `implements` a type named `Repository` or
 * ending in `Repository` or `RepositoryPort` (TD-0012 names the port
 * `<X>RepositoryPort`; the adapter generator writes `<Name>Adapter implements
 * <PortType>`). `EventBus` is the name imported from `@tactical-ddd/core` or a
 * contracts package (a bare specifier whose last segment ends in `contracts`),
 * under any local name.
 *
 * A use case that injects the bus and calls `publishAll` after
 * `await repository.save(…)` is what TD-0015 prescribes and is not a
 * repository. An outbox adapter that drains `pullEvents()` into its store
 * inside `save` does not publish and is allowed.
 *
 * Syntax only (TD-0028): a namespace (`core.EventBus`), an `EventBus` declared
 * locally or reached without a named import, and a class that is a repository
 * only through `extends` are not resolved. It runs on every file of a library
 * or an application except an `eslint.config.*`; specs and `*.testing.*` files
 * are checked too, since an in-memory repository that publishes from `save`
 * would hide a use case that forgets to.
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';
import {
  isBareSpecifier,
  isPackage,
  localNamesOf,
} from '../utils/module-syntax.js';

type MessageId = 'busInRepository';

const KERNEL = '@tactical-ddd/core';
const BUS_PORT = 'EventBus';
const CONTRACTS_SUFFIX = 'contracts';
const SAVE = 'save';
const PUBLISH_METHODS: ReadonlySet<string> = new Set(['publish', 'publishAll']);
const REPOSITORY_CLASS_SUFFIXES = ['Repository', 'RepositoryAdapter'] as const;
const REPOSITORY_TYPE_SUFFIXES = ['Repository', 'RepositoryPort'] as const;
const CONSTRUCTOR_CLAUSE = 'takes `EventBus` in its constructor';

type ClassNode = TSESTree.ClassDeclaration | TSESTree.ClassExpression;

/** The last `/`-separated segment of a specifier. */
function lastSegment(specifier: string): string {
  return specifier.slice(specifier.lastIndexOf('/') + 1);
}

/** The kernel, or a contracts package that re-exports its port. */
function isBusSource(source: string): boolean {
  return (
    isPackage(source, KERNEL) ||
    (isBareSpecifier(source) && lastSegment(source).endsWith(CONTRACTS_SUFFIX))
  );
}

function endsWithAny(name: string, suffixes: readonly string[]): boolean {
  return suffixes.some((suffix) => name.endsWith(suffix));
}

/** A class named or typed as a repository, read off its declaration alone. */
function isRepositoryClass(node: ClassNode): boolean {
  if (
    node.id !== null &&
    endsWithAny(node.id.name, REPOSITORY_CLASS_SUFFIXES)
  ) {
    return true;
  }
  return node.implements.some(
    (clause) =>
      clause.expression.type === AST_NODE_TYPES.Identifier &&
      endsWithAny(clause.expression.name, REPOSITORY_TYPE_SUFFIXES),
  );
}

/** The name of a non-computed `Identifier` or string `Literal` key. */
function keyName(
  member: TSESTree.MethodDefinition | TSESTree.PropertyDefinition,
): string | undefined {
  if (member.computed) return undefined;
  const { key } = member;
  if (key.type === AST_NODE_TYPES.Identifier) return key.name;
  if (key.type === AST_NODE_TYPES.Literal && typeof key.value === 'string') {
    return key.value;
  }
  return undefined;
}

/** A `save` method, or a `save` property holding an arrow or function. */
function isSaveMember(node: TSESTree.Node): boolean {
  if (node.type === AST_NODE_TYPES.MethodDefinition) {
    return node.kind === 'method' && keyName(node) === SAVE;
  }
  if (node.type === AST_NODE_TYPES.PropertyDefinition) {
    return (
      node.value !== null &&
      (node.value.type === AST_NODE_TYPES.ArrowFunctionExpression ||
        node.value.type === AST_NODE_TYPES.FunctionExpression) &&
      keyName(node) === SAVE
    );
  }
  return false;
}

/** The parameter a `TSParameterProperty` wraps, else the parameter itself. */
function unwrapParameter(
  parameter: TSESTree.Parameter,
): TSESTree.Parameter | TSESTree.TSParameterProperty['parameter'] {
  return parameter.type === AST_NODE_TYPES.TSParameterProperty
    ? parameter.parameter
    : parameter;
}

export const noBusInRepository = createRule<[], MessageId>({
  name: 'no-bus-in-repository',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow an EventBus in a repository constructor and publish calls inside a repository save.',
      record: 'TD-0015',
    },
    schema: [],
    messages: {
      busInRepository: {
        record: 'TD-0015',
        reason: 'a repository {{clause}}',
        destination:
          'the repository only writes; the use case calls bus.publishAll(root.pullEvents()) after await repository.save(root), as its last statement; a fact that must outlive the process goes to an outbox the adapter writes in its transaction',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (file.kind === 'none' || file.isEslintConfig) return {};
    let busNames: ReadonlySet<string> = new Set();

    function isBusType(
      annotation: TSESTree.TSTypeAnnotation | undefined,
    ): boolean {
      if (annotation === undefined) return false;
      const type = annotation.typeAnnotation;
      return (
        type.type === AST_NODE_TYPES.TSTypeReference &&
        type.typeName.type === AST_NODE_TYPES.Identifier &&
        busNames.has(type.typeName.name)
      );
    }

    /** `@inject(<EventBus>.$)` with `<EventBus>` an imported bus name. */
    function isBusInjection(decorator: TSESTree.Decorator): boolean {
      const { expression } = decorator;
      if (expression.type !== AST_NODE_TYPES.CallExpression) return false;
      const [token] = expression.arguments;
      return (
        expression.callee.type === AST_NODE_TYPES.Identifier &&
        expression.callee.name === 'inject' &&
        token !== undefined &&
        token.type === AST_NODE_TYPES.MemberExpression &&
        !token.computed &&
        token.property.type === AST_NODE_TYPES.Identifier &&
        token.property.name === '$' &&
        token.object.type === AST_NODE_TYPES.Identifier &&
        busNames.has(token.object.name)
      );
    }

    function takesBus(parameter: TSESTree.Parameter): boolean {
      const inner = unwrapParameter(parameter);
      const decorators = [...parameter.decorators, ...inner.decorators];
      return (
        ('typeAnnotation' in inner && isBusType(inner.typeAnnotation)) ||
        decorators.some(isBusInjection)
      );
    }

    function checkClass(node: ClassNode): void {
      if (busNames.size === 0 || !isRepositoryClass(node)) return;
      for (const member of node.body.body) {
        if (
          member.type !== AST_NODE_TYPES.MethodDefinition ||
          member.kind !== 'constructor'
        ) {
          continue;
        }
        for (const parameter of member.value.params) {
          if (!takesBus(parameter)) continue;
          context.report({
            node: parameter,
            messageId: 'busInRepository',
            data: { clause: CONSTRUCTOR_CLAUSE },
          });
        }
      }
    }

    /**
     * True when the innermost class member around `node` is the `save` member
     * of a repository class: a call in a nested class's member is that
     * class's, not the repository's.
     */
    function isInRepositorySave(node: TSESTree.Node): boolean {
      let current: TSESTree.Node = node;
      while (current.type !== AST_NODE_TYPES.Program) {
        current = current.parent;
        if (
          current.type !== AST_NODE_TYPES.MethodDefinition &&
          current.type !== AST_NODE_TYPES.PropertyDefinition
        ) {
          continue;
        }
        const owner = current.parent.parent;
        return (
          isSaveMember(current) &&
          (owner.type === AST_NODE_TYPES.ClassDeclaration ||
            owner.type === AST_NODE_TYPES.ClassExpression) &&
          isRepositoryClass(owner)
        );
      }
      return false;
    }

    return {
      Program(program) {
        busNames = localNamesOf(program, BUS_PORT, isBusSource);
      },
      ClassDeclaration: checkClass,
      ClassExpression: checkClass,
      CallExpression(node) {
        const { callee } = node;
        if (
          callee.type !== AST_NODE_TYPES.MemberExpression ||
          callee.computed ||
          callee.property.type !== AST_NODE_TYPES.Identifier ||
          !PUBLISH_METHODS.has(callee.property.name) ||
          !isInRepositorySave(node)
        ) {
          return;
        }
        context.report({
          node,
          messageId: 'busInRepository',
          data: { clause: `calls \`${callee.property.name}\` inside \`save\`` },
        });
      },
    };
  },
});
