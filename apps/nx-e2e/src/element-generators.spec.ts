import { execSync } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

import {
  cleanupProject,
  createTestProject,
  createWorkspaceReader,
  ESLINT_CONFIG_FILES,
  WORKSPACE_TYPES,
  type WorkspaceReader,
} from './test-utils';

// Booting a real Nx workspace, running eight generators (five of them twice)
// and linting, testing and building the context is slow, so give the suite a
// generous budget.
jest.setTimeout(600_000);

/** How many times `needle` occurs in `text`. */
const occurrences = (text: string, needle: string): number =>
  text.split(needle).length - 1;

/** The content of every workspace file before and after a second run. */
interface SecondRun {
  before: Record<string, string>;
  after: Record<string, string>;
}

/**
 * End-to-end coverage for the element generators `port`, `adapter` and
 * `use-case` (ADR-0014 to ADR-0017, TD-0025 rows 1 and 2) in a real workspace.
 *
 * A context gets `contracts` and `core`, then a Node `infrastructure` layer,
 * which brings its `ports` library. A port is placed in `ports` and its adapter
 * in `infrastructure-node`; a second port stays in `core` with its adapter
 * beside it; a use case goes into `core`. Every element generator runs twice,
 * and the second run must leave every file as it was. The suite asserts the
 * files and the `bind` lines in both modules, then lints, tests and builds the
 * context's projects exactly as the generators left them. It runs against both
 * project-linking strategies.
 *
 * A failing assertion belongs to the task that delivered the generator:
 * `use-case` to A2/t3, `port` to A2/t4, `adapter` to A2/t5.
 */
describe.each(WORKSPACE_TYPES)(
  '@tactical-ddd/nx element generators (e2e) (%s)',
  (workspaceType) => {
    const PREFIX = '@eg-org';
    const CTX = 'orders';
    const PORTS_PACKAGE = `${PREFIX}/${CTX}-ports`;
    const PROJECTS = ['contracts', 'core', 'ports', 'infrastructure-node'].map(
      (layer) => `${PREFIX}/${CTX}-${layer}`,
    );

    // The element generator runs, labelled by generator and the task that
    // delivered it, in the order they run.
    const ELEMENT_RUNS: ReadonlyArray<
      readonly [label: string, command: string]
    > = [
      [
        'port --placement=ports (t4)',
        `@tactical-ddd/nx:port payment-gateway --domain=${CTX} --placement=ports`,
      ],
      [
        'adapter --platform=node (t5)',
        `@tactical-ddd/nx:adapter payment-gateway --domain=${CTX} --port=payment-gateway --platform=node`,
      ],
      ['port, core (t4)', `@tactical-ddd/nx:port clock --domain=${CTX}`],
      [
        'adapter, core (t5)',
        `@tactical-ddd/nx:adapter system-clock --domain=${CTX} --port=clock`,
      ],
      [
        'use-case (t3)',
        `@tactical-ddd/nx:use-case place-order --domain=${CTX}`,
      ],
    ];

    let projectDirectory: string;
    let ws: WorkspaceReader;
    const secondRuns = new Map<string, SecondRun>();
    // The core barrel as the `domain` runs left it.
    let coreBarrelAfterDomain: string;

    // Generators run with plugin isolation off, as every Nx call in this suite.
    const generate = (command: string) =>
      execSync(`npx nx g ${command} --no-interactive`, {
        cwd: projectDirectory,
        stdio: 'inherit',
        env: { ...process.env, NX_ISOLATE_PLUGINS: 'false' },
      });

    // Runs a generator twice and snapshots every file the generators may touch
    // between the runs and after the second one.
    const generateTwice = (command: string): SecondRun => {
      const roots = [
        'libs',
        'package.json',
        'nx.json',
        'tsconfig.base.json',
        'tsconfig.json',
        ...ESLINT_CONFIG_FILES,
      ].filter((root) => existsSync(ws.resolve(root)));

      generate(command);
      const before = ws.snapshotFiles(roots);
      generate(command);
      return { before, after: ws.snapshotFiles(roots) };
    };

    const lib = (...segments: string[]) => join('libs', CTX, ...segments);
    const read = (...segments: string[]) =>
      readFileSync(ws.resolve(lib(...segments)), 'utf-8');
    const exists = (...segments: string[]) =>
      existsSync(ws.resolve(lib(...segments)));

    const coreModule = () =>
      read('core', 'src', 'lib', `${CTX}-core.module.ts`);
    const nodeModule = () =>
      read(
        'infrastructure-node',
        'src',
        'lib',
        `${CTX}-infrastructure-node.module.ts`,
      );

    beforeAll(() => {
      projectDirectory = createTestProject(
        'test-project-element-generators',
        workspaceType,
      );
      ws = createWorkspaceReader(projectDirectory);

      generate(
        `@tactical-ddd/nx:init --prefix=${PREFIX} --sharedDirectory=libs/shared --linter=eslint --unitTestRunner=jest --preset=none`,
      );
      generate(
        `@tactical-ddd/nx:domain ${CTX} --directory=libs/${CTX} --prefix=${PREFIX} --layers=contracts --layers=core --linter=eslint --unitTestRunner=jest --bundler=tsc --preset=none`,
      );
      // Brings the context's ports library with it (TD-0024).
      generate(
        `@tactical-ddd/nx:domain ${CTX} --directory=libs/${CTX} --prefix=${PREFIX} --layers=infrastructure --platform=node --linter=eslint --unitTestRunner=jest --bundler=tsc`,
      );
      coreBarrelAfterDomain = read('core', 'src', 'index.ts');

      for (const [label, command] of ELEMENT_RUNS) {
        secondRuns.set(label, generateTwice(command));
      }
    });

    afterAll(() => {
      cleanupProject(projectDirectory);
    });

    describe('second run', () => {
      it.each(ELEMENT_RUNS.map(([label]) => label))(
        '%s changes no file',
        (label) => {
          const run = secondRuns.get(label);

          expect(run).toBeDefined();
          expect(run?.after).toEqual(run?.before);
        },
      );
    });

    describe('files and bindings', () => {
      describe('a port in the ports library (ADR-0016)', () => {
        it('writes the port with its token and no class', () => {
          const port = read('ports', 'src', 'lib', 'payment-gateway.port.ts');

          expect(port).toContain('PaymentGatewayPort');
          expect(port).not.toMatch(/\bclass\b/);
          expect(port).not.toContain('@injectable');
        });

        it('exports it once from the ports barrel', () => {
          expect(
            occurrences(
              read('ports', 'src', 'index.ts'),
              './lib/payment-gateway.port',
            ),
          ).toBe(1);
        });

        it('declares inversify in the ports manifest', () => {
          expect(ws.declaredPackages(lib('ports'))).toContain('inversify');
        });
      });

      describe('its adapter in infrastructure-node (ADR-0017, TD-0025 row 2)', () => {
        it('writes the adapter, importing the port from the ports package', () => {
          const adapter = read(
            'infrastructure-node',
            'src',
            'lib',
            'payment-gateway.adapter.ts',
          );

          expect(adapter).toContain(`'${PORTS_PACKAGE}'`);
          expect(adapter).not.toContain(`${CTX}-core`);
        });

        it('binds it once in the Node infrastructure module', () => {
          const module = nodeModule();

          expect(module).toContain(
            `export const ${CTX}NodeInfrastructureModule`,
          );
          expect(module).toMatch(
            new RegExp(
              `import \\{[^}]*\\bPaymentGatewayPort\\b[^}]*\\} from '${PORTS_PACKAGE}'`,
            ),
          );
          expect(
            occurrences(
              module,
              'bind(PaymentGatewayPort.$).to(PaymentGatewayAdapter).inSingletonScope();',
            ),
          ).toBe(1);
        });

        it('declares the ports package once in the infrastructure-node manifest', () => {
          expect(
            ws
              .declaredPackages(lib('infrastructure-node'))
              .filter((name) => name === PORTS_PACKAGE),
          ).toEqual([PORTS_PACKAGE]);
        });

        it('adds no adapter line to the infrastructure-node barrel', () => {
          expect(read('infrastructure-node', 'src', 'index.ts')).not.toContain(
            'adapter',
          );
        });
      });

      describe('a core port and its core adapter (TD-0025 row 1)', () => {
        it('writes the port under application/ports and the adapter under infrastructure/adapters', () => {
          expect(
            exists(
              'core',
              'src',
              'lib',
              'application',
              'ports',
              'clock.port.ts',
            ),
          ).toBe(true);
          expect(
            exists(
              'core',
              'src',
              'lib',
              'infrastructure',
              'adapters',
              'system-clock.adapter.ts',
            ),
          ).toBe(true);
        });

        it('binds the adapter once in the core module', () => {
          expect(
            occurrences(
              coreModule(),
              'bind(ClockPort.$).to(SystemClockAdapter).inSingletonScope();',
            ),
          ).toBe(1);
        });
      });

      describe('a use case (ADR-0014)', () => {
        it('writes the use case and its spec under application/use-cases', () => {
          for (const file of [
            'place-order.use-case.ts',
            'place-order.use-case.spec.ts',
          ]) {
            expect(
              exists('core', 'src', 'lib', 'application', 'use-cases', file),
            ).toBe(true);
          }
        });

        it('binds it once to itself in the core module', () => {
          expect(
            occurrences(
              coreModule(),
              'bind(PlaceOrderUseCase).toSelf().inSingletonScope();',
            ),
          ).toBe(1);
        });
      });

      describe('core barrel and manifest', () => {
        it('leaves the core barrel as the domain runs wrote it', () => {
          expect(read('core', 'src', 'index.ts')).toBe(coreBarrelAfterDomain);
        });

        it('does not declare the ports package in core', () => {
          expect(ws.declaredPackages(lib('core'))).not.toContain(PORTS_PACKAGE);
        });
      });
    });

    // Runs after the file assertions and before anything else touches the
    // workspace, so it checks exactly what the generators wrote.
    describe('lint, test and build', () => {
      // A clean lint also shows that `@nx/dependency-checks` finds neither a
      // missing nor an unused declaration in the four manifests (TD-0024).
      it('lints the context projects', () => {
        const first = ws.runManyOutput(['lint'], PROJECTS);
        // One immediate retry: the boundary lint flakes under plugin workers.
        const output =
          first === '' ? first : ws.runManyOutput(['lint'], PROJECTS);

        expect(output).toBe('');
      });

      it('tests and builds the context projects', () => {
        expect(
          ws.runManyOutput(['test', 'build'], PROJECTS, { CI: 'true' }),
        ).toBe('');
      });
    });
  },
);
