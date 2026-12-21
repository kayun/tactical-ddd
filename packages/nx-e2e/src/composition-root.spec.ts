import { execSync } from 'child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';

import {
  cleanupProject,
  createTestProject,
  createWorkspaceReader,
  E2E_NX_VERSION,
  WORKSPACE_TYPES,
  type WorkspaceReader,
} from './test-utils';

// Booting a real Nx workspace, installing the plugin and `@nx/node`, running
// four generators and type-checking/building the app is slow, so give the
// suite a generous budget.
jest.setTimeout(600_000);

/** Occurrences of `needle` in `haystack`. */
const countOf = (haystack: string, needle: string): number =>
  haystack.split(needle).length - 1;

/**
 * Replaces the one `anchor` in `content`, throwing when it is absent so a
 * template change fails loudly instead of silently testing the old root.
 */
const replaceAnchor = (
  content: string,
  anchor: string,
  replacement: string,
): string => {
  if (!content.includes(anchor)) {
    throw new Error(`Anchor not found in the composition root: ${anchor}`);
  }
  return content.replace(anchor, replacement);
};

/**
 * End-to-end coverage for the generated composition root and its event bus
 * (TD-0017, TD-0022) in a real workspace.
 *
 * An `@nx/node` application gets a shared kernel, one domain and its
 * composition root. The root must hold `AppEvent = never`, one
 * `DomainEventBus<AppEvent>` bound without a cast before the modules load, and
 * type-check, build and lint as generated. The suite then adds one fact to the
 * domain's contracts, sets `AppEvent` to it and subscribes with `bus.on(…)`
 * whose `Unsubscribe` goes into the disposers: the app must still type-check
 * (the `on` signature narrows the handler without a cast, TD-0014). Last, the
 * domain gets a `features` library for the browser and the root is generated
 * again: a Node application must not load a `platform:web` module, and the
 * import the generator leaves out is the one `nx lint` rejects (TD-0020,
 * TD-0021). The suite runs against both project-linking strategies.
 */
describe.each(WORKSPACE_TYPES)(
  '@tactical-ddd/nx composition-root generator (e2e) (%s)',
  (workspaceType) => {
    const PREFIX = '@e2e-cr';
    const DOMAIN = 'orders';
    const APP_DIR = 'apps/api';
    const ROOT_FILE = 'apps/api/src/composition-root.ts';
    const SPEC_FILE = 'apps/api/src/composition-root.spec.ts';
    const SHARED_CONTRACTS = `${PREFIX}/shared-contracts`;
    const DOMAIN_CONTRACTS = `${PREFIX}/${DOMAIN}-contracts`;

    let projectDirectory: string;
    let ws: WorkspaceReader;
    let app: string;

    // Generators run with plugin isolation off, as every Nx call in this suite.
    const generate = (command: string) =>
      execSync(`npx nx g ${command} --no-interactive`, {
        cwd: projectDirectory,
        stdio: 'inherit',
        env: { ...process.env, NX_ISOLATE_PLUGINS: 'false' },
      });

    const file = (...segments: string[]) => join(projectDirectory, ...segments);
    const readRoot = () => readFileSync(file(ROOT_FILE), 'utf-8');

    /**
     * Runs a command in the test workspace with the daemon and plugin
     * isolation off. Same contract as the reader's runners: '' on exit 0,
     * the combined stdout/stderr otherwise (never thrown).
     */
    const run = (command: string): string => {
      try {
        execSync(command, {
          cwd: projectDirectory,
          stdio: 'pipe',
          env: {
            ...process.env,
            NX_DAEMON: 'false',
            NX_ISOLATE_PLUGINS: 'false',
          },
        });
        return '';
      } catch (error) {
        const e = error as { stdout?: Buffer | null; stderr?: Buffer | null };
        const output = `${e.stdout?.toString() ?? ''}${e.stderr?.toString() ?? ''}`;
        return output || `command exited abnormally: ${String(error)}`;
      }
    };

    /**
     * The Nx project name of the app as written on disk: `project.json` `name`
     * when it exists, else the `package.json` `nx.name ?? name`
     * (`ws.readProjectConfig` ignores `nx.name`).
     */
    const appProjectName = (): string => {
      if (existsSync(file(APP_DIR, 'project.json'))) {
        const { name } = ws.readJson(join(APP_DIR, 'project.json'));
        return name;
      }
      const pkg = ws.readManifest(APP_DIR);
      return pkg.nx?.name ?? pkg.name;
    };

    /** Whether the resolved project graph lists `target` for `project`. */
    const hasTarget = (project: string, target: string): boolean => {
      const json = execSync(`npx nx show project ${project} --json`, {
        cwd: projectDirectory,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          ...process.env,
          NX_DAEMON: 'false',
          NX_ISOLATE_PLUGINS: 'false',
        },
      }).toString();
      const config: { targets?: Record<string, unknown> } = JSON.parse(json);
      return target in (config.targets ?? {});
    };

    /**
     * Type-checks one project: its `typecheck` target when the graph has one
     * (never `run-many` on an absent target — it exits 0 with nothing run),
     * otherwise `tsc --noEmit` on the given tsconfig. A `ts-solution`
     * workspace is synced first, as a user would, so the root's imports have
     * their project references.
     */
    const typecheckOutput = (
      project: string,
      projectRoot: string,
      tsconfig: string,
    ): string => {
      if (workspaceType === 'ts-solution') {
        const synced = run('npx nx sync');
        if (synced !== '') {
          return synced;
        }
      }
      return hasTarget(project, 'typecheck')
        ? ws.runManyOutput(['typecheck'], [project])
        : run(`npx tsc --noEmit -p ${join(projectRoot, tsconfig)}`);
    };

    beforeAll(() => {
      projectDirectory = createTestProject(
        'test-project-composition-root',
        workspaceType,
      );
      ws = createWorkspaceReader(projectDirectory);

      // No other spec creates an application: add `@nx/node`, pinned to the
      // major under test like the other `@nx/*` packages (ADR-0004).
      execSync(
        `npm install -D --save-exact --legacy-peer-deps @nx/node@${E2E_NX_VERSION}`,
        { cwd: projectDirectory, stdio: 'inherit', env: process.env },
      );
      // The app has jest, so the composition root is written with its spec
      // beside it (ADR-0009).
      generate(
        `@nx/node:application --directory=${APP_DIR} --name=api --framework=none --bundler=esbuild --unitTestRunner=jest --e2eTestRunner=none --linter=eslint`,
      );
      app = appProjectName();
      // `@nx/node` (Nx 24) leaves `types` out of the app's `tsconfig.json`,
      // which TypeScript 6 no longer defaults to every `@types` package. Jest
      // reads `jest.config.cts` through ts-node on a Node without native type
      // stripping (below 22.18), and ts-node type-checks it against that file:
      // `module` is unknown (TS2591) and `nx test` fails on the app as
      // generated, before any tactical-ddd generator runs. The user's fix,
      // and the one `@nx/js` writes for a library: name the node types.
      const appTsconfig = join(APP_DIR, 'tsconfig.json');
      const tsconfig = ws.readJson(appTsconfig);
      tsconfig.compilerOptions = {
        ...tsconfig.compilerOptions,
        types: ['node'],
      };
      writeFileSync(
        file(appTsconfig),
        `${JSON.stringify(tsconfig, null, 2)}\n`,
      );

      generate(
        `@tactical-ddd/nx:shared-kernel --directory=libs/shared --prefix=${PREFIX} --linter=eslint --unitTestRunner=jest --bundler=tsc`,
      );
      generate(
        `@tactical-ddd/nx:domain ${DOMAIN} --directory=libs/${DOMAIN} --prefix=${PREFIX} --layers=contracts --layers=core --linter=eslint --unitTestRunner=jest --bundler=tsc --preset=none`,
      );
      generate(`@tactical-ddd/nx:composition-root ${app} --preset=none`);
    });

    afterAll(() => {
      cleanupProject(projectDirectory);
    });

    describe('with AppEvent = never', () => {
      it('writes the composition root into the app sources', () => {
        expect(existsSync(file(ROOT_FILE))).toBe(true);
      });

      it('declares AppEvent as never', () => {
        expect(readRoot()).toContain('export type AppEvent = never');
      });

      it('creates exactly one DomainEventBus<AppEvent>', () => {
        expect(countOf(readRoot(), 'new DomainEventBus<AppEvent>(')).toBe(1);
      });

      it('binds the bus without a cast', () => {
        expect(readRoot()).not.toContain('as EventBus');
      });

      it('binds the bus before the domain modules load', () => {
        const root = readRoot();
        const bind = root.indexOf('container.bind(EventBus.$)');
        const load = root.indexOf('container.load(');

        expect(bind).toBeGreaterThanOrEqual(0);
        expect(load).toBeGreaterThan(bind);
      });

      it('type-checks the shared contracts library', () => {
        expect(
          typecheckOutput(
            SHARED_CONTRACTS,
            'libs/shared/contracts',
            'tsconfig.lib.json',
          ),
        ).toBe('');
      });

      it('type-checks and builds the app', () => {
        expect(typecheckOutput(app, APP_DIR, 'tsconfig.app.json')).toBe('');
        expect(ws.buildOutput(app)).toBe('');
      });

      it('lints the app', () => {
        expect(ws.lintOutputUntil(app, (output) => output === '')).toBe('');
      });

      it('writes the root spec beside the new root', () => {
        expect(existsSync(file(SPEC_FILE))).toBe(true);

        const spec = readFileSync(file(SPEC_FILE), 'utf-8');
        expect(spec).toContain('initAppContainer');
        expect(spec).toContain('OrdersFacade.$');
        expect(spec).toContain('dispose');
      });

      // ADR-0009: the app manifest declares the contracts only when the app
      // has one (an Nx 23 node app in a TS solution has none); without it the
      // import resolves through the npm workspace package of that name (TS
      // solution) or the root paths (tsconfig paths). Every layout asserts
      // how the import resolves.
      it('declares the domain contracts the spec imports', () => {
        const hasManifest = existsSync(file(APP_DIR, 'package.json'));

        if (workspaceType === 'ts-solution') {
          expect(ws.readManifest(`libs/${DOMAIN}/contracts`).name).toBe(
            DOMAIN_CONTRACTS,
          );
        } else {
          const paths: Record<string, string[]> =
            ws.readJson('tsconfig.base.json').compilerOptions?.paths ?? {};
          expect(paths).toHaveProperty([DOMAIN_CONTRACTS]);
        }
        if (hasManifest) {
          const dependencies: Record<string, string> =
            ws.readManifest(APP_DIR).dependencies ?? {};
          expect(dependencies).toHaveProperty([DOMAIN_CONTRACTS]);
        }
      });

      // The kernel transform the generator writes into the app's jest config
      // lets the root's ESM-only imports through (ADR-0008); the e2e does not
      // patch it.
      it('runs the root spec green under nx test', () => {
        if (workspaceType === 'ts-solution') {
          expect(run('npx nx sync')).toBe('');
        }
        expect(ws.testOutput(app)).toBe('');
      });

      it('names HttpTransport.$ and FetchHttpTransport in the commented binding', () => {
        expect(readRoot()).toContain(
          'container.bind(HttpTransport.$).to(FetchHttpTransport)',
        );
      });
    });

    describe('with one fact', () => {
      const CONTRACTS_DIR = `libs/${DOMAIN}/contracts`;

      beforeAll(() => {
        // The fact: `'<context>.<PastTenseFact>'` with a primitive payload, in
        // the publisher's contracts under the `.event.ts` role (TD-0022,
        // TD-0023).
        const factPath = file(
          CONTRACTS_DIR,
          'src',
          'lib',
          'events',
          'order-placed.event.ts',
        );
        mkdirSync(dirname(factPath), { recursive: true });
        writeFileSync(
          factPath,
          `import type { DomainEvent } from '@tactical-ddd/core';\n\nexport type OrderPlaced = DomainEvent<\n  'orders.OrderPlaced',\n  { orderId: string }\n>;\n`,
        );

        const extension = ws.moduleFormat(CONTRACTS_DIR) === 'esm' ? '.js' : '';
        const barrel = file(CONTRACTS_DIR, 'src', 'index.ts');
        writeFileSync(
          barrel,
          `${readFileSync(barrel, 'utf-8')}export * from './lib/events/order-placed.event${extension}';\n`,
        );

        // The root: the publisher's union in `AppEvent`, added with its first
        // `bus.on(`, whose `Unsubscribe` joins the disposers.
        let root = readRoot();
        root = replaceAnchor(
          root,
          'export type AppEvent = never;',
          'export type AppEvent = OrderPlaced;',
        );
        root = replaceAnchor(
          root,
          'let disposed = false;',
          `disposers.push(\n    bus.on('orders.OrderPlaced', (event) => {\n      console.info(event.orderId);\n    }),\n  );\n  let disposed = false;`,
        );
        writeFileSync(
          file(ROOT_FILE),
          `import type { OrderPlaced } from '${DOMAIN_CONTRACTS}';\n${root}`,
        );

        // The app declares what its root imports (TD-0017, TD-0022).
        const manifest = file(APP_DIR, 'package.json');
        if (existsSync(manifest)) {
          const pkg = JSON.parse(readFileSync(manifest, 'utf-8'));
          const range = pkg.dependencies?.[SHARED_CONTRACTS];
          if (typeof range !== 'string') {
            throw new Error(
              `${SHARED_CONTRACTS} is not among the app's dependencies`,
            );
          }
          pkg.dependencies = { ...pkg.dependencies, [DOMAIN_CONTRACTS]: range };
          writeFileSync(manifest, `${JSON.stringify(pkg, null, 2)}\n`);
        }
      });

      it('type-checks the app with the fact subscribed', () => {
        expect(typecheckOutput(app, APP_DIR, 'tsconfig.app.json')).toBe('');
      });

      it('lints the app', () => {
        expect(ws.lintOutputUntil(app, (output) => output === '')).toBe('');
      });

      it('lints the domain contracts', () => {
        expect(
          ws.lintOutputUntil(DOMAIN_CONTRACTS, (output) => output === ''),
        ).toBe('');
      });
    });

    // Runs last: it deletes the root the suites above edited and generates a
    // fresh one, since an existing root is never rewritten.
    describe('with a features library of another platform (TD-0021)', () => {
      const FEATURES_DIR = `libs/${DOMAIN}/features`;
      const DOMAIN_FEATURES = `${PREFIX}/${DOMAIN}-features`;
      const FEATURES_MODULE = `${DOMAIN}FeaturesModule`;

      let generatorOutput: string;
      let specBeforeRerun: string;

      beforeAll(() => {
        // A browser `features` library for the domain the Node app already
        // loads: the `lit` preset generates it with `@nx/js` and tags it
        // `platform:web`. The rerun adds only that library.
        generate(
          `@tactical-ddd/nx:domain ${DOMAIN} --directory=libs/${DOMAIN} --prefix=${PREFIX} --layers=features --linter=eslint --unitTestRunner=none --bundler=tsc --preset=lit`,
        );

        specBeforeRerun = readFileSync(file(SPEC_FILE), 'utf-8');
        rmSync(file(ROOT_FILE));
        generatorOutput = execSync(
          `npx nx g @tactical-ddd/nx:composition-root ${app} --preset=none --no-interactive 2>&1`,
          {
            cwd: projectDirectory,
            stdio: 'pipe',
            env: { ...process.env, NX_ISOLATE_PLUGINS: 'false' },
          },
        ).toString();
      });

      it('has a Node application and a web features library that exports its module', () => {
        expect(ws.readTags(APP_DIR)).toEqual(
          expect.arrayContaining(['type:app', 'platform:node']),
        );
        expect(ws.readTags(FEATURES_DIR)).toEqual(
          expect.arrayContaining([
            'type:features',
            `domain:${DOMAIN}`,
            'platform:web',
          ]),
        );
        expect(
          readFileSync(file(FEATURES_DIR, 'src', 'index.ts'), 'utf-8'),
        ).toContain(`${DOMAIN}-features.module`);
      });

      it('loads the core module and leaves the web features module out', () => {
        const root = readRoot();

        expect(root).toContain(`${DOMAIN}CoreModule`);
        expect(root).not.toContain(FEATURES_MODULE);
        expect(root).not.toContain(DOMAIN_FEATURES);
      });

      it('names the library it left out', () => {
        expect(generatorOutput).toContain(
          `Not loaded into a platform:node application: ${DOMAIN_FEATURES} (platform:web) (TD-0021).`,
        );
      });

      it('does not declare the features library in the app manifest', () => {
        if (!existsSync(file(APP_DIR, 'package.json'))) {
          return;
        }

        expect(ws.readManifest(APP_DIR).dependencies ?? {}).not.toHaveProperty(
          DOMAIN_FEATURES,
        );
      });

      it('type-checks, builds and lints the app next to the web library', () => {
        expect(typecheckOutput(app, APP_DIR, 'tsconfig.app.json')).toBe('');
        expect(ws.buildOutput(app)).toBe('');
        expect(ws.lintOutputUntil(app, (output) => output === '')).toBe('');
      });

      // The root is new, the spec beside it is not: the rerun never writes
      // over an existing spec (ADR-0009).
      it('leaves the existing root spec untouched', () => {
        expect(generatorOutput).toContain(
          `${SPEC_FILE} already exists and was left untouched.`,
        );
        expect(readFileSync(file(SPEC_FILE), 'utf-8')).toBe(specBeforeRerun);
      });

      // The control: the import the generator used to write. It must be the
      // platform constraint that rejects it — `type:app` may depend on
      // `type:features`, and the app carries no scope or domain tag.
      it('is rejected by the platform constraint when the import is written by hand', () => {
        writeFileSync(
          file(ROOT_FILE),
          `import { ${FEATURES_MODULE} } from '${DOMAIN_FEATURES}';\n${readRoot()}\nexport const loadedByHand = ${FEATURES_MODULE};\n`,
        );

        const output = ws.lintOutputUntil(app, (o) =>
          o.includes('can not depend on libs tagged with'),
        );

        expect(output).toContain('@nx/enforce-module-boundaries');
        expect(output).toContain(
          'A project tagged with "platform:node" can not depend on libs tagged with',
        );
        expect(output).toContain('"platform:web"');
      });
    });
  },
);
