import { execSync } from 'child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'fs';
import { dirname, join } from 'path';

import {
  cleanupProject,
  createTestProject,
  createWorkspaceReader,
  WORKSPACE_TYPES,
  type WorkspaceReader,
} from './test-utils';

// Booting a real Nx workspace, installing the plugin (plus the React Native
// runtime), running five generators and linting/building every project is
// slow, so give the suite a generous budget.
jest.setTimeout(600_000);

/**
 * The violation message of the TD-0021 `node:*` block as ESLint prints it:
 * `no-restricted-imports` drops the message's final full stop.
 */
const NODE_BUILTINS_MESSAGE =
  'Node built-in: not available in a browser or React Native bundle (TD-0021)';

/** A source file that imports a Node built-in through the `node:` scheme. */
const READS_FILE_SOURCE = `import { readFileSync } from 'node:fs';\n\nexport const read = readFileSync;\n`;

/**
 * End-to-end coverage for the platform layers (TD-0020), the platform
 * boundaries (TD-0021) and the ports library (TD-0024, ADR-0007) in a real
 * workspace.
 *
 * A domain gets its `features` layer for React Native and its `infrastructure`
 * layer for Node — which brings the context's `ports` library with it — the
 * shared kernel gets Node and web platform libraries, a second context gets
 * only `contracts` and `core`, and the clean workspace lints and builds. The
 * suite then writes the violations the records forbid — another context
 * importing the `ports` package, a `node:*` import in `core`, a web project
 * depending on a `-node` library and a `node:*` import in a web or native
 * project — and asserts that `nx lint` reports each with its own message. The
 * suite runs against both project-linking strategies.
 */
describe.each(WORKSPACE_TYPES)(
  '@tactical-ddd/nx domain platforms (e2e) (%s)',
  (workspaceType) => {
    const PREFIX = '@pf-org';
    const CTX = 'orders';
    // A second context, without infrastructure and so without a ports library.
    const OTHER_CTX = 'billing';
    const PORTS_PACKAGE = `${PREFIX}/${CTX}-ports`;

    let projectDirectory: string;
    let ws: WorkspaceReader;

    // Generators run with plugin isolation off, as every Nx call in this suite.
    const generate = (command: string) =>
      execSync(`npx nx g ${command} --no-interactive`, {
        cwd: projectDirectory,
        stdio: 'inherit',
        env: { ...process.env, NX_ISOLATE_PLUGINS: 'false' },
      });

    const file = (...segments: string[]) => join(projectDirectory, ...segments);

    // Writes a source file into a generated library, creating `src/lib` when
    // the generator left only a barrel.
    const writeSource = (path: string, content: string) => {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, content);
    };

    const sortedTags = (libDir: string) => [...ws.readTags(libDir)].sort();

    // A source file that imports the `orders` context's ports package.
    const USES_PORTS_SOURCE = `import * as ports from '${PORTS_PACKAGE}';\n\nexport const usesPorts = ports;\n`;

    beforeAll(() => {
      projectDirectory = createTestProject(
        'test-project-domain-platforms',
        workspaceType,
      );
      ws = createWorkspaceReader(projectDirectory);

      // init installs @nx/react-native and the RN runtime for the preset.
      generate(
        `@tactical-ddd/nx:init --prefix=${PREFIX} --sharedDirectory=libs/shared --linter=eslint --unitTestRunner=jest --preset=react-native`,
      );
      // A second shared-kernel run adds only the platform libraries.
      generate(
        `@tactical-ddd/nx:shared-kernel --directory=libs/shared --prefix=${PREFIX} --linter=eslint --unitTestRunner=jest --bundler=tsc --platforms=node --platforms=web`,
      );
      // The two commands of TD-0020's own example, verbatim.
      generate(
        `@tactical-ddd/nx:domain ${CTX} --directory=libs/${CTX} --prefix=${PREFIX} --layers=contracts --layers=core --layers=features --linter=eslint --unitTestRunner=jest --bundler=tsc --preset=react-native --platform=native`,
      );
      generate(
        `@tactical-ddd/nx:domain ${CTX} --directory=libs/${CTX} --prefix=${PREFIX} --layers=infrastructure --platform=node --linter=eslint --unitTestRunner=jest --bundler=tsc`,
      );
      // The context whose core tries to reach the ports of `orders` below.
      generate(
        `@tactical-ddd/nx:domain ${OTHER_CTX} --directory=libs/${OTHER_CTX} --prefix=${PREFIX} --layers=contracts --layers=core --linter=eslint --unitTestRunner=jest --bundler=tsc`,
      );
    });

    afterAll(() => {
      cleanupProject(projectDirectory);
    });

    describe('platform libraries (TD-0020)', () => {
      it('suffixes the features and infrastructure layers with their platform', () => {
        expect(
          existsSync(file('libs', CTX, 'features-native', 'src', 'index.ts')),
        ).toBe(true);
        expect(
          existsSync(
            file('libs', CTX, 'infrastructure-node', 'src', 'index.ts'),
          ),
        ).toBe(true);
        expect(existsSync(file('libs', CTX, 'features'))).toBe(false);
        expect(existsSync(file('libs', CTX, 'infrastructure'))).toBe(false);
      });

      it('tags features-native and infrastructure-node with exactly their four tags', () => {
        expect(sortedTags(`libs/${CTX}/features-native`)).toEqual([
          `domain:${CTX}`,
          'platform:native',
          'scope:domain',
          'type:features',
        ]);
        expect(sortedTags(`libs/${CTX}/infrastructure-node`)).toEqual([
          `domain:${CTX}`,
          'platform:node',
          'scope:domain',
          'type:infrastructure',
        ]);
      });

      it('leaves contracts and core without a platform tag', () => {
        for (const layer of ['contracts', 'core']) {
          expect(
            ws
              .readTags(`libs/${CTX}/${layer}`)
              .filter((tag) => tag.startsWith('platform:')),
          ).toEqual([]);
        }
      });

      it('exports the platform ContainerModule from the infrastructure barrel', () => {
        const module = readFileSync(
          file(
            'libs',
            CTX,
            'infrastructure-node',
            'src',
            'lib',
            `${CTX}-infrastructure-node.module.ts`,
          ),
          'utf-8',
        );

        expect(module).toContain(
          `export const ${CTX}NodeInfrastructureModule = new ContainerModule(`,
        );
        expect(
          readFileSync(
            file('libs', CTX, 'infrastructure-node', 'src', 'index.ts'),
            'utf-8',
          ),
        ).toContain(`./lib/${CTX}-infrastructure-node.module`);
      });

      it('adds the shared platform libraries with their scope, type and platform tags', () => {
        expect(sortedTags('libs/shared/infrastructure-node')).toEqual([
          'platform:node',
          'scope:shared',
          'type:infrastructure',
        ]);
        expect(sortedTags('libs/shared/infrastructure-web')).toEqual([
          'platform:web',
          'scope:shared',
          'type:infrastructure',
        ]);
        expect(sortedTags('libs/shared/ui-web')).toEqual(
          expect.arrayContaining(['platform:web', 'scope:shared']),
        );
        expect(
          ws
            .readTags('libs/shared/ui-web')
            .some((tag) => tag.startsWith('type:')),
        ).toBe(true);
      });

      it('constrains the three platforms in the root ESLint config (TD-0021)', () => {
        const config = ws.readEslintConfig();

        for (const platform of ['web', 'native', 'node']) {
          expect(config).toContain(`platform:${platform}`);
        }
      });
    });

    describe('ports library (TD-0024, ADR-0007)', () => {
      it('brings the ports library with the infrastructure run, as an empty barrel', () => {
        expect(
          readFileSync(
            file('libs', CTX, 'ports', 'src', 'index.ts'),
            'utf-8',
          ).trim(),
        ).toBe('');
        expect(
          existsSync(
            file('libs', CTX, 'ports', 'src', 'lib', `${CTX}-ports.ts`),
          ),
        ).toBe(false);
      });

      it('creates no ports library for a context without infrastructure', () => {
        expect(existsSync(file('libs', OTHER_CTX, 'ports'))).toBe(false);
      });

      it('tags ports with exactly its scope, domain and type', () => {
        expect(sortedTags(`libs/${CTX}/ports`)).toEqual([
          `domain:${CTX}`,
          'scope:domain',
          'type:ports',
        ]);
      });

      // A generated library declares only what its generated files import: an
      // empty barrel imports nothing. `@nx/js` may still declare `tslib`, so
      // the list is not asserted empty.
      it('declares neither the container nor a workspace sibling in the ports manifest', () => {
        expect(
          ws
            .declaredPackages(`libs/${CTX}/ports`)
            .filter(
              (name) =>
                name === 'inversify' ||
                name.startsWith('@tactical-ddd/') ||
                name.startsWith(`${PREFIX}/`),
            ),
        ).toEqual([]);
      });

      it('leaves core and infrastructure-node without a declared ports package', () => {
        for (const layer of ['core', 'infrastructure-node']) {
          expect(ws.declaredPackages(`libs/${CTX}/${layer}`)).not.toContain(
            PORTS_PACKAGE,
          );
        }
      });

      it('names type:ports in the root ESLint config', () => {
        expect(ws.readEslintConfig()).toContain('type:ports');
      });
    });

    // Runs before any violation is written below.
    describe('lint and build', () => {
      it('lints and builds every generated project', () => {
        const first = ws.runManyOutput(['lint', 'build']);
        // One immediate retry: the boundary lint flakes under plugin workers.
        const output =
          first === '' ? first : ws.runManyOutput(['lint', 'build']);

        expect(output).toBe('');
      });

      // Naming the projects proves the ports library is in the project graph,
      // and a clean lint that `@nx/dependency-checks` has neither an unused nor
      // a missing declaration to report in the three manifests.
      it('lints the ports, core and infrastructure-node libraries as generated', () => {
        const projects = [
          PORTS_PACKAGE,
          `${PREFIX}/${CTX}-core`,
          `${PREFIX}/${CTX}-infrastructure-node`,
        ];
        const first = ws.runManyOutput(['lint'], projects);
        // One immediate retry: the boundary lint flakes under plugin workers.
        const output =
          first === '' ? first : ws.runManyOutput(['lint'], projects);

        expect(output).toBe('');
      });
    });

    // Every file these tests write is taken back by `ws.withFiles`, so the
    // platform violations below start from the generated workspace.
    describe('ports boundaries (TD-0024, TD-0021)', () => {
      // Core does not declare the ports package until its first use case
      // injects a port (a generated library declares only what its generated
      // files import), so `@nx/dependency-checks` asks for the declaration
      // that `nx lint --fix` adds. That report shows the lint saw the import;
      // the boundary rule has nothing to say about it.
      it('lets the core of the same context import the ports package', () => {
        const source = `libs/${CTX}/core/src/lib/uses-own-ports.ts`;
        const barrel = `libs/${CTX}/core/src/index.ts`;
        const generatedBarrel = readFileSync(file(barrel), 'utf-8');
        const extension =
          ws.moduleFormat(`libs/${CTX}/core`) === 'esm' ? '.js' : '';

        const output = ws.withFiles(
          {
            [source]: USES_PORTS_SOURCE,
            [barrel]: `${generatedBarrel}\nexport * from './lib/uses-own-ports${extension}';\n`,
          },
          () =>
            ws.lintOutputUntil(
              `${PREFIX}/${CTX}-core`,
              (o) =>
                o.includes('@nx/dependency-checks') &&
                !o.includes('@nx/enforce-module-boundaries'),
            ),
        );

        expect(output).not.toContain('@nx/enforce-module-boundaries');
        expect(output).toContain('@nx/dependency-checks');
        expect(output).toContain(PORTS_PACKAGE);
        // The new file is gone and the barrel has its generated content back.
        expect(existsSync(file(source))).toBe(false);
        expect(readFileSync(file(barrel), 'utf-8')).toBe(generatedBarrel);
      });

      // Nx reports only the first constraint a dependency breaks. The edge
      // `billing-core` -> `orders-ports` passes the scope rule (both are
      // `scope:domain`), the `domain:*` baseline and the type rule
      // (`type:core` may import `type:ports`), so the per-domain rule — which
      // lists `domain:billing`, `scope:shared` and `type:contracts`, never
      // `type:ports` — is the one that shows.
      it('rejects another context that imports the ports package', () => {
        const source = `libs/${OTHER_CTX}/core/src/lib/uses-${CTX}-ports.ts`;

        const output = ws.withFiles({ [source]: USES_PORTS_SOURCE }, () =>
          ws.lintOutputUntil(`${PREFIX}/${OTHER_CTX}-core`, (o) =>
            o.includes(`A project tagged with "domain:${OTHER_CTX}"`),
          ),
        );

        expect(output).toContain('@nx/enforce-module-boundaries');
        expect(output).toContain(
          `A project tagged with "domain:${OTHER_CTX}" can only depend on libs tagged with`,
        );
        expect(existsSync(file(source))).toBe(false);
      });

      // `src/lib/domain/` is covered by core's layering block, which carries
      // `node:*` beside its own patterns; the spec sits outside the layer
      // folders, where only the base block applies and specs are excepted.
      it('rejects a node:* import in core, specs excepted', () => {
        const source = `libs/${CTX}/core/src/lib/domain/reads-file.ts`;
        const spec = `libs/${CTX}/core/src/lib/reads-file.spec.ts`;

        const output = ws.withFiles(
          { [source]: READS_FILE_SOURCE, [spec]: READS_FILE_SOURCE },
          () =>
            ws.lintOutputUntil(`${PREFIX}/${CTX}-core`, (o) =>
              o.includes('(TD-0021)'),
            ),
        );

        expect(output).toContain('no-restricted-imports');
        expect(output).toContain(NODE_BUILTINS_MESSAGE);
        expect(output).toContain('reads-file.ts');
        expect(output).not.toContain('reads-file.spec.ts');
        expect(existsSync(file(source))).toBe(false);
        expect(existsSync(file(spec))).toBe(false);
      });
    });

    describe('platform boundaries (TD-0021)', () => {
      // Nx reports only the first constraint a dependency breaks, and checks
      // the scope, domain and type constraints before the platform ones. Only
      // `type:app`/`type:infrastructure` may import `type:infrastructure`, and
      // shared code may not import a domain, so a domain `features-native` or
      // the shared `ui-web` importing `orders-infrastructure-node` would fail
      // the type or scope rule first and the platform rule would never show.
      // The shared `infrastructure-web` -> `infrastructure-node` edge passes
      // every other rule, so it isolates the platform constraint.
      it('rejects a web project that depends on a -node library', () => {
        const libDir = file('libs', 'shared', 'infrastructure-web', 'src');
        writeSource(
          join(libDir, 'lib', 'uses-node.ts'),
          `import { sharedNodeInfrastructureModule } from '${PREFIX}/shared-infrastructure-node';\n\nexport const usesNode = sharedNodeInfrastructureModule;\n`,
        );
        appendFileSync(
          join(libDir, 'index.ts'),
          `export * from './lib/uses-node${
            ws.moduleFormat('libs/shared/infrastructure-web') === 'esm'
              ? '.js'
              : ''
          }';\n`,
        );

        const output = ws.lintOutputUntil(
          `${PREFIX}/shared-infrastructure-web`,
          (o) => o.includes('can not depend on libs tagged with'),
        );

        expect(output).toContain('@nx/enforce-module-boundaries');
        expect(output).toContain(
          'A project tagged with "platform:web" can not depend on libs tagged with',
        );
        expect(output).toContain('"platform:node"');
      });

      it('rejects a node:* import in a native project, specs excepted', () => {
        const libDir = file('libs', CTX, 'features-native', 'src', 'lib');
        writeSource(join(libDir, 'reads-file.ts'), READS_FILE_SOURCE);
        writeSource(join(libDir, 'reads-file.spec.ts'), READS_FILE_SOURCE);

        const output = ws.lintOutputUntil(
          `${PREFIX}/${CTX}-features-native`,
          (o) => o.includes('(TD-0021)'),
        );

        expect(output).toContain('no-restricted-imports');
        expect(output).toContain(NODE_BUILTINS_MESSAGE);
        expect(output).not.toContain('reads-file.spec.ts');
      });

      it('rejects a node:* import in a web project', () => {
        writeSource(
          file('libs', 'shared', 'ui-web', 'src', 'lib', 'reads-file.ts'),
          READS_FILE_SOURCE,
        );

        const output = ws.lintOutputUntil(`${PREFIX}/shared-ui-web`, (o) =>
          o.includes('(TD-0021)'),
        );

        expect(output).toContain('no-restricted-imports');
        expect(output).toContain(NODE_BUILTINS_MESSAGE);
      });

      it('allows a node:* import in a node project', () => {
        writeSource(
          file(
            'libs',
            CTX,
            'infrastructure-node',
            'src',
            'lib',
            'reads-file.ts',
          ),
          READS_FILE_SOURCE,
        );

        const output = ws.lintOutputUntil(
          `${PREFIX}/${CTX}-infrastructure-node`,
          (o) => o === '',
        );

        expect(output).toBe('');
      });
    });
  },
);
