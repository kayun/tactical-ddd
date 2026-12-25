import { createProjectGraphAsync } from '@nx/devkit';

describe('project graph in unit tests', () => {
  it('is empty, never the graph of this repository', async () => {
    // Fails when `project-graph.testing.ts` no longer intercepts the function
    // `@nx/devkit` exports: the specs would silently become slow in CI again.
    await expect(createProjectGraphAsync()).resolves.toEqual({
      nodes: {},
      externalNodes: {},
      dependencies: {},
    });
  });
});
