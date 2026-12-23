import { execSync } from 'child_process';
import { appendFileSync, existsSync, readFileSync, rmSync } from 'fs';
import { join } from 'path';

import {
  cleanupProject,
  createTestProject,
  E2E_NX_VERSION,
  SINGLE_WORKSPACE_TYPE,
} from './test-utils';

// Booting a real Nx workspace, installing the plugin and `@nx/node` and running
// four generators is slow, so give the suite a generous budget.
jest.setTimeout(600_000);

/**
 * End-to-end coverage for `nx g @tactical-ddd/nx:check` (TD-0029) in a real
 * workspace.
 *
 * An `@nx/node` application gets `init`, one domain and its composition root;
 * the team adds the context's row to `docs/context-map.md`, which no generator
 * writes (TD-0019). The check must then pass: exit 0, and `--format=json`
 * prints one JSON document with an empty `findings` array. Last, the domain's
 * contracts library is deleted: the check exits non-zero and names the
 * generator command that brings the layer back. The suite runs in a TS solution
 * workspace only (`SINGLE_WORKSPACE_TYPE`).
 */
describe.each(SINGLE_WORKSPACE_TYPE)(
  '@tactical-ddd/nx check generator (e2e) (%s)',
  (workspaceType) => {
    const PREFIX = '@e2e-check';
    const DOMAIN = 'orders';
    const APP_DIR = 'apps/api';
    const CONTEXT_MAP = 'docs/context-map.md';

    let projectDirectory: string;

    const env = {
      ...process.env,
      NX_DAEMON: 'false',
      NX_ISOLATE_PLUGINS: 'false',
    };

    // Generators run with plugin isolation off, as every Nx call in this suite.
    const generate = (command: string) =>
      execSync(`npx nx g ${command} --no-interactive`, {
        cwd: projectDirectory,
        stdio: 'inherit',
        env,
      });

    const file = (...segments: string[]) => join(projectDirectory, ...segments);

    /**
     * Runs a command in the test workspace with the daemon and plugin
     * isolation off: '' on exit 0, the combined stdout/stderr otherwise
     * (never thrown).
     */
    const run = (command: string): string => {
      try {
        execSync(command, { cwd: projectDirectory, stdio: 'pipe', env });
        return '';
      } catch (error) {
        const e = error as { stdout?: Buffer | null; stderr?: Buffer | null };
        const output = `${e.stdout?.toString() ?? ''}${e.stderr?.toString() ?? ''}`;
        return output || `command exited abnormally: ${String(error)}`;
      }
    };

    /** The stdout of a command that must exit 0. */
    const stdoutOf = (command: string): string =>
      execSync(command, {
        cwd: projectDirectory,
        stdio: ['ignore', 'pipe', 'pipe'],
        env,
      }).toString();

    /**
     * The Nx project name of the app as written on disk: `project.json` `name`
     * when it exists, else the `package.json` `nx.name ?? name`.
     */
    const appProjectName = (): string => {
      const projectJson = file(APP_DIR, 'project.json');
      if (existsSync(projectJson)) {
        const { name }: { name: string } = JSON.parse(
          readFileSync(projectJson, 'utf-8'),
        );
        return name;
      }
      const pkg: { name: string; nx?: { name?: string } } = JSON.parse(
        readFileSync(file(APP_DIR, 'package.json'), 'utf-8'),
      );
      return pkg.nx?.name ?? pkg.name;
    };

    beforeAll(() => {
      projectDirectory = createTestProject('test-project-check', workspaceType);

      // The check reads an application's composition root: add `@nx/node`,
      // pinned to the major under test like the other `@nx/*` packages
      // (ADR-0004).
      execSync(
        `npm install -D --save-exact --legacy-peer-deps @nx/node@${E2E_NX_VERSION}`,
        { cwd: projectDirectory, stdio: 'inherit', env: process.env },
      );
      generate(
        `@nx/node:application --directory=${APP_DIR} --name=api --framework=none --bundler=esbuild --unitTestRunner=jest --e2eTestRunner=none --linter=eslint`,
      );
      generate(
        `@tactical-ddd/nx:init --prefix=${PREFIX} --sharedDirectory=libs/shared --linter=eslint --unitTestRunner=jest --preset=none`,
      );
      generate(
        `@tactical-ddd/nx:domain ${DOMAIN} --directory=libs/${DOMAIN} --prefix=${PREFIX} --layers=contracts --layers=core --linter=eslint --unitTestRunner=jest --bundler=tsc --preset=none`,
      );
      const app = appProjectName();
      generate(`@tactical-ddd/nx:composition-root ${app} --preset=none`);

      // The team's row for the one context (TD-0019 #6): no generator writes
      // it, as in the unit fixture scaffoldedTree().
      appendFileSync(
        file(CONTEXT_MAP),
        `| ${DOMAIN} | Taking and tracking orders | ${DOMAIN}-contracts, ${DOMAIN}-core | ${app} |\n`,
      );
    });

    afterAll(() => {
      cleanupProject(projectDirectory);
    });

    it('exits 0 on the scaffolded workspace', () => {
      expect(run('npx nx g @tactical-ddd/nx:check --no-interactive')).toBe('');
    });

    it('prints one JSON document with no findings under --format=json', () => {
      const output = stdoutOf(
        'npx nx g @tactical-ddd/nx:check --format=json --quiet --no-interactive',
      );

      expect(JSON.parse(output)).toEqual({ findings: [] });
    });

    // Runs last: it deletes a library the cases above read.
    it('exits non-zero and names the domain command once the contracts library is gone', () => {
      rmSync(file('libs', DOMAIN, 'contracts'), {
        recursive: true,
        force: true,
      });

      const output = run('npx nx g @tactical-ddd/nx:check --no-interactive');

      expect(output).not.toBe('');
      expect(output).toContain('domain --layers=contracts');
    });
  },
);
