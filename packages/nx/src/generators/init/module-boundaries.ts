/**
 * `depConstraints` for `@nx/enforce-module-boundaries`, encoding the dependency
 * graph of the Tactical DDD architecture.
 *
 * The rule enforces three things at once:
 *   1. The allowed dependency directions described below (a library may only
 *      depend on libraries whose tags are listed in `onlyDependOnLibsWithTags`;
 *      TD-0006, TD-0018).
 *   2. Platform exclusion (`notDependOnLibsWithTags`, checked transitively): a
 *      `platform:*` project never reaches a project of another platform
 *      (TD-0021). Projects without a platform tag match none of these entries.
 *   3. The absence of circular dependencies between projects — this is built
 *      into `@nx/enforce-module-boundaries` and needs no extra option.
 *
 * The platform entries live in {@link PLATFORM_DEP_CONSTRAINTS}, kept out of
 * {@link DEP_CONSTRAINTS} on purpose: `DEP_CONSTRAINTS` is merged by replacing
 * the entry with the same source tag, while a platform entry is added only
 * when its source tag is missing, so a workspace's own extension of it (e.g.
 * `bannedExternalImports`) survives every later run (TD-0021).
 */

import { LibraryPlatform, LibraryScope, LibraryType } from '../../types';
import type { DepConstraint } from '../../utils/eslint-module-boundaries';

export type { DepConstraint };

/**
 * The application: the composition root (TD-0017, TD-0018) and the only
 * project that sees core and infrastructure. An application never depends on
 * another application, so `type:app` is not in its own list. Exported on its
 * own so the generators and migrations that write it share one definition.
 */
export const APP_DEP_CONSTRAINT: DepConstraint = {
  sourceTag: LibraryType.App,
  onlyDependOnLibsWithTags: [
    LibraryType.Contracts,
    LibraryType.Utils,
    LibraryType.Infrastructure,
    LibraryType.Core,
    LibraryType.Ui,
    LibraryType.Features,
    LibraryType.Testing,
  ],
};

export const DEP_CONSTRAINTS: DepConstraint[] = [
  // ==========================================
  // 1. SCOPE RULES
  // ==========================================

  // Shared knows about nothing but itself.
  {
    sourceTag: LibraryScope.Shared,
    onlyDependOnLibsWithTags: [LibraryScope.Shared],
  },
  // A domain may use shared libraries and other libraries of its own scope.
  {
    sourceTag: LibraryScope.Domain,
    onlyDependOnLibsWithTags: [LibraryScope.Domain, LibraryScope.Shared],
  },

  // ==========================================
  // 2. CROSS-DOMAIN IMPORT PROTECTION
  // ==========================================
  // Per-domain isolation cannot be expressed by a single static constraint:
  // `@nx/enforce-module-boundaries` glob-matches the target tags too, so a
  // `domain:*` → `domain:*` rule would let `domain:auth` import `domain:payments`.
  // The actual silo is enforced by a per-domain constraint
  // (`domain:<name>` → [`domain:<name>`, `scope:shared`, `type:contracts`]) that
  // the `domain` generator injects for each domain it creates — confining a
  // domain to itself, the shared kernel, and the *public contracts* of other
  // domains (the published-language pattern), never their implementation. This
  // baseline entry only scopes any domain library to domains + shared
  // (mirroring the `scope:domain` rule above); the injected per-domain
  // constraints add the real restriction (Nx requires *every* matching
  // constraint to permit a dependency).
  {
    sourceTag: LibraryScope.CrossDomain,
    onlyDependOnLibsWithTags: [LibraryScope.CrossDomain, LibraryScope.Shared],
  },

  // ==========================================
  // 3. TYPE RULES (ARCHITECTURE LAYERS)
  // ==========================================

  // Contracts: the foundation. May import nothing.
  {
    sourceTag: LibraryType.Contracts,
    onlyDependOnLibsWithTags: [LibraryType.Contracts],
  },

  // Utils: pure functions. Know only contracts and other utils.
  {
    sourceTag: LibraryType.Utils,
    onlyDependOnLibsWithTags: [LibraryType.Contracts, LibraryType.Utils],
  },

  // Infrastructure: I/O, API clients. Know types and helpers.
  {
    sourceTag: LibraryType.Infrastructure,
    onlyDependOnLibsWithTags: [
      LibraryType.Contracts,
      LibraryType.Utils,
      LibraryType.Infrastructure,
    ],
  },

  // Core: business logic. Reaches infrastructure only through ports in
  // contracts; its own adapters live in `src/lib/infrastructure/` (TD-0004,
  // TD-0018).
  {
    sourceTag: LibraryType.Core,
    onlyDependOnLibsWithTags: [
      LibraryType.Contracts,
      LibraryType.Utils,
      LibraryType.Core,
    ],
  },

  // ------------------------------------------
  // UI (presentational components)
  // ------------------------------------------
  // Dumb components (buttons, cards, forms). Know only props interfaces
  // (contracts) and formatting helpers (utils). Importing core (entities) or
  // infrastructure is strictly forbidden.
  {
    sourceTag: LibraryType.Ui,
    onlyDependOnLibsWithTags: [
      LibraryType.Contracts,
      LibraryType.Utils,
      LibraryType.Ui,
    ],
  },

  // Testing: mocks and fixtures. A test-time composition root, so it keeps
  // core and infrastructure (TD-0018).
  {
    sourceTag: LibraryType.Testing,
    onlyDependOnLibsWithTags: [
      LibraryType.Contracts,
      LibraryType.Utils,
      LibraryType.Infrastructure,
      LibraryType.Core,
      LibraryType.Ui,
      LibraryType.Testing,
    ],
  },

  // Features: UI and state. Gets its domain through the facade token in
  // contracts, resolved from the app's container (TD-0017); never core or
  // infrastructure (TD-0018).
  {
    sourceTag: LibraryType.Features,
    onlyDependOnLibsWithTags: [
      LibraryType.Contracts,
      LibraryType.Utils,
      LibraryType.Ui,
      LibraryType.Testing,
      LibraryType.Features,
    ],
  },

  // App: the composition root (see APP_DEP_CONSTRAINT above).
  APP_DEP_CONSTRAINT,
];

/**
 * Platform exclusion (TD-0021): a `platform:*` project never depends on a
 * project of another platform, directly or transitively. Only
 * `notDependOnLibsWithTags` — no `onlyDependOnLibsWithTags`, which would have
 * to name every `type:*` tag, and no `bannedExternalImports`, which is the
 * workspace's own extension. Added only when the source tag is missing.
 */
export const PLATFORM_DEP_CONSTRAINTS: DepConstraint[] = [
  {
    sourceTag: LibraryPlatform.Web,
    notDependOnLibsWithTags: [LibraryPlatform.Node, LibraryPlatform.Native],
  },
  {
    sourceTag: LibraryPlatform.Native,
    notDependOnLibsWithTags: [LibraryPlatform.Node, LibraryPlatform.Web],
  },
  {
    sourceTag: LibraryPlatform.Node,
    notDependOnLibsWithTags: [LibraryPlatform.Web, LibraryPlatform.Native],
  },
];
