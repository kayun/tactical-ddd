/**
 * `@tactical-ddd/domain-imports-kernel-only`: the domain model of a `core`
 * library imports nothing from outside the library but the kernel, types from
 * contracts and the shared utils.
 *
 * It enforces one Signals bullet, with one message citing one record:
 *
 * - TD-0004 #2 (`importBeyondKernel`): "An entity or value object importing a
 *   client library, the shared `infrastructure`, or anything else from
 *   outside the library that is not `@tactical-ddd/core`, a type from
 *   `contracts` or a pure helper from the shared `utils`."
 *
 * It runs on the source files (`src/**`) of a library whose directory is
 * `core[-<platform>]`, and only on those under `src/lib/domain/` (the layer
 * comes from the folder, never from a `*.entity.ts` file name); specs,
 * `*.testing.*` files and the ESLint config are not checked. It decides from
 * the specifier alone: no tsconfig paths, no project graph, no type
 * information (TD-0028).
 *
 * The specifier of an import declaration, an `export … from`, an
 * `export * from` or an `import()` whose source is a string literal is
 * accepted when it is one of:
 *
 * - (a) a relative path (`./…`, `../…`) that, resolved against the file's
 *   directory, stays inside the library root (`libs/<context>/core`);
 * - (b) `@tactical-ddd/core` or one of its subpaths;
 * - (c) a type-only import or re-export (`import type`, every specifier an
 *   inline `type`, `export type … from`, `export type *`) from a specifier
 *   whose last segment ends `contracts` (`orders-contracts`,
 *   `@org/shared-contracts`); an `import()` is never type-only;
 * - (d) a specifier whose last segment is `shared-utils`, the alias the
 *   `shared-kernel` generator writes (`shared-utils`, `@org/shared-utils`).
 *
 * Every other specifier is reported: a client or driver package, `node:*`,
 * the shared infrastructure, a value import or `export *` from contracts, a
 * deep `shared-utils/x` import, an absolute path and a relative path that
 * climbs out of the library root.
 *
 * It reports no more than that bullet (TD-0028): `require()`, an `import()`
 * whose source is not a string literal, imports between folders of the same
 * library (TD-0004 #1, `no-restricted-imports`), files outside `domain/`,
 * specs and `*.testing.*` files are left alone.
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf, toPosixPath } from '../utils/file-path.js';
import {
  isPackage,
  isValueImport,
  type ModuleNode,
} from '../utils/module-syntax.js';

type MessageId = 'importBeyondKernel';

const KERNEL_PACKAGE = '@tactical-ddd/core';
const CONTRACTS_SUFFIX = 'contracts';
const SHARED_UTILS = 'shared-utils';

/** The directory part of a POSIX path. */
function directoryOf(path: string): string {
  const index = path.lastIndexOf('/');
  return index < 0 ? '' : path.slice(0, index);
}

/** The last `/`-separated segment of a specifier. */
function lastSegment(specifier: string): string {
  return specifier.slice(specifier.lastIndexOf('/') + 1);
}

/** `path` is `root` or a path below it. */
function isInside(path: string, root: string): boolean {
  return path === root || path.startsWith(`${root}/`);
}

export const domainImportsKernelOnly = createRule<[], MessageId>({
  name: 'domain-imports-kernel-only',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow a domain/ file of a core library importing from outside the library anything but @tactical-ddd/core, a type from contracts or the shared utils.',
      record: 'TD-0004',
    },
    schema: [],
    messages: {
      importBeyondKernel: {
        record: 'TD-0004',
        reason:
          'a domain/ file imports {{source}}, which is not @tactical-ddd/core, a type from contracts or the shared utils',
        destination:
          'put the I/O behind a port in application/ports/ and its adapter under infrastructure/',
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
      file.libFolder !== 'domain' ||
      file.isSpec ||
      file.isTesting ||
      file.isEslintConfig
    ) {
      return {};
    }
    const { root } = file;
    const directory = directoryOf(file.path);

    function accepted(source: string, typeOnly: boolean): boolean {
      if (source.startsWith('/')) return false;
      if (
        source.startsWith('.') &&
        isInside(toPosixPath(`${directory}/${source}`), root)
      ) {
        return true;
      }
      if (isPackage(source, KERNEL_PACKAGE)) return true;
      const last = lastSegment(source);
      if (typeOnly && last.endsWith(CONTRACTS_SUFFIX)) return true;
      return last === SHARED_UTILS;
    }

    function check(source: TSESTree.Node, typeOnly: boolean): void {
      if (
        source.type !== AST_NODE_TYPES.Literal ||
        typeof source.value !== 'string'
      ) {
        return;
      }
      if (accepted(source.value, typeOnly)) return;
      context.report({
        node: source,
        messageId: 'importBeyondKernel',
        data: { source: source.value },
      });
    }

    function checkModule(node: ModuleNode, source: TSESTree.Node): void {
      check(source, !isValueImport(node));
    }

    return {
      ImportDeclaration(node) {
        checkModule(node, node.source);
      },
      ExportNamedDeclaration(node) {
        if (node.source) checkModule(node, node.source);
      },
      ExportAllDeclaration(node) {
        checkModule(node, node.source);
      },
      ImportExpression(node) {
        check(node.source, false);
      },
    };
  },
});
