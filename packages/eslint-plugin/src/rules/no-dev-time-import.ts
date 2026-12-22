/**
 * `@tactical-ddd/no-dev-time-import`: library and application source code
 * does not import the dev-time packages of the ecosystem.
 *
 * It enforces two Signals bullets, one message each:
 *
 * - TD-0007 #1 — application or library code imports `@tactical-ddd/nx` (the
 *   package or a subpath): a generator package, installed as a
 *   devDependency, whose output belongs to a generator run.
 * - TD-0028 #8 (its lint half) — a source file under `libs/` or `apps/`
 *   imports `@tactical-ddd/eslint-plugin`; only `eslint.config.*` files do.
 *
 * "Library or application code" is a file under the `src/` of a project in
 * `libs/` or `apps/`, read from the path through `utils/file-path.ts` only.
 * The reported constructs are an import declaration, an `export … from` and
 * an `import()` whose source is a string literal; nothing else (TD-0028: the
 * cited bullets are the rule's specification).
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';

type MessageId = 'generatorPackageImport' | 'eslintPluginImport';

const GENERATOR_PACKAGE = '@tactical-ddd/nx';
const ESLINT_PLUGIN = '@tactical-ddd/eslint-plugin';

/** `specifier` is `name` itself or one of its subpaths (`name/…`). */
function isPackage(specifier: string, name: string): boolean {
  return specifier === name || specifier.startsWith(`${name}/`);
}

export const noDevTimeImport = createRule<[], MessageId>({
  name: 'no-dev-time-import',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow importing the dev-time packages @tactical-ddd/nx and @tactical-ddd/eslint-plugin from library or application source code.',
      record: 'TD-0007',
    },
    schema: [],
    messages: {
      generatorPackageImport: {
        record: 'TD-0007',
        reason:
          'library or application code imports @tactical-ddd/nx, the dev-time generator package installed as a devDependency',
        destination:
          'keep only what its generators write (nx g @tactical-ddd/nx:…) and import run-time primitives from @tactical-ddd/core',
      },
      eslintPluginImport: {
        record: 'TD-0028',
        reason:
          'a source file under libs/ or apps/ imports @tactical-ddd/eslint-plugin',
        destination: 'register the plugin only in an eslint.config.* file',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (
      (file.kind !== 'library' && file.kind !== 'application') ||
      !file.isSource
    ) {
      return {};
    }
    const reportsEslintPlugin = !file.isEslintConfig;

    function check(source: TSESTree.Node): void {
      if (
        source.type !== AST_NODE_TYPES.Literal ||
        typeof source.value !== 'string'
      ) {
        return;
      }
      if (isPackage(source.value, GENERATOR_PACKAGE)) {
        context.report({ node: source, messageId: 'generatorPackageImport' });
      } else if (
        reportsEslintPlugin &&
        isPackage(source.value, ESLINT_PLUGIN)
      ) {
        context.report({ node: source, messageId: 'eslintPluginImport' });
      }
    }

    return {
      ImportDeclaration(node) {
        check(node.source);
      },
      ExportNamedDeclaration(node) {
        if (node.source) check(node.source);
      },
      ExportAllDeclaration(node) {
        check(node.source);
      },
      ImportExpression(node) {
        check(node.source);
      },
    };
  },
});
