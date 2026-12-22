/**
 * The harness every rule of this plugin is written with.
 *
 * A rule declares its messages as `{ record, reason, destination }` and its
 * docs as `{ description, record }`; `createRule` turns each message into the
 * TD-0028 shape `<record id>: <what is wrong> — <where the code goes, or which
 * generator writes it>` through `ruleMessage`, and points `meta.docs.url` at
 * the published page of the cited record through `recordUrl`. A rule never
 * writes a message string or a url itself, so a report whose text carries no
 * `TD-` id, or names two records, cannot be built (TD-0028, Signals #9).
 *
 * The file imports only `@typescript-eslint/utils` (ADR-0013).
 */
import { ESLintUtils, type TSESLint } from '@typescript-eslint/utils';

/**
 * Every record of `packages/nx/adr`, by id, with the slug of its file name
 * (`TD-NNNN-<slug>.md`). `test/rule-harness.spec.ts` checks the list against
 * the directory, both ways.
 */
export const RECORD_SLUGS = {
  'TD-0001': 'contracts-contain-types-only',
  'TD-0002': 'facade-is-the-only-public-surface',
  'TD-0003': 'cross-domain-through-contracts',
  'TD-0004': 'inward-dependencies-inside-core',
  'TD-0005': 'shared-kernel-stays-business-agnostic',
  'TD-0006': 'boundaries-enforced-by-tags',
  'TD-0007': 'generators-own-scaffolding',
  'TD-0008': 'value-and-freshness-are-one-state',
  'TD-0009': 'notifications-go-to-the-bus',
  'TD-0010': 'commands-return-no-data',
  'TD-0011': 'one-primitive-per-concept',
  'TD-0012': 'what-a-repository-is',
  'TD-0013': 'aggregate-is-the-unit-of-change',
  'TD-0014': 'the-bus-carries-facts-only',
  'TD-0015': 'announcing-is-not-part-of-the-write',
  'TD-0016': 'one-resolver-per-endpoint',
  'TD-0017': 'inversify-is-the-container',
  'TD-0018': 'only-the-composition-root-depends-on-core-and-infrastructure',
  'TD-0019': 'libraries-are-organised-by-bounded-context',
  'TD-0020': 'platform-specific-layers-are-separate-libraries',
  'TD-0021': 'platform-boundaries-are-tag-rules',
  'TD-0022': 'one-event-bus-per-composition-root',
  'TD-0023': 'a-files-role-is-in-its-name',
  'TD-0024': 'a-contexts-ports-live-in-its-ports-library',
  'TD-0025': 'a-port-and-its-adapter-have-one-placement-table',
  'TD-0026': 'the-shared-kernel-scaffolds-a-fetch-http-transport',
  'TD-0027':
    'the-http-boundary-interceptors-by-multi-binding-and-one-http-error',
  'TD-0028': 'a-signal-one-file-decides-is-a-lint-rule',
  'TD-0029': 'the-workspace-check-reports-what-one-file-cannot-decide',
} as const;

export type RecordId = keyof typeof RECORD_SLUGS;

const RECORD_ID = /^TD-\d{4}$/;
const ANY_RECORD_ID = /TD-\d{4}/;
const SEPARATOR = ' — ';

/** Base of the published record pages: the records as they sit on `main`. */
const RECORDS_BASE_URL =
  'https://github.com/kayun/tactical-ddd/blob/main/packages/nx/adr';

export function isRecordId(value: string): value is RecordId {
  return Object.hasOwn(RECORD_SLUGS, value);
}

/** The published page of a record; the only place a docs url is built. */
export function recordUrl(record: RecordId): string {
  return `${RECORDS_BASE_URL}/${record}-${RECORD_SLUGS[record]}.md`;
}

function checkedPart(part: 'reason' | 'destination', value: string): string {
  const trimmed = value.trim();
  if (trimmed === '') {
    throw new Error(`A rule message needs a non-empty ${part}.`);
  }
  if (ANY_RECORD_ID.test(trimmed)) {
    throw new Error(
      `A rule message cites one record: its ${part} names another ("${trimmed}").`,
    );
  }
  if (trimmed.includes(SEPARATOR)) {
    throw new Error(
      `A rule message's ${part} may not contain "${SEPARATOR}", which separates the reason from the destination ("${trimmed}").`,
    );
  }
  return trimmed;
}

/**
 * Builds a message in the TD-0028 shape
 * `<record id>: <what is wrong> — <where the code goes, or which generator
 * writes it>`. Throws when `record` is not exactly one known `TD-NNNN` id, or
 * when the reason or the destination is empty, names a record of its own or
 * contains the separator. The parameters are plain strings so that bad input
 * is rejected at run time, not only by the compiler.
 */
export function ruleMessage(
  record: string,
  reason: string,
  destination: string,
): string {
  if (!RECORD_ID.test(record)) {
    throw new Error(
      `A rule message cites exactly one record id (TD-NNNN), got "${record}".`,
    );
  }
  if (!isRecordId(record)) {
    throw new Error(
      `A rule message cites a record of packages/nx/adr; "${record}" is not one.`,
    );
  }
  return `${record}: ${checkedPart('reason', reason)}${SEPARATOR}${checkedPart(
    'destination',
    destination,
  )}`;
}

/** What a rule declares for one `messageId`. */
export interface RuleMessageSpec {
  readonly record: RecordId;
  readonly reason: string;
  readonly destination: string;
}

/** The plugin's own docs field: the record whose page `meta.docs.url` is. */
export interface TacticalDddDocs {
  readonly record: RecordId;
}

export interface RuleDocs extends TacticalDddDocs {
  readonly description: string;
}

/** The input of `createRule`: a `RuleCreator` rule whose messages are specs. */
export type RuleDefinition<
  Options extends readonly unknown[],
  MessageIds extends string,
> = Omit<
  ESLintUtils.RuleWithMetaAndName<Options, MessageIds, TacticalDddDocs>,
  'meta'
> & {
  readonly meta: Omit<
    ESLintUtils.NamedCreateRuleMeta<MessageIds, TacticalDddDocs, Options>,
    'docs' | 'messages'
  > & {
    readonly docs: RuleDocs;
    readonly messages: Readonly<Record<MessageIds, RuleMessageSpec>>;
  };
};

export type TacticalDddRule<
  Options extends readonly unknown[],
  MessageIds extends string,
> = TSESLint.RuleModule<MessageIds, Options, TacticalDddDocs> & {
  readonly name: string;
};

function buildMessages(
  ruleName: string,
  specs: Readonly<Record<string, RuleMessageSpec>>,
): Record<string, string> {
  const messages: Record<string, string> = {};
  for (const [messageId, spec] of Object.entries(specs)) {
    try {
      messages[messageId] = ruleMessage(
        spec.record,
        spec.reason,
        spec.destination,
      );
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`Rule "${ruleName}", message "${messageId}": ${detail}`, {
        cause: error,
      });
    }
  }
  return messages;
}

/**
 * Creates a rule of this plugin: every message goes through `ruleMessage`, and
 * `meta.docs.url` is the page of `meta.docs.record`.
 */
export function createRule<
  Options extends readonly unknown[],
  MessageIds extends string,
>({
  meta,
  ...rule
}: RuleDefinition<Options, MessageIds>): TacticalDddRule<Options, MessageIds> {
  const messages: Record<MessageIds, string> = buildMessages(
    rule.name,
    meta.messages,
  );
  const creator = ESLintUtils.RuleCreator<TacticalDddDocs>(() =>
    recordUrl(meta.docs.record),
  );
  return creator<Options, MessageIds>({
    ...rule,
    meta: { ...meta, docs: { ...meta.docs }, messages },
  });
}
