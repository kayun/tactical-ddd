import type { TSESLint } from '@typescript-eslint/utils';
import { packageMeta } from './package-meta.js';
import { noDevTimeImport } from './rules/no-dev-time-import.js';
import { noReflectMetadata } from './rules/no-reflect-metadata.js';

const plugin = {
  meta: packageMeta,
  rules: {
    'no-dev-time-import': noDevTimeImport,
    'no-reflect-metadata': noReflectMetadata,
  },
} satisfies TSESLint.FlatConfig.Plugin;

export default plugin;
