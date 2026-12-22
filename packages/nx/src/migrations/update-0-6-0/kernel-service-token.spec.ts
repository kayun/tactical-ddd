import { addProjectConfiguration, readJson, type Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';

import { coreVersion } from '../../utils/core-runtime';
import kernelServiceToken from './kernel-service-token';

const ORDERS_FACADE =
  'libs/orders/contracts/src/lib/interfaces/orders-facade.interface.ts';
const ORDERS_CLOCK = 'libs/orders/ports/src/lib/clock.port.ts';
const ORDERS_PORTS_MANIFEST = 'libs/orders/ports/package.json';
const ORDERS_CONTRACTS_MANIFEST = 'libs/orders/contracts/package.json';
const SHARED_TRANSPORT =
  'libs/shared/contracts/src/lib/interfaces/http-transport.interface.ts';
const SHARED_MIXED = 'libs/shared/contracts/src/lib/interfaces/tokens.ts';
const CORE_PORT = 'libs/orders/core/src/lib/application/ports/clock.port.ts';
const CONFIG_PORT =
  'libs/shared/infrastructure/src/lib/fetch-http-transport-config.port.ts';
const APP_FILE = 'apps/shop/src/tokens.ts';

/** A port as the 0.5 port generator wrote it. */
const PORT =
  `import type { ServiceIdentifier } from 'inversify';\n\n` +
  `export type ClockPort = Readonly<Record<never, never>>;\n\n` +
  `export const ClockPort = {\n` +
  `  $: Symbol.for('orders/ClockPort') as ServiceIdentifier<ClockPort>,\n` +
  `};\n`;

/** A facade as the 0.5 domain generator wrote it: the kernel already imported. */
const FACADE =
  `import type { ServiceIdentifier } from 'inversify';\n\n` +
  `import type { Command, Facade } from '@tactical-ddd/core';\n\n` +
  `export type OrdersFacade = Facade<{\n` +
  `  commands: {\n` +
  `    command(): Command;\n` +
  `  };\n` +
  `}>;\n\n` +
  `export const OrdersFacade = {\n` +
  `  $: Symbol.for('orders/OrdersFacade') as ServiceIdentifier<OrdersFacade>,\n` +
  `};\n`;

/** The shared contracts' transport file: two tokens, the kernel imported after the container. */
const TRANSPORT =
  `import type {\n` +
  `  HttpInterceptor as KernelHttpInterceptor,\n` +
  `  HttpTransport as KernelHttpTransport,\n` +
  `} from '@tactical-ddd/core';\n` +
  `import type { ServiceIdentifier } from 'inversify';\n\n` +
  `export type HttpTransport = KernelHttpTransport;\n\n` +
  `export const HttpTransport = {\n` +
  `  $: Symbol.for('shared/HttpTransport') as ServiceIdentifier<HttpTransport>,\n` +
  `};\n\n` +
  `export type HttpInterceptor = KernelHttpInterceptor;\n\n` +
  `export const HttpInterceptor = {\n` +
  `  $: Symbol.for('shared/HttpInterceptor') as ServiceIdentifier<HttpInterceptor>,\n` +
  `};\n`;

/** A file that names `ServiceIdentifier` outside a token cast. */
const MIXED =
  `import type { ServiceIdentifier } from 'inversify';\n\n` +
  `export type Tokens = ReadonlyArray<ServiceIdentifier>;\n\n` +
  `export const Clock = {\n` +
  `  $: Symbol.for('shared/Clock') as ServiceIdentifier<Date>,\n` +
  `};\n`;

describe('kernel-service-token migration (0.6.0, TD-0017)', () => {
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
    library('orders-core', 'libs/orders/core', [
      'scope:domain',
      'domain:orders',
      'type:core',
    ]);
    library('shared-contracts', 'libs/shared/contracts', [
      'scope:shared',
      'type:contracts',
    ]);
    library('shared-infrastructure', 'libs/shared/infrastructure', [
      'scope:shared',
      'type:infrastructure',
    ]);
    addProjectConfiguration(tree, 'shop', {
      root: 'apps/shop',
      sourceRoot: 'apps/shop/src',
      projectType: 'application',
      tags: ['scope:app', 'type:app'],
    });

    tree.write(ORDERS_FACADE, FACADE);
    tree.write(ORDERS_CLOCK, PORT);
    tree.write(SHARED_TRANSPORT, TRANSPORT);
    tree.write(CORE_PORT, PORT);
    tree.write(
      ORDERS_CONTRACTS_MANIFEST,
      JSON.stringify({
        name: '@proj/orders-contracts',
        dependencies: { '@tactical-ddd/core': '^0.5.0', inversify: '^8.0.0' },
      }),
    );
    tree.write(
      ORDERS_PORTS_MANIFEST,
      JSON.stringify({
        name: '@proj/orders-ports',
        dependencies: { inversify: '^8.0.0' },
      }),
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('types a facade token with the kernel, merged into its existing kernel import', async () => {
    await kernelServiceToken(tree);

    const facade = read(ORDERS_FACADE);
    expect(facade).toContain(
      "Symbol.for('orders/OrdersFacade') as ServiceToken<OrdersFacade>",
    );
    expect(facade).toMatch(
      /^import type \{ Command, Facade, ServiceToken \} from '@tactical-ddd\/core';\n\nexport type OrdersFacade/,
    );
    expect(facade).not.toContain('inversify');
    expect(facade).not.toContain('ServiceIdentifier');
    expect(facade.match(/from '@tactical-ddd\/core'/g)).toHaveLength(1);
  });

  it('types a port token with a new kernel import in place of the container one', async () => {
    await kernelServiceToken(tree);

    const port = read(ORDERS_CLOCK);
    expect(port).toMatch(
      /^import type \{ ServiceToken \} from '@tactical-ddd\/core';\n/,
    );
    expect(port).toContain(
      "Symbol.for('orders/ClockPort') as ServiceToken<ClockPort>",
    );
    expect(port).not.toContain('inversify');
    expect(info.mock.calls.map((call) => String(call[0]))).toEqual(
      expect.arrayContaining([
        expect.stringContaining(`${ORDERS_CLOCK}: typed its tokens`),
      ]),
    );
  });

  it('types every token of a shared contracts file', async () => {
    await kernelServiceToken(tree);

    const transport = read(SHARED_TRANSPORT);
    expect(transport).toContain(
      "Symbol.for('shared/HttpTransport') as ServiceToken<HttpTransport>",
    );
    expect(transport).toContain(
      "Symbol.for('shared/HttpInterceptor') as ServiceToken<HttpInterceptor>",
    );
    expect(transport).toMatch(
      /import type \{\s+HttpInterceptor as KernelHttpInterceptor,\s+HttpTransport as KernelHttpTransport,\s+ServiceToken,?\s+\} from '@tactical-ddd\/core';/,
    );
    expect(transport).not.toContain('inversify');
  });

  it('merges a type specifier into a value import of the kernel', async () => {
    tree.write(
      ORDERS_CLOCK,
      `import { HttpMethod } from '@tactical-ddd/core';\n` +
        `import type { ServiceIdentifier } from 'inversify';\n\n` +
        `export const ClockPort = {\n` +
        `  method: HttpMethod.Get,\n` +
        `  $: Symbol.for('orders/ClockPort') as ServiceIdentifier<Date>,\n` +
        `};\n`,
    );

    await kernelServiceToken(tree);

    const port = read(ORDERS_CLOCK);
    expect(port).toContain(
      "import { HttpMethod, type ServiceToken } from '@tactical-ddd/core';",
    );
    expect(port).toContain('as ServiceToken<Date>');
    expect(port).not.toContain('inversify');
  });

  it('logs a file that uses ServiceIdentifier outside a token cast and leaves it as it is', async () => {
    tree.write(SHARED_MIXED, MIXED);

    await kernelServiceToken(tree);

    expect(read(SHARED_MIXED)).toBe(MIXED);
    expect(logged(warn)).toContain(
      `[TD-0017] ${SHARED_MIXED} uses ServiceIdentifier outside a token cast`,
    );
  });

  it('leaves a file whose own ServiceToken would change what the cast means', async () => {
    const own =
      `import type { ServiceIdentifier } from 'inversify';\n\n` +
      `type ServiceToken = string;\n\n` +
      `export const Clock = {\n` +
      `  $: Symbol.for('orders/Clock') as ServiceIdentifier<ServiceToken>,\n` +
      `};\n`;
    tree.write(ORDERS_CLOCK, own);

    await kernelServiceToken(tree);

    expect(read(ORDERS_CLOCK)).toBe(own);
    expect(logged(warn)).toContain(ORDERS_CLOCK);
  });

  it('declares the kernel in a manifest that lacks it and keeps inversify', async () => {
    await kernelServiceToken(tree);

    expect(readJson(tree, ORDERS_PORTS_MANIFEST).dependencies).toEqual({
      inversify: '^8.0.0',
      '@tactical-ddd/core': coreVersion(tree),
    });
    // A range already declared is kept.
    expect(readJson(tree, ORDERS_CONTRACTS_MANIFEST).dependencies).toEqual({
      '@tactical-ddd/core': '^0.5.0',
      inversify: '^8.0.0',
    });
  });

  it('types a port placed in core', async () => {
    await kernelServiceToken(tree);

    const port = read(CORE_PORT);
    expect(port).toMatch(
      /^import type \{ ServiceToken \} from '@tactical-ddd\/core';\n/,
    );
    expect(port).toContain(
      "Symbol.for('orders/ClockPort') as ServiceToken<ClockPort>",
    );
    expect(port).not.toContain('inversify');
  });

  it('types the shared infrastructure config port', async () => {
    tree.write(
      CONFIG_PORT,
      `import type { ServiceIdentifier } from 'inversify';\n\n` +
        `export type FetchHttpTransportConfigPort = Readonly<{ baseUrl: string }>;\n\n` +
        `export const FetchHttpTransportConfigPort = {\n` +
        `  $: Symbol.for('shared/FetchHttpTransportConfigPort') as ServiceIdentifier<FetchHttpTransportConfigPort>,\n` +
        `};\n`,
    );

    await kernelServiceToken(tree);

    const port = read(CONFIG_PORT);
    expect(port).toMatch(
      /^import type \{ ServiceToken \} from '@tactical-ddd\/core';\n/,
    );
    expect(port).toContain('as ServiceToken<FetchHttpTransportConfigPort>');
    expect(port).not.toContain('ServiceIdentifier');
  });

  it('leaves the files of a project that is neither a domain nor a shared library', async () => {
    tree.write(APP_FILE, PORT);

    await kernelServiceToken(tree);

    expect(read(APP_FILE)).toBe(PORT);
  });

  it('keeps one specifier of a multi-specifier container import, removing the last one', async () => {
    tree.write(
      ORDERS_CLOCK,
      `import type { Container, ServiceIdentifier } from 'inversify';\n\n` +
        `export type Bound = Container;\n\n` +
        `export const ClockPort = {\n` +
        `  $: Symbol.for('orders/ClockPort') as ServiceIdentifier<Date>,\n` +
        `};\n`,
    );

    await kernelServiceToken(tree);

    const port = read(ORDERS_CLOCK);
    expect(port).toMatch(
      /^import type \{ ServiceToken \} from '@tactical-ddd\/core';\nimport type \{ Container \} from 'inversify';\n/,
    );
    expect(port).toContain('as ServiceToken<Date>');
    expect(port).not.toContain('ServiceIdentifier');
  });

  it('keeps one specifier of a multi-specifier container import, removing the first one', async () => {
    tree.write(
      ORDERS_CLOCK,
      `import { type ServiceIdentifier, injectable } from 'inversify';\n\n` +
        `@injectable()\n` +
        `export class Clock {}\n\n` +
        `export const ClockPort = {\n` +
        `  $: Symbol.for('orders/ClockPort') as ServiceIdentifier<Clock>,\n` +
        `};\n`,
    );

    await kernelServiceToken(tree);

    const port = read(ORDERS_CLOCK);
    expect(port).toMatch(
      /^import type \{ ServiceToken \} from '@tactical-ddd\/core';\nimport \{ injectable \} from 'inversify';\n/,
    );
    expect(port).toContain('as ServiceToken<Clock>');
    expect(port).not.toContain('ServiceIdentifier');
  });

  it('keeps the default import beside a removed container specifier', async () => {
    tree.write(
      ORDERS_CLOCK,
      `import inversify, { type ServiceIdentifier } from 'inversify';\n\n` +
        `export const container = inversify;\n\n` +
        `export const ClockPort = {\n` +
        `  $: Symbol.for('orders/ClockPort') as ServiceIdentifier<Date>,\n` +
        `};\n`,
    );

    await kernelServiceToken(tree);

    const port = read(ORDERS_CLOCK);
    expect(port).toMatch(
      /^import type \{ ServiceToken \} from '@tactical-ddd\/core';\nimport inversify from 'inversify';\n/,
    );
    expect(port).toContain('as ServiceToken<Date>');
    expect(port).not.toContain('ServiceIdentifier');
  });

  it('logs the lint fix for an inversify declaration no file imports any more', async () => {
    await kernelServiceToken(tree);

    expect(logged(info)).toContain(
      `[TD-0017] No file of orders-ports imports inversify any more; its declaration in ${ORDERS_PORTS_MANIFEST} is kept. \`nx lint orders-ports --fix\` removes it.`,
    );
    expect(logged(info)).toContain('No file of orders-contracts imports');
  });

  it('does not log the lint fix while a file still imports inversify', async () => {
    tree.write(
      ORDERS_CLOCK,
      `import { type ServiceIdentifier, injectable } from 'inversify';\n\n` +
        `@injectable()\n` +
        `export class Clock {}\n\n` +
        `export const ClockPort = {\n` +
        `  $: Symbol.for('orders/ClockPort') as ServiceIdentifier<Clock>,\n` +
        `};\n`,
    );

    await kernelServiceToken(tree);

    expect(logged(info)).not.toContain('No file of orders-ports imports');
  });

  it('changes nothing on a second run', async () => {
    tree.write(SHARED_MIXED, MIXED);
    await kernelServiceToken(tree);
    const files = [
      ORDERS_FACADE,
      ORDERS_CLOCK,
      SHARED_TRANSPORT,
      SHARED_MIXED,
      CORE_PORT,
      ORDERS_PORTS_MANIFEST,
      ORDERS_CONTRACTS_MANIFEST,
    ];
    const first = files.map(read);
    info.mockClear();

    await kernelServiceToken(tree);

    expect(files.map(read)).toEqual(first);
    expect(logged(info)).not.toContain('typed its tokens');
    expect(logged(info)).not.toContain('Declared');
    expect(logged(info)).not.toContain('No file of');
  });
});
