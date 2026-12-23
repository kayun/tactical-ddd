import type { Tree } from '@nx/devkit';

import {
  agentsContextDrift,
  readRecordedChoices,
} from '../../agents-context-sync/agents-context-sync';
import type { CheckContext } from '../context';
import type { Finding, FindingFunction } from '../finding';

/**
 * The check-column ids of the TD-0028 signal inventory this module reports,
 * one per `id` it emits; registered with `agentsContext` in `./index.ts`.
 */
export const ids = ['agents-context-drift'] as const;

/** A finding this module emits: its `id` is one of {@link ids}. */
type Emitted = Finding<(typeof ids)[number]>;

const FIX = 'nx g @tactical-ddd/nx:agents-context-sync';

/** Problem lines name the guide's generated part with this prefix. */
const SECTION_PREFIX = 'generated section of ';

/**
 * TD-0007 (TD-0028 appendix, `agents-context-drift`): the generated agent
 * context — the stamped record copies, the guide's generated section and its
 * decision pointer, every library guide's generated section, and the stamped
 * `tactical-ddd-*` skill folders — differs from what this release of
 * `@tactical-ddd/nx` renders. One finding per problem line of
 * `agentsContextDrift`, the same definition of "stale"
 * `nx g @tactical-ddd/nx:agents-context-sync --check` fails on, with the
 * `adrDirectory`, `guide` and `skillsDirectory` a previous run recorded in
 * `nx.json` (no recorded `skillsDirectory`, no skill finding). The workspace
 * root project owns them.
 */
export const agentsContext: FindingFunction = (
  tree: Tree,
  context: CheckContext,
): Emitted[] => {
  const project = rootProject(context);

  return agentsContextDrift(tree, readRecordedChoices(tree)).map((problem) => {
    const file = problemFile(problem);

    return {
      id: 'agents-context-drift',
      record: 'TD-0007',
      project,
      ...(file === undefined ? {} : { file }),
      message: `TD-0007: ${problem} — generated agent context is re-rendered by ${FIX}, not edited`,
      fix: FIX,
    };
  });
};

/** The project rooted at the workspace root, or `.` when there is none. */
function rootProject(context: CheckContext): string {
  for (const project of context.projects.values()) {
    if (project.root === '' || project.root === '.') {
      return project.name;
    }
  }

  return '.';
}

/**
 * The one path a problem line names after its `<kind>: ` prefix, or
 * `undefined` when it names none (`missing guide: AGENTS.md or CLAUDE.md`).
 */
function problemFile(problem: string): string | undefined {
  const separator = problem.indexOf(': ');

  if (separator === -1) {
    return undefined;
  }

  const rest = problem.slice(separator + 2);
  const path = rest.startsWith(SECTION_PREFIX)
    ? rest.slice(SECTION_PREFIX.length)
    : rest;

  return path === '' || /\s/.test(path) ? undefined : path;
}
