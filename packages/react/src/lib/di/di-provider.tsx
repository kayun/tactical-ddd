import { createContext, useContext, useMemo, type ReactNode } from 'react';

import type { Container, ServiceIdentifier } from 'inversify';

/**
 * The application's one container (TD-0017). `null` outside the provider, so a
 * hook rendered without it fails with a message rather than a resolution error
 * from an empty container.
 */
const DIContext = createContext<Container | null>(null);

export interface DIProviderProps {
  /** The container `initAppContainer()` returned. Created once; never swapped. */
  container: Container;
  children?: ReactNode;
}

/**
 * Hands the container to the component tree. The value is the container itself
 * — created once at start-up and immutable — so the context never changes and
 * never re-renders its consumers.
 */
export const DIProvider = ({ container, children }: DIProviderProps) => (
  <DIContext.Provider value={container}>{children}</DIContext.Provider>
);

/**
 * Resolves a token from the application's container. The token carries its
 * type (`ServiceIdentifier<T>` from contracts), so no type argument is needed.
 * Resolution is memoised on the container and the token: a singleton is the
 * same instance anyway, and a transient binding is resolved once per mount
 * rather than once per render.
 *
 * Throws outside a `DIProvider`.
 */
export const useInjection = <T,>(token: ServiceIdentifier<T>): T => {
  const container = useContext(DIContext);

  return useMemo(() => {
    if (!container) {
      throw new Error(
        'useInjection must be used within a DIProvider. Mount <DIProvider container={initAppContainer().container}> at the top of the component tree.',
      );
    }

    return container.get(token);
  }, [container, token]);
};
