/**
 * `@tactical-ddd/no-reflect-metadata`: no file imports `reflect-metadata`.
 *
 * It enforces the import half of one Signals bullet:
 *
 * - TD-0017 #8 — `import 'reflect-metadata'` anywhere. inversify 8 needs no
 *   metadata polyfill; the compiler settings the generators write
 *   (`experimentalDecorators`, `emitDecoratorMetadata`) are all
 *   `@injectable()` needs. The other half of the bullet, `inversify-react` in
 *   a `package.json`, is not a one-file signal of source code: the workspace
 *   check `no-inversify-react` reports it (TD-0029).
 *
 * "Anywhere" means the rule reads no path: every file of a block that enables
 * its key is checked, specs and `*.testing.*` files included. The reported
 * construct is an import declaration, of any kind or specifier shape, whose
 * source is exactly `reflect-metadata`; nothing else (TD-0028: the cited
 * bullets are the rule's specification).
 */
import { createRule } from '../utils/create-rule.js';

type MessageId = 'reflectMetadataImport';

const REFLECT_METADATA = 'reflect-metadata';

export const noReflectMetadata = createRule<[], MessageId>({
  name: 'no-reflect-metadata',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow importing reflect-metadata, a metadata polyfill inversify 8 does not need.',
      record: 'TD-0017',
    },
    schema: [],
    messages: {
      reflectMetadataImport: {
        record: 'TD-0017',
        reason:
          'an import of reflect-metadata, a metadata polyfill inversify 8 does not need',
        destination:
          'delete the import and put nothing in its place; the experimentalDecorators and emitDecoratorMetadata settings the generators write into the tsconfig are all @injectable() needs',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    return {
      ImportDeclaration(node) {
        if (node.source.value === REFLECT_METADATA) {
          context.report({ node, messageId: 'reflectMetadataImport' });
        }
      },
    };
  },
});
