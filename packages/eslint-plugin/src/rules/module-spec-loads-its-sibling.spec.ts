import {
  renderGroup,
  type FeaturesPreset,
  type InfrastructurePlatform,
} from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { moduleSpecLoadsItsSibling } from './module-spec-loads-its-sibling.js';

const PRESETS: readonly FeaturesPreset[] = ['react', 'vue', 'lit'];
const PLATFORMS: readonly InfrastructurePlatform[] = ['node', 'web', 'native'];
const ESM = [false, true] as const;

const CORE_MODULE_SPEC = 'libs/orders/core/src/lib/orders-core.module.spec.ts';
const FEATURES_MODULE_SPEC =
  'libs/orders/features/src/lib/orders-features.module.spec.ts';
const CORE_FILE = 'libs/orders/core/src/lib/x.ts';
const FEATURES_FILE = 'libs/orders/features/src/lib/x.ts';

/** One report; the built text is checked to cite TD-0017 alone. */
function error(what: string): {
  messageId: 'moduleLoadedOutsideItsSpec';
  data: { what: string };
} {
  const text =
    moduleSpecLoadsItsSibling.meta.messages.moduleLoadedOutsideItsSpec;
  expect(text.startsWith('TD-0017: ')).toBe(true);
  return { messageId: 'moduleLoadedOutsideItsSpec', data: { what } };
}

const LOAD = `import { Container } from 'inversify';
const container = new Container();
container.load(m);`;

describe('module-spec-loads-its-sibling', () => {
  it('points its docs at TD-0017', () => {
    expect(moduleSpecLoadsItsSibling.meta.docs?.url).toBe(recordUrl('TD-0017'));
  });

  it('cites TD-0017 and no other record', () => {
    const message =
      moduleSpecLoadsItsSibling.meta.messages.moduleLoadedOutsideItsSpec;
    expect(message.startsWith('TD-0017: ')).toBe(true);
    expect(message.match(/TD-\d{4}/g)).toEqual(['TD-0017']);
  });

  it('declares one message for its one bullet', () => {
    expect(Object.keys(moduleSpecLoadsItsSibling.meta.messages)).toEqual([
      'moduleLoadedOutsideItsSpec',
    ]);
  });
});

ruleTester.run('module-spec-loads-its-sibling', moduleSpecLoadsItsSibling, {
  valid: [
    // Barrels, modules, module specs, hooks, composables and controllers of
    // every library the generators write a module into, CommonJS and ESM.
    ...ESM.flatMap((esm) => [
      ...renderGroup('domain-core', { esm }),
      ...PRESETS.flatMap((preset) =>
        renderGroup('domain-features', { preset, esm }),
      ),
      ...PLATFORMS.flatMap((platform) => [
        ...renderGroup('domain-infrastructure', { platform, esm }),
        ...renderGroup('shared-infrastructure-platform', { platform, esm }),
      ]),
    ]),
    // Application files: the composition root loads the modules.
    ...renderGroup('composition-root'),
    ...renderGroup('composition-root-spec'),
    // A barrel's export-from.
    {
      filename: 'libs/orders/core/src/index.ts',
      code: `export { ordersCoreModule } from './lib/orders-core.module';`,
    },
    {
      filename: 'libs/orders/core/src/index.ts',
      code: `export * from './lib/orders-core.module.js';`,
    },
    // The sibling, with an extension.
    {
      filename: CORE_MODULE_SPEC,
      code: `import { ordersCoreModule } from './orders-core.module.js';
${LOAD}`,
    },
    {
      filename: 'libs/orders/core/src/lib/orders-core.module.test.mts',
      code: `import { ordersCoreModule } from './orders-core.module.mjs';`,
    },
    // container.load( in another spec, a .testing file, a library with no
    // layer, and a features file (no-container-in-features reports it).
    { filename: 'libs/orders/core/src/lib/x.facade.spec.ts', code: LOAD },
    { filename: 'libs/orders/core/src/lib/x.testing.ts', code: LOAD },
    { filename: 'libs/orders/testing/src/lib/x.ts', code: LOAD },
    { filename: FEATURES_FILE, code: LOAD },
    // Type-only imports load nothing.
    {
      filename: CORE_FILE,
      code: `import type { M } from './x.module';
import { type N } from './y.module';`,
    },
    // A module spec's type-only import of another module loads nothing.
    {
      filename: FEATURES_MODULE_SPEC,
      code: `import type { M } from './orders-core.module';`,
    },
    // A module spec's import() of its sibling.
    {
      filename: CORE_MODULE_SPEC,
      code: `export const load = async () => await import('./orders-core.module');`,
    },
    // A module reached through a package barrel is not a *.module specifier.
    {
      filename: CORE_FILE,
      code: `import { ordersCoreModule } from '@acme/orders-core';`,
    },
    // .load( on a receiver that is not a container.
    { filename: CORE_FILE, code: `export const page = loader.load(1);` },
    // Not a library.
    { filename: 'apps/web/src/main.ts', code: LOAD },
    {
      filename: 'apps/web/src/x.ts',
      code: `import { m } from './x.module';`,
    },
  ],
  invalid: [
    // A module spec importing another module.
    {
      filename: FEATURES_MODULE_SPEC,
      code: `import { ordersCoreModule } from './orders-core.module';`,
      errors: [
        error('a module spec imports `./orders-core.module`, not its sibling'),
      ],
    },
    {
      filename: CORE_MODULE_SPEC,
      code: `import { x } from '../other/x.module.js';`,
      errors: [
        error('a module spec imports `../other/x.module.js`, not its sibling'),
      ],
    },
    {
      filename: FEATURES_MODULE_SPEC,
      code: `export const load = async () => await import('./orders-core.module');`,
      errors: [
        error('a module spec imports `./orders-core.module`, not its sibling'),
      ],
    },
    {
      filename: CORE_MODULE_SPEC,
      code: `export const load = async () =>
  await import('../../../../../apps/web/src/composition-root');`,
      errors: [error('a module spec imports composition-root')],
    },
    // A module spec importing the composition root.
    {
      filename: CORE_MODULE_SPEC,
      code: `import { createContainer } from '../../../../../apps/web/src/composition-root';`,
      errors: [error('a module spec imports composition-root')],
    },
    // container.load( outside a module spec.
    {
      filename: 'libs/orders/core/src/lib/application/x.ts',
      code: `container.load(m);`,
      errors: [error('calls container.load( outside a module spec')],
    },
    {
      filename: 'libs/shared/infrastructure-node/src/lib/x.ts',
      code: `class A {
  start() {
    this.container.load(m);
  }
}`,
      errors: [error('calls container.load( outside a module spec')],
    },
    // A module imported outside its spec.
    {
      filename: CORE_FILE,
      code: `import { ordersCoreModule } from './orders-core.module';`,
      errors: [error('imports `./orders-core.module` outside its module spec')],
    },
    {
      filename: 'libs/orders/core/src/index.ts',
      code: `import { ordersCoreModule } from './lib/orders-core.module';
export { ordersCoreModule };`,
      errors: [
        error('imports `./lib/orders-core.module` outside its module spec'),
      ],
    },
    {
      filename: CORE_FILE,
      code: `export const load = async () => await import('./x.module');`,
      errors: [error('imports `./x.module` outside its module spec')],
    },
    {
      filename: FEATURES_FILE,
      code: `import { ordersFeaturesModule } from './orders-features.module';`,
      errors: [
        error('imports `./orders-features.module` outside its module spec'),
      ],
    },
  ],
});
