/**
 * Which records each rule cites and which layers it is enabled in.
 *
 * One row per rule of the plugin's `rules`, keyed by the bare rule name (the
 * id without `@tactical-ddd/`). A row lists the records the rule cites, each
 * with the numbers of the Signals bullets it enforces (TD-0028: a rule cites
 * bullets, not whole records); the first citation is the record of the rule's
 * `meta.docs.record`. `layers` is where the rule's key goes: the block of a
 * library of that layer, or the application's (TD-0028, "a rule key goes into
 * the config block of the library it applies to").
 *
 * This is plain data: A4.7 copies it into `packages/nx/src/utils/lint-rules.ts`,
 * from which the generators derive each layer's keys (TD-0007). Keep the
 * literal free of spreads, computed keys, functions and value imports, so the
 * copy can be compared with it as text. `rule-table.spec.ts` checks it against
 * the rules both ways.
 */
import type { RecordId } from './utils/create-rule.js';
import type { Layer } from './utils/file-path.js';

/** A library layer (`LAYERS` of `utils/file-path.ts`) or the application. */
export type RuleLayer = Layer | 'application';

export const RULE_LAYERS = [
  'contracts',
  'ports',
  'core',
  'ui',
  'features',
  'infrastructure',
  'utils',
  'application',
] as const satisfies readonly RuleLayer[];

export interface RuleCitation {
  readonly record: RecordId;
  /** The numbers (1-based) of the record's Signals bullets the rule enforces. */
  readonly signals: readonly number[];
}

export interface RuleTableRow {
  readonly cites: readonly RuleCitation[];
  readonly layers: readonly RuleLayer[];
}

export const RULE_TABLE: Readonly<Record<string, RuleTableRow>> = {};
