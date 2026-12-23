/**
 * The `@tactical-ddd/*` lint keys each layer's config block gets.
 *
 * The plugin's rule table (`RULE_LAYERS`, `RULE_TABLE`) is the one text of
 * which rule is enabled in which layer (ADR-0025); this module is the only
 * file of `packages/nx/src` that imports it, and it only derives what the
 * generators need from it (TD-0007, TD-0028). It holds no key or layer
 * literal of its own. It also maps a project's `type:*` tag to its lint layer.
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

/** The `type:*` tag of an application project (CLAUDE.md §4). */
const APP_TYPE_TAG = 'type:app';

/** The lint layer of each accepted `type:*` tag, derived from the table. */
const LAYER_BY_TYPE_TAG: ReadonlyMap<string, LintLayer> = new Map(
  LINT_LAYERS.map((layer): [string, LintLayer] => [
    layer === 'application' ? APP_TYPE_TAG : `type:${layer}`,
    layer,
  ]),
);

/**
 * The lint layer of a project, read from its `type:*` tag (CLAUDE.md §4).
 *
 * `type:<layer>` gives that layer of the rule table (ADR-0025); `type:app`
 * gives `'application'`, the composition-root block (TD-0028). Any other tag
 * (`type:testing`, an unknown `type:*`, `scope:*`, `domain:*`, `platform:*`)
 * is ignored; when no tag maps to a layer the result is `undefined`. With
 * several mapping tags the first one wins.
 */
export function lintLayerOfTags(
  tags: readonly string[],
): LintLayer | undefined {
  for (const tag of tags) {
    const layer = LAYER_BY_TYPE_TAG.get(tag);
    if (layer !== undefined) {
      return layer;
    }
  }
  return undefined;
}
