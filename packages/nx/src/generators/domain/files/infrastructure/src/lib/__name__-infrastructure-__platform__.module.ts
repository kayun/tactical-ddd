import { ContainerModule } from 'inversify';

/**
 * Platform adapters of the <%= name %> context for <%= platform %> (TD-0020).
 *
 * Each adapter implements a port that `<%= contractsPackage %>` declares as
 * `contracts/src/lib/interfaces/<x>.interface.ts`, together with its `$` token.
 * Adapter files sit in `src/lib/` and end in `.adapter.ts` (`.resolver.ts` only
 * when a platform SDK needs one) (TD-0023). A port's signatures carry plain
 * values: a repository stays in `core` and reaches this library only through
 * a `contracts` interface. Adapters are bound here:
 *
 *   new ContainerModule((options: ContainerModuleLoadOptions) => {
 *     options.bind(SomePort.$).to(SomeAdapter).inSingletonScope();
 *   });
 *
 * This library never imports `<%= corePackage %>` (TD-0018). Only the composition
 * root of a <%= platform %> application loads this module into its one container
 * (TD-0017).
 */
export const <%= propertyName %><%= platformClassName %>InfrastructureModule = new ContainerModule(() => {
  // Adapters go here, bound to the ports their contracts declare.
});
