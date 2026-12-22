import {
  addProjectConfiguration,
  getProjects,
  readJson,
  readProjectConfiguration,
  type Tree,
  writeJson,
} from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';

import { portGenerator } from './port';
import type { PortGeneratorSchema } from './schema';
import { domainGenerator } from '../domain/domain';
import type { DomainGeneratorSchema } from '../domain/schema';
import { hasFileRole } from '../../utils/file-roles.testing';
import { coreVersion } from '../../utils/core-runtime';

// See domain.spec.ts: prettier's ESM shim does not load under jest's VM, and the
// delegated `@nx/js` generator loads it eagerly.
jest.mock('prettier', () => ({
  __esModule: true,
  resolveConfig: async () => ({}),
  getFileInfo: async () => ({ ignored: false, inferredParser: 'typescript' }),
  format: async (content: string) => content,
}));

const CORE = 'libs/orders/core';
const CORE_BARREL = `${CORE}/src/index.ts`;
const CORE_PORT = `${CORE}/src/lib/application/ports/payment-gateway.port.ts`;
const PORTS = 'libs/orders/ports';
const PORTS_BARREL = `${PORTS}/src/index.ts`;
const PORTS_MANIFEST = `${PORTS}/package.json`;
const SDK_PORT = `${PORTS}/src/lib/payment-gateway.port.ts`;
const CONFIG_PORT = `${PORTS}/src/lib/payment-config.port.ts`;

describe('port generator', () => {
  let tree: Tree;
  let log: jest.SpyInstance;

  const read = (path: string): string => tree.read(path, 'utf-8') ?? '';

  const domain = (
    layers: string[] = ['contracts', 'core'],
    directory = 'libs/orders',
  ) =>
    domainGenerator(tree, {
      name: 'orders',
      directory,
      layers,
      preset: 'none',
      linter: 'none',
      unitTestRunner: 'jest',
      bundler: 'tsc',
      prefix: '@proj',
    } satisfies DomainGeneratorSchema);

  const run = (
    placement?: PortGeneratorSchema['placement'],
    name = 'payment-gateway',
  ) =>
    portGenerator(tree, {
      domain: 'orders',
      name,
      ...(placement ? { placement } : {}),
    });

  const portsProjects = () =>
    [...getProjects(tree).values()].filter((project) =>
      (project.tags ?? []).includes('type:ports'),
    );

  const exportLines = (barrel: string, specifier: string) =>
    read(barrel)
      .split('\n')
      .filter((line) => line.includes(`from '${specifier}'`));

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('in a generated context', () => {
    beforeEach(async () => {
      await domain();
      log.mockClear();
    });

    it('writes a core port under application/ports by default (TD-0025 row 1)', async () => {
      const barrel = read(CORE_BARREL);

      await run();

      expect(tree.exists(CORE_PORT)).toBe(true);
      expect(hasFileRole(CORE_PORT)).toBe(true);
      expect(read(CORE_PORT)).toContain(
        'export type PaymentGatewayPort = Readonly<',
      );
      expect(read(CORE_BARREL)).toBe(barrel);
      expect(portsProjects()).toEqual([]);
    });

    it('writes only the type and its $ token', async () => {
      await run('ports');

      const content = read(SDK_PORT);
      expect(content).toContain(
        "$: Symbol.for('orders/PaymentGatewayPort') as ServiceToken<PaymentGatewayPort>",
      );
      expect(content).toContain('export const PaymentGatewayPort = {');
      const imports = content
        .split('\n')
        .filter((line) => line.startsWith('import'));
      expect(imports).toEqual([
        "import type { ServiceToken } from '@tactical-ddd/core';",
      ]);
      expect(content).not.toMatch(/\bclass\b|\bfunction\b/);
    });

    it('scopes the token key by its context, so two contexts never share it (TD-0017)', async () => {
      await domainGenerator(tree, {
        name: 'billing',
        directory: 'libs/billing',
        layers: ['contracts', 'core'],
        preset: 'none',
        linter: 'none',
        unitTestRunner: 'jest',
        bundler: 'tsc',
        prefix: '@proj',
      });
      await run();
      await portGenerator(tree, { domain: 'billing', name: 'payment-gateway' });

      expect(read(CORE_PORT)).toContain(
        "Symbol.for('orders/PaymentGatewayPort')",
      );
      expect(
        read(
          'libs/billing/core/src/lib/application/ports/payment-gateway.port.ts',
        ),
      ).toContain("Symbol.for('billing/PaymentGatewayPort')");
    });

    it('writes a ports port and exports it once from the ports barrel (TD-0025 row 2)', async () => {
      await run('ports');

      expect(tree.exists(SDK_PORT)).toBe(true);
      expect(hasFileRole(SDK_PORT)).toBe(true);
      expect(exportLines(PORTS_BARREL, './lib/payment-gateway.port')).toEqual([
        "export * from './lib/payment-gateway.port';",
      ]);
      expect(tree.exists(CORE_PORT)).toBe(false);
    });

    it('writes a config port with its config type (TD-0025 row 4)', async () => {
      await run('config', 'payment');

      const content = read(CONFIG_PORT);
      expect(hasFileRole(CONFIG_PORT)).toBe(true);
      expect(content).toContain('export type PaymentConfig = ');
      expect(content).toContain('export type PaymentConfigPort = Readonly<{');
      expect(content).toContain('getPaymentConfig(): PaymentConfig;');
      expect(content).toContain(
        "Symbol.for('orders/PaymentConfigPort') as ServiceToken<PaymentConfigPort>",
      );
      expect(
        exportLines(PORTS_BARREL, './lib/payment-config.port'),
      ).toHaveLength(1);
    });

    it('does not double -config or -port in the names', async () => {
      await run('config', 'payment-config');
      await run('ports', 'payment-gateway-port');

      expect(tree.exists(CONFIG_PORT)).toBe(true);
      expect(
        tree.exists(`${PORTS}/src/lib/payment-config-config.port.ts`),
      ).toBe(false);
      expect(tree.exists(SDK_PORT)).toBe(true);
      expect(read(SDK_PORT)).not.toContain('PortPort');
    });

    it('creates the ports library with the TD-0024 tags and name when missing', async () => {
      await run('ports');

      const [project] = portsProjects();
      expect(portsProjects()).toHaveLength(1);
      expect(project.root).toBe(PORTS);
      expect(project.tags).toEqual(
        expect.arrayContaining(['scope:domain', 'domain:orders', 'type:ports']),
      );
      expect(readJson(tree, PORTS_MANIFEST).name).toBe('@proj/orders-ports');
    });

    it('declares @tactical-ddd/core once in the ports manifest', async () => {
      await run('ports');
      await run('config', 'payment');

      const { dependencies } = readJson<{
        dependencies?: Record<string, string>;
      }>(tree, PORTS_MANIFEST);
      expect(dependencies?.['@tactical-ddd/core']).toBe(coreVersion(tree));
      // Nothing the generator writes there imports the container (TD-0017).
      expect(dependencies).not.toHaveProperty('inversify');
      const declared = log.mock.calls
        .map(([line]) => String(line))
        .filter((line) => line.includes('Declared @tactical-ddd/core@'));
      expect(declared).toHaveLength(1);
    });

    it('keeps a kernel range already declared', async () => {
      await domain(['ports']);
      writeJson(tree, PORTS_MANIFEST, {
        ...readJson(tree, PORTS_MANIFEST),
        dependencies: { '@tactical-ddd/core': '0.5.0' },
      });

      await run('ports');

      expect(readJson(tree, PORTS_MANIFEST).dependencies).toEqual({
        '@tactical-ddd/core': '0.5.0',
      });
    });

    it('keeps an inversify declaration already there (TD-0017)', async () => {
      await domain(['ports']);
      writeJson(tree, PORTS_MANIFEST, {
        ...readJson(tree, PORTS_MANIFEST),
        dependencies: { inversify: '8.1.0' },
      });

      await run('ports');

      expect(readJson(tree, PORTS_MANIFEST).dependencies).toEqual({
        inversify: '8.1.0',
        '@tactical-ddd/core': coreVersion(tree),
      });
    });

    it('reuses an existing ports library', async () => {
      await domain(['ports']);
      const project = readProjectConfiguration(
        tree,
        portsProjects()[0].name ?? '',
      );

      await run('ports');

      expect(portsProjects()).toHaveLength(1);
      expect(portsProjects()[0].root).toBe(project.root);
      expect(tree.exists(SDK_PORT)).toBe(true);
    });

    it.each([undefined, 'ports', 'config'] as const)(
      'is a no-op on a second run (placement %s)',
      async (placement) => {
        await run(placement);
        const paths = tree
          .listChanges()
          .map((change) => change.path)
          .filter((path) => tree.isFile(path))
          .sort();
        const snapshot = paths.map(read);

        await run(placement);

        expect(paths.map(read)).toEqual(snapshot);
        expect(portsProjects().length).toBeLessThanOrEqual(1);
      },
    );

    it('keeps an existing port file and logs it', async () => {
      await domain(['ports']);
      tree.write(SDK_PORT, '// hand-written\n');
      log.mockClear();

      await run('ports');

      expect(read(SDK_PORT)).toBe('// hand-written\n');
      expect(log.mock.calls.map(([line]) => String(line))).toEqual(
        expect.arrayContaining([
          expect.stringContaining(`${SDK_PORT} exists; kept as it is.`),
        ]),
      );
      expect(
        exportLines(PORTS_BARREL, './lib/payment-gateway.port'),
      ).toHaveLength(1);
    });

    it('uses a .js specifier in an ES module ports library', async () => {
      await domain(['ports']);
      writeJson(tree, PORTS_MANIFEST, {
        ...readJson(tree, PORTS_MANIFEST),
        type: 'module',
      });

      await run('ports');

      expect(
        exportLines(PORTS_BARREL, './lib/payment-gateway.port.js'),
      ).toHaveLength(1);
    });

    it('rejects an unknown placement and writes nothing', async () => {
      const before = tree.listChanges().length;

      await expect(
        portGenerator(tree, {
          domain: 'orders',
          name: 'payment-gateway',
          placement: 'shared' as PortGeneratorSchema['placement'],
        }),
      ).rejects.toThrow('is not a port placement');
      expect(tree.listChanges().length).toBe(before);
    });
  });

  it.each(['../../../apps/x/evil', 'a/b', "a'); x //", 'a.b'])(
    'rejects the name %j and writes nothing',
    async (name) => {
      await domain();
      const before = tree.listChanges().length;

      await expect(run('ports', name)).rejects.toThrow(
        'is not a valid element name',
      );
      expect(tree.listChanges().length).toBe(before);
      expect(portsProjects()).toEqual([]);
    },
  );

  it('rejects a missing context and writes nothing', async () => {
    const before = tree.listChanges().length;

    await expect(run('ports')).rejects.toThrow('nx g @tactical-ddd/nx:domain');
    expect(tree.listChanges().length).toBe(before);
    expect(portsProjects()).toEqual([]);
  });

  it('writes into a context outside libs/<name>, found by its tags (ADR-0015)', async () => {
    await domain(['contracts', 'core'], 'domains/sales');
    const directory = 'domains/sales';

    await run('ports');
    await run('core', 'clock');

    const [project] = portsProjects();
    expect(project.root).toBe(`${directory}/ports`);
    expect(
      tree.exists(`${directory}/ports/src/lib/payment-gateway.port.ts`),
    ).toBe(true);
    expect(
      exportLines(
        `${directory}/ports/src/index.ts`,
        './lib/payment-gateway.port',
      ),
    ).toHaveLength(1);
    expect(
      tree.exists(`${directory}/core/src/lib/application/ports/clock.port.ts`),
    ).toBe(true);
    expect(tree.exists('libs/orders')).toBe(false);
  });

  it('finds a hand-placed core whose import path carries no prefix', async () => {
    const root = 'packages/sales-core';
    addProjectConfiguration(tree, 'sales-core', {
      root,
      sourceRoot: `${root}/src`,
      projectType: 'library',
      tags: ['scope:domain', 'domain:orders', 'type:core'],
    });
    tree.write(`${root}/src/index.ts`, '');

    await run();

    expect(
      tree.exists(`${root}/src/lib/application/ports/payment-gateway.port.ts`),
    ).toBe(true);
    // Nothing else of the context exists, and nothing was created for it.
    for (const [name, project] of getProjects(tree)) {
      if (name !== 'sales-core') {
        expect(project.tags ?? []).not.toContain('domain:orders');
      }
    }
  });

  it.each(['ports', 'config'] as const)(
    'does not create a ports library next to a hand-placed core (placement %s) and writes nothing',
    async (placement) => {
      const root = 'packages/sales-core';
      addProjectConfiguration(tree, 'sales-core', {
        root,
        sourceRoot: `${root}/src`,
        projectType: 'library',
        tags: ['scope:domain', 'domain:orders', 'type:core'],
      });
      tree.write(`${root}/src/index.ts`, '');
      const before = tree.listChanges().length;

      await expect(run(placement)).rejects.toThrow(
        'nx g @tactical-ddd/nx:domain orders --directory=libs/orders --layers=ports',
      );
      expect(tree.listChanges().length).toBe(before);
      expect(tree.exists('packages/ports')).toBe(false);
      expect(portsProjects()).toEqual([]);
    },
  );

  // The empty test workspace is on the legacy ESLint config, so `@nx/eslint`
  // writes `.eslintrc.json`; a flat workspace gets `eslint.config.mjs`.
  const portsLinted = () =>
    ['eslint.config.mjs', '.eslintrc.json'].some((file) =>
      tree.exists(`${PORTS}/${file}`),
    );

  it('creates the ports library with ESLint when the core is linted', async () => {
    await domain();
    tree.write(`${CORE}/eslint.config.mjs`, 'export default [];\n');

    await run('ports');

    expect(portsLinted()).toBe(true);
  });

  it('creates the ports library without ESLint when the core is not linted', async () => {
    await domain();

    await run('ports');

    expect(portsLinted()).toBe(false);
  });

  it('fails when an untagged library already sits at <directory>/ports', async () => {
    await domain();
    addProjectConfiguration(tree, 'legacy-ports', {
      root: PORTS,
      sourceRoot: `${PORTS}/src`,
      projectType: 'library',
    });
    tree.write(`${PORTS}/src/index.ts`, '');

    await expect(run('ports')).rejects.toThrow(
      `Context "orders" still has no ports library: ${PORTS} exists but is not tagged`,
    );
    expect(tree.exists(SDK_PORT)).toBe(false);
  });

  it('passes no prefix when the core has none', async () => {
    addProjectConfiguration(tree, 'orders-core', {
      root: CORE,
      sourceRoot: `${CORE}/src`,
      projectType: 'library',
      tags: ['scope:domain', 'domain:orders', 'type:core'],
    });
    tree.write(CORE_BARREL, '');

    await run('ports');

    const [project] = portsProjects();
    expect(project.root).toBe(PORTS);
    // The core's import path (`orders-core`) is not taken as a prefix.
    expect(project.name).toBe('orders-ports');
    expect(tree.exists(SDK_PORT)).toBe(true);
  });
});
