import { addProjectConfiguration, type Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';

import contextScopedTokens from './context-scoped-tokens';

const ORDERS_FACADE =
  'libs/orders/contracts/src/lib/interfaces/orders-facade.interface.ts';
const ORDERS_CLOCK = 'libs/orders/ports/src/lib/clock.port.ts';
const BILLING_CLOCK =
  'libs/billing/core/src/lib/application/ports/clock.port.ts';
const SHARED_TRANSPORT =
  'libs/shared/contracts/src/lib/interfaces/http-transport.interface.ts';
const SHARED_BUS =
  'libs/shared/contracts/src/lib/interfaces/event-bus.interface.ts';
const ROOT_SPEC = 'apps/shop/src/composition-root.spec.ts';

const token = (name: string, key = name): string =>
  `import type { ServiceIdentifier } from 'inversify';\n\n` +
  `export type ${name} = Readonly<Record<never, never>>;\n\n` +
  `export const ${name} = {\n` +
  `  $: Symbol.for('${key}') as ServiceIdentifier<${name}>,\n` +
  `};\n`;

describe('context-scoped-tokens migration (0.6.0, TD-0017)', () => {
  let tree: Tree;
  let info: jest.SpyInstance;
  let warn: jest.SpyInstance;

  const read = (path: string): string => tree.read(path, 'utf-8') ?? '';
  const logged = (spy: jest.SpyInstance): string =>
    spy.mock.calls.map((call) => String(call[0])).join('\n');

  const library = (name: string, root: string, tags: string[]): void =>
    addProjectConfiguration(tree, name, {
      root,
      sourceRoot: `${root}/src`,
      projectType: 'library',
      tags,
    });

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    info = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    library('orders-contracts', 'libs/orders/contracts', [
      'scope:domain',
      'domain:orders',
      'type:contracts',
    ]);
    library('orders-ports', 'libs/orders/ports', [
      'scope:domain',
      'domain:orders',
      'type:ports',
    ]);
    library('shared-contracts', 'libs/shared/contracts', [
      'scope:shared',
      'type:contracts',
    ]);
    addProjectConfiguration(tree, 'shop', {
      root: 'apps/shop',
      sourceRoot: 'apps/shop/src',
      projectType: 'application',
      tags: ['type:app'],
    });

    tree.write(ORDERS_FACADE, token('OrdersFacade'));
    tree.write(ORDERS_CLOCK, token('ClockPort'));
    tree.write(SHARED_TRANSPORT, token('HttpTransport'));
    tree.write(SHARED_BUS, token('EventBus'));
    tree.write(
      ROOT_SPEC,
      `it('resolves the facade', () => {\n` +
        `  expect(container.get(Symbol.for('OrdersFacade'))).toBeDefined();\n` +
        `});\n`,
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('prefixes a facade token with its domain', async () => {
    await contextScopedTokens(tree);

    expect(read(ORDERS_FACADE)).toContain(
      "Symbol.for('orders/OrdersFacade') as ServiceIdentifier<OrdersFacade>",
    );
    expect(logged(info)).toContain(ORDERS_FACADE);
  });

  it('prefixes a port token in the context ports library', async () => {
    await contextScopedTokens(tree);

    expect(read(ORDERS_CLOCK)).toContain("Symbol.for('orders/ClockPort')");
  });

  it('prefixes shared kernel tokens with shared/', async () => {
    await contextScopedTokens(tree);

    expect(read(SHARED_TRANSPORT)).toContain(
      "Symbol.for('shared/HttpTransport')",
    );
    expect(read(SHARED_BUS)).toContain("Symbol.for('shared/EventBus')");
  });

  it('rewrites a use of the old key in an application spec', async () => {
    await contextScopedTokens(tree);

    expect(read(ROOT_SPEC)).toContain("Symbol.for('orders/OrdersFacade')");
    expect(read(ROOT_SPEC)).not.toContain("Symbol.for('OrdersFacade')");
    expect(logged(info)).toContain(ROOT_SPEC);
  });

  it('prefixes each declaration of a key two owners declare and logs its other uses', async () => {
    library('billing-core', 'libs/billing/core', [
      'scope:domain',
      'domain:billing',
      'type:core',
    ]);
    tree.write(BILLING_CLOCK, token('ClockPort'));
    const use = "register(Symbol.for('ClockPort'));\n";
    tree.write('apps/shop/src/clock.ts', use);

    await contextScopedTokens(tree);

    expect(read(ORDERS_CLOCK)).toContain("Symbol.for('orders/ClockPort')");
    expect(read(BILLING_CLOCK)).toContain("Symbol.for('billing/ClockPort')");
    expect(read('apps/shop/src/clock.ts')).toBe(use);
    expect(logged(warn)).toContain('apps/shop/src/clock.ts:1');
    expect(logged(warn)).toContain(
      "'billing/ClockPort' and 'orders/ClockPort'",
    );
  });

  it('leaves a prefixed key and a key that is not a bare name alone', async () => {
    const prefixed = token('SignInPort', 'auth/SignInPort');
    const dotted = token('LegacyPort', '@acme/legacy:port');
    tree.write('libs/orders/ports/src/lib/sign-in.port.ts', prefixed);
    tree.write('libs/orders/ports/src/lib/legacy.port.ts', dotted);

    await contextScopedTokens(tree);

    expect(read('libs/orders/ports/src/lib/sign-in.port.ts')).toBe(prefixed);
    expect(read('libs/orders/ports/src/lib/legacy.port.ts')).toBe(dotted);
  });

  it('does not treat a declaration in an untagged project as an owner', async () => {
    library('legacy', 'libs/legacy', []);
    const untagged = token('StoragePort');
    tree.write('libs/legacy/src/lib/storage.port.ts', untagged);

    await contextScopedTokens(tree);

    expect(read('libs/legacy/src/lib/storage.port.ts')).toBe(untagged);
  });

  it('changes nothing and logs nothing on a second run', async () => {
    await contextScopedTokens(tree);
    const files = [
      ORDERS_FACADE,
      ORDERS_CLOCK,
      SHARED_TRANSPORT,
      SHARED_BUS,
      ROOT_SPEC,
    ];
    const first = files.map(read);
    info.mockClear();
    warn.mockClear();

    await contextScopedTokens(tree);

    expect(files.map(read)).toEqual(first);
    expect(info).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });
});
