import { renderGroup } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { platformFreeLayers } from './platform-free-layers.js';

const PLATFORMS = ['node', 'web', 'native'] as const;

const TRANSPORT =
  'libs/shared/infrastructure/src/lib/fetch-http-transport.adapter.ts';
const SHARED_ADAPTER = 'libs/shared/infrastructure/src/lib/x.adapter.ts';
const CORE = 'libs/orders/core/src/lib/domain/x.ts';
const CONTRACTS = 'libs/orders/contracts/src/lib/x.ts';
const PORT = 'libs/orders/ports/src/lib/x.port.ts';
const SHARED_CONTRACTS = 'libs/shared/contracts/src/lib/x.ts';

const importOf = (source: string) => `import { x } from '${source}';`;

const free = (source: string, layer: string) =>
  ({
    messageId: 'platformImportInFreeLayer',
    data: { source, layer },
  }) as const;
const core = (source: string) =>
  ({ messageId: 'platformImportInCore', data: { source } }) as const;
const shared = (source: string) =>
  ({
    messageId: 'platformImportInSharedInfrastructure',
    data: { source },
  }) as const;
const transport = (source: string) =>
  ({ messageId: 'clientInFetchTransport', data: { source } }) as const;
const portType = (name: string) =>
  ({ messageId: 'platformTypeInPort', data: { name } }) as const;

describe('platform-free-layers', () => {
  it('links its first record', () => {
    expect(platformFreeLayers.meta.docs?.url).toBe(recordUrl('TD-0020'));
  });

  it.each([
    ['platformImportInFreeLayer', 'TD-0020'],
    ['platformTypeInPort', 'TD-0020'],
    ['platformImportInCore', 'TD-0004'],
    ['platformImportInSharedInfrastructure', 'TD-0025'],
    ['clientInFetchTransport', 'TD-0026'],
  ] as const)('message %s cites %s and no other record', (id, record) => {
    const message = platformFreeLayers.meta.messages[id];
    expect(message.startsWith(`${record}: `)).toBe(true);
    expect(message.match(/TD-\d{4}/g)).toEqual([record]);
  });
});

ruleTester.run('platform-free-layers', platformFreeLayers, {
  valid: [
    // The rendered templates of the four layers (ADR-0027).
    ...renderGroup('domain-contracts'),
    ...renderGroup('shared-contracts'),
    ...renderGroup('port', { placement: 'ports' }),
    ...renderGroup('port', { placement: 'core' }),
    ...renderGroup('config-port'),
    ...renderGroup('resolver-port'),
    ...renderGroup('domain-core'),
    ...renderGroup('use-case'),
    ...renderGroup('resolver'),
    ...renderGroup('domain-interceptor'),
    ...renderGroup('shared-infrastructure'),
    ...PLATFORMS.flatMap((platform) => [
      ...renderGroup('domain-infrastructure', { platform }),
      ...renderGroup('shared-infrastructure-platform', { platform }),
    ]),
    // `node:` in core, contracts and ports: the generated `node:*` block's.
    ...[CORE, CONTRACTS, PORT, SHARED_CONTRACTS].map((filename) => ({
      filename,
      code: "import { readFile } from 'node:fs';",
    })),
    // Platform libraries are never reported.
    ...[
      'libs/orders/infrastructure-native/src/lib/x.adapter.ts',
      'libs/shared/infrastructure-node/src/lib/x.adapter.ts',
      'libs/shared/infrastructure-node/src/lib/fetch-http-transport.adapter.ts',
    ].flatMap((filename) =>
      ['react-native', 'pg', 'node:fs', 'axios'].map((source) => ({
        filename,
        code: importOf(source),
      })),
    ),
    // Not an `infrastructure-*` package.
    { filename: CORE, code: importOf('@acme/shared-infrastructure') },
    { filename: CORE, code: importOf('@acme/orders-contracts') },
    // A value import of a driver in a port: `ports-types-only`'s.
    { filename: PORT, code: "import { Pool } from 'pg';" },
    // A locally declared or imported `File` is not the platform type.
    {
      filename: PORT,
      code: 'type File = Readonly<{ name: string }>;\nexport type P = Readonly<{ save(file: File): void }>;',
    },
    {
      filename: PORT,
      code: "import type { File } from './file';\nexport type P = Readonly<{ save(file: File): void }>;",
    },
    // `File` in the contracts of a context: not in TD-0020 #10's paths.
    {
      filename: CONTRACTS,
      code: 'export type P = Readonly<{ save(file: File): void }>;',
    },
    // An HTTP client in another shared infrastructure file is not TD-0025 #4.
    { filename: SHARED_ADAPTER, code: importOf('axios') },
    // `lit` and `vue` in the shared infrastructure are not TD-0025 #4.
    { filename: SHARED_ADAPTER, code: importOf('lit') },
    // A layer the rule does not cover.
    { filename: 'libs/orders/features/src/lib/x.ts', code: importOf('lit') },
    // Outside `src/` of core: TD-0020 #5 names `src/**`.
    {
      filename: 'libs/orders/core/jest.config.ts',
      code: importOf('react-dom'),
    },
    // The ESLint config.
    { filename: 'libs/orders/core/eslint.config.mjs', code: importOf('pg') },
    // Relative paths.
    { filename: CORE, code: importOf('../infrastructure-node/x') },
  ],
  invalid: [
    // (a) TD-0026 #2: `node:` or an HTTP client in the fetch transport.
    ...['node:fs', 'axios', '@angular/common/http'].map((source) => ({
      filename: TRANSPORT,
      code: importOf(source),
      errors: [transport(source)],
    })),
    // (a) TD-0025 #4: a driver in the fetch transport.
    { filename: TRANSPORT, code: importOf('pg'), errors: [shared('pg')] },
    // (b) TD-0025 #4: any other file of the shared infrastructure.
    ...['node:crypto', 'react-native', 'react-dom', 'ioredis'].map(
      (source) => ({
        filename: SHARED_ADAPTER,
        code: importOf(source),
        errors: [shared(source)],
      }),
    ),
    // (c) TD-0004 #6: `react-native` or a driver in core, in or out of `src/`.
    ...['react-native', '@prisma/client'].map((source) => ({
      filename: CORE,
      code: importOf(source),
      errors: [core(source)],
    })),
    {
      filename: 'libs/orders/core/jest.config.ts',
      code: importOf('pg'),
      errors: [core('pg')],
    },
    // (c) TD-0020 #5 in core.
    ...[
      'react-dom/client',
      'lit',
      'vue',
      '@acme/orders-infrastructure-node',
    ].map((source) => ({
      filename: CORE,
      code: importOf(source),
      errors: [free(source, 'core')],
    })),
    // (d) TD-0020 #5 in contracts and ports.
    ...(
      [
        [CONTRACTS, 'contracts'],
        [PORT, 'ports'],
        [SHARED_CONTRACTS, 'contracts'],
      ] as const
    ).flatMap(([filename, layer]) =>
      [
        'react-native',
        'react-dom',
        'lit/decorators.js',
        'vue',
        'shared-infrastructure-web',
      ].map((source) => ({
        filename,
        code: importOf(source),
        errors: [free(source, layer)],
      })),
    ),
    // (e) TD-0020 #10: `Buffer` and `File` in a port and the shared contracts.
    ...[PORT, SHARED_CONTRACTS].flatMap((filename) => [
      {
        filename,
        code: 'export type P = Readonly<{ save(data: Buffer): void }>;',
        errors: [portType('Buffer')],
      },
      {
        filename,
        code: 'export type P = Readonly<{ upload(file: File): void }>;',
        errors: [portType('File')],
      },
    ]),
    // (e) TD-0020 #10: a driver type.
    {
      filename: PORT,
      code: "import type { Pool } from 'pg';",
      errors: [portType('pg')],
    },
    {
      filename: PORT,
      code: "import { type Pool } from 'pg';",
      errors: [portType('pg')],
    },
    {
      filename: SHARED_CONTRACTS,
      code: "export type { Pool } from 'pg';",
      errors: [portType('pg')],
    },
    {
      filename: PORT,
      code: "export type C = import('mongodb').Collection;",
      errors: [portType('mongodb')],
    },
    {
      filename: PORT,
      code: "import type pg = require('pg');",
      errors: [portType('pg')],
    },
    // (e) TD-0020 #10: a value import of a driver in the shared contracts,
    // which no other rule reports.
    {
      filename: SHARED_CONTRACTS,
      code: "import { Pool } from 'pg';\nexport type P = { pool: Pool };",
      errors: [portType('pg')],
    },
    // An `import('…')` type outside a port is read like any import.
    {
      filename: CORE,
      code: "export type R = import('pg').Pool;",
      errors: [core('pg')],
    },
    {
      filename: CONTRACTS,
      code: "export type V = import('react-native').View;",
      errors: [free('react-native', 'contracts')],
    },
    // Specs and `.testing` files are not exempt.
    {
      filename: 'libs/orders/core/src/lib/domain/x.spec.ts',
      code: importOf('react-native'),
      errors: [core('react-native')],
    },
    {
      filename: 'libs/orders/ports/src/lib/x.testing.ts',
      code: importOf('vue'),
      errors: [free('vue', 'ports')],
    },
    // Every specifier shape.
    {
      filename: CONTRACTS,
      code: "export * from 'react-native';",
      errors: [free('react-native', 'contracts')],
    },
    {
      filename: CORE,
      code: "export { x } from 'mysql2/promise';",
      errors: [core('mysql2/promise')],
    },
    {
      filename: CORE,
      code: "const v = import('vue');",
      errors: [free('vue', 'core')],
    },
    {
      filename: CORE,
      code: "import pg = require('pg');",
      errors: [core('pg')],
    },
    {
      filename: CORE,
      code: "import type { View } from 'react-native';",
      errors: [core('react-native')],
    },
  ],
});
