/**
 * `@tactical-ddd/no-boundary-rule-disable`: a boundary is fixed by moving
 * code or introducing a contract, never by an inline directive that switches
 * the rule enforcing it off.
 *
 * It enforces two Signals bullets, with one message per bullet, each citing
 * one record:
 *
 * - TD-0006 #2 (`boundaryRuleDisabled`): "An inline disable of
 *   `@nx/enforce-module-boundaries` or of `no-restricted-imports` anywhere."
 * - TD-0021 #3, its third clause (`nodeImportRuleDisabled`): "an
 *   `eslint-disable` of `no-restricted-imports` there", "there" being a
 *   `platform:web` or `platform:native` project or a `type:core`,
 *   `type:contracts` or `type:ports` library.
 *
 * Precedence: a directive naming `no-restricted-imports` in a library whose
 * directory is a `core`, `contracts` or `ports` layer, or carries the `-web`
 * or `-native` suffix, is the more specific match and cites TD-0021 #3; any
 * other directive naming one of the two rules cites TD-0006 #2. One report
 * per rule name, on the comment. An application's platform is a tag, not a
 * path fact, so a directive in an application file always cites TD-0006.
 *
 * The directives come from `utils/disable-directives.ts`, in line and block
 * comments alike. A bare `eslint-disable` names no rule and is not reported:
 * the bullets name the rules. "Anywhere" means every file of a block that
 * enables the key is checked, whatever its path, specs, `*.testing.*` files
 * and ESLint configs included.
 *
 * A known gap: `/* eslint-disable @tactical-ddd/no-boundary-rule-disable *\/`
 * and the `-line` form naming this rule suppress the rule's own report on
 * that comment. Closing it takes `linterOptions.noInlineConfig` or
 * `reportUnusedDisableDirectives` in the generated config, which is not this
 * rule's to set.
 *
 * It decides from the comments and the path alone (TD-0028).
 */
import { createRule } from '../utils/create-rule.js';
import { disableDirectivesOf } from '../utils/disable-directives.js';
import { filePathOf, type FilePath } from '../utils/file-path.js';

type MessageId = 'boundaryRuleDisabled' | 'nodeImportRuleDisabled';

const MODULE_BOUNDARIES = '@nx/enforce-module-boundaries';
const RESTRICTED_IMPORTS = 'no-restricted-imports';
const BOUNDARY_RULES: ReadonlySet<string> = new Set([
  MODULE_BOUNDARIES,
  RESTRICTED_IMPORTS,
]);

/** A library TD-0021 keeps free of Node built-ins, read from its directory. */
function isNodeFreeLibrary(file: FilePath): boolean {
  if (file.kind !== 'library') return false;
  return (
    file.layer === 'core' ||
    file.layer === 'contracts' ||
    file.layer === 'ports' ||
    file.platform === 'web' ||
    file.platform === 'native'
  );
}

export const noBoundaryRuleDisable = createRule<[], MessageId>({
  name: 'no-boundary-rule-disable',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow an inline eslint-disable directive naming @nx/enforce-module-boundaries or no-restricted-imports.',
      record: 'TD-0006',
    },
    schema: [],
    messages: {
      boundaryRuleDisabled: {
        record: 'TD-0006',
        reason: 'an inline eslint-disable of `{{rule}}`',
        destination:
          'move the code or introduce a contract; a boundary is never disabled inline',
      },
      nodeImportRuleDisabled: {
        record: 'TD-0021',
        reason:
          'an inline eslint-disable of no-restricted-imports in a library that must stay free of Node built-ins',
        destination:
          "move the code into a -node library behind a port in its context's ports or in shared/contracts",
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const nodeFree = isNodeFreeLibrary(filePathOf(context));
    const { sourceCode } = context;
    return {
      Program() {
        for (const directive of disableDirectivesOf(sourceCode)) {
          for (const rule of directive.rules) {
            if (!BOUNDARY_RULES.has(rule)) continue;
            if (rule === RESTRICTED_IMPORTS && nodeFree) {
              context.report({
                loc: directive.comment.loc,
                messageId: 'nodeImportRuleDisabled',
              });
            } else {
              context.report({
                loc: directive.comment.loc,
                messageId: 'boundaryRuleDisabled',
                data: { rule },
              });
            }
          }
        }
      },
    };
  },
});
