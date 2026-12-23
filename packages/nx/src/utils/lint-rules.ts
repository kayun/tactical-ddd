/**
 * The `@tactical-ddd/*` lint keys each layer's config block gets.
 *
 * The plugin's rule table (`RULE_LAYERS`, `RULE_TABLE`) is the one text of
 * which rule is enabled in which layer (ADR-0025); this module is the only
 * file of `packages/nx/src` that imports it, and it only derives what the
 * generators need from it (TD-0007, TD-0028). It holds no key or layer
 * literal of its own.
 */
import {
  RULE_LAYERS,
  RULE_TABLE,
} from '@tactical-ddd/eslint-plugin/rule-table';

/** The npm package a scaffolded workspace installs the rules from. */
export const PLUGIN_PACKAGE = '@tactical-ddd/eslint-plugin';

/** The plugin namespace every rule key starts with (TD-0028). */
export const PLUGIN_NAMESPACE = '@tactical-ddd';

/** A library layer, or the application, that a rule key can go into. */
export type LintLayer = (typeof RULE_LAYERS)[number];

/** Every layer of the rule table, in the table's order. */
export const LINT_LAYERS: readonly LintLayer[] = RULE_LAYERS;

function ruleKey(rule: string): string {
  return `${PLUGIN_NAMESPACE}/${rule}`;
}

/** The layers each rule key is enabled in, one entry per rule-table row. */
export const LAYERS_BY_RULE_KEY: ReadonlyMap<string, readonly LintLayer[]> =
  new Map(
    Object.entries(RULE_TABLE).map(([rule, row]) => [
      ruleKey(rule),
      row.layers,
    ]),
  );

/** The `@tactical-ddd/<rule>` keys enabled in `layer`, sorted. */
export function ruleKeysFor(layer: LintLayer): readonly string[] {
  return Object.entries(RULE_TABLE)
    .filter(([, row]) => row.layers.includes(layer))
    .map(([rule]) => ruleKey(rule))
    .sort();
}
