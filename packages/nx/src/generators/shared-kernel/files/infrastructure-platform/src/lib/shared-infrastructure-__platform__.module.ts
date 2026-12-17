import { ContainerModule } from 'inversify';

/**
 * Workspace-wide technical adapters for <%= platform %> (TD-0020).
 *
 * Each adapter implements a port that `<%= contractsPackage %>` declares as
 * `src/lib/interfaces/<x>.interface.ts`, together with its `$` token; this
 * library never re-declares a port (TD-0005). Adapter files sit in `src/lib/`
 * and end in `.adapter.ts` (TD-0023). They carry no business vocabulary and
 * import no domain library. Adapters are bound here:
 *
 *   new ContainerModule((options: ContainerModuleLoadOptions) => {
 *     options.bind(SomePort.$).to(SomeAdapter).inSingletonScope();
 *   });
 *
 * Only the composition root of a <%= platform %> application loads this module
 * into its one container (TD-0017, TD-0018).
 */
export const shared<%= platformClassName %>InfrastructureModule = new ContainerModule(() => {
  // Adapters go here, bound to the ports the shared contracts declare.
});
