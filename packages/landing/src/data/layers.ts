/**
 * The import matrix of the landing page: which `type:*` library may import
 * which. The rows mirror `DEP_CONSTRAINTS` and `APP_DEP_CONSTRAINT` of
 * `packages/nx/src/generators/init/module-boundaries.ts`; `landing.spec.ts`
 * fails when they drift apart.
 */
export const LAYER_COLUMNS = [
  'contracts',
  'ports',
  'utils',
  'core',
  'infrastructure',
  'ui',
  'features',
  'testing',
] as const;

export type LayerColumn = (typeof LAYER_COLUMNS)[number];
export type LayerRow = LayerColumn | 'app';

export const LAYER_RULES: Record<LayerRow, readonly LayerColumn[]> = {
  contracts: ['contracts'],
  ports: ['contracts', 'ports'],
  utils: ['contracts', 'utils'],
  core: ['contracts', 'utils', 'ports', 'core'],
  infrastructure: ['contracts', 'utils', 'ports', 'infrastructure'],
  ui: ['contracts', 'utils', 'ui'],
  features: ['contracts', 'utils', 'ui', 'testing', 'features'],
  testing: [
    'contracts',
    'utils',
    'ports',
    'infrastructure',
    'core',
    'ui',
    'testing',
  ],
  app: [
    'contracts',
    'utils',
    'ports',
    'infrastructure',
    'core',
    'ui',
    'features',
    'testing',
  ],
};

/**
 * Forbidden pairs the page marks with a cross: the domain is reached through
 * its facade only (TD-0017, TD-0018).
 */
export const KEY_PROHIBITIONS: ReadonlySet<string> = new Set([
  'features>core',
  'features>infrastructure',
  'core>infrastructure',
  'ui>core',
]);

export const LAYER_ROWS = Object.keys(LAYER_RULES) as LayerRow[];

/** The CSS custom property holding the text colour of a layer. */
export function layerColor(layer: LayerRow | string): string {
  return `var(--td-layer-${layer})`;
}
