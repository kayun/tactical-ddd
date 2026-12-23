import type { FindingFunction } from '../finding';
import { agentsContext } from './agents-context';
import { compositionRoot } from './composition-root';
import { contexts } from './contexts';
import { eslintConfig } from './eslint-config';
import { manifests } from './manifests';
import { moduleSpecs } from './module-specs';
import { tagsAndPaths } from './tags-and-paths';

/**
 * Every finding the check runs. One module per group of findings under this
 * folder, each exporting one pure `(tree, context) => Finding[]` function that
 * reports ids from the check column of the TD-0028 signal inventory and is
 * appended here.
 */
export const FINDINGS: readonly FindingFunction[] = [
  tagsAndPaths,
  eslintConfig,
  manifests,
  moduleSpecs,
  contexts,
  compositionRoot,
  agentsContext,
];
