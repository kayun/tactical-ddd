import type { Tree } from '@nx/devkit';

import type { CheckContext } from './context';

/**
 * One thing the workspace check reports (TD-0029).
 *
 * - `id` is the finding id from the check column of the TD-0028 signal
 *   inventory, verbatim: a bare kebab-case id that never equals a lint rule id.
 *   It is stable, so a team can grep for it and suppress it by id (`skip` under
 *   the check's `nx.json` generator defaults, TD-0029).
 * - `record` is the one record whose Signals bullet the finding reports.
 * - `project` is the offending project; `file`, when set, the offending file.
 * - `message` has the TD-0028 shape `<record id>: <what is wrong> — <where it
 *   goes / which generator writes it>`.
 * - `fix` is the exact generator command that writes the missing piece, when
 *   one exists.
 *
 * `Id` narrows `id` to the ids a finding module declares: each module builds
 * its findings as `Finding<(typeof ids)[number]>`, so emitting an id missing
 * from its `ids` (and so from the TD-0028 sync test) does not compile.
 */
export interface Finding<Id extends string = string> {
  id: Id;
  record: `TD-${string}`;
  project: string;
  file?: string;
  message: string;
  fix?: string;
}

/**
 * A finding module exports one function of this type and the `ids` it
 * reports. The function is pure: it reads the tree and the prebuilt context
 * and returns its findings, one per offending project or file. It never writes
 * to the tree.
 */
export type FindingFunction = (tree: Tree, context: CheckContext) => Finding[];

/**
 * The text report: per finding the line
 * `<record> <id> <project>[ <file>]: <message>`, then `  fix: <command>` when
 * the finding names one.
 */
export function renderText(findings: readonly Finding[]): string[] {
  return findings.flatMap((finding) => {
    const where = finding.file
      ? `${finding.project} ${finding.file}`
      : finding.project;
    const line = `${finding.record} ${finding.id} ${where}: ${finding.message}`;

    return finding.fix ? [line, `  fix: ${finding.fix}`] : [line];
  });
}

/**
 * The JSON report: one document `{ findings: [...] }` and nothing else. Each
 * finding is rebuilt with the field order of {@link Finding}, so the output is
 * stable whatever order a finding function wrote its keys in.
 */
export function renderJson(findings: readonly Finding[]): string {
  return JSON.stringify(
    {
      findings: findings.map((finding) => ({
        id: finding.id,
        record: finding.record,
        project: finding.project,
        ...(finding.file === undefined ? {} : { file: finding.file }),
        message: finding.message,
        ...(finding.fix === undefined ? {} : { fix: finding.fix }),
      })),
    },
    null,
    2,
  );
}
