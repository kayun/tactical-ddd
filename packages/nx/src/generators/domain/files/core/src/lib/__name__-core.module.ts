import {
  type Container,
  ContainerModule,
  type ContainerModuleLoadOptions,
} from 'inversify';

import { <%= interfaceName %> } from '<%= contractsPackage %>';

import { Core<%= interfaceName %> } from './application/<%= name %>.facade<% if (esm) { %>.js<% } %>';

/**
 * Bindings of the <%= name %> domain (TD-0017). The application loads it into its
 * one container next to the shared infrastructure, then calls
 * {@link start<%= className %>}. This is the only file in the library that names
 * both a port and its adapter (TD-0004); it never binds another domain's token
 * (TD-0003) — the composition root satisfies those.
 */
export const <%= propertyName %>CoreModule = new ContainerModule(
  (options: ContainerModuleLoadOptions) => {
    // Ports → adapters:
    //   options.bind(SomePort.$).to(SomeAdapter).inSingletonScope();
    // Use cases and application services bind to themselves:
    //   options.bind(SomeUseCase).toSelf().inSingletonScope();

    options.bind(<%= interfaceName %>.$).to(Core<%= interfaceName %>).inSingletonScope();
  },
);

/**
 * Starts the long-lived actors the facade publishes. It attaches no transport
 * policy: an HTTP interceptor of this domain is bound on `HttpInterceptor.$` by
 * the module above (TD-0027). Called once by the composition root after the
 * module is loaded; the returned function undoes it, in reverse order.
 */
export const start<%= className %> = (container: Container): (() => void) => {
  // Resolving the facade here makes a missing binding fail at start-up rather
  // than on the first screen that needs it.
  container.get(<%= interfaceName %>.$);

  const stops: Array<() => void> = [];

  return () => {
    // Taken out of the list before they run, so a second call stops nothing
    // twice and the list itself is never reversed in place.
    stops
      .splice(0)
      .reverse()
      .forEach((stop) => stop());
  };
};
