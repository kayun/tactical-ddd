import type { TSESLint } from '@typescript-eslint/utils';
import { packageMeta } from './package-meta.js';

const plugin = {
  meta: packageMeta,
  rules: {},
} satisfies TSESLint.FlatConfig.Plugin;

export default plugin;
