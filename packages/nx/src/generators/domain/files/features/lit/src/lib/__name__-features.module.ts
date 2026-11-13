import { ContainerModule } from 'inversify';

/**
 * Screen-flow bindings of the <%= name %> feature (TD-0017). The composition root
 * loads it next to `<%= propertyName %>CoreModule`. Screen-flow factories are
 * `@injectable()` classes that take the domain's facade token from contracts:
 *
 *   new ContainerModule((options: ContainerModuleLoadOptions) => {
 *     options.bind(CheckoutFlowFactory).toSelf().inSingletonScope();
 *   });
 *
 * Nothing from `core` is ever bound here: the domain is reached through
 * `<%= interfaceName %>.$`, which the core module binds.
 */
export const <%= propertyName %>FeaturesModule = new ContainerModule(() => {
  // Screen-flow factories go here, bound to themselves over facade tokens.
});
