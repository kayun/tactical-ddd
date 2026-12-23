import { execSync } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

import {
  cleanupProject,
  createTestProject,
  createWorkspaceReader,
  expectDeclarations,
  ESLINT_CONFIG_FILES,
  WORKSPACE_TYPES,
  type WorkspaceReader,
} from './test-utils';

// Booting a real Nx workspace, running about twenty-two generators (nine of
// them twice) and linting, testing and building two contexts is slow, so give
// the suite a generous budget.
jest.setTimeout(1_200_000);

/**
 * How many times `needle` occurs in `text`, whitespace ignored: the workspace's
 * Prettier wraps a long `bind(…).to(…).inSingletonScope()` chain over lines.
 */
const occurrences = (text: string, needle: string): number => {
  const squash = (value: string): string => value.replace(/\s+/g, '');
  return squash(text).split(squash(needle)).length - 1;
};

/** The content of every workspace file before and after a second run. */
interface SecondRun {
  before: Record<string, string>;
  after: Record<string, string>;
}

/**
 * End-to-end coverage for the element generators `port`, `adapter` and
 * `use-case` (ADR-0014 to ADR-0017, TD-0025 rows 1 and 2), `resolver`,
 * `interceptor` and `event` (ADR-0020, ADR-0021, ADR-0023) in a real workspace.
 *
 * A context gets `contracts` and `core`, then a Node `infrastructure` layer,
 * which brings its `ports` library. A port is placed in `ports` and its adapter
 * in `infrastructure-node`; a second port stays in `core` with its adapter
 * beside it; a use case goes into `core`. The same context then gets a
 * resolver and a domain interceptor in `core`; a second context, `billing`,
 * subscribes to two facts of `orders`, the second of which extends the
 * `OrdersEvent` union. Every element generator runs twice, and the second run
 * must leave every file as it was. The suite asserts the files, the `bind`
 * lines and the module specs, then lints, tests and builds both contexts'
 * projects exactly as the generators left them (`test` relies on the module
 * specs and on spec-less libraries passing with no tests, ADR-0018). It runs
 * against both project-linking strategies.
 *
 * A failing assertion belongs to the task that delivered the generator:
 * `use-case` to A2/t3, `port` to A2/t4, `adapter` to A2/t5, `resolver` to
 * A3/t3, `interceptor` to A3/t4, `event` to A3/t5, the module-spec lines to
 * A3/t10 and the spec-less libraries to A3/t8.
 */
describe.each(WORKSPACE_TYPES)(
  '@tactical-ddd/nx element generators (e2e) (%s)',
  (workspaceType) => {
    const PREFIX = '@eg-org';
    const CTX = 'orders';
    const SUBSCRIBER = 'billing';
    const PORTS_PACKAGE = `${PREFIX}/${CTX}-ports`;
    const PROJECTS = [
      ...['contracts', 'core', 'ports', 'infrastructure-node'].map(
        (layer) => `${PREFIX}/${CTX}-${layer}`,
      ),
      ...['contracts', 'core'].map(
        (layer) => `${PREFIX}/${SUBSCRIBER}-${layer}`,
      ),
    ];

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

    // The A3 element generator runs in `orders`, run before the subscriber
    // context exists.
    const A3_CONTEXT_RUNS: ReadonlyArray<
      readonly [label: string, command: string]
    > = [
      [
        'resolver (A3/t3)',
        `@tactical-ddd/nx:resolver order-pricing --domain=${CTX}`,
      ],
      [
        'interceptor --domain (A3/t4)',
        `@tactical-ddd/nx:interceptor auth-header --domain=${CTX}`,
      ],
    ];

    // The facts of `orders` that `billing` subscribes to; the second extends
    // the union the first one created.
    const A3_EVENT_RUNS: ReadonlyArray<
      readonly [label: string, command: string]
    > = [
      [
        'event, first fact (A3/t5)',
        `@tactical-ddd/nx:event order-placed --domain=${CTX} --subscriber=${SUBSCRIBER}`,
      ],
      [
        'event, second fact (A3/t5)',
        `@tactical-ddd/nx:event order-cancelled --domain=${CTX} --subscriber=${SUBSCRIBER}`,
      ],
    ];

    const ALL_RUNS = [...ELEMENT_RUNS, ...A3_CONTEXT_RUNS, ...A3_EVENT_RUNS];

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

    const libIn = (ctx: string, ...segments: string[]) =>
      join('libs', ctx, ...segments);
    const readIn = (ctx: string, ...segments: string[]) =>
      readFileSync(ws.resolve(libIn(ctx, ...segments)), 'utf-8');
    const existsIn = (ctx: string, ...segments: string[]) =>
      existsSync(ws.resolve(libIn(ctx, ...segments)));
    const lib = (...segments: string[]) => libIn(CTX, ...segments);
    const read = (...segments: string[]) => readIn(CTX, ...segments);
    const exists = (...segments: string[]) => existsIn(CTX, ...segments);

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
        `@tactical-ddd/nx:domain ${CTX} --directory=libs/${CTX} --prefix=${PREFIX} --layers=contracts --layers=core --linter=eslint --unitTestRunner=jest --preset=none`,
      );
      // Brings the context's ports library with it (TD-0024).
      generate(
        `@tactical-ddd/nx:domain ${CTX} --directory=libs/${CTX} --prefix=${PREFIX} --layers=infrastructure --platform=node --linter=eslint --unitTestRunner=jest`,
      );
      coreBarrelAfterDomain = read('core', 'src', 'index.ts');

      for (const [label, command] of ELEMENT_RUNS) {
        secondRuns.set(label, generateTwice(command));
      }

      // `init` creates the shared kernel (ADR-0019); run it only when the
      // workspace lacks it, under either linking strategy.
      const sharedContracts = ['package.json', 'project.json'].map((file) =>
        ws.resolve(join('libs', 'shared', 'contracts', file)),
      );
      if (!sharedContracts.some((file) => existsSync(file))) {
        generate(
          `@tactical-ddd/nx:shared-kernel --directory=libs/shared --prefix=${PREFIX} --linter=eslint --unitTestRunner=jest`,
        );
      }
      for (const [label, command] of A3_CONTEXT_RUNS) {
        secondRuns.set(label, generateTwice(command));
      }
      generate(
        `@tactical-ddd/nx:domain ${SUBSCRIBER} --directory=libs/${SUBSCRIBER} --prefix=${PREFIX} --layers=contracts --layers=core --linter=eslint --unitTestRunner=jest --preset=none`,
      );
      for (const [label, command] of A3_EVENT_RUNS) {
        secondRuns.set(label, generateTwice(command));
      }
    });

    afterAll(() => {
      cleanupProject(projectDirectory);
    });

    describe('second run', () => {
      it.each(ALL_RUNS.map(([label]) => label))(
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

        it('declares the kernel, which the token imports, in the ports manifest (ADR-0016)', () => {
          expectDeclarations(ws, workspaceType, lib('ports'), (declared) =>
            expect(declared).toContain('@tactical-ddd/core'),
          );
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
          expectDeclarations(
            ws,
            workspaceType,
            lib('infrastructure-node'),
            (declared) =>
              expect(declared.filter((name) => name === PORTS_PACKAGE)).toEqual(
                [PORTS_PACKAGE],
              ),
          );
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

    describe('A3 element generators', () => {
      const CORE_LIB = ['core', 'src', 'lib'] as const;
      const billingCoreModule = () =>
        readIn(SUBSCRIBER, ...CORE_LIB, `${SUBSCRIBER}-core.module.ts`);
      const EVENTS = ['contracts', 'src', 'lib', 'events'] as const;

      describe('a resolver (ADR-0020)', () => {
        it('writes the port, the resolver and its spec in core', () => {
          expect(
            exists(
              ...CORE_LIB,
              'application',
              'ports',
              'order-pricing.port.ts',
            ),
          ).toBe(true);
          for (const file of [
            'order-pricing.resolver.ts',
            'order-pricing.resolver.spec.ts',
          ]) {
            expect(
              exists(...CORE_LIB, 'infrastructure', 'resolvers', file),
            ).toBe(true);
          }
        });

        it('binds it once in the core module', () => {
          expect(
            occurrences(
              coreModule(),
              'bind(OrderPricingPort.$).to(OrderPricingResolver).inSingletonScope();',
            ),
          ).toBe(1);
        });

        it('declares the shared contracts in the core manifest', () => {
          expectDeclarations(ws, workspaceType, lib('core'), (declared) =>
            expect(declared).toContain(`${PREFIX}/shared-contracts`),
          );
        });
      });

      describe('a domain interceptor (ADR-0021)', () => {
        it('writes the interceptor and its spec in core', () => {
          for (const file of [
            'auth-header.interceptor.ts',
            'auth-header.interceptor.spec.ts',
          ]) {
            expect(
              exists(...CORE_LIB, 'infrastructure', 'interceptors', file),
            ).toBe(true);
          }
        });

        it('multi-binds it once in the core module', () => {
          expect(
            occurrences(
              coreModule(),
              'bind(HttpInterceptor.$).to(AuthHeaderInterceptor).inSingletonScope();',
            ),
          ).toBe(1);
        });

        it('writes nothing into the shared infrastructure', () => {
          expect(
            existsSync(
              ws.resolve(
                join(
                  'libs',
                  'shared',
                  'infrastructure',
                  'src',
                  'lib',
                  'auth-header.interceptor.ts',
                ),
              ),
            ),
          ).toBe(false);
        });
      });

      describe('module specs (TD-0017)', () => {
        it('resolves the resolver and the interceptor in the orders module spec', () => {
          const spec = read(...CORE_LIB, `${CTX}-core.module.spec.ts`);

          expect(spec).toContain('OrderPricingPort.$');
          expect(spec).toContain('AuthHeaderInterceptor');
        });

        it('resolves both handlers in the billing module spec', () => {
          const spec = readIn(
            SUBSCRIBER,
            ...CORE_LIB,
            `${SUBSCRIBER}-core.module.spec.ts`,
          );

          expect(spec).toContain('OrderPlacedEventHandler');
          expect(spec).toContain('OrderCancelledEventHandler');
        });
      });

      describe('two facts of orders (ADR-0023, TD-0022)', () => {
        const FACTS = [
          ['order-placed', 'OrderPlaced'],
          ['order-cancelled', 'OrderCancelled'],
        ] as const;

        it.each(FACTS)(
          'declares %s in the publisher contracts as a type',
          (file, fact) => {
            const text = read(...EVENTS, `${file}.event.ts`);

            expect(text).toContain(`'${CTX}.${fact}'`);
            expect(text).not.toMatch(/\bclass\b/);
            expect(
              occurrences(
                read('contracts', 'src', 'index.ts'),
                `./lib/events/${file}.event`,
              ),
            ).toBe(1);
          },
        );

        it('declares the OrdersEvent union once, naming both facts', () => {
          const declarations = FACTS.map(([file]) =>
            read(...EVENTS, `${file}.event.ts`),
          ).filter((text) => text.includes('export type OrdersEvent'));

          expect(declarations).toHaveLength(1);
          expect(declarations[0]).toMatch(
            /export type OrdersEvent =[\s\S]*\bOrderPlaced\b[\s\S]*;/,
          );
          expect(declarations[0]).toMatch(
            /export type OrdersEvent =[\s\S]*\bOrderCancelled\b[\s\S]*;/,
          );
        });

        it.each(FACTS)(
          'writes the %s handler and its spec in the subscriber core',
          (file) => {
            for (const name of [
              `${file}.event-handler.ts`,
              `${file}.event-handler.spec.ts`,
            ]) {
              expect(
                existsIn(
                  SUBSCRIBER,
                  ...CORE_LIB,
                  'application',
                  'event-handlers',
                  name,
                ),
              ).toBe(true);
            }
          },
        );

        it.each(FACTS)(
          'binds and starts the %s handler once in the subscriber module',
          (_file, fact) => {
            const module = billingCoreModule();

            expect(
              occurrences(
                module,
                `bind(${fact}EventHandler).toSelf().inSingletonScope();`,
              ),
            ).toBe(1);
            expect(
              occurrences(
                module,
                `stops.push(container.get(${fact}EventHandler).start());`,
              ),
            ).toBe(1);
          },
        );

        it('declares the publisher contracts, and not its core, in the subscriber manifest', () => {
          expectDeclarations(
            ws,
            workspaceType,
            libIn(SUBSCRIBER, 'core'),
            (declared) => {
              expect(
                declared.filter(
                  (name) => name === `${PREFIX}/${CTX}-contracts`,
                ),
              ).toEqual([`${PREFIX}/${CTX}-contracts`]);
              expect(declared).not.toContain(`${PREFIX}/${CTX}-core`);
            },
          );
        });

        it('imports nothing of the publisher core in the subscriber', () => {
          const files = ws.snapshotFiles([libIn(SUBSCRIBER)]);

          expect(
            Object.entries(files)
              .filter(([, text]) => text.includes(`${PREFIX}/${CTX}-core`))
              .map(([path]) => path),
          ).toEqual([]);
        });
      });
    });

    // Runs after the file assertions and before anything else touches the
    // workspace, so it checks exactly what the generators wrote.
    describe('lint, test and build', () => {
      // A clean lint also shows that `@nx/dependency-checks` finds neither a
      // missing nor an unused declaration in the six manifests (TD-0024), and
      // that `billing-core` reaches `orders` only through its contracts
      // (TD-0003).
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
