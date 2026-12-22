/**
 * `@tactical-ddd/no-inline-disable`: a `@tactical-ddd/*` report in a library
 * or an application is fixed by moving or rewriting the code, or opted out of
 * in the library's ESLint config with a line in `docs/adr/`; never by an
 * inline directive.
 *
 * It enforces one Signals bullet:
 *
 * - TD-0028 #1 (`inlineDisable`): "`eslint-disable`, `eslint-disable-line` or
 *   `eslint-disable-next-line` naming `@tactical-ddd/` in a file under
 *   `libs/**` or `apps/**`."
 *
 * The directives come from `utils/disable-directives.ts`, in line and block
 * comments alike. Each rule a directive names that starts with
 * `@tactical-ddd/` is reported on the comment, once per name, so every report
 * names one rule and one record. A bare `eslint-disable` names no rule and is
 * not reported: the bullet names the rule. Every file under `libs/**` or
 * `apps/**` is checked, specs, `*.testing.*` files and ESLint configs
 * included; a file elsewhere (`tools/**`, the workspace root) is not.
 *
 * A known gap: `/* eslint-disable @tactical-ddd/no-inline-disable *\/` and the
 * `-line` form naming this rule suppress the rule's own report on that
 * comment, since the directive covers its own position. Closing it takes
 * `linterOptions.noInlineConfig` or `reportUnusedDisableDirectives` in the
 * generated config, which is not this rule's to set.
 *
 * It decides from the comments and the path alone (TD-0028).
 */
import { createRule } from '../utils/create-rule.js';
import { disableDirectivesOf } from '../utils/disable-directives.js';
import { filePathOf } from '../utils/file-path.js';

type MessageId = 'inlineDisable';

const PLUGIN_PREFIX = '@tactical-ddd/';

export const noInlineDisable = createRule<[], MessageId>({
  name: 'no-inline-disable',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow an inline eslint-disable directive naming a @tactical-ddd/ rule in a library or application file.',
      record: 'TD-0028',
    },
    schema: [],
    messages: {
      inlineDisable: {
        record: 'TD-0028',
        reason:
          'an inline eslint-disable of `{{rule}}` in a library or application file',
        destination:
          "set the key off in the library's eslint.config and record it in docs/adr/",
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (file.kind !== 'library' && file.kind !== 'application') return {};
    const { sourceCode } = context;
    return {
      Program() {
        for (const directive of disableDirectivesOf(sourceCode)) {
          for (const rule of directive.rules) {
            if (!rule.startsWith(PLUGIN_PREFIX)) continue;
            context.report({
              loc: directive.comment.loc,
              messageId: 'inlineDisable',
              data: { rule },
            });
          }
        }
      },
    };
  },
});
