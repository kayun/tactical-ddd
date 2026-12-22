import baseConfig from '../../eslint.config.mjs';

export default [
  ...baseConfig,
  {
    files: ['**/*.json'],
    rules: {
      '@nx/dependency-checks': [
        'error',
        {
          // `test/**` is outside the lib build and uses the root devDependencies
          // `@typescript-eslint/parser` and `eslint`'s RuleTester.
          ignoredFiles: [
            '{projectRoot}/eslint.config.{js,cjs,mjs,ts,cts,mts}',
            '{projectRoot}/test/**',
          ],
          // `eslint` is the host the plugin runs in: a peer no source file imports.
          ignoredDependencies: ['eslint'],
        },
      ],
    },
    languageOptions: {
      parser: await import('jsonc-eslint-parser'),
    },
  },
  {
    ignores: ['**/out-tsc'],
  },
];
