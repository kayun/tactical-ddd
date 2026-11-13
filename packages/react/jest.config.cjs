module.exports = {
  displayName: '@tactical-ddd/react',
  preset: '../../jest.preset.js',
  testEnvironment: 'jsdom',
  transform: {
    // inversify 8 ships ESM only (with private class members the React babel
    // preset does not handle); jest runs CommonJS, so the package and the
    // @inversifyjs/* it is built from are compiled by swc. First entry wins.
    '[\\/]node_modules[\\/](inversify|@inversifyjs)[\\/].+\\.js$': [
      '@swc/jest',
      { module: { type: 'commonjs' }, jsc: { target: 'es2022' } },
    ],
    '^(?!.*\\.(js|jsx|ts|tsx|css|json)$)': '@nx/react/plugins/jest',
    '^.+\\.[tj]sx?$': ['babel-jest', { presets: ['@nx/react/babel'] }],
  },
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx'],
  transformIgnorePatterns: ['node_modules/(?!(inversify|@inversifyjs)/)'],
  coverageDirectory: 'test-output/jest/coverage',
};
