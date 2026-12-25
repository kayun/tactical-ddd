/* eslint-disable */
const { readFileSync } = require('fs');

// Reading the SWC compilation config for the spec files
const swcJestConfig = JSON.parse(
  readFileSync(`${__dirname}/.spec.swcrc`, 'utf-8'),
);

// Disable .swcrc look-up by SWC core because we're passing in swcJestConfig ourselves
swcJestConfig.swcrc = false;

module.exports = {
  displayName: '@tactical-ddd/nx',
  preset: '../../jest.preset.js',
  testEnvironment: 'node',
  // Resolve `@tactical-ddd/*` packages to their TypeScript sources, so the
  // specs that load `@tactical-ddd/eslint-plugin/rule-table` need no prior
  // build of the plugin; the rest is the preset's list for `node`.
  testEnvironmentOptions: {
    customExportConditions: [
      '@tactical-ddd/source',
      'node',
      'require',
      'default',
    ],
  },
  transform: {
    '^.+\\.[tj]s$': ['@swc/jest', swcJestConfig],
  },
  moduleFileExtensions: ['ts', 'js', 'html'],
  // An empty project graph instead of this repository's own, which Nx rebuilds
  // on every call in CI, where its daemon is off.
  setupFiles: ['<rootDir>/src/utils/project-graph.testing.ts'],
  coverageDirectory: 'test-output/jest/coverage',
  // These specs run the real Nx generators (delegating to `@nx/js:library` etc.),
  // which comfortably exceed Jest's 5s default on a cold CI runner.
  testTimeout: 30_000,
};
