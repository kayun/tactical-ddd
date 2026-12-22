import type { TSESLint } from '@typescript-eslint/utils';
import { packageMeta } from './package-meta.js';
import { contractsTypesOnly } from './rules/contracts-types-only.js';
import { noDevTimeImport } from './rules/no-dev-time-import.js';
import { noReflectMetadata } from './rules/no-reflect-metadata.js';
import { portsTypesOnly } from './rules/ports-types-only.js';

const plugin = {
  meta: packageMeta,
  rules: {
    'contracts-types-only': contractsTypesOnly,
    'no-dev-time-import': noDevTimeImport,
    'no-reflect-metadata': noReflectMetadata,
    'ports-types-only': portsTypesOnly,
  },
} satisfies TSESLint.FlatConfig.Plugin;

export default plugin;
