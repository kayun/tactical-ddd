import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import type { ServiceToken } from '@tactical-ddd/core';
import type { Container } from 'inversify';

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

/** The container of the nearest `DIProvider`; throws, naming the hook, outside one. */
const useDIContainer = (hook: string): Container => {
  const container = useContext(DIContext);

  if (!container) {
    throw new Error(
      `${hook} must be used within a DIProvider. Mount <DIProvider container={initAppContainer().container}> at the top of the component tree.`,
    );
  }

  return container;
};

/**
 * Resolves a token from the application's container. The token carries its
 * type (`ServiceIdentifier<T>` from contracts), so no type argument is needed.
 * Resolution is memoised on the container and the token: a singleton is the
 * same instance anyway, and a transient binding is resolved once per mount
 * rather than once per render.
 *
 * Throws outside a `DIProvider`.
 */
export const useInjection = <T,>(token: ServiceToken<T>): T => {
  const container = useDIContainer('useInjection');

  return useMemo(() => container.get(token), [container, token]);
};

/**
 * The application's container itself, or what `select` makes of it — for the
 * few places a single token does not answer: a value read off a resolved
 * service, a screen flow's machine built from its factory once per mount.
 * `select` runs once per mount — the container is never swapped — and is not
 * called again when the component re-renders or hands in a new function; what
 * it reads must not change while the component is mounted. To resolve one token, `useInjection` says more.
 *
 * Throws outside a `DIProvider`.
 */
export function useContainer(): Container;
export function useContainer<T>(select: (container: Container) => T): T;
export function useContainer<T>(
  select?: (container: Container) => T,
): Container | T {
  const container = useDIContainer('useContainer');

  // A lazy initial state, not a memo: computed once per mount by contract,
  // whatever `select` is on the next render.
  const [selected] = useState(() => (select ? select(container) : container));

  return selected;
}
