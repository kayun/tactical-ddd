import type { TSESLint } from '@typescript-eslint/utils';
import { packageMeta } from './package-meta.js';
import { contractsTypesOnly } from './rules/contracts-types-only.js';
import { noConfigPortInContracts } from './rules/no-config-port-in-contracts.js';
import { noDevTimeImport } from './rules/no-dev-time-import.js';
import { noReflectMetadata } from './rules/no-reflect-metadata.js';
import { noResolverPortOutsideCore } from './rules/no-resolver-port-outside-core.js';
import { portsTypesOnly } from './rules/ports-types-only.js';
import { tokenKeyNamesItsOwner } from './rules/token-key-names-its-owner.js';
import { tokenTypedAsServiceToken } from './rules/token-typed-as-service-token.js';

const plugin = {
  meta: packageMeta,
  rules: {
    'contracts-types-only': contractsTypesOnly,
    'no-config-port-in-contracts': noConfigPortInContracts,
    'no-dev-time-import': noDevTimeImport,
    'no-reflect-metadata': noReflectMetadata,
    'no-resolver-port-outside-core': noResolverPortOutsideCore,
    'ports-types-only': portsTypesOnly,
    'token-key-names-its-owner': tokenKeyNamesItsOwner,
    'token-typed-as-service-token': tokenTypedAsServiceToken,
  },
} satisfies TSESLint.FlatConfig.Plugin;

export default plugin;
