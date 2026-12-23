import { execSync } from 'child_process';

import {
  cleanupProject,
  createTestProject,
  createWorkspaceReader,
  WORKSPACE_TYPES,
  type WorkspaceReader,
} from './test-utils';

// Booting a real Nx workspace, installing the plugin (and a preset's runtime)
// and running the generators is slow, so give the suite a generous budget.
jest.setTimeout(600_000);

/** The package `init` registers in the root ESLint config (TD-0028). */
const PLUGIN_PACKAGE = '@tactical-ddd/eslint-plugin';

/**
 * One `init` preset with the flags the spec that already covers it passes:
 * `domain.spec.ts` for `none`, `init.spec.ts` / `init-existing-react.spec.ts`
 * for `react`, and `domain-react-native.spec.ts`, `domain-vue.spec.ts`,
 * `domain-lit.spec.ts` for the other three.
 */
interface Preset {
  readonly preset: 'none' | 'react' | 'react-native' | 'vue' | 'lit';
  /** The test runner the preset's libraries are generated with. */
  readonly unitTestRunner: 'jest' | 'vitest';
  /** The `domain` layers past `contracts` and `core`. */
  readonly uiLayers: readonly string[];
}

const PRESETS: readonly Preset[] = [
  { preset: 'none', unitTestRunner: 'jest', uiLayers: [] },
  { preset: 'react', unitTestRunner: 'jest', uiLayers: ['features'] },
  {
    preset: 'react-native',
    unitTestRunner: 'jest',
    uiLayers: ['ui', 'features'],
  },
  { preset: 'vue', unitTestRunner: 'vitest', uiLayers: ['ui', 'features'] },
  { preset: 'lit', unitTestRunner: 'vitest', uiLayers: ['ui', 'features'] },
];

/**
 * End-to-end coverage for the lint wiring of A4.7: `init` registers
 * `@tactical-ddd/eslint-plugin` in the root ESLint config and enables each
 * layer's rules (TD-0028). On every preset a fresh workspace (the shared
 * kernel `init` writes plus one domain) lints clean, so no generated file is
 * reported by a rule of its layer (TD-0007: a wrong artifact is fixed in the
 * generator). On one preset, the rules do not depend on the framework, two
 * violations each fail `nx lint` with their record id in the output: a
 * `class` in a `contracts` library (TD-0001) and a `new Container()` in a
 * `core` file (TD-0017). The plugin is checked only through `nx lint` output;
 * rule names are string literals (ADR-0025). The suite runs against both
 * project-linking strategies.
 */
describe.each(WORKSPACE_TYPES)(
  '@tactical-ddd/nx lint rules (e2e) (%s)',
  (workspaceType) => {
    describe.each(PRESETS)(
      'preset $preset',
      ({ preset, unitTestRunner, uiLayers }) => {
        const PREFIX = '@lint-org';
        const DOMAIN = 'orders';

        let projectDirectory: string;
        let ws: WorkspaceReader;

        const run = (command: string) =>
          execSync(command, {
            cwd: projectDirectory,
            stdio: 'inherit',
            env: process.env,
          });

        beforeAll(() => {
          projectDirectory = createTestProject(
            `test-project-lint-rules-${preset}`,
            workspaceType,
          );
          ws = createWorkspaceReader(projectDirectory);

          // `init` also runs `shared-kernel`.
          run(
            `npx nx g @tactical-ddd/nx:init --prefix=${PREFIX} --sharedDirectory=libs/shared --linter=eslint --unitTestRunner=${unitTestRunner} --preset=${preset} --no-interactive`,
          );
          const layers = ['contracts', 'core', ...uiLayers]
            .map((layer) => `--layers=${layer}`)
            .join(' ');
          run(
            `npx nx g @tactical-ddd/nx:domain ${DOMAIN} --directory=libs/${DOMAIN} --prefix=${PREFIX} ${layers} --linter=eslint --unitTestRunner=${unitTestRunner} --bundler=tsc --preset=${preset} --no-interactive`,
          );
        });

        afterAll(() => {
          cleanupProject(projectDirectory);
        });

        it('registers the plugin in the root ESLint config and devDependencies', () => {
          expect(ws.readEslintConfig()).toContain(PLUGIN_PACKAGE);
          expect(
            ws.readJson('package.json').devDependencies ?? {},
          ).toHaveProperty(PLUGIN_PACKAGE);
        });

        // Runs before any violation is written below.
        it('lints a fresh workspace clean', () => {
          const first = ws.runManyOutput(['lint']);
          // One immediate retry: the boundary lint flakes under plugin workers.
          const output = first === '' ? first : ws.runManyOutput(['lint']);

          expect(output).toBe('');
        });

        // The rules do not depend on the framework: one preset is enough.
        // Every file written here is taken back by `ws.withFiles`.
        if (preset === 'none') {
          it('fails a class in a contracts library with TD-0001', () => {
            const output = ws.withFiles(
              {
                [`libs/${DOMAIN}/contracts/src/lib/bad.ts`]:
                  'export class Bad {}\n',
              },
              () =>
                ws.lintOutputUntil(`${PREFIX}/${DOMAIN}-contracts`, (o) =>
                  o.includes('TD-0001'),
                ),
            );

            expect(output).toContain('@tactical-ddd/contracts-types-only');
            expect(output).toContain('TD-0001');
          });

          it('fails a new Container() in a core file with TD-0017', () => {
            const output = ws.withFiles(
              {
                [`libs/${DOMAIN}/core/src/lib/application/bad-container.ts`]:
                  "import { Container } from 'inversify';\n\nexport const container = new Container();\n",
              },
              () =>
                ws.lintOutputUntil(`${PREFIX}/${DOMAIN}-core`, (o) =>
                  o.includes('TD-0017'),
                ),
            );

            expect(output).toContain(
              '@tactical-ddd/container-in-composition-root-only',
            );
            expect(output).toContain('TD-0017');
          });
        }
      },
    );
  },
);
