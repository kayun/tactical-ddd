import { execSync } from 'child_process';
import { existsSync, readFileSync, readdirSync } from 'fs';
import { join } from 'path';

import {
  cleanupProject,
  createTestProject,
  createWorkspaceReader,
  WORKSPACE_TYPES,
  type WorkspaceReader,
} from './test-utils';

// Booting a real Nx workspace, installing the plugin and running the generator
// is slow, so give the whole suite a generous time budget.
jest.setTimeout(600_000);

// The generator must behave identically whether the workspace links projects
// through package-manager workspaces (TS solution) or tsconfig paths, so run
// the whole suite against both.
describe.each(WORKSPACE_TYPES)(
  '@tactical-ddd/nx shared-kernel generator (e2e) (%s)',
  (workspaceType) => {
    const PREFIX = '@e2e-org';
    const SHARED_DIR = 'libs/shared';
    const LAYERS = ['contracts', 'utils', 'infrastructure'] as const;

    let projectDirectory: string;
    let ws: WorkspaceReader;

    // `prefix` is a required option, so it is always passed. It only affects the
    // generated package names (e.g. `@e2e-org/shared-contracts`); the libraries
    // still live under `libs/shared/<layer>`, which is what the assertions read.
    // `--bundler=tsc` gives every layer a build target, so the contracts
    // library can be compiled under the workspace's real tsconfig chain.
    // The daemon stays off, as for every other Nx call of the harness: started
    // by `nx g`, it rebuilds the graph from its file watcher and restarts on
    // the lock file while the generator's `npm install` runs, and the file
    // dependencies it caches miss `inversify` and `@tactical-ddd/core`. The
    // cache key matches the installed lock file, so the next `nx lint` reuses
    // it and `@nx/dependency-checks` reports both as declared but unused
    // (`nx reset` clears it; with the daemon off the lint passes).
    const runGenerator = () =>
      execSync(
        `npx nx g @tactical-ddd/nx:shared-kernel --directory=libs/shared --prefix=${PREFIX} --linter=eslint --unitTestRunner=jest --bundler=tsc --no-interactive`,
        {
          cwd: projectDirectory,
          stdio: 'inherit',
          env: { ...process.env, NX_DAEMON: 'false' },
        },
      );

    // Workspace-relative dir of a shared layer (for the manifest/tag readers);
    // `layerRoot` is its absolute form, for reading source files on disk.
    const layerDir = (layer: string) => join(SHARED_DIR, layer);
    const layerRoot = (layer: string) =>
      join(projectDirectory, SHARED_DIR, layer);

    beforeAll(() => {
      projectDirectory = createTestProject(
        'test-project-shared-kernel',
        workspaceType,
      );
      ws = createWorkspaceReader(projectDirectory);
      runGenerator();
    });

    afterAll(() => {
      cleanupProject(projectDirectory);
    });

    it.each(LAYERS)('scaffolds the "%s" library under libs/shared', (layer) => {
      expect(existsSync(join(layerRoot(layer), 'src', 'index.ts'))).toBe(true);
    });

    it.each([
      ['contracts', 'type:contracts'],
      ['utils', 'type:utils'],
      ['infrastructure', 'type:infrastructure'],
    ])('tags the "%s" library with scope:shared and %s', (layer, typeTag) => {
      const tags = ws.readTags(layerDir(layer));

      expect(tags).toEqual(expect.arrayContaining(['scope:shared', typeTag]));
    });

    it('does not register a domain scope on any shared library', () => {
      for (const layer of LAYERS) {
        const tags = ws.readTags(layerDir(layer));
        expect(tags).not.toContain('scope:domain');
      }
    });

    it('generates the contracts library without a unit test setup', () => {
      // `unitTestRunner: 'none'` means no test runner config is emitted —
      // regardless of the extension the workspace would otherwise use
      // (jest.config.ts/.cts/.js, vite.config.*, tsconfig.spec.json).
      const entries = readdirSync(layerRoot('contracts'));
      const testConfig = entries.filter(
        (file) =>
          /^(jest|vite)\.config\.[mc]?[jt]s$/.test(file) ||
          file === 'tsconfig.spec.json',
      );

      expect(testConfig).toEqual([]);
    });

    describe('generated source files', () => {
      const contractsSrc = (...segments: string[]) =>
        join(layerRoot('contracts'), 'src', ...segments);
      const infrastructureSrc = (...segments: string[]) =>
        join(layerRoot('infrastructure'), 'src', ...segments);

      it('removes the default placeholder lib file from contracts', () => {
        expect(existsSync(contractsSrc('lib', 'shared-contracts.ts'))).toBe(
          false,
        );
      });

      it('scaffolds the contracts interface source files', () => {
        expect(
          existsSync(
            contractsSrc('lib', 'interfaces', 'http-transport.interface.ts'),
          ),
        ).toBe(true);
        expect(
          existsSync(
            contractsSrc('lib', 'interfaces', 'event-bus.interface.ts'),
          ),
        ).toBe(true);
      });

      it('writes no HttpClient or Store port into the contracts library', () => {
        expect(
          existsSync(
            contractsSrc('lib', 'interfaces', 'http-client.interface.ts'),
          ),
        ).toBe(false);
        expect(
          existsSync(contractsSrc('lib', 'interfaces', 'store.interface.ts')),
        ).toBe(false);
      });

      it('barrel-exports both interfaces from the contracts index', () => {
        const index = readFileSync(contractsSrc('index.ts'), 'utf-8');

        expect(index).toContain('http-transport.interface');
        expect(index).toContain('event-bus.interface');
        expect(index).not.toContain('http-client.interface');
        expect(index).not.toContain('store.interface');
      });

      it('uses module-format-aware import extensions in the contracts index', () => {
        // The generator keys the `.js` extension off the library's resolved
        // module format. The barrel must agree with whatever create-nx-workspace
        // emitted, so derive the expectation the same way the generator does
        // (package.json `"type"`, else the tsconfig `module` option) rather than
        // hard-coding ESM or CJS — the two workspace shapes differ here.
        const isEsm = ws.moduleFormat(layerDir('contracts')) === 'esm';
        const index = readFileSync(contractsSrc('index.ts'), 'utf-8');

        if (isEsm) {
          expect(index).toContain(
            "'./lib/interfaces/http-transport.interface.js'",
          );
          expect(index).toContain("'./lib/interfaces/event-bus.interface.js'");
        } else {
          expect(index).toContain(
            "'./lib/interfaces/http-transport.interface'",
          );
          expect(index).toContain("'./lib/interfaces/event-bus.interface'");
          expect(index).not.toContain('.interface.js');
        }
      });

      it('leaves an empty barrel and no placeholder in the "utils" library', () => {
        const libDir = join(layerRoot('utils'), 'src', 'lib');

        expect(existsSync(join(libDir, 'shared-utils.ts'))).toBe(false);
        expect(existsSync(join(libDir, 'shared-utils.spec.ts'))).toBe(false);
        expect(
          readFileSync(
            join(layerRoot('utils'), 'src', 'index.ts'),
            'utf-8',
          ).trim(),
        ).toBe('');
      });

      it('removes the default placeholder lib files from infrastructure', () => {
        expect(
          existsSync(infrastructureSrc('lib', 'shared-infrastructure.ts')),
        ).toBe(false);
        expect(
          existsSync(infrastructureSrc('lib', 'shared-infrastructure.spec.ts')),
        ).toBe(false);
      });

      // The fetch transport is the one adapter the shared kernel scaffolds
      // (TD-0026): the adapter, the port its configuration comes through and
      // the adapter's spec (the suite generates with `--unitTestRunner=jest`).
      it('scaffolds the FetchHttpTransport adapter, its config port and its spec', () => {
        expect(
          existsSync(
            infrastructureSrc('lib', 'fetch-http-transport.adapter.ts'),
          ),
        ).toBe(true);
        expect(
          existsSync(
            infrastructureSrc('lib', 'fetch-http-transport-config.port.ts'),
          ),
        ).toBe(true);
        expect(
          existsSync(
            infrastructureSrc('lib', 'fetch-http-transport.adapter.spec.ts'),
          ),
        ).toBe(true);
      });

      it('barrel-exports the adapter and its config port', () => {
        // Same derivation as the contracts barrel: the `.js` extension follows
        // the library's resolved module format.
        const extension =
          ws.moduleFormat(layerDir('infrastructure')) === 'esm' ? '.js' : '';
        const index = readFileSync(infrastructureSrc('index.ts'), 'utf-8');

        expect(index).toContain(
          `'./lib/fetch-http-transport.adapter${extension}'`,
        );
        expect(index).toContain(
          `'./lib/fetch-http-transport-config.port${extension}'`,
        );
      });

      it('implements the shared contracts port and rejects with the kernel HttpError', () => {
        const adapter = readFileSync(
          infrastructureSrc('lib', 'fetch-http-transport.adapter.ts'),
          'utf-8',
        );

        expect(adapter).toContain('implements HttpTransport');
        expect(adapter).toContain(`'${PREFIX}/shared-contracts'`);
        // `HttpError` and `interceptTransport` are kernel values (TD-0027).
        expect(adapter).toContain("from '@tactical-ddd/core'");
        expect(adapter).toContain('@multiInject(HttpInterceptor.$)');
        expect(adapter).not.toMatch(/FetchHttp\w*Error/);
        expect(adapter).not.toContain("from 'node:");
      });
    });

    it('declares the shared contracts, inversify and the kernel in the infrastructure manifest', () => {
      // `toContain` rather than equality: Nx may add `tslib`. The lint below
      // is the equality proof (TD-0024, TD-0026).
      const declared = ws.declaredPackages(layerDir('infrastructure'));

      expect(declared).toContain(`${PREFIX}/shared-contracts`);
      expect(declared).toContain('inversify');
      expect(declared).toContain('@tactical-ddd/core');
    });

    // `@nx/dependency-checks` fails the lint on a package a library imports
    // without declaring it, or declares without importing it.
    it.each(['contracts', 'infrastructure'])(
      'lints the shared %s library — declared = imported',
      (layer) => {
        expect(
          ws.lintOutputUntil(`${PREFIX}/shared-${layer}`, (o) => o === ''),
        ).toBe('');
      },
    );

    // The library's jest config lets the kernel through (ADR-0008).
    it('runs the generated adapter spec green', () => {
      expect(ws.testOutput(`${PREFIX}/shared-infrastructure`)).toBe('');
    });

    it('builds the contracts library, whose port tokens are typed with the container', () => {
      // The type-only `ServiceIdentifier` import has to resolve: inversify
      // publishes an `exports` map only, which the classic `node` resolution
      // of an integrated workspace cannot read (TS2307) unless the generator
      // switches the library to an exports-aware one.
      expect(ws.buildOutput(`${PREFIX}/shared-contracts`)).toBe('');
    });

    it('is idempotent — re-running the generator succeeds', () => {
      expect(() => runGenerator()).not.toThrow();

      for (const layer of LAYERS) {
        expect(existsSync(join(layerRoot(layer), 'src', 'index.ts'))).toBe(
          true,
        );
      }
    });
  },
);
