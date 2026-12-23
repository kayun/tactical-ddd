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
 * The platform entries live in {@link PLATFORM_DEP_CONSTRAINTS}: a `domain` or
 * `shared-kernel` run writes them only when it wrote a platform project.
 *
 * Every generator writes its entries through {@link extendBoundaryRule}, which
 * only adds: a workspace's own tags and keys on an entry (e.g.
 * `bannedExternalImports`) survive every later run (ADR-0012).
 */

import type { Tree } from '@nx/devkit';

import { LibraryPlatform, LibraryScope, LibraryType } from '../../types';
import {
  extendDepConstraints,
  updateDepConstraints,
  type DepConstraint,
} from '../../utils/eslint-module-boundaries';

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
    LibraryType.Ports,
    LibraryType.Infrastructure,
    LibraryType.Core,
    LibraryType.Ui,
    LibraryType.Features,
    LibraryType.Testing,
  ],
};

/**
 * A context's ports library (TD-0024): port interfaces and their tokens, so it
 * reaches contracts and other ports only. Exported on its own so `init`, the
 * append-only edit below and the migration share one definition (ADR-0007).
 */
export const PORTS_DEP_CONSTRAINT: DepConstraint = {
  sourceTag: LibraryType.Ports,
  onlyDependOnLibsWithTags: [LibraryType.Contracts, LibraryType.Ports],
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

  // Ports: the interfaces core injects and infrastructure implements (see
  // PORTS_DEP_CONSTRAINT above).
  PORTS_DEP_CONSTRAINT,

  // Utils: pure functions. Know only contracts and other utils.
  {
    sourceTag: LibraryType.Utils,
    onlyDependOnLibsWithTags: [LibraryType.Contracts, LibraryType.Utils],
  },

  // Infrastructure: I/O, API clients. Know types and helpers, and the ports
  // they implement (TD-0024).
  {
    sourceTag: LibraryType.Infrastructure,
    onlyDependOnLibsWithTags: [
      LibraryType.Contracts,
      LibraryType.Utils,
      LibraryType.Ports,
      LibraryType.Infrastructure,
    ],
  },

  // Core: business logic. Reaches infrastructure only through the ports of
  // its context's `ports` library (TD-0024); its own adapters live in
  // `src/lib/infrastructure/` (TD-0004, TD-0018).
  {
    sourceTag: LibraryType.Core,
    onlyDependOnLibsWithTags: [
      LibraryType.Contracts,
      LibraryType.Utils,
      LibraryType.Ports,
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
  // core and infrastructure (TD-0018) and the ports between them (TD-0024).
  {
    sourceTag: LibraryType.Testing,
    onlyDependOnLibsWithTags: [
      LibraryType.Contracts,
      LibraryType.Utils,
      LibraryType.Ports,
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
 * The per-domain silo the `domain` generator injects (TD-0003, TD-0006): a
 * `domain:<name>` library depends only on its own domain, the shared kernel
 * and the public contracts of any other domain, never their implementation.
 * One definition for the generator and the library guides that render it.
 */
export function domainDepConstraint(name: string): DepConstraint {
  const domainTag = `domain:${name}`;
  return {
    sourceTag: domainTag,
    onlyDependOnLibsWithTags: [
      domainTag,
      LibraryScope.Shared,
      LibraryType.Contracts,
    ],
  };
}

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

/**
 * The whole table `init` writes: a boundary rule a generator creates starts
 * from it, never from the generator's own entries alone (ADR-0012).
 */
export const BASELINE_DEP_CONSTRAINTS: readonly DepConstraint[] = [
  ...DEP_CONSTRAINTS,
  ...PLATFORM_DEP_CONSTRAINTS,
];

/**
 * Extends the root boundary rule with `constraints` — adding missing entries
 * and missing tags, never removing or replacing anything — and creates the
 * rule from {@link BASELINE_DEP_CONSTRAINTS} plus `constraints` when the root
 * config has none (ADR-0012). Returns `false` (with a warning) when the
 * workspace has no supported root ESLint config.
 */
export function extendBoundaryRule(
  tree: Tree,
  constraints: readonly DepConstraint[],
): boolean {
  return extendDepConstraints(
    tree,
    [...constraints],
    structuredClone([...BASELINE_DEP_CONSTRAINTS]),
  );
}

/**
 * The source tags whose list names `type:ports` (TD-0024): the two sides of a
 * port, and the two composition roots that bind them. No other list gains it.
 */
const PORTS_CONSUMER_TAGS: readonly string[] = [
  LibraryType.Core,
  LibraryType.Infrastructure,
  LibraryType.Testing,
  LibraryType.App,
];

/**
 * The append-only edit behind {@link applyPortsDepConstraints}: every entry it
 * does not change is returned as the object it received.
 */
function withPortsDepConstraints(current: DepConstraint[]): DepConstraint[] {
  const next = current.map((entry) => {
    const allowed = entry.onlyDependOnLibsWithTags;
    if (
      !PORTS_CONSUMER_TAGS.includes(entry.sourceTag) ||
      !Array.isArray(allowed) ||
      allowed.includes(LibraryType.Ports)
    ) {
      return entry;
    }
    return {
      ...entry,
      onlyDependOnLibsWithTags: [...allowed, LibraryType.Ports],
    };
  });

  if (next.some((entry) => entry.sourceTag === LibraryType.Ports)) {
    return next;
  }
  return [
    ...next,
    {
      ...PORTS_DEP_CONSTRAINT,
      onlyDependOnLibsWithTags: [
        ...(PORTS_DEP_CONSTRAINT.onlyDependOnLibsWithTags ?? []),
      ],
    },
  ];
}

/**
 * Brings the `type:ports` constraints (TD-0024) into a root ESLint config that
 * already has the boundary rule, without replacing anything (ADR-0007):
 *
 * - adds the {@link PORTS_DEP_CONSTRAINT} entry when no entry has the
 *   `type:ports` source tag; an existing one is left as the workspace wrote it;
 * - appends `type:ports` to the `onlyDependOnLibsWithTags` list of the existing
 *   `type:core`, `type:infrastructure`, `type:testing` and `type:app` entries
 *   that lack it, keeping every other tag and key of the entry.
 *
 * A consumer entry that is missing is not created, and one without an
 * `onlyDependOnLibsWithTags` list is left alone — giving it a list would narrow
 * what it allows. No other list is touched.
 *
 * Returns `true` when the config changed. Returns `false` when everything was
 * already in place, and (with the warning of `updateDepConstraints`) when
 * there is no supported ESLint config or the config has no boundary rule — the
 * rule is never created here.
 */
export function applyPortsDepConstraints(tree: Tree): boolean {
  let changed = false;
  const edited = updateDepConstraints(tree, (current) => {
    const next = withPortsDepConstraints(current);
    if (JSON.stringify(next) !== JSON.stringify(current)) {
      changed = true;
    }
    return next;
  });
  return edited && changed;
}
