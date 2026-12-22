/**
 * `@tactical-ddd/no-testing-import-in-source`: a test double is imported only
 * by specs and other test doubles.
 *
 * Signals:
 * - TD-0023 #7 (`testingImportInSource`): "An import of a `*.testing.ts` from
 *   a file that is not a spec, a `.testing.ts` or part of a `type:testing`
 *   library."
 *
 * It runs on the `src/` files of every library and application; a spec
 * (`*.spec.*`, `*.test.*`), a `*.testing.*` file and the ESLint config are not
 * checked. A `type:testing` library is left out by the config, which gives it
 * no key, not by the rule (TD-0028).
 *
 * A specifier names a test double when its last `/`-separated segment is
 * `<name>.testing` or `<name>.testing.<[cm]?[jt]sx?>`. The specifier of an
 * import declaration (type-only included), an `export … from`, an
 * `export * from`, an `import()`, a `require()` called by that bare name and
 * an `import x = require()` is read when it is a string literal. Syntax only
 * (TD-0028): `typeof import('…')`, a non-literal or template specifier and
 * `require` reached under another name are not read.
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';
import { lastSegment } from '../utils/module-syntax.js';

type MessageId = 'testingImportInSource';

/** `<name>.testing`, with or without a `[cm]?[jt]sx?` extension. */
const TESTING_SPECIFIER = /^.+\.testing(?:\.[cm]?[jt]sx?)?$/;

/** A string literal, the only specifier the rule reads. */
function isStringLiteral(
  node: TSESTree.Node | null | undefined,
): node is TSESTree.StringLiteral {
  return (
    node?.type === AST_NODE_TYPES.Literal && typeof node.value === 'string'
  );
}

export const noTestingImportInSource = createRule<[], MessageId>({
  name: 'no-testing-import-in-source',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow importing a *.testing file from a library or application source file that is not a spec or a *.testing file.',
      record: 'TD-0023',
    },
    schema: [],
    messages: {
      testingImportInSource: {
        record: 'TD-0023',
        reason: "a source file imports the test double '{{source}}'",
        destination:
          'import a *.testing file only from a spec, another *.testing file or a type:testing library; give source code the real implementation, bound in its module',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (
      (file.kind !== 'library' && file.kind !== 'application') ||
      !file.isSource ||
      file.isSpec ||
      file.isTesting ||
      file.isEslintConfig
    ) {
      return {};
    }

    const check = (node: TSESTree.Node | null | undefined): void => {
      if (
        !isStringLiteral(node) ||
        !TESTING_SPECIFIER.test(lastSegment(node.value))
      ) {
        return;
      }
      context.report({
        node,
        messageId: 'testingImportInSource',
        data: { source: node.value },
      });
    };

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
