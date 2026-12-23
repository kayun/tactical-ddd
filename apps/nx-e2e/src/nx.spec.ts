import { execSync } from 'child_process';

import {
  cleanupProject,
  createTestProject,
  SINGLE_WORKSPACE_TYPE,
} from './test-utils';

// Scaffolding a workspace and installing the plugin is slow.
jest.setTimeout(600_000);

// The plugin install does not depend on how the workspace links projects, so
// one workspace type is enough (`SINGLE_WORKSPACE_TYPE`).
describe.each(SINGLE_WORKSPACE_TYPE)(
  '@tactical-ddd/nx (%s)',
  (workspaceType) => {
    let projectDirectory: string;

    beforeAll(() => {
      // createTestProject copies this run's template workspace, which has
      // @tactical-ddd/nx@e2e installed from the local registry started in the
      // jest globalSetup.
      projectDirectory = createTestProject('test-project', workspaceType);
    });

    afterAll(() => {
      cleanupProject(projectDirectory);
    });

    it('should be installed', () => {
      // npm ls will fail if the package is not installed properly
      execSync('npm ls @tactical-ddd/nx', {
        cwd: projectDirectory,
        stdio: 'inherit',
      });
    });
  },
);
