/**
 * `@tactical-ddd/no-use-case-in-adapter`: an adapter under `infrastructure/`
 * does not import the use cases of its own library.
 *
 * It enforces one Signals bullet, with one message citing one record:
 *
 * - TD-0004 #5 (`useCaseInAdapter`): "A file under
 *   `libs/*\/core/src/lib/infrastructure/` that imports from
 *   `../application/use-cases/` — a driving port's implementation filed as an
 *   adapter."
 *
 * It runs on the source files (`src/**`) of a library whose directory is
 * `core[-<platform>]`, and only on those under `src/lib/infrastructure/`;
 * specs, `*.testing.*` files and the ESLint config are not checked. It
 * decides from the specifier alone: no tsconfig paths, no project graph, no
 * type information (TD-0028).
 *
 * The specifier of an import declaration (type-only included: the bullet says
 * "imports from"), an `export … from`, an `export * from` or an `import()`
 * whose source is a string literal is reported when it is a relative path
 * (`./…`, `../…`) that, resolved against the file's directory, is
 * `<root>/src/lib/application/use-cases` or a path below it.
 *
 * It reports no more than that bullet (TD-0028): bare specifiers (an
 * own-alias import is `@nx/enforce-module-boundaries`'s job, TD-0004
 * Decision), absolute paths, `require()`, an `import()` whose source is not a
 * string literal, the other folders of `application/` and files outside
 * `infrastructure/` are left alone.
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf, toPosixPath } from '../utils/file-path.js';

type MessageId = 'useCaseInAdapter';

/** The directory part of a POSIX path. */
function directoryOf(path: string): string {
  const index = path.lastIndexOf('/');
  return index < 0 ? '' : path.slice(0, index);
}

export const noUseCaseInAdapter = createRule<[], MessageId>({
  name: 'no-use-case-in-adapter',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow an infrastructure/ file of a core library importing from application/use-cases/.',
      record: 'TD-0004',
    },
    schema: [],
    messages: {
      useCaseInAdapter: {
        record: 'TD-0004',
        reason:
          'an infrastructure/ file imports {{source}} from application/use-cases/, so it is a way into the domain filed as an adapter',
        destination:
          'move the class to application/ beside the facade; an adapter holds a wire format, a storage layout, a protocol or an SDK call',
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
      file.libFolder !== 'infrastructure' ||
      file.isSpec ||
      file.isTesting ||
      file.isEslintConfig
    ) {
      return {};
    }
    const useCases = `${file.root}/src/lib/application/use-cases`;
    const directory = directoryOf(file.path);

    function check(source: TSESTree.Node): void {
      if (
        source.type !== AST_NODE_TYPES.Literal ||
        typeof source.value !== 'string' ||
        !source.value.startsWith('.')
      ) {
        return;
      }
      const resolved = toPosixPath(`${directory}/${source.value}`);
      if (resolved !== useCases && !resolved.startsWith(`${useCases}/`)) {
        return;
      }
      context.report({
        node: source,
        messageId: 'useCaseInAdapter',
        data: { source: source.value },
      });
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
