/**
 * `@tactical-ddd/no-foreign-event-emitter`: a `core` or `contracts` library
 * publishes and subscribes through the kernel's `EventBus`, never through a
 * framework emitter.
 *
 * It enforces TD-0022 Signals #9 — "`EventEmitter2`, `from 'events'` or
 * `mitt` imported in a `core` or `contracts` library" — with one message: a
 * module specifier `eventemitter2`, `events` or `mitt`, or a subpath of one
 * (`events/…`), in
 *
 * - `import … from` (`import type` included: the bullet says "imported"),
 *   `export … from` and `export * from`;
 * - `import('…')` and `require('…')` with a string literal;
 * - `import x = require('…')`.
 *
 * `node:events` is left out: the `no-restricted-imports` block the `domain`
 * and `shared-kernel` generators write into every `contracts`, `ports` and
 * `core` library already rejects every `node:*` specifier (TD-0021), so one
 * import gives one report. Not read: `typeof import('…')` type queries and a
 * specifier that is not a string literal.
 *
 * It runs on every source file of a `core` or `contracts` library, specs and
 * `*.testing.*` files included since the bullet exempts neither, and never on
 * an `eslint.config.*`.
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';
import { isPackage } from '../utils/module-syntax.js';

type MessageId = 'foreignEventEmitterImport';

const FOREIGN_EMITTERS = ['eventemitter2', 'events', 'mitt'] as const;

function isForeignEmitter(source: string): boolean {
  return FOREIGN_EMITTERS.some((name) => isPackage(source, name));
}

function isStringLiteral(
  node: TSESTree.Node | null | undefined,
): node is TSESTree.StringLiteral {
  return (
    node?.type === AST_NODE_TYPES.Literal && typeof node.value === 'string'
  );
}

export const noForeignEventEmitter = createRule<[], MessageId>({
  name: 'no-foreign-event-emitter',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow importing `eventemitter2`, `events` or `mitt` in a core or contracts library.',
      record: 'TD-0022',
    },
    schema: [],
    messages: {
      foreignEventEmitterImport: {
        record: 'TD-0022',
        reason:
          "a core or contracts library imports the event emitter '{{source}}'",
        destination:
          'publish and subscribe through EventBus from shared contracts, injected with @inject(EventBus.$) and built once in the composition root',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (
      file.kind !== 'library' ||
      (file.layer !== 'core' && file.layer !== 'contracts') ||
      !file.isSource ||
      file.isEslintConfig
    ) {
      return {};
    }

    function check(node: TSESTree.Node | null | undefined): void {
      if (!isStringLiteral(node) || !isForeignEmitter(node.value)) return;
      context.report({
        node,
        messageId: 'foreignEventEmitterImport',
        data: { source: node.value },
      });
    }

    return {
      ImportDeclaration(node) {
        check(node.source);
      },
      ExportNamedDeclaration(node) {
        check(node.source);
      },
      ExportAllDeclaration(node) {
        check(node.source);
      },
      ImportExpression(node) {
        check(node.source);
      },
      CallExpression(node) {
        if (
          node.callee.type === AST_NODE_TYPES.Identifier &&
          node.callee.name === 'require'
        ) {
          check(node.arguments[0]);
        }
      },
      TSImportEqualsDeclaration(node) {
        if (
          node.moduleReference.type === AST_NODE_TYPES.TSExternalModuleReference
        ) {
          check(node.moduleReference.expression);
        }
      },
    };
  },
});
