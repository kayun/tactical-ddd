import type { Tree } from '@nx/devkit';

import { info } from '../../utils/logger';
import { buildCheckContext } from './context';
import { type Finding, renderJson, renderText } from './finding';
import { FINDINGS } from './findings';
import type { CheckGeneratorSchema } from './schema';

/** Orders findings by project, then id, then file. */
function compareFindings(a: Finding, b: Finding): number {
  return (
    a.project.localeCompare(b.project) ||
    a.id.localeCompare(b.id) ||
    (a.file ?? '').localeCompare(b.file ?? '')
  );
}

/**
 * Keeps one finding per `id`, project, file and message: two findings of one
 * id on one file that name different things (two unresolved tokens of one
 * module spec) are both kept.
 */
function dedupe(findings: readonly Finding[]): Finding[] {
  const seen = new Set<string>();

  return findings.filter((finding) => {
    const key = `${finding.id}|${finding.project}|${finding.file ?? ''}|${finding.message}`;

    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

/**
 * Reports what one file cannot decide (TD-0029): builds the workspace context
 * once, runs every finding registered in `findings/index.ts`, drops the ids
 * listed in `skip`, and prints the rest sorted by project and id — as text
 * through the logger, or with `--format=json` as one JSON document in a single
 * `process.stdout.write`. With at least one finding it throws, so `nx g` exits
 * non-zero, as `agents-context-sync --check` does.
 *
 * It only reads the tree. It never calls `formatFiles` (CLAUDE §2 says "last",
 * but TD-0029 says the check writes nothing, and the record wins) and returns
 * no install callback.
 */
export async function checkGenerator(
  tree: Tree,
  options: CheckGeneratorSchema,
): Promise<void> {
  const context = buildCheckContext(tree);
  const skip = new Set(options.skip ?? []);
  const findings = dedupe(
    FINDINGS.flatMap((find) => find(tree, context)).filter(
      (finding) => !skip.has(finding.id),
    ),
  ).sort(compareFindings);

  if (options.format === 'json') {
    process.stdout.write(`${renderJson(findings)}\n`);
  } else if (findings.length === 0) {
    info('check: no findings');
  } else {
    for (const line of renderText(findings)) {
      info(line);
    }
  }

  if (findings.length > 0) {
    throw new Error(
      `[tactical-ddd] check: ${findings.length} finding(s); fix them or list their ids under "skip" of @tactical-ddd/nx:check in nx.json (TD-0029)`,
    );
  }
}

export default checkGenerator;
