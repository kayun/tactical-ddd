import type { TSESLint } from '@typescript-eslint/utils';
import { packageMeta } from './package-meta.js';
import { noDevTimeImport } from './rules/no-dev-time-import.js';

const plugin = {
  meta: packageMeta,
  rules: {
    'no-dev-time-import': noDevTimeImport,
  },
} satisfies TSESLint.FlatConfig.Plugin;

export default plugin;
