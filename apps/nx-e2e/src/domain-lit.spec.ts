import { execSync } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

import {
  cleanupProject,
  createTestProject,
  createWorkspaceReader,
  SINGLE_WORKSPACE_TYPE,
  type WorkspaceReader,
} from './test-utils';

// Booting a real Nx workspace, installing the plugin (plus the Lit runtime) and
// running the generators is slow, so give the suite a generous budget.
jest.setTimeout(600_000);

/**
 * End-to-end coverage for the `lit` preset across the `init` and `domain`
 * generators (ADR-0003).
 *
 * Nx ships no Lit plugin, so the preset generates a domain's ui/features
 * layers with `@nx/js` and has to supply itself what a framework generator
 * would: the DOM lib, a jsdom Vitest environment, and the runtime — `lit`,
 * `@lit/context` and the `@tactical-ddd/lit` bindings, and none of the React or
 * Vue ones. A successful lint and build of the generated libraries is what
 * proves the facade controller resolves `@tactical-ddd/lit` and its peers under
 * a real install. The suite runs in a TS solution
 * workspace only (`SINGLE_WORKSPACE_TYPE`).
 */
describe.each(SINGLE_WORKSPACE_TYPE)(
  '@tactical-ddd/nx lit preset (e2e) (%s)',
  (workspaceType) => {
    const PREFIX = '@lit-org';
    const DOMAIN = 'cart';

    let projectDirectory: string;
    let ws: WorkspaceReader;

    const readJson = (path: string) =>
      JSON.parse(readFileSync(join(projectDirectory, path), 'utf-8'));

    // Lit libraries are tested with Vitest — `lit` ships ES modules only, which
    // jest does not load — so the whole workspace is bootstrapped with vitest.
    const runInit = () =>
      execSync(
        `npx nx g @tactical-ddd/nx:init --prefix=${PREFIX} --sharedDirectory=libs/shared --linter=eslint --unitTestRunner=vitest --preset=lit --no-interactive`,
        { cwd: projectDirectory, stdio: 'inherit', env: process.env },
      );

    // A full domain: every layer comes from `@nx/js`; ui/features additionally
    // get the DOM lib, and features the facade controller.
    const runDomain = () =>
      execSync(
        `npx nx g @tactical-ddd/nx:domain ${DOMAIN} --directory=libs/${DOMAIN} --prefix=${PREFIX} --layers=contracts --layers=core --layers=ui --layers=features --linter=eslint --unitTestRunner=vitest --bundler=tsc --preset=lit --no-interactive`,
        { cwd: projectDirectory, stdio: 'inherit', env: process.env },
      );

    const layerFile = (layer: string, ...segments: string[]) =>
      join(projectDirectory, 'libs', DOMAIN, layer, ...segments);

    beforeAll(() => {
      projectDirectory = createTestProject(
        'test-project-domain-lit',
        workspaceType,
      );
      ws = createWorkspaceReader(projectDirectory);

      // Must not throw: init installs the Lit runtime and the bindings, then
      // the domain generator scaffolds ui/features over them.
      runInit();
      runDomain();
    });

    afterAll(() => {
      cleanupProject(projectDirectory);
    });

    describe('dependency wiring', () => {
      it('adds the lit runtime, the context protocol and the @tactical-ddd/lit bindings', () => {
        const dependencies = readJson('package.json').dependencies ?? {};

        expect(dependencies).toHaveProperty('lit');
        expect(dependencies).toHaveProperty('@lit/context');
        expect(dependencies).toHaveProperty('@tactical-ddd/lit');
      });

      it('never adds another framework runtime, its bindings or its generator plugin', () => {
        const packageJson = readJson('package.json');
        const declared = {
          ...packageJson.devDependencies,
          ...packageJson.dependencies,
        };

        expect(declared).not.toHaveProperty('react');
        expect(declared).not.toHaveProperty('vue');
        expect(declared).not.toHaveProperty('@tactical-ddd/react');
        expect(declared).not.toHaveProperty('@tactical-ddd/vue');
        expect(declared).not.toHaveProperty('@nx/react');
        expect(declared).not.toHaveProperty('@nx/vue');
      });

      it('hands the preset on to the domain generator through nx.json', () => {
        const generators = readJson('nx.json').generators ?? {};

        expect(generators['@tactical-ddd/nx']?.domain).toMatchObject({
          preset: 'lit',
        });
      });
    });

    describe('layer scaffolding', () => {
      it('scaffolds every layer of the domain', () => {
        for (const layer of ['contracts', 'core', 'ui', 'features']) {
          expect(existsSync(layerFile(layer, 'src', 'index.ts'))).toBe(true);
        }
      });

      it('tags the ui library with scope:domain, the domain tag and type:ui', () => {
        expect(ws.readTags(`libs/${DOMAIN}/ui`)).toEqual(
          expect.arrayContaining([
            'scope:domain',
            `domain:${DOMAIN}`,
            'type:ui',
          ]),
        );
      });

      it('tags the features library type:features, never type:ui', () => {
        const tags = ws.readTags(`libs/${DOMAIN}/features`);

        expect(tags).toEqual(
          expect.arrayContaining([
            'scope:domain',
            `domain:${DOMAIN}`,
            'type:features',
          ]),
        );
        expect(tags).not.toContain('type:ui');
      });

      it('gives the ui and features libraries the DOM lib, in the spec config too', () => {
        for (const layer of ['ui', 'features']) {
          for (const file of ['tsconfig.lib.json', 'tsconfig.spec.json']) {
            const lib: string[] =
              readJson(join('libs', DOMAIN, layer, file)).compilerOptions
                ?.lib ?? [];

            expect(lib.map((entry) => entry.toLowerCase())).toContain('dom');
          }
        }
      });
    });

    describe('features scaffolding (TD-0017, ADR-0002)', () => {
      it('writes the features module and the facade controller over @tactical-ddd/lit', () => {
        expect(
          existsSync(
            layerFile('features', 'src', 'lib', `${DOMAIN}-features.module.ts`),
          ),
        ).toBe(true);

        const controller = readFileSync(
          layerFile(
            'features',
            'src',
            'lib',
            'controllers',
            `${DOMAIN}-facade.controller.ts`,
          ),
          'utf-8',
        );
        expect(controller).toContain(
          "import { InjectionController, type InjectionHost } from '@tactical-ddd/lit'",
        );
        expect(controller).toContain(
          'export class CartFacadeController extends InjectionController<CartFacade>',
        );
      });

      it('lints the generated core, ui and features libraries with no errors', () => {
        expect(ws.lintOutput(`${PREFIX}/${DOMAIN}-core`)).toBe('');
        expect(ws.lintOutput(`${PREFIX}/${DOMAIN}-ui`)).toBe('');
        expect(ws.lintOutput(`${PREFIX}/${DOMAIN}-features`)).toBe('');
      });

      it('builds the generated core and features libraries', () => {
        expect(ws.buildOutput(`${PREFIX}/${DOMAIN}-core`)).toBe('');
        expect(ws.buildOutput(`${PREFIX}/${DOMAIN}-features`)).toBe('');
      });
    });
  },
);
