import type { TSESLint } from '@typescript-eslint/utils';
import { packageMeta } from './package-meta.js';
import { bindOwnFacadeOnly } from './rules/bind-own-facade-only.js';
import { configPortBoundByRoot } from './rules/config-port-bound-by-root.js';
import { containerInCompositionRootOnly } from './rules/container-in-composition-root-only.js';
import { contractsTypesOnly } from './rules/contracts-types-only.js';
import { coreBarrelExportsTheModule } from './rules/core-barrel-exports-the-module.js';
import { domainImportsKernelOnly } from './rules/domain-imports-kernel-only.js';
import { domainThrowsDomainError } from './rules/domain-throws-domain-error.js';
import { eventBusReportsErrors } from './rules/event-bus-reports-errors.js';
import { eventTypePrefixed } from './rules/event-type-prefixed.js';
import { facadeIsATypeAlias } from './rules/facade-is-a-type-alias.js';
import { facadeRoleWithoutToken } from './rules/facade-role-without-token.js';
import { httpTransportInSharedInfrastructure } from './rules/http-transport-in-shared-infrastructure.js';
import { injectEveryConstructorParameter } from './rules/inject-every-constructor-parameter.js';
import { interceptorsBoundByTheModule } from './rules/interceptors-bound-by-the-module.js';
import { loadableByConstructors } from './rules/loadable-by-constructors.js';
import { moduleSpecLoadsItsSibling } from './rules/module-spec-loads-its-sibling.js';
import { noBoundaryRuleDisable } from './rules/no-boundary-rule-disable.js';
import { noBusInRepository } from './rules/no-bus-in-repository.js';
import { noBusSubclass } from './rules/no-bus-subclass.js';
import { noConfigPortInContracts } from './rules/no-config-port-in-contracts.js';
import { noContainerInFeatures } from './rules/no-container-in-features.js';
import { noDevTimeImport } from './rules/no-dev-time-import.js';
import { noExplicitInjectionType } from './rules/no-explicit-injection-type.js';
import { noFacadeInUseCase } from './rules/no-facade-in-use-case.js';
import { noForeignEventEmitter } from './rules/no-foreign-event-emitter.js';
import { noHttpErrorInApplication } from './rules/no-http-error-in-application.js';
import { noHttpInStartHook } from './rules/no-http-in-start-hook.js';
import { noInlineDisable } from './rules/no-inline-disable.js';
import { noLifecycleOnFacade } from './rules/no-lifecycle-on-facade.js';
import { noPlatformReexport } from './rules/no-platform-reexport.js';
import { noReflectMetadata } from './rules/no-reflect-metadata.js';
import { noResolverPortOutsideCore } from './rules/no-resolver-port-outside-core.js';
import { noRuntimePlatformSwitch } from './rules/no-runtime-platform-switch.js';
import { noTestingImportInSource } from './rules/no-testing-import-in-source.js';
import { noUseCaseInAdapter } from './rules/no-use-case-in-adapter.js';
import { oneEventBus } from './rules/one-event-bus.js';
import { platformFreeLayers } from './rules/platform-free-layers.js';
import { portsTypesOnly } from './rules/ports-types-only.js';
import { tokenKeyNamesItsOwner } from './rules/token-key-names-its-owner.js';
import { tokenTypedAsServiceToken } from './rules/token-typed-as-service-token.js';
import { transportBoundByRoot } from './rules/transport-bound-by-root.js';

const plugin = {
  meta: packageMeta,
  rules: {
    'bind-own-facade-only': bindOwnFacadeOnly,
    'config-port-bound-by-root': configPortBoundByRoot,
    'container-in-composition-root-only': containerInCompositionRootOnly,
    'contracts-types-only': contractsTypesOnly,
    'core-barrel-exports-the-module': coreBarrelExportsTheModule,
    'domain-imports-kernel-only': domainImportsKernelOnly,
    'domain-throws-domain-error': domainThrowsDomainError,
    'event-bus-reports-errors': eventBusReportsErrors,
    'event-type-prefixed': eventTypePrefixed,
    'facade-is-a-type-alias': facadeIsATypeAlias,
    'facade-role-without-token': facadeRoleWithoutToken,
    'http-transport-in-shared-infrastructure':
      httpTransportInSharedInfrastructure,
    'inject-every-constructor-parameter': injectEveryConstructorParameter,
    'interceptors-bound-by-the-module': interceptorsBoundByTheModule,
    'loadable-by-constructors': loadableByConstructors,
    'module-spec-loads-its-sibling': moduleSpecLoadsItsSibling,
    'no-boundary-rule-disable': noBoundaryRuleDisable,
    'no-bus-in-repository': noBusInRepository,
    'no-bus-subclass': noBusSubclass,
    'no-config-port-in-contracts': noConfigPortInContracts,
    'no-container-in-features': noContainerInFeatures,
    'no-dev-time-import': noDevTimeImport,
    'no-explicit-injection-type': noExplicitInjectionType,
    'no-facade-in-use-case': noFacadeInUseCase,
    'no-foreign-event-emitter': noForeignEventEmitter,
    'no-http-error-in-application': noHttpErrorInApplication,
    'no-http-in-start-hook': noHttpInStartHook,
    'no-inline-disable': noInlineDisable,
    'no-lifecycle-on-facade': noLifecycleOnFacade,
    'no-platform-reexport': noPlatformReexport,
    'no-reflect-metadata': noReflectMetadata,
    'no-resolver-port-outside-core': noResolverPortOutsideCore,
    'no-runtime-platform-switch': noRuntimePlatformSwitch,
    'no-testing-import-in-source': noTestingImportInSource,
    'no-use-case-in-adapter': noUseCaseInAdapter,
    'one-event-bus': oneEventBus,
    'platform-free-layers': platformFreeLayers,
    'ports-types-only': portsTypesOnly,
    'token-key-names-its-owner': tokenKeyNamesItsOwner,
    'token-typed-as-service-token': tokenTypedAsServiceToken,
    'transport-bound-by-root': transportBoundByRoot,
  },
} satisfies TSESLint.FlatConfig.Plugin;

export default plugin;
