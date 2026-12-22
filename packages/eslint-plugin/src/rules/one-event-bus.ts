/**
 * `@tactical-ddd/one-event-bus`: an application has one event bus, built and
 * bound by its composition root under the one token of the shared contracts.
 *
 * It enforces three Signals bullets of TD-0022, one message each:
 *
 * - #1 (`busConstructedOutsideRoot`) — "`new DomainEventBus(` in a
 *   `libs/**` file that is neither a `*.spec.ts` nor in a `type:testing`
 *   library, or twice in one `composition-root.ts`." A `type:testing`
 *   library is a tag this rule cannot read (TD-0028: a file's AST and path
 *   only), so the rule has no block there (no `RULE_LAYERS` entry); a
 *   `*.testing.*` file of any library stands in for it and is excepted.
 * - #2 (`secondBusToken`) — "`Symbol.for('shared/EventBus')` outside
 *   `libs/shared/contracts/src/lib/interfaces/event-bus.interface.ts`, or a
 *   second bus token (`AppEventBus`, `<Name>EventBus.$`) in an app or a
 *   domain." Only the lint half of the second-token clause is here: a
 *   variable whose name ends in `EventBus` and whose initialiser is a token
 *   (`{ $: … }`, `Symbol(…)` or `Symbol.for(…)`), declared in an application
 *   or a domain library. A second token of another shape stays review.
 * - #3 (`busBoundOutsideRoot`) — "`bind(EventBus.$)` in a `ContainerModule`
 *   or anywhere but `composition-root.ts` — a `toConstantValue` double in a
 *   `*.module.spec.ts`, which TD-0017 prescribes for a token the module does
 *   not bind, excepted." The exception is a call that is the object of a
 *   called, non-computed `.toConstantValue` in a `*.module.spec.*` file.
 *
 * `new DomainEventBus(` is recognised when `DomainEventBus` — or the name it
 * was imported under — comes from `@tactical-ddd/core`; `bind(<Name>.$)` when
 * `<Name>`, or the name it was imported under, is `EventBus`. Syntax only: a
 * name reached without an import is not resolved. A `new DomainEventBus(` in
 * an application file other than its `src/composition-root.ts`, a spec or a
 * `*.testing.*` file is reported too: it is the second bus the record forbids
 * (TD-0028 row: "outside a root, spec or testing library").
 *
 * It runs on every file of a library or an application except an
 * `eslint.config.*`. One node is reported once: a `Symbol.for('shared/EventBus')`
 * that initialises a token already reported as a second bus token is not
 * reported again.
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf, type FilePath } from '../utils/file-path.js';
import {
  boundTokenOwner,
  importedNames,
  isPackage,
} from '../utils/module-syntax.js';

type MessageId =
  | 'busConstructedOutsideRoot'
  | 'secondBusToken'
  | 'busBoundOutsideRoot';

const KERNEL = '@tactical-ddd/core';
const BUS_CLASS = 'DomainEventBus';
const BUS_TOKEN_OWNER = 'EventBus';
const BUS_TOKEN_KEY = 'shared/EventBus';
const TOKEN_FOLDER = 'interfaces';
const TOKEN_FILE = 'event-bus.interface.ts';
const TO_CONSTANT_VALUE = 'toConstantValue';

const IN_LIBRARY =
  'in a library file that is neither a spec nor a .testing file';
const IN_APPLICATION =
  'in an application file other than src/composition-root.ts, a spec or a .testing file';
const TWICE_IN_ROOT = 'a second time in one composition root';

/** `bind(…).toConstantValue(…)`: `node` is the object of a called `.toConstantValue`. */
function isConstantDouble(node: TSESTree.CallExpression): boolean {
  const { parent } = node;
  return (
    parent.type === AST_NODE_TYPES.MemberExpression &&
    parent.object === node &&
    !parent.computed &&
    parent.property.type === AST_NODE_TYPES.Identifier &&
    parent.property.name === TO_CONSTANT_VALUE &&
    parent.parent.type === AST_NODE_TYPES.CallExpression &&
    parent.parent.callee === parent
  );
}

/** The local names `DomainEventBus` is imported under from the kernel. */
function busClassNames(program: TSESTree.Program): ReadonlySet<string> {
  const names = new Set<string>();
  for (const statement of program.body) {
    if (
      statement.type !== AST_NODE_TYPES.ImportDeclaration ||
      !isPackage(statement.source.value, KERNEL)
    ) {
      continue;
    }
    for (const specifier of statement.specifiers) {
      if (
        specifier.type === AST_NODE_TYPES.ImportSpecifier &&
        specifier.imported.type === AST_NODE_TYPES.Identifier &&
        specifier.imported.name === BUS_CLASS
      ) {
        names.add(specifier.local.name);
      }
    }
  }
  return names;
}

/** `Symbol(…)` or `Symbol.for(…)`. */
function isSymbolCall(node: TSESTree.CallExpression): boolean {
  const { callee } = node;
  if (callee.type === AST_NODE_TYPES.Identifier) {
    return callee.name === 'Symbol';
  }
  return isSymbolFor(callee);
}

function isSymbolFor(callee: TSESTree.Expression): boolean {
  return (
    callee.type === AST_NODE_TYPES.MemberExpression &&
    !callee.computed &&
    callee.object.type === AST_NODE_TYPES.Identifier &&
    callee.object.name === 'Symbol' &&
    callee.property.type === AST_NODE_TYPES.Identifier &&
    callee.property.name === 'for'
  );
}

/** The text of a string literal or an expression-free template literal. */
function staticString(
  node: TSESTree.CallExpressionArgument | undefined,
): string | undefined {
  if (node === undefined) return undefined;
  if (node.type === AST_NODE_TYPES.Literal) {
    return typeof node.value === 'string' ? node.value : undefined;
  }
  if (node.type === AST_NODE_TYPES.TemplateLiteral) {
    const [quasi] = node.quasis;
    return node.expressions.length === 0 && quasi !== undefined
      ? (quasi.value.cooked ?? undefined)
      : undefined;
  }
  return undefined;
}

/** `Symbol.for('shared/EventBus')`, the key of the one bus token. */
function isBusTokenKey(node: TSESTree.CallExpression): boolean {
  return (
    isSymbolFor(node.callee) &&
    staticString(node.arguments[0]) === BUS_TOKEN_KEY
  );
}

/** `expr as T`, `expr satisfies T` and `expr!` read as `expr`. */
function unwrapped(node: TSESTree.Expression): TSESTree.Expression {
  let current = node;
  while (
    current.type === AST_NODE_TYPES.TSAsExpression ||
    current.type === AST_NODE_TYPES.TSSatisfiesExpression ||
    current.type === AST_NODE_TYPES.TSNonNullExpression
  ) {
    current = current.expression;
  }
  return current;
}

/** A token initialiser: `{ $: … }`, `Symbol(…)` or `Symbol.for(…)`. */
function isTokenInit(init: TSESTree.Expression): boolean {
  const value = unwrapped(init);
  if (value.type === AST_NODE_TYPES.CallExpression) return isSymbolCall(value);
  return (
    value.type === AST_NODE_TYPES.ObjectExpression &&
    value.properties.some(
      (property) =>
        property.type === AST_NODE_TYPES.Property &&
        !property.computed &&
        ((property.key.type === AST_NODE_TYPES.Identifier &&
          property.key.name === '$') ||
          (property.key.type === AST_NODE_TYPES.Literal &&
            property.key.value === '$')),
    )
  );
}

/** The one file allowed to declare the bus token (TD-0022). */
function isTokenFile(file: FilePath): boolean {
  return (
    file.kind === 'library' &&
    file.scope === 'shared' &&
    file.layer === 'contracts' &&
    file.platform === undefined &&
    file.libFolder === TOKEN_FOLDER &&
    file.libSubpath.length === 1 &&
    file.path === `${file.root}/src/lib/${TOKEN_FOLDER}/${TOKEN_FILE}`
  );
}

/** An application or a domain library: where a second bus token is reported. */
function isAppOrDomain(file: FilePath): boolean {
  return (
    file.kind === 'application' ||
    (file.kind === 'library' && file.scope === 'context')
  );
}

/** The variable declarator `node` sits in, if any. */
function enclosingDeclarator(
  node: TSESTree.Node,
): TSESTree.VariableDeclarator | undefined {
  let current: TSESTree.Node | undefined = node.parent;
  while (current !== undefined) {
    if (current.type === AST_NODE_TYPES.VariableDeclarator) return current;
    current = current.parent;
  }
  return undefined;
}

export const oneEventBus = createRule<[], MessageId>({
  name: 'one-event-bus',
  meta: {
    type: 'problem',
    docs: {
      description:
        "Disallow a second event bus: DomainEventBus built outside the application's composition root, a second bus token, or EventBus.$ bound outside the root.",
      record: 'TD-0022',
    },
    schema: [],
    messages: {
      busConstructedOutsideRoot: {
        record: 'TD-0022',
        reason: '`new DomainEventBus(` {{where}}',
        destination:
          'the one bus is `new DomainEventBus<AppEvent>({ onError })` in apps/<app>/src/composition-root.ts (composition-root generator); a class injects `@inject(EventBus.$)`',
      },
      secondBusToken: {
        record: 'TD-0022',
        reason: 'a second event bus token `{{construct}}`',
        destination:
          'the one token is `EventBus.$` in libs/shared/contracts/src/lib/interfaces/event-bus.interface.ts (shared-kernel generator)',
      },
      busBoundOutsideRoot: {
        record: 'TD-0022',
        reason: "`bind(EventBus.$)` outside an application's composition root",
        destination:
          'bind it with `container.bind(EventBus.$).toConstantValue(bus)` in apps/<app>/src/composition-root.ts (composition-root generator); a *.module.spec.ts binds a `toConstantValue` double',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (file.kind === 'none' || file.isEslintConfig) return {};
    const isRoot = file.kind === 'application' && file.isCompositionRoot;
    const tokenFile = isTokenFile(file);
    const checksTokens = isAppOrDomain(file);
    let busNames: ReadonlySet<string> = new Set();
    let imports: ReadonlyMap<string, string> = new Map();
    let bussesInRoot = 0;
    const reportedDeclarators = new Set<TSESTree.VariableDeclarator>();
    return {
      Program(program) {
        busNames = busClassNames(program);
        imports = importedNames(program);
      },
      NewExpression(node) {
        if (
          node.callee.type !== AST_NODE_TYPES.Identifier ||
          !busNames.has(node.callee.name)
        ) {
          return;
        }
        if (isRoot) {
          bussesInRoot += 1;
          if (bussesInRoot > 1) {
            context.report({
              node,
              messageId: 'busConstructedOutsideRoot',
              data: { where: TWICE_IN_ROOT },
            });
          }
          return;
        }
        if (file.isSpec || file.isTesting) return;
        context.report({
          node,
          messageId: 'busConstructedOutsideRoot',
          data: {
            where: file.kind === 'library' ? IN_LIBRARY : IN_APPLICATION,
          },
        });
      },
      VariableDeclarator(node) {
        if (
          !checksTokens ||
          node.id.type !== AST_NODE_TYPES.Identifier ||
          !node.id.name.endsWith(BUS_TOKEN_OWNER) ||
          node.init === null ||
          !isTokenInit(node.init)
        ) {
          return;
        }
        reportedDeclarators.add(node);
        context.report({
          node,
          messageId: 'secondBusToken',
          data: { construct: node.id.name },
        });
      },
      CallExpression(node) {
        if (isBusTokenKey(node)) {
          const declarator = enclosingDeclarator(node);
          if (
            !tokenFile &&
            (declarator === undefined || !reportedDeclarators.has(declarator))
          ) {
            context.report({
              node,
              messageId: 'secondBusToken',
              data: { construct: `Symbol.for('${BUS_TOKEN_KEY}')` },
            });
          }
          return;
        }
        const owner = boundTokenOwner(node);
        if (owner === undefined) return;
        if ((imports.get(owner) ?? owner) !== BUS_TOKEN_OWNER) return;
        if (isRoot) return;
        if (file.isModuleSpec && isConstantDouble(node)) return;
        context.report({ node, messageId: 'busBoundOutsideRoot' });
      },
    };
  },
});
