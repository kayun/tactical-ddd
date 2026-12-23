import type { FindingFunction } from '../finding';

/**
 * Every finding the check runs. One module per finding under this folder,
 * named after its id from the check column of the TD-0028 signal inventory,
 * each exporting one pure `(tree, context) => Finding[]` function that is
 * appended here.
 */
export const FINDINGS: readonly FindingFunction[] = [];
