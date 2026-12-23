import type { FindingFunction } from '../finding';
import * as agentsContext from './agents-context';
import * as compositionRoot from './composition-root';
import * as contexts from './contexts';
import * as eslintConfig from './eslint-config';
import * as manifests from './manifests';
import * as moduleSpecs from './module-specs';
import * as tagsAndPaths from './tags-and-paths';

/** One finding module: its pure function and the ids it reports. */
interface RegisteredFindings {
  readonly find: FindingFunction;
  readonly ids: readonly string[];
}

/**
 * Every finding module the check runs, in run order. One module per group of
 * findings under this folder, each exporting one pure
 * `(tree, context) => Finding[]` function and the `ids` it reports from the
 * check column of the TD-0028 signal inventory. A new module is appended here
 * with its `ids`; check.spec.ts fails while an inventory id has no module.
 */
const REGISTERED: readonly RegisteredFindings[] = [
  { find: tagsAndPaths.tagsAndPaths, ids: tagsAndPaths.ids },
  { find: eslintConfig.eslintConfig, ids: eslintConfig.ids },
  { find: manifests.manifests, ids: manifests.ids },
  { find: moduleSpecs.moduleSpecs, ids: moduleSpecs.ids },
  { find: contexts.contexts, ids: contexts.ids },
  { find: compositionRoot.compositionRoot, ids: compositionRoot.ids },
  { find: agentsContext.agentsContext, ids: agentsContext.ids },
];

/** Every finding function the check runs. */
export const FINDINGS: readonly FindingFunction[] = REGISTERED.map(
  (registered) => registered.find,
);

/** Every finding id the registered modules declare, in run order. */
export const FINDING_IDS: readonly string[] = REGISTERED.flatMap(
  (registered) => registered.ids,
);
