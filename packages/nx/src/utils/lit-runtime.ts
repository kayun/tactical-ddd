import { type Tree } from '@nx/devkit';

import { declaredPackages } from './declared-packages';

/** The Lit runtime package. */
export const LIT_PACKAGE = 'lit';

/** The context protocol `@tactical-ddd/lit` carries the container through (ADR-0002). */
export const LIT_CONTEXT_PACKAGE = '@lit/context';

/**
 * Lit runtime version added to the *user's* workspace under the `lit` preset.
 * Inside the range `@tactical-ddd/lit` declares as a peer (`^3.0.0`).
 */
export const LIT_VERSION = '^3.3.0';

/**
 * `@lit/context` version added to the *user's* workspace under the `lit`
 * preset. Inside the range `@tactical-ddd/lit` declares as a peer (`^1.1.0`).
 */
export const LIT_CONTEXT_VERSION = '^1.1.6';

/**
 * The Lit runtime dependencies a generator should add: `lit` and
 * `@lit/context`, each only when the workspace does not manage it yet, so an
 * existing pin is never bumped — re-declaring our own range over it only
 * forces the package manager to re-resolve.
 *
 * The two are checked one by one, unlike `react`/`react-dom`: they are
 * separate packages with ranges of their own, and a workspace that already
 * uses Lit without the context protocol still needs the second one.
 */
export function litRuntimeDependencies(tree: Tree): Record<string, string> {
  const declared = declaredPackages(tree);

  return {
    ...(LIT_PACKAGE in declared ? {} : { [LIT_PACKAGE]: LIT_VERSION }),
    ...(LIT_CONTEXT_PACKAGE in declared
      ? {}
      : { [LIT_CONTEXT_PACKAGE]: LIT_CONTEXT_VERSION }),
  };
}
