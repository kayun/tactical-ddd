/**
 * `@tactical-ddd/platform-free-layers`: the layers every platform loads —
 * `contracts`, `ports`, `core` and the unsuffixed `libs/shared/infrastructure`
 * — import no platform SDK, driver, HTTP client or `infrastructure-*`
 * library, and a port names no platform or driver type.
 *
 * It enforces five Signals bullets, with one message per bullet, each citing
 * one record:
 *
 * - TD-0020 #5 (`platformImportInFreeLayer`): "An import of `react-native`,
 *   `react-dom`, `lit`, `vue`, `node:` or `<prefix>/*-infrastructure-*` in a
 *   file under `libs/*\/core/src/**`, `libs/*\/contracts/src/**` or
 *   `libs/*\/ports/src/**`" — `node:` excepted, see below.
 * - TD-0020 #10 (`platformTypeInPort`): "`Buffer`, `File` or a driver type in
 *   a port under `libs/*\/ports/src/**` or `libs/shared/contracts/src/**`".
 * - TD-0004 #6 (`platformImportInCore`): "An import of `node:`,
 *   `react-native` or a driver package in a file under `libs/*\/core/**`" —
 *   `node:` excepted.
 * - TD-0025 #4 (`platformImportInSharedInfrastructure`): "An import of
 *   `node:`, `react-native`, `react-dom` or a driver package in a file under
 *   `libs/*\/core/**` or `libs/shared/infrastructure/**`". Its `core` half is
 *   reported under TD-0004 #6 or TD-0020 #5, the bullets written for `core`;
 *   this message is the shared infrastructure's.
 * - TD-0026 #2 (`clientInFetchTransport`): "`node:`, `axios` or another
 *   client import in `fetch-http-transport.adapter.ts`".
 *
 * One record per report, chosen by the file's path first, then by the
 * specifier; the first clause that matches wins:
 *
 * - (a) `fetch-http-transport.adapter.ts` of `libs/shared/infrastructure`:
 *   `node:` or one of `HTTP_CLIENT_PACKAGES` gives TD-0026; `react-native`,
 *   `react-dom` or a driver gives TD-0025.
 * - (b) any other file of `libs/shared/infrastructure`: `node:`,
 *   `react-native`, `react-dom` or a driver gives TD-0025.
 * - (c) a `core` library: `react-native` or a driver gives TD-0004 (any file
 *   of the library); `react-dom`, `lit`, `vue` or `*-infrastructure-*` gives
 *   TD-0020 #5 (files under `src/`).
 * - (d) a `contracts` or `ports` library, files under `src/`: `react-native`,
 *   `react-dom`, `lit`, `vue` or `*-infrastructure-*` gives TD-0020 #5.
 * - (e) a `ports` library or `libs/shared/contracts`, files under `src/`: a
 *   type reference to the identifier `Buffer` or `File` that the file neither
 *   declares nor imports, a type-only `import`/`export … from` of a driver, or
 *   an `import('<driver>')` type, gives TD-0020 #10; in `libs/shared/contracts`,
 *   which no other rule keeps type-only for drivers, any import of a driver
 *   does.
 *
 * What counts as what: `node:` is a specifier starting with `node:`; the
 * platform packages, the drivers (`DRIVER_PACKAGES`) and the HTTP clients
 * are matched as the package or a subpath of it; an `infrastructure-*`
 * library is a package whose name, without its scope, contains
 * `-infrastructure-` (the workspace prefix is not known to a syntax rule,
 * TD-0028). The list of drivers is fixed in the rule: a new driver is a change
 * of the rule, not of a record. The specifiers read are those of `import`,
 * `export … from`, `export * from`, a string-literal `import()`, an
 * `import('…')` type and `import x = require('…')`; the report goes on the
 * specifier.
 *
 * Not reported: `node:` in `core`, `contracts` and `ports` (the generated
 * `no-restricted-imports` `node:*` block reports it, TD-0021); any
 * `infrastructure-<platform>` library or other suffixed library; a value
 * import of a driver in `ports` (`ports-types-only`'s, TD-0024 #6); relative paths; the ESLint config. Specs and
 * `*.testing.*` files are checked: no bullet exempts them.
 *
 * It decides from the AST and the path alone, with scope analysis for
 * `Buffer` and `File` (TD-0028).
 */
import {
  AST_NODE_TYPES,
  type TSESLint,
  type TSESTree,
} from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';
import {
  isPackage,
  isValueImport,
  packageNameOf,
} from '../utils/module-syntax.js';
import { HTTP_CLIENT_PACKAGES } from './no-http-error-in-application.js';

type MessageId =
  | 'platformImportInFreeLayer'
  | 'platformTypeInPort'
  | 'platformImportInCore'
  | 'platformImportInSharedInfrastructure'
  | 'clientInFetchTransport';

/**
 * The database and storage client packages TD-0004 #6, TD-0020 #10 and
 * TD-0025 #4 call "a driver".
 */
export const DRIVER_PACKAGES = [
  'pg',
  'pg-promise',
  'mysql',
  'mysql2',
  'mongodb',
  'mongoose',
  'redis',
  'ioredis',
  'better-sqlite3',
  'sqlite3',
  '@prisma/client',
  'typeorm',
  'knex',
  'sequelize',
  'drizzle-orm',
  '@aws-sdk/client-s3',
  '@google-cloud/storage',
  '@azure/storage-blob',
] as const;

/** The platform types TD-0020 #10 names. */
const PLATFORM_TYPES: ReadonlySet<string> = new Set(['Buffer', 'File']);

const FETCH_TRANSPORT = 'fetch-http-transport.adapter.ts';
const INFRASTRUCTURE_PACKAGE = '-infrastructure-';

/** What a specifier names, for the clauses that read it. */
type SpecifierKind =
  | 'node'
  | 'react-native'
  | 'react-dom'
  | 'framework'
  | 'infrastructure'
  | 'driver'
  | 'http-client';

function isOneOf(source: string, packages: readonly string[]): boolean {
  return packages.some((name) => isPackage(source, name));
}

/** A package whose unscoped name contains `-infrastructure-`. */
function isInfrastructurePackage(source: string): boolean {
  const name = packageNameOf(source);
  if (name === undefined) return false;
  const unscoped = name.startsWith('@')
    ? name.slice(name.indexOf('/') + 1)
    : name;
  return unscoped.includes(INFRASTRUCTURE_PACKAGE);
}

function kindOf(source: string): SpecifierKind | undefined {
  if (source.startsWith('node:')) return 'node';
  if (isPackage(source, 'react-native')) return 'react-native';
  if (isPackage(source, 'react-dom')) return 'react-dom';
  if (isPackage(source, 'lit') || isPackage(source, 'vue')) return 'framework';
  if (isOneOf(source, DRIVER_PACKAGES)) return 'driver';
  if (isOneOf(source, HTTP_CLIENT_PACKAGES)) return 'http-client';
  if (isInfrastructurePackage(source)) return 'infrastructure';
  return undefined;
}

export const platformFreeLayers = createRule<[], MessageId>({
  name: 'platform-free-layers',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow platform SDKs, drivers, HTTP clients and infrastructure-<platform> libraries in the platform-free layers, and platform or driver types in a port.',
      record: 'TD-0020',
    },
    schema: [],
    messages: {
      platformImportInFreeLayer: {
        record: 'TD-0020',
        reason:
          "a platform-free {{layer}} library imports the platform package '{{source}}'",
        destination:
          'move it to an infrastructure-<platform> library behind a port',
      },
      platformTypeInPort: {
        record: 'TD-0020',
        reason: "a port names the platform or driver type '{{name}}'",
        destination:
          'declare a platform-free type in the port; the adapter converts',
      },
      platformImportInCore: {
        record: 'TD-0004',
        reason:
          "a core library imports the platform or driver package '{{source}}'",
        destination:
          'put the adapter in libs/<context>/infrastructure-<platform> behind a port',
      },
      platformImportInSharedInfrastructure: {
        record: 'TD-0025',
        reason:
          "the platform-free shared infrastructure imports the platform or driver package '{{source}}'",
        destination: 'move it to libs/shared/infrastructure-<platform>',
      },
      clientInFetchTransport: {
        record: 'TD-0026',
        reason: "the fetch HTTP transport imports '{{source}}'",
        destination: 'the transport calls the global fetch only',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (
      file.kind !== 'library' ||
      file.isEslintConfig ||
      file.platform !== undefined ||
      file.layer === undefined
    ) {
      return {};
    }
    const { layer, isSource } = file;
    const sharedInfrastructure =
      file.scope === 'shared' && layer === 'infrastructure';
    const isFetchTransport =
      sharedInfrastructure &&
      file.path.slice(file.path.lastIndexOf('/') + 1) === FETCH_TRANSPORT;
    const freeLayer =
      isSource &&
      (layer === 'core' || layer === 'contracts' || layer === 'ports');
    const portTypes =
      isSource &&
      (layer === 'ports' || (file.scope === 'shared' && layer === 'contracts'));
    if (!sharedInfrastructure && !freeLayer && layer !== 'core') return {};

    /** The message for an import of `kind`, by path then specifier. */
    function importMessage(kind: SpecifierKind): MessageId | undefined {
      if (sharedInfrastructure) {
        if (isFetchTransport && (kind === 'node' || kind === 'http-client')) {
          return 'clientInFetchTransport';
        }
        return kind === 'node' ||
          kind === 'react-native' ||
          kind === 'react-dom' ||
          kind === 'driver'
          ? 'platformImportInSharedInfrastructure'
          : undefined;
      }
      if (layer === 'core' && (kind === 'react-native' || kind === 'driver')) {
        return 'platformImportInCore';
      }
      if (
        freeLayer &&
        (kind === 'react-native' ||
          kind === 'react-dom' ||
          kind === 'framework' ||
          kind === 'infrastructure')
      ) {
        return 'platformImportInFreeLayer';
      }
      return undefined;
    }

    function check(source: TSESTree.StringLiteral, typeOnly: boolean): void {
      const kind = kindOf(source.value);
      if (kind === undefined) return;
      const messageId = importMessage(kind);
      if (messageId !== undefined) {
        context.report({
          node: source,
          messageId,
          data: { source: source.value, layer },
        });
        return;
      }
      if (
        portTypes &&
        kind === 'driver' &&
        (typeOnly || layer === 'contracts')
      ) {
        reportType(source, source.value);
      }
    }

    function reportType(node: TSESTree.Node, name: string): void {
      context.report({ node, messageId: 'platformTypeInPort', data: { name } });
    }

    /** `name` at `node` resolves to no declaration or import of the file. */
    function isGlobal(node: TSESTree.Node, name: string): boolean {
      let scope: TSESLint.Scope.Scope | null =
        context.sourceCode.getScope(node);
      while (scope) {
        const variable = scope.set.get(name);
        if (variable && variable.defs.length > 0) return false;
        scope = scope.upper;
      }
      return true;
    }

    const visitors: TSESLint.RuleListener = {
      ImportDeclaration(node) {
        check(node.source, !isValueImport(node));
      },
      ExportNamedDeclaration(node) {
        if (node.source !== null) check(node.source, !isValueImport(node));
      },
      ExportAllDeclaration(node) {
        check(node.source, !isValueImport(node));
      },
      ImportExpression(node) {
        if (
          node.source.type === AST_NODE_TYPES.Literal &&
          typeof node.source.value === 'string'
        ) {
          check(node.source, false);
        }
      },
      TSImportEqualsDeclaration(node) {
        const reference = node.moduleReference;
        if (
          reference.type === AST_NODE_TYPES.TSExternalModuleReference &&
          reference.expression.type === AST_NODE_TYPES.Literal
        ) {
          check(reference.expression, node.importKind === 'type');
        }
      },
      TSImportType(node) {
        check(node.source, true);
      },
    };
    if (!portTypes) return visitors;

    return {
      ...visitors,
      TSTypeReference(node) {
        const { typeName } = node;
        if (
          typeName.type === AST_NODE_TYPES.Identifier &&
          PLATFORM_TYPES.has(typeName.name) &&
          isGlobal(node, typeName.name)
        ) {
          reportType(typeName, typeName.name);
        }
      },
    };
  },
});
