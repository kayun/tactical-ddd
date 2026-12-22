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
 * This is the one text of the table (ADR-0025): the plugin exports it through
 * `./rule-table`, and `packages/nx/src/utils/lint-rules.ts` imports it from
 * there to derive each layer's keys (TD-0007). The module is plain data and
 * imports types only, so loading it never loads ESLint. `rule-table.spec.ts`
 * checks it against the rules both ways.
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

export const RULE_TABLE: Readonly<Record<string, RuleTableRow>> = {
  'bind-own-facade-only': {
    cites: [{ record: 'TD-0017', signals: [4] }],
    layers: [
      'contracts',
      'ports',
      'core',
      'ui',
      'features',
      'infrastructure',
      'utils',
    ],
  },
  'config-port-bound-by-root': {
    cites: [
      { record: 'TD-0025', signals: [6] },
      { record: 'TD-0005', signals: [6] },
    ],
    layers: [
      'contracts',
      'ports',
      'core',
      'ui',
      'features',
      'infrastructure',
      'utils',
    ],
  },
  'container-in-composition-root-only': {
    cites: [{ record: 'TD-0017', signals: [1] }],
    layers: [
      'contracts',
      'ports',
      'core',
      'ui',
      'features',
      'infrastructure',
      'utils',
      'application',
    ],
  },
  'contracts-types-only': {
    cites: [
      { record: 'TD-0001', signals: [1, 2, 3, 4] },
      { record: 'TD-0011', signals: [7] },
      { record: 'TD-0017', signals: [6] },
    ],
    layers: ['contracts'],
  },
  'core-barrel-exports-the-module': {
    cites: [
      { record: 'TD-0002', signals: [4] },
      { record: 'TD-0017', signals: [3] },
      { record: 'TD-0027', signals: [4] },
    ],
    layers: ['core'],
  },
  'domain-imports-kernel-only': {
    cites: [{ record: 'TD-0004', signals: [2] }],
    layers: ['core'],
  },
  'domain-throws-domain-error': {
    cites: [{ record: 'TD-0011', signals: [4] }],
    layers: ['core'],
  },
  'event-bus-reports-errors': {
    cites: [{ record: 'TD-0022', signals: [4] }],
    layers: [
      'contracts',
      'ports',
      'core',
      'ui',
      'features',
      'infrastructure',
      'utils',
      'application',
    ],
  },
  'event-type-prefixed': {
    cites: [{ record: 'TD-0022', signals: [6] }],
    layers: ['contracts'],
  },
  'facade-is-a-type-alias': {
    cites: [{ record: 'TD-0002', signals: [6] }],
    layers: ['contracts'],
  },
  'facade-role-without-token': {
    cites: [{ record: 'TD-0002', signals: [6] }],
    layers: ['contracts'],
  },
  'http-transport-in-shared-infrastructure': {
    cites: [{ record: 'TD-0026', signals: [1] }],
    layers: ['core', 'infrastructure'],
  },
  'inject-every-constructor-parameter': {
    cites: [{ record: 'TD-0017', signals: [5] }],
    layers: ['core'],
  },
  'interceptors-bound-by-the-module': {
    cites: [{ record: 'TD-0027', signals: [3] }],
    layers: [
      'contracts',
      'ports',
      'core',
      'ui',
      'features',
      'infrastructure',
      'utils',
      'application',
    ],
  },
  'loadable-by-constructors': {
    cites: [{ record: 'TD-0008', signals: [4] }],
    layers: ['core', 'ui', 'features', 'infrastructure', 'utils'],
  },
  'module-spec-loads-its-sibling': {
    cites: [{ record: 'TD-0017', signals: [17] }],
    layers: [
      'contracts',
      'ports',
      'core',
      'ui',
      'features',
      'infrastructure',
      'utils',
    ],
  },
  'no-boundary-rule-disable': {
    cites: [
      { record: 'TD-0006', signals: [2] },
      { record: 'TD-0021', signals: [3] },
    ],
    layers: [
      'contracts',
      'ports',
      'core',
      'ui',
      'features',
      'infrastructure',
      'utils',
      'application',
    ],
  },
  'no-bus-in-repository': {
    cites: [{ record: 'TD-0015', signals: [1] }],
    layers: ['core', 'infrastructure'],
  },
  'no-bus-subclass': {
    cites: [{ record: 'TD-0022', signals: [5] }],
    layers: [
      'contracts',
      'ports',
      'core',
      'ui',
      'features',
      'infrastructure',
      'utils',
      'application',
    ],
  },
  'no-config-port-in-contracts': {
    cites: [{ record: 'TD-0017', signals: [7] }],
    layers: ['contracts'],
  },
  'no-container-in-features': {
    cites: [{ record: 'TD-0017', signals: [2] }],
    layers: ['features'],
  },
  'no-dev-time-import': {
    cites: [
      { record: 'TD-0007', signals: [1] },
      { record: 'TD-0028', signals: [8] },
    ],
    layers: [
      'contracts',
      'ports',
      'core',
      'ui',
      'features',
      'infrastructure',
      'utils',
      'application',
    ],
  },
  'no-explicit-injection-type': {
    cites: [{ record: 'TD-0017', signals: [10] }],
    layers: ['ui', 'features', 'application'],
  },
  'no-facade-in-use-case': {
    cites: [{ record: 'TD-0002', signals: [5] }],
    layers: ['core'],
  },
  'no-foreign-event-emitter': {
    cites: [{ record: 'TD-0022', signals: [9] }],
    layers: ['contracts', 'core'],
  },
  'no-http-error-in-application': {
    cites: [
      { record: 'TD-0027', signals: [5] },
      { record: 'TD-0016', signals: [4] },
    ],
    layers: ['core'],
  },
  'no-http-in-start-hook': {
    cites: [
      { record: 'TD-0017', signals: [13] },
      { record: 'TD-0027', signals: [2] },
    ],
    layers: ['core'],
  },
  'no-inline-disable': {
    cites: [{ record: 'TD-0028', signals: [1] }],
    layers: [
      'contracts',
      'ports',
      'core',
      'ui',
      'features',
      'infrastructure',
      'utils',
      'application',
    ],
  },
  'no-lifecycle-on-facade': {
    cites: [{ record: 'TD-0017', signals: [12] }],
    layers: ['contracts'],
  },
  'no-platform-reexport': {
    cites: [{ record: 'TD-0020', signals: [6] }],
    layers: ['infrastructure'],
  },
  'no-reflect-metadata': {
    cites: [{ record: 'TD-0017', signals: [8] }],
    layers: [
      'contracts',
      'ports',
      'core',
      'ui',
      'features',
      'infrastructure',
      'utils',
      'application',
    ],
  },
  'no-resolver-port-outside-core': {
    cites: [{ record: 'TD-0025', signals: [3] }],
    layers: ['contracts', 'ports'],
  },
  'no-runtime-platform-switch': {
    cites: [{ record: 'TD-0020', signals: [9] }],
    layers: ['ui', 'features'],
  },
  'no-testing-import-in-source': {
    cites: [{ record: 'TD-0023', signals: [7] }],
    layers: [
      'contracts',
      'ports',
      'core',
      'ui',
      'features',
      'infrastructure',
      'utils',
      'application',
    ],
  },
  'no-use-case-in-adapter': {
    cites: [{ record: 'TD-0004', signals: [5] }],
    layers: ['core'],
  },
  'one-event-bus': {
    cites: [{ record: 'TD-0022', signals: [1, 2, 3] }],
    layers: [
      'contracts',
      'ports',
      'core',
      'ui',
      'features',
      'infrastructure',
      'utils',
      'application',
    ],
  },
  'platform-free-layers': {
    cites: [
      { record: 'TD-0020', signals: [5, 10] },
      { record: 'TD-0004', signals: [6] },
      { record: 'TD-0025', signals: [4] },
      { record: 'TD-0026', signals: [2] },
    ],
    layers: ['contracts', 'ports', 'core', 'infrastructure'],
  },
  'ports-types-only': {
    cites: [
      { record: 'TD-0024', signals: [6] },
      { record: 'TD-0017', signals: [6] },
    ],
    layers: ['ports'],
  },
  'token-key-names-its-owner': {
    cites: [{ record: 'TD-0017', signals: [14] }],
    layers: ['contracts', 'ports', 'core', 'infrastructure'],
  },
  'token-typed-as-service-token': {
    cites: [{ record: 'TD-0017', signals: [9] }],
    layers: ['contracts', 'ports', 'core', 'infrastructure'],
  },
  'transport-bound-by-root': {
    cites: [{ record: 'TD-0026', signals: [4] }],
    layers: [
      'contracts',
      'ports',
      'core',
      'ui',
      'features',
      'infrastructure',
      'utils',
      'application',
    ],
  },
};
