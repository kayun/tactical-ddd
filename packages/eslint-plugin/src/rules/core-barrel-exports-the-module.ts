/**
 * `@tactical-ddd/core-barrel-exports-the-module`: the barrel of a `core`
 * library (`src/index.ts`) exports the container module file and its start
 * hook, and nothing else.
 *
 * It enforces three Signals bullets, with one message per bullet, each citing
 * one record:
 *
 * - TD-0002 #4 (`moreThanTheModule`): "The `core` barrel lists more than the
 *   container module and the start hook — a `.facade`, `.use-case` or `.port`
 *   file among them". Reported for a specifier ending `.facade`, `.use-case`
 *   or `.port`, for any other specifier that is not a `.module` (a bare
 *   package included) and for a local declaration (`export const`,
 *   `export class`, `export type`, `export default <expression>`,
 *   `export =`) or a local `export { a }` of a name not imported from a
 *   module specifier.
 * - TD-0017 #3 (`adapterInBarrel`): "A `core` barrel exporting a `.facade`,
 *   `.use-case`, `.port`, `.repository`, `.resolver` or `.interceptor` file".
 *   Reported for a specifier ending `.repository` or `.resolver`.
 * - TD-0027 #4 (`interceptorInBarrel`): "`.interceptor` in
 *   `libs/*\/core/src/index.ts`". Reported for a specifier ending
 *   `.interceptor`.
 *
 * Precedence: the bullets overlap, and the more specific bullet wins, so each
 * export gets one report. TD-0027 #4 names only `.interceptor`, so it takes
 * that suffix. TD-0002 #4 names `.facade`, `.use-case` and `.port` and "more
 * than the module", so it takes those suffixes and every other export.
 * TD-0017 #3 keeps the suffixes no other bullet names: `.repository` and
 * `.resolver`.
 *
 * A specifier is classified by its last `/` segment, with one trailing
 * `.js`, `.ts`, `.mjs`, `.cjs`, `.mts` or `.cts` removed. An import
 * specifier is not a file name, so this is not a TD-0023 name signal
 * (TD-0028 appendix); `context.filename` is read only through `filePathOf`,
 * to know where the rule runs.
 *
 * It runs on the barrel (`isBarrel`) of a library whose directory is
 * `core[-<platform>]`; specs, `*.testing.*` files and the ESLint config are
 * not checked. It reads only the AST and the path, no type information.
 *
 * It leaves alone a side-effect `import './x'`, every file that is not the
 * barrel, the barrel of a library of another layer, and the names inside a
 * re-export of a `.module` specifier, which are not inspected.
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';

type MessageId =
  | 'moreThanTheModule'
  | 'adapterInBarrel'
  | 'interceptorInBarrel';

const EXTENSIONS = ['.js', '.ts', '.mjs', '.cjs', '.mts', '.cts'] as const;
const ADAPTER_SUFFIXES = ['.repository', '.resolver'] as const;

/** The last `/` segment of a specifier, with one script extension removed. */
function moduleNameOf(specifier: string): string {
  const last = specifier.slice(specifier.lastIndexOf('/') + 1);
  const extension = EXTENSIONS.find((candidate) => last.endsWith(candidate));
  return extension === undefined ? last : last.slice(0, -extension.length);
}

/** The report a re-export of `specifier` gets, or `undefined` for the module. */
function classify(specifier: string): MessageId | undefined {
  const name = moduleNameOf(specifier);
  if (name.endsWith('.module')) return undefined;
  if (name.endsWith('.interceptor')) return 'interceptorInBarrel';
  if (ADAPTER_SUFFIXES.some((suffix) => name.endsWith(suffix))) {
    return 'adapterInBarrel';
  }
  return 'moreThanTheModule';
}

/** The local name of an `export { a }` specifier, when it is an identifier. */
function localNameOf(specifier: TSESTree.ExportSpecifier): string | undefined {
  return specifier.local.type === AST_NODE_TYPES.Identifier
    ? specifier.local.name
    : undefined;
}

export const coreBarrelExportsTheModule = createRule<[], MessageId>({
  name: 'core-barrel-exports-the-module',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require the barrel of a core library to export only the container module and its start hook.',
      record: 'TD-0002',
    },
    schema: [],
    messages: {
      moreThanTheModule: {
        record: 'TD-0002',
        reason:
          'the core barrel exports {{what}}, more than the container module and its start hook',
        destination:
          'keep it inside the library and export only <name>CoreModule and start<Name> from ./lib/<name>-core.module, as nx g @tactical-ddd/nx:domain writes it',
      },
      adapterInBarrel: {
        record: 'TD-0017',
        reason: 'the core barrel exports the adapter {{what}}',
        destination:
          'keep it inside the library and bind it to its port in <name>-core.module.ts',
      },
      interceptorInBarrel: {
        record: 'TD-0027',
        reason: 'the core barrel exports the interceptor {{what}}',
        destination:
          'keep it inside the library and bind it with bind(HttpInterceptor.$) in <name>-core.module.ts',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (
      file.kind !== 'library' ||
      file.layer !== 'core' ||
      !file.isBarrel ||
      file.isSpec ||
      file.isTesting ||
      file.isEslintConfig
    ) {
      return {};
    }

    /** Local name → the specifier it was imported from. */
    const imported = new Map<string, string>();
    /** Local exports, decided once every import is known. */
    const localExports: { node: TSESTree.Node; name: string | undefined }[] =
      [];

    function reportSpecifier(node: TSESTree.Node, specifier: string): void {
      const messageId = classify(specifier);
      if (messageId === undefined) return;
      context.report({ node, messageId, data: { what: `'${specifier}'` } });
    }

    function reportLocal(node: TSESTree.Node, what: string): void {
      context.report({ node, messageId: 'moreThanTheModule', data: { what } });
    }

    return {
      ImportDeclaration(node) {
        for (const specifier of node.specifiers) {
          imported.set(specifier.local.name, node.source.value);
        }
      },
      ExportAllDeclaration(node) {
        reportSpecifier(node, node.source.value);
      },
      ExportNamedDeclaration(node) {
        if (node.source !== null) {
          reportSpecifier(node, node.source.value);
          return;
        }
        if (node.declaration !== null) {
          reportLocal(node, 'a local declaration');
          return;
        }
        for (const specifier of node.specifiers) {
          localExports.push({ node: specifier, name: localNameOf(specifier) });
        }
      },
      ExportDefaultDeclaration(node) {
        if (node.declaration.type === AST_NODE_TYPES.Identifier) {
          localExports.push({ node, name: node.declaration.name });
          return;
        }
        reportLocal(node, 'a local default export');
      },
      TSExportAssignment(node) {
        reportLocal(node, 'a local export assignment');
      },
      'Program:exit'() {
        for (const { node, name } of localExports) {
          const specifier = name === undefined ? undefined : imported.get(name);
          if (specifier === undefined) {
            reportLocal(node, `the local ${name ?? 'binding'}`);
          } else {
            reportSpecifier(node, specifier);
          }
        }
      },
    };
  },
});
