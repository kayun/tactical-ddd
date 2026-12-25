/**
 * Jest setup file (`setupFiles` in `jest.config.js`): every spec sees an empty
 * project graph.
 *
 * The generators of `@nx/js`, `@nx/eslint` and `@nx/jest` call
 * `createProjectGraphAsync()` several times per run. It ignores the virtual
 * tree and reads the workspace the specs run in — this repository. Nx turns its
 * daemon off in CI, so there each call rebuilt that graph from scratch, which
 * took about 8 seconds per generator run.
 *
 * The module that defines the function is mocked, not `@nx/devkit`, because the
 * Nx plugins resolve their own import of it. `project-graph.spec.ts` fails when
 * an Nx release moves the function away from this module.
 */
jest.mock('nx/src/project-graph/project-graph', () => ({
  ...jest.requireActual<typeof import('nx/src/project-graph/project-graph')>(
    'nx/src/project-graph/project-graph',
  ),
  createProjectGraphAsync: async () => ({
    nodes: {},
    externalNodes: {},
    dependencies: {},
  }),
}));
