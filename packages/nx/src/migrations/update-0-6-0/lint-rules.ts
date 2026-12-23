import {
  addDependenciesToPackageJson,
  formatFiles,
  getProjects,
  type GeneratorCallback,
  type Tree,
} from '@nx/devkit';

import {
  addLayerRuleKeys,
  registerTacticalPlugin,
  type LintConfigEdit,
} from '../../utils/eslint-lint-rules';
import { eslintPluginDevDependencies } from '../../utils/eslint-plugin-runtime';
import { lintLayerOfTags } from '../../utils/lint-rules';
import { info, warning } from '../../utils/logger';

/**
 * Brings a workspace scaffolded before the lint wiring (0.5.0 and earlier) to
 * what the generators now write (TD-0028).
 *
 * Every project whose `type:*` tag maps to a lint layer gets that layer's
 * `@tactical-ddd/*` keys as `'error'` in its own ESLint config; a key already
 * present at any severity (`'off'` included) is kept as written and logged.
 * A project without a supported config is logged and left alone; untagged and
 * `type:testing` projects are not touched. When at least one project config
 * could be edited, the root config registers the plugin under `@tactical-ddd`
 * and the root `devDependencies` declare `@tactical-ddd/eslint-plugin`, unless
 * the workspace already declares it (ADR-0013: a pinned range is never bumped).
 *
 * The keys come only from `lint-rules.ts` through `addLayerRuleKeys`
 * (ADR-0025), and the config is edited only through `eslint-lint-rules.ts`
 * (ADR-0012). The migration only appends: it never changes a severity or
 * removes a key, and a second run changes nothing and returns no task.
 * Registered as `0-6-0-lint-rules` in `migrations.json`.
 */
export default async function lintRules(
  tree: Tree,
): Promise<GeneratorCallback | undefined> {
  const edits: LintConfigEdit[] = [];

  for (const [, project] of getProjects(tree)) {
    const layer = lintLayerOfTags(project.tags ?? []);
    if (layer === undefined) {
      continue;
    }
    const edit = addLayerRuleKeys(tree, project.root, layer);
    edits.push(edit);
    if (edit.status === 'no-config') {
      info(edit.warning);
    } else if (edit.skipped.length > 0) {
      info(
        `${project.root}: kept ${edit.skipped.join(', ')} as written (TD-0028).`,
      );
    }
  }

  let task: GeneratorCallback | undefined;
  if (edits.some((edit) => edit.status !== 'no-config')) {
    const root = registerTacticalPlugin(tree);
    if (root.status === 'no-config') {
      warning(root.warning);
    }
    const plugin = eslintPluginDevDependencies(tree);
    if (Object.keys(plugin).length > 0) {
      task = addDependenciesToPackageJson(tree, {}, plugin);
    }
  }

  await formatFiles(tree);
  return task;
}
