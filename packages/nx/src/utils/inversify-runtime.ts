import { type Tree } from '@nx/devkit';

import { declaredPackages } from './declared-packages';
import { warning } from './logger';

/** The dependency-injection container the generated architecture is wired with (TD-0017). */
export const INVERSIFY_PACKAGE = 'inversify';

/**
 * Range added to the *user's* workspace when it manages no `inversify` yet. The
 * generated code uses the v8 API — `ContainerModuleLoadOptions`, a synchronous
 * `Container.load`, no `reflect-metadata` — so the range starts at that major.
 */
export const INVERSIFY_VERSION = '^8.0.0';

/** The lowest major the generated modules and composition root compile against. */
const SUPPORTED_MAJOR = 8;

/**
 * The major a declared range starts at, or `undefined` when the range names no
 * version (`*`, `latest`, a `workspace:` or URL specifier).
 */
function declaredMajor(range: string): number | undefined {
  const match = /(\d+)/.exec(range);
  return match ? Number(match[1]) : undefined;
}

/** Whether a declared range starts at a major the generated code compiles against. */
export function isSupportedRange(range: string): boolean {
  const major = declaredMajor(range);
  return major === undefined || major >= SUPPORTED_MAJOR;
}

/**
 * The range to declare for {@link INVERSIFY_PACKAGE} inside a generated
 * library: whatever the workspace already declares, so a library never
 * disagrees with the version actually installed, otherwise
 * {@link INVERSIFY_VERSION}. A workspace range below the supported major is
 * not copied: the library would then declare a container its own code cannot
 * compile against, and the manifest is the one place that says what it needs
 * (the workspace range itself is only reported, by
 * {@link inversifyRuntimeDependencies}).
 *
 * `declared` is the workspace's manifest view when the caller already read it.
 */
export function inversifyVersion(
  tree: Tree,
  declared: Record<string, string> = declaredPackages(tree),
): string {
  const range = declared[INVERSIFY_PACKAGE];

  return range !== undefined && isSupportedRange(range)
    ? range
    : INVERSIFY_VERSION;
}

/**
 * The container dependency a generator should add to the *workspace*: absent
 * when it is already declared, so a pinned version is never bumped — the same
 * presence check the framework runtimes use.
 *
 * A declared major below the supported one is reported, not rewritten: the
 * generated modules use the v8 API, and bumping a workspace's container is a
 * migration the workspace owner runs, not a side effect of scaffolding a domain.
 *
 * `declared` is the workspace's manifest view when the caller already read it.
 */
export function inversifyRuntimeDependencies(
  tree: Tree,
  declared: Record<string, string> = declaredPackages(tree),
): Record<string, string> {
  const range = declared[INVERSIFY_PACKAGE];

  if (range !== undefined) {
    if (!isSupportedRange(range)) {
      warning(
        `The workspace declares ${INVERSIFY_PACKAGE}@${range}, but the generated container modules target ${INVERSIFY_PACKAGE} ${INVERSIFY_VERSION} (ContainerModuleLoadOptions, synchronous load). Upgrade the workspace's ${INVERSIFY_PACKAGE} before building the generated libraries.`,
      );
    }

    return {};
  }

  return { [INVERSIFY_PACKAGE]: INVERSIFY_VERSION };
}
