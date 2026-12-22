/**
 * `@tactical-ddd/no-platform-reexport`: the platform-free shared
 * infrastructure barrel re-exports no platform variant.
 *
 * Signals:
 * - TD-0020 #6, its lint half (`platformReexport`): "`export … from
 *   '<prefix>/shared-infrastructure-` in `libs/shared/infrastructure/src/index.ts`".
 *   The bullet's other half, a `./node`-style entry in a shared library's
 *   `package.json` `exports`, is the workspace check `no-platform-entry-point`,
 *   not this rule's.
 *
 * It runs on one file: the barrel (`src/index.ts`) of `libs/shared/infrastructure`,
 * the shared library of layer `infrastructure` with no platform suffix, as
 * `utils/file-path.ts` classifies it. An `export … from` (type-only included)
 * or an `export * from` is reported when the package its specifier names ends
 * with `shared-infrastructure-node`, `-web` or `-native`. The workspace prefix
 * is not known to a syntax rule (TD-0028), so any scope, or none, counts.
 *
 * Not read: `import x from …; export { x }`, a relative path into another
 * library (that is `@nx/enforce-module-boundaries`'s), any file other than
 * that barrel, and a platform library's own barrel.
 */
import type { TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';
import { packageNameOf } from '../utils/module-syntax.js';

type MessageId = 'platformReexport';

/** A platform variant of the shared infrastructure, tested without its scope. */
const PLATFORM_PACKAGE = /shared-infrastructure-(?:node|web|native)$/;

/** The specifier names a platform variant of the shared infrastructure. */
function isPlatformPackage(specifier: string): boolean {
  const name = packageNameOf(specifier);
  if (name === undefined) return false;
  const unscoped = name.startsWith('@')
    ? name.slice(name.indexOf('/') + 1)
    : name;
  return PLATFORM_PACKAGE.test(unscoped);
}

export const noPlatformReexport = createRule<[], MessageId>({
  name: 'no-platform-reexport',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow re-exporting a platform variant of the shared infrastructure from the platform-free shared infrastructure barrel.',
      record: 'TD-0020',
    },
    schema: [],
    messages: {
      platformReexport: {
        record: 'TD-0020',
        reason:
          "the platform-free shared infrastructure barrel re-exports the platform library '{{source}}'",
        destination:
          'import it from that library in an application on its platform; this barrel exports only code every platform can load',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (
      file.kind !== 'library' ||
      file.scope !== 'shared' ||
      file.layer !== 'infrastructure' ||
      file.platform !== undefined ||
      !file.isBarrel
    ) {
      return {};
    }

    const check = (source: TSESTree.StringLiteral | null): void => {
      if (source === null || !isPlatformPackage(source.value)) return;
      context.report({
        node: source,
        messageId: 'platformReexport',
        data: { source: source.value },
      });
    };

    return {
      ExportNamedDeclaration(node) {
        check(node.source);
      },
      ExportAllDeclaration(node) {
        check(node.source);
      },
    };
  },
});
