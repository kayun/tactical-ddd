/**
 * `@tactical-ddd/event-type-prefixed`: a fact a context publishes carries the
 * context's name as the prefix of its `type`.
 *
 * It enforces the lint clause of TD-0022 Signals #6 — "a `type` literal
 * without the `<context>.` prefix" — with one message: in a context's
 * contracts library, the first type argument of `DomainEvent<'…', …>` is a
 * string literal type that does not start with `<context>.`, where
 * `<context>` is the directory above the library (TD-0019), read through
 * `classifyFilePath`. The event generator writes the fact as
 * `'<context>.<PastTenseFact>'`.
 *
 * The other clauses of the bullet are not this rule's (TD-0028 appendix): a
 * `type` that no `.on('` call handles is the workspace check
 * `event-has-handler`, and a payload field typed `Date`, a class, a value
 * object or an entity is review.
 *
 * `DomainEvent` is recognised when it — or the name it was imported under,
 * type-only imports included — comes from `@tactical-ddd/core`. Not read: a
 * qualified `core.DomainEvent`, a template literal type or a type alias given
 * as the first argument, and any other event shape. The rule runs on every
 * source file of a context's contracts library except a spec and an
 * `eslint.config.*`: the record locates the fact in
 * `libs/<context>/contracts/src/lib/events/<name>.event.ts`, and a rule never
 * keys on a file name (TD-0028). Shared contracts hold no fact (TD-0005) and
 * are not checked.
 */
import { AST_NODE_TYPES } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';
import { isPackage, localNamesOf } from '../utils/module-syntax.js';

type MessageId = 'eventTypeWithoutContextPrefix';

const KERNEL = '@tactical-ddd/core';
const EVENT_TYPE = 'DomainEvent';

export const eventTypePrefixed = createRule<[], MessageId>({
  name: 'event-type-prefixed',
  meta: {
    type: 'problem',
    docs: {
      description:
        "Require the `type` of a `DomainEvent` declared in a context's contracts library to start with `<context>.`.",
      record: 'TD-0022',
    },
    schema: [],
    messages: {
      eventTypeWithoutContextPrefix: {
        record: 'TD-0022',
        reason:
          "fact type '{{type}}' does not start with its context prefix '{{context}}.'",
        destination:
          "name it '{{context}}.<PastTenseFact>' as the event generator writes it in libs/<context>/contracts/src/lib/events/",
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (
      file.kind !== 'library' ||
      file.layer !== 'contracts' ||
      file.scope !== 'context' ||
      file.context === undefined ||
      !file.isSource ||
      file.isSpec ||
      file.isEslintConfig
    ) {
      return {};
    }
    const contextName = file.context;
    const prefix = `${contextName}.`;
    let eventNames: ReadonlySet<string> = new Set();

    return {
      Program(program) {
        eventNames = localNamesOf(program, EVENT_TYPE, (source) =>
          isPackage(source, KERNEL),
        );
      },
      TSTypeReference(node) {
        if (
          node.typeName.type !== AST_NODE_TYPES.Identifier ||
          !eventNames.has(node.typeName.name)
        ) {
          return;
        }
        const first = node.typeArguments?.params[0];
        if (
          first === undefined ||
          first.type !== AST_NODE_TYPES.TSLiteralType ||
          first.literal.type !== AST_NODE_TYPES.Literal ||
          typeof first.literal.value !== 'string'
        ) {
          return;
        }
        const type = first.literal.value;
        if (type.startsWith(prefix)) return;
        context.report({
          node: first,
          messageId: 'eventTypeWithoutContextPrefix',
          data: { type, context: contextName },
        });
      },
    };
  },
});
