/* eslint-disable */
const { readFileSync } = require('fs');

// Reading the SWC compilation config for the spec files
const swcJestConfig = JSON.parse(
  readFileSync(`${__dirname}/.spec.swcrc`, 'utf-8'),
);

// Disable .swcrc look-up by SWC core because we're passing in swcJestConfig ourselves
swcJestConfig.swcrc = false;

module.exports = {
  displayName: '@tactical-ddd/nx-e2e',
  preset: '../../jest.preset.js',
  transform: {
    '^.+\\.[tj]s$': ['@swc/jest', swcJestConfig],
  },
  moduleFileExtensions: ['ts', 'js', 'html'],
  coverageDirectory: 'test-output/jest/coverage',
  // Two spec files run at a time. Each has a workspace directory of its own,
  // copied from a template workspace that the first spec of its type builds
  // under a lock while the other waits (apps/nx-e2e/src/test-utils.ts); the
  // local registry only serves packages once the globalSetup has published.
  // Each worker runs Nx, jest and tsc in its workspace: on a 16 GB machine run
  // the Nx majors one after another with two workers, not three suites in
  // parallel containers as well.
  maxWorkers: 2,
  globalSetup: '../../tools/scripts/start-local-registry.ts',
  globalTeardown: '../../tools/scripts/stop-local-registry.ts',
};
