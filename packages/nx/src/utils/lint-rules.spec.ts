import {
  LAYERS_BY_RULE_KEY,
  LINT_LAYERS,
  PLUGIN_NAMESPACE,
  PLUGIN_PACKAGE,
  ruleKeysFor,
} from './lint-rules';

describe('lint-rules', () => {
  it('names the plugin package under the plugin namespace', () => {
    expect(PLUGIN_PACKAGE).toBe(`${PLUGIN_NAMESPACE}/eslint-plugin`);
  });

  it('has at least one layer', () => {
    expect(LINT_LAYERS.length).toBeGreaterThan(0);
  });

  describe.each(LINT_LAYERS.map((layer) => [layer]))('layer %s', (layer) => {
    const keys = ruleKeysFor(layer);

    it('yields at least one key', () => {
      expect(keys.length).toBeGreaterThan(0);
    });

    it('yields the keys sorted and without duplicates', () => {
      expect([...keys]).toEqual([...keys].sort());
      expect(new Set(keys).size).toBe(keys.length);
    });

    it('prefixes every key with the plugin namespace', () => {
      for (const key of keys) {
        expect(key.startsWith(`${PLUGIN_NAMESPACE}/`)).toBe(true);
        expect(key.length).toBeGreaterThan(PLUGIN_NAMESPACE.length + 1);
      }
    });

    it('yields only keys whose rule lists the layer', () => {
      for (const key of keys) {
        expect(LAYERS_BY_RULE_KEY.get(key)).toContain(layer);
      }
    });

    it('yields every key whose rule lists the layer', () => {
      const expected = [...LAYERS_BY_RULE_KEY]
        .filter(([, layers]) => layers.includes(layer))
        .map(([key]) => key);
      expect(new Set(keys)).toEqual(new Set(expected));
    });
  });

  it('reaches every rule-table row from some layer', () => {
    const union = new Set(LINT_LAYERS.flatMap((layer) => ruleKeysFor(layer)));
    expect(union).toEqual(new Set(LAYERS_BY_RULE_KEY.keys()));
    expect(LAYERS_BY_RULE_KEY.size).toBeGreaterThan(0);
  });

  it('lists only known layers for each rule key', () => {
    for (const layers of LAYERS_BY_RULE_KEY.values()) {
      expect(layers.length).toBeGreaterThan(0);
      for (const layer of layers) {
        expect(LINT_LAYERS).toContain(layer);
      }
    }
  });
});
