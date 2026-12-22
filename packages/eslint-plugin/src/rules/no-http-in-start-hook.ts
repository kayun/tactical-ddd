/**
 * `@tactical-ddd/no-http-in-start-hook`: a domain's start hook starts the
 * long-lived actors its facade publishes and nothing else; HTTP policy is
 * bound in the core module, the transport in the composition root.
 *
 * It enforces two Signals bullets, with one message per bullet, each citing
 * one record:
 *
 * - TD-0017 #13 (`httpNameInStartHook`): "A start hook or its disposer that
 *   names `HttpInterceptor` or the transport." The transport is
 *   `HttpTransport` or `FetchHttpTransport`.
 * - TD-0027 #2 (`interceptorWiringInStartHook`): "`HttpInterceptor`,
 *   `addInterceptor(`, `.use(` or `interceptTransport(` inside a start hook
 *   or its disposer."
 *
 * Precedence: both bullets name `HttpInterceptor`. A wiring call
 * (`addInterceptor(`, `.use(`, `interceptTransport(`) is the more specific
 * match, so it is reported once, with TD-0027 #2, and an HTTP name inside
 * that call (its callee or arguments) is not reported again. A name outside
 * a wiring call is reported with TD-0017 #13, the record that says what a
 * start hook may name. One report per node.
 *
 * A start hook is an exported function whose name matches `start[A-Z]…`, the
 * way the domain core module template writes it:
 *
 * - `export const start<Name> = <arrow function | function expression>`;
 * - `export function start<Name>(…)`;
 * - a top-level `const` of such a function, or a function declaration,
 *   re-exported under a `start<Name>` name through `export { … }`.
 *
 * Its disposer is any function nested in the hook, and, when the hook returns
 * an identifier that resolves (scope analysis) to a top-level function
 * declaration or a top-level `const` of an arrow or function expression of
 * the same file, that function too, reported under the hook's name.
 *
 * What counts inside a hook or its disposer:
 *
 * - a wiring call (TD-0027 #2): a call whose callee is the identifier
 *   `addInterceptor` or `interceptTransport`, or a non-computed member whose
 *   property is `addInterceptor`, `interceptTransport` or `use`;
 * - an HTTP name (TD-0017 #13): an identifier or a type reference whose name,
 *   or the name it was imported under, is `HttpInterceptor`, `HttpTransport`
 *   or `FetchHttpTransport` — `HttpInterceptor.$` and type annotations
 *   included.
 *
 * It runs on the source files (`src/**`) of a `core[-<platform>]` library;
 * specs, `*.testing.*` files and ESLint configs are not checked. It decides
 * from the AST and the path alone, with scope analysis for the returned
 * disposer (TD-0028). It misses namespace access (`C.HttpInterceptor`), a
 * hook assembled dynamically, and a disposer imported from another file.
 */
import {
  AST_NODE_TYPES,
  type TSESLint,
  type TSESTree,
} from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';
import { importedNames } from '../utils/module-syntax.js';

type MessageId = 'httpNameInStartHook' | 'interceptorWiringInStartHook';

type FunctionNode =
  | TSESTree.ArrowFunctionExpression
  | TSESTree.FunctionDeclaration
  | TSESTree.FunctionExpression;

/** A function body the rule checks, and the hook it belongs to. */
interface CheckedFunction {
  readonly node: FunctionNode;
  readonly hook: string;
}

const START_HOOK = /^start[A-Z]/;
const HTTP_NAMES: ReadonlySet<string> = new Set([
  'HttpInterceptor',
  'HttpTransport',
  'FetchHttpTransport',
]);
const WIRING_FUNCTIONS: ReadonlySet<string> = new Set([
  'addInterceptor',
  'interceptTransport',
]);
const USE = 'use';

function isFunction(
  node: TSESTree.Node | null | undefined,
): node is FunctionNode {
  return (
    node !== null &&
    node !== undefined &&
    (node.type === AST_NODE_TYPES.ArrowFunctionExpression ||
      node.type === AST_NODE_TYPES.FunctionDeclaration ||
      node.type === AST_NODE_TYPES.FunctionExpression)
  );
}

/** `addInterceptor(` / `.use(` / `interceptTransport(` of a wiring call, else `undefined`. */
function wiringOf(node: TSESTree.CallExpression): string | undefined {
  const { callee } = node;
  if (callee.type === AST_NODE_TYPES.Identifier) {
    return WIRING_FUNCTIONS.has(callee.name) ? `${callee.name}(` : undefined;
  }
  if (
    callee.type === AST_NODE_TYPES.MemberExpression &&
    !callee.computed &&
    callee.property.type === AST_NODE_TYPES.Identifier
  ) {
    const { name } = callee.property;
    if (name === USE) return '.use(';
    return WIRING_FUNCTIONS.has(name) ? `${name}(` : undefined;
  }
  return undefined;
}

/** The identifier is a name being referred to, not a property key or a member's property. */
function isReference(node: TSESTree.Identifier): boolean {
  const { parent } = node;
  switch (parent.type) {
    case AST_NODE_TYPES.MemberExpression:
      return parent.computed || parent.property !== node;
    case AST_NODE_TYPES.Property:
      // `{ HttpTransport }` gives a key and a value node: the value is the reference.
      return parent.computed || parent.value === node;
    case AST_NODE_TYPES.TSQualifiedName:
      return parent.left === node;
    case AST_NODE_TYPES.PropertyDefinition:
    case AST_NODE_TYPES.MethodDefinition:
    case AST_NODE_TYPES.TSPropertySignature:
    case AST_NODE_TYPES.TSMethodSignature:
      return parent.computed || parent.key !== node;
    default:
      return true;
  }
}

/** `node` sits directly in the program, or in a top-level `export`. */
function isTopLevel(node: TSESTree.Node): boolean {
  const { parent } = node;
  return (
    parent?.type === AST_NODE_TYPES.Program ||
    (parent?.type === AST_NODE_TYPES.ExportNamedDeclaration &&
      parent.parent.type === AST_NODE_TYPES.Program)
  );
}

function within(node: TSESTree.Node, container: TSESTree.Node): boolean {
  return (
    node.range[0] >= container.range[0] && node.range[1] <= container.range[1]
  );
}

export const noHttpInStartHook = createRule<[], MessageId>({
  name: 'no-http-in-start-hook',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow HttpInterceptor, the HTTP transport and interceptor wiring inside an exported start<Name> hook of a core library and its disposer.',
      record: 'TD-0017',
    },
    schema: [],
    messages: {
      httpNameInStartHook: {
        record: 'TD-0017',
        reason: '`{{name}}` named in start hook `{{hook}}` or its disposer',
        destination:
          'bind HTTP policy on `HttpInterceptor.$` in `<name>-core.module.ts` and the transport in apps/<app>/src/composition-root.ts; the hook starts long-lived actors only',
      },
      interceptorWiringInStartHook: {
        record: 'TD-0027',
        reason: '`{{call}}` in start hook `{{hook}}` or its disposer',
        destination:
          'bind(HttpInterceptor.$).to(X).inSingletonScope() in `<name>-core.module.ts` (interceptor generator); order by module load order in the composition root',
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
    const { sourceCode } = context;
    let imports: ReadonlyMap<string, string> = new Map();
    // A disposer declared above its hook is visited before the hook's
    // `return` names it, so candidates are collected during the traversal
    // and checked once every hook and disposer is known.
    const hooks: CheckedFunction[] = [];
    const names: TSESTree.Identifier[] = [];
    const calls: TSESTree.CallExpression[] = [];

    /** The top-level function `identifier` resolves to, else `undefined`. */
    function topLevelFunction(
      identifier: TSESTree.Identifier,
    ): FunctionNode | undefined {
      let scope: TSESLint.Scope.Scope | null = sourceCode.getScope(identifier);
      while (scope) {
        const variable = scope.set.get(identifier.name);
        if (variable) {
          if (scope.type !== 'module' && scope.type !== 'global') {
            return undefined;
          }
          for (const definition of variable.defs) {
            const { node } = definition;
            if (
              node.type === AST_NODE_TYPES.FunctionDeclaration &&
              isTopLevel(node)
            ) {
              return node;
            }
            if (
              node.type === AST_NODE_TYPES.VariableDeclarator &&
              node.parent.kind === 'const' &&
              isTopLevel(node.parent) &&
              isFunction(node.init)
            ) {
              return node.init;
            }
          }
          return undefined;
        }
        scope = scope.upper;
      }
      return undefined;
    }

    /** The exported start hooks of `program`, by name. */
    function startHooks(program: TSESTree.Program): CheckedFunction[] {
      const found: CheckedFunction[] = [];
      for (const statement of program.body) {
        if (
          statement.type !== AST_NODE_TYPES.ExportNamedDeclaration ||
          statement.source !== null
        ) {
          continue;
        }
        const { declaration } = statement;
        if (
          declaration?.type === AST_NODE_TYPES.FunctionDeclaration &&
          declaration.id !== null &&
          START_HOOK.test(declaration.id.name)
        ) {
          found.push({ node: declaration, hook: declaration.id.name });
        }
        if (declaration?.type === AST_NODE_TYPES.VariableDeclaration) {
          for (const declarator of declaration.declarations) {
            if (
              declarator.id.type === AST_NODE_TYPES.Identifier &&
              START_HOOK.test(declarator.id.name) &&
              isFunction(declarator.init)
            ) {
              found.push({ node: declarator.init, hook: declarator.id.name });
            }
          }
        }
        for (const specifier of statement.specifiers) {
          const { local, exported } = specifier;
          if (
            exported.type !== AST_NODE_TYPES.Identifier ||
            local.type !== AST_NODE_TYPES.Identifier ||
            !START_HOOK.test(exported.name)
          ) {
            continue;
          }
          const target = topLevelFunction(local);
          if (target && !found.some((entry) => entry.node === target)) {
            found.push({ node: target, hook: exported.name });
          }
        }
      }
      return found;
    }

    function checkedFunctionOf(
      node: TSESTree.Node,
    ): CheckedFunction | undefined {
      return hooks.find((entry) => within(node, entry.node));
    }

    /** A wiring call around `node`, inside the checked function `fn`. */
    function insideWiringCall(node: TSESTree.Node, fn: FunctionNode): boolean {
      return sourceCode
        .getAncestors(node)
        .some(
          (ancestor) =>
            ancestor.type === AST_NODE_TYPES.CallExpression &&
            within(ancestor, fn) &&
            wiringOf(ancestor) !== undefined,
        );
    }

    /** The nearest function around `node`. */
    function enclosingFunction(node: TSESTree.Node): FunctionNode | undefined {
      let current: TSESTree.Node | undefined = node.parent;
      while (current) {
        if (isFunction(current)) return current;
        current = current.parent;
      }
      return undefined;
    }

    function checkName(node: TSESTree.Identifier): void {
      const entry = checkedFunctionOf(node);
      if (!entry || !isReference(node)) return;
      const name = imports.get(node.name) ?? node.name;
      if (!HTTP_NAMES.has(name) || insideWiringCall(node, entry.node)) return;
      context.report({
        node,
        messageId: 'httpNameInStartHook',
        data: { name, hook: entry.hook },
      });
    }

    function checkCall(node: TSESTree.CallExpression): void {
      const call = wiringOf(node);
      if (call === undefined) return;
      const entry = checkedFunctionOf(node);
      if (!entry || insideWiringCall(node, entry.node)) return;
      context.report({
        node,
        messageId: 'interceptorWiringInStartHook',
        data: { call, hook: entry.hook },
      });
    }

    function addDisposer(
      returned: TSESTree.Node | null,
      owner: FunctionNode,
    ): void {
      if (returned?.type !== AST_NODE_TYPES.Identifier) return;
      const hook = hooks.find((entry) => entry.node === owner);
      if (!hook) return;
      const disposer = topLevelFunction(returned);
      if (disposer && !hooks.some((entry) => entry.node === disposer)) {
        hooks.push({ node: disposer, hook: hook.hook });
      }
    }

    return {
      Program(program) {
        imports = importedNames(program);
        hooks.push(...startHooks(program));
      },
      ReturnStatement(node) {
        const owner = enclosingFunction(node);
        if (owner) addDisposer(node.argument, owner);
      },
      'ArrowFunctionExpression[expression=true]'(
        node: TSESTree.ArrowFunctionExpression,
      ) {
        addDisposer(node.body, node);
      },
      Identifier(node) {
        names.push(node);
      },
      CallExpression(node) {
        calls.push(node);
      },
      'Program:exit'() {
        for (const call of calls) checkCall(call);
        for (const name of names) checkName(name);
      },
    };
  },
});
