import { renderGroup } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { noPlatformReexport } from './no-platform-reexport.js';

const BARREL = 'libs/shared/infrastructure/src/index.ts';
const REEXPORT = "export * from '@acme/shared-infrastructure-node';";
const PLATFORMS = ['node', 'web', 'native'] as const;

const reported = (source: string) =>
  ({ messageId: 'platformReexport', data: { source } }) as const;

describe('no-platform-reexport', () => {
  it('links its record', () => {
    expect(noPlatformReexport.meta.docs?.url).toBe(recordUrl('TD-0020'));
  });

  it('cites TD-0020 and no other record', () => {
    const message = noPlatformReexport.meta.messages.platformReexport;
    expect(message.startsWith('TD-0020: ')).toBe(true);
    expect(message.match(/TD-\d{4}/g)).toEqual(['TD-0020']);
  });
});

ruleTester.run('no-platform-reexport', noPlatformReexport, {
  valid: [
    // The rendered shared infrastructure and its platform variants (ADR-0027).
    ...renderGroup('shared-infrastructure'),
    ...PLATFORMS.flatMap((platform) =>
      renderGroup('shared-infrastructure-platform', { platform }),
    ),
    // A platform barrel re-exporting its own files.
    {
      filename: 'libs/shared/infrastructure-node/src/index.ts',
      code: "export * from './lib/shared-infrastructure-node.module';",
    },
    // The same re-export outside the platform-free shared barrel.
    ...[
      'libs/shared/infrastructure/src/lib/a.ts',
      'libs/shared/infrastructure-node/src/index.ts',
      'libs/orders/infrastructure-node/src/index.ts',
      'libs/shared/contracts/src/index.ts',
    ].map((filename) => ({ filename, code: REEXPORT })),
    // Packages that are not a platform variant.
    { filename: BARREL, code: "export * from '@acme/shared-infrastructure';" },
    {
      filename: BARREL,
      code: "export * from '@acme/shared-infrastructure-nodes';",
    },
    { filename: BARREL, code: "export * from './lib/fetch-http-transport';" },
    // An import without a re-export.
    {
      filename: BARREL,
      code: "import { x } from '@acme/shared-infrastructure-node';\nexport const y = x;",
    },
  ],
  invalid: [
    {
      filename: BARREL,
      code: REEXPORT,
      errors: [reported('@acme/shared-infrastructure-node')],
    },
    {
      filename: BARREL,
      code: "export { x } from '@acme/shared-infrastructure-web';",
      errors: [reported('@acme/shared-infrastructure-web')],
    },
    {
      filename: BARREL,
      code: "export type { Y } from 'shared-infrastructure-native';",
      errors: [reported('shared-infrastructure-native')],
    },
    {
      filename: BARREL,
      code: "export * from '@acme/shared-infrastructure-node/src/lib/a';",
      errors: [reported('@acme/shared-infrastructure-node/src/lib/a')],
    },
    {
      filename: BARREL,
      code: "export * as n from '@other/my-shared-infrastructure-web';",
      errors: [reported('@other/my-shared-infrastructure-web')],
    },
  ],
});
