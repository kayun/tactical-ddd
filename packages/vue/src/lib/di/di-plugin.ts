import { inject, type App, type InjectionKey } from 'vue';

import type { ServiceToken } from '@tactical-ddd/core';
import type { Container } from 'inversify';

/** The key the application's one container is provided under (TD-0017). */
export const DI_CONTAINER: InjectionKey<Container> = Symbol('DI_CONTAINER');

export interface DIPluginOptions {
  /** The container `initAppContainer()` returned. Created once; never swapped. */
  container: Container;
}

/**
 * Provides the container to every component of the application:
 * `createApp(App).use(diPlugin, { container })`.
 *
 * Throws when installed without the container: `app.use(diPlugin)` compiles
 * (Vue types the options of a plugin as optional), and providing `undefined`
 * would only surface as a `useInjection` error on the first screen.
 */
export const diPlugin = {
  install(app: App, options?: DIPluginOptions): void {
    if (!options?.container) {
      throw new Error(
        'diPlugin needs the application container: install it with app.use(diPlugin, { container: initAppContainer().container }).',
      );
    }

    app.provide(DI_CONTAINER, options.container);
  },
};

/**
 * Resolves a token from the application's container. The token carries its
 * type (`ServiceIdentifier<T>` from contracts), so no type argument is needed.
 * Call it in `setup`, like any composable.
 *
 * Throws when the plugin is not installed.
 */
export const useInjection = <T>(token: ServiceToken<T>): T => {
  const container = inject(DI_CONTAINER);

  if (!container) {
    throw new Error(
      'useInjection needs diPlugin: install it with app.use(diPlugin, { container: initAppContainer().container }).',
    );
  }

  return container.get(token);
};
