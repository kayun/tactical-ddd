/**
 * `@tactical-ddd/module-spec-loads-its-sibling`: a container module is
 * imported and loaded only by its sibling `*.module.spec.ts` and by the
 * composition root.
 *
 * It enforces the lint clause of one Signals bullet:
 *
 * - TD-0017 #17 — a `*.module.spec.ts` importing a `*.module` other than its
 *   sibling, or `composition-root`; `container.load(` or an import of a
 *   `*.module` in any other `libs/**` file outside a `type:testing` library.
 *
 * The rule reads the path through `utils/file-path.ts` and runs in a library
 * of a known layer. A library whose directory names no layer (such as
 * `libs/<x>/testing`) stands in for `type:testing`, a tag the rule cannot
 * read, and is skipped, as is every `*.testing.*` file. Applications are not
 * checked: the composition root loads the modules.
 *
 * - **A module spec** (`<base>.module.spec.ts`, `.test.` and every
 *   `[cm]?[jt]sx?` extension included): a value `import … from` or an
 *   `import()` with a string literal source whose specifier's
 *   last segment, without its extension, is `composition-root`, or ends in
 *   `.module` while the specifier is not `./<base>.module` (with or without
 *   an extension), is reported. `container.load(` is legal there.
 * - **Any other spec**: not checked. A spec may build its own container
 *   (TD-0017's Consequences); the task reads "outside specs", which reports
 *   less than the bullet, as TD-0028 allows.
 * - **Any other file**: a value `import … from` or an `import()` with a
 *   string literal source whose last segment ends in `.module` is reported,
 *   and so is `<container>.load(…)` on a container receiver
 *   (`utils/module-syntax.ts`: `container`, `*Container`, `this.container`,
 *   `useContainer()`), except in a `features` library, where
 *   `no-container-in-features` already reports it, so that each node gets
 *   one report.
 *
 * `export * from './lib/<base>.module'` and `export { … } from` are never
 * reported: a barrel re-exports its module, which is what the templates write
 * and what `core-barrel-exports-the-module` asks of the core barrel.
 *
 * What the rule misses, by its syntax-only reading (TD-0028): a module
 * reached through a package barrel (`from '@acme/orders-core'`), whose
 * specifier is not a `*.module`; `import type` and inline `type` imports,
 * which load nothing; and a container under any other name.
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';
import { isContainerReceiver, isValueImport } from '../utils/module-syntax.js';

type MessageId = 'moduleLoadedOutsideItsSpec';

const MODULE_SPEC = /\.module\.(?:spec|test)\.[cm]?[jt]sx?$/;
const EXTENSION = /\.[cm]?[jt]sx?$/;
const COMPOSITION_ROOT = 'composition-root';

/** The specifier without a script extension. */
function withoutExtension(source: string): string {
  return source.replace(EXTENSION, '');
}

/** The last segment of a specifier, without a script extension. */
function lastSegment(source: string): string {
  const segments = withoutExtension(source).split('/');
  return segments[segments.length - 1] ?? '';
}

function isModuleSpecifier(source: string): boolean {
  return lastSegment(source).endsWith('.module');
}

export const moduleSpecLoadsItsSibling = createRule<[], MessageId>({
  name: 'module-spec-loads-its-sibling',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow importing or loading a container module anywhere but its sibling module spec and the composition root.',
      record: 'TD-0017',
    },
    schema: [],
    messages: {
      moduleLoadedOutsideItsSpec: {
        record: 'TD-0017',
        reason: '{{what}}',
        destination:
          "a module is imported and loaded only by its sibling `<base>.module.spec.ts` (`./<base>.module`) and by apps/<app>/src/composition-root.ts; a barrel re-exports it with `export * from './lib/<base>.module'`",
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (file.kind !== 'library' || file.layer === undefined || file.isTesting) {
      return {};
    }
    const name = file.path.split('/').pop() ?? '';
    const report = (node: TSESTree.Node, what: string): void => {
      context.report({
        node,
        messageId: 'moduleLoadedOutsideItsSpec',
        data: { what },
      });
    };

    if (MODULE_SPEC.test(name)) {
      const sibling = `./${name.replace(MODULE_SPEC, '')}.module`;
      const checkSpecSource = (node: TSESTree.Node, source: string): void => {
        if (lastSegment(source) === COMPOSITION_ROOT) {
          report(node, 'a module spec imports composition-root');
        } else if (
          isModuleSpecifier(source) &&
          withoutExtension(source) !== sibling
        ) {
          report(node, `a module spec imports \`${source}\`, not its sibling`);
        }
      };
      return {
        ImportDeclaration(node) {
          if (isValueImport(node)) checkSpecSource(node, node.source.value);
        },
        ImportExpression(node) {
          const { source } = node;
          if (
            source.type === AST_NODE_TYPES.Literal &&
            typeof source.value === 'string'
          ) {
            checkSpecSource(node, source.value);
          }
        },
      };
    }
    if (file.isSpec) return {};

    const checksLoad = file.layer !== 'features';
    return {
      ImportDeclaration(node) {
        const source = node.source.value;
        if (isValueImport(node) && isModuleSpecifier(source)) {
          report(node, `imports \`${source}\` outside its module spec`);
        }
      },
      ImportExpression(node) {
        const { source } = node;
        if (
          source.type === AST_NODE_TYPES.Literal &&
          typeof source.value === 'string' &&
          isModuleSpecifier(source.value)
        ) {
          report(node, `imports \`${source.value}\` outside its module spec`);
        }
      },
      CallExpression(node) {
        if (!checksLoad) return;
        const { callee } = node;
        if (
          callee.type === AST_NODE_TYPES.MemberExpression &&
          !callee.computed &&
          callee.property.type === AST_NODE_TYPES.Identifier &&
          callee.property.name === 'load' &&
          isContainerReceiver(callee.object)
        ) {
          report(node, 'calls container.load( outside a module spec');
        }
      },
    };
  },
});
