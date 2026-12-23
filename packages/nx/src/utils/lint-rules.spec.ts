import {
  LAYERS_BY_RULE_KEY,
  LINT_LAYERS,
  PLUGIN_NAMESPACE,
  PLUGIN_PACKAGE,
  lintLayerOfTags,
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

  describe('lintLayerOfTags', () => {
    const libraryLayers = LINT_LAYERS.filter(
      (layer) => layer !== 'application',
    );

    it.each(libraryLayers.map((layer) => [layer]))(
      'maps type:%s to its layer',
      (layer) => {
        expect(lintLayerOfTags([`type:${layer}`])).toBe(layer);
      },
    );

    it('maps type:app to the application', () => {
      expect(lintLayerOfTags(['type:app'])).toBe('application');
    });

    it('gives undefined for type:testing', () => {
      expect(lintLayerOfTags(['type:testing'])).toBeUndefined();
    });

    it('gives undefined for an untagged project', () => {
      expect(lintLayerOfTags([])).toBeUndefined();
    });

    it('gives undefined without a type tag', () => {
      expect(lintLayerOfTags(['scope:shared'])).toBeUndefined();
    });

    it('gives undefined for an unknown type tag', () => {
      expect(lintLayerOfTags(['type:foo'])).toBeUndefined();
      expect(lintLayerOfTags(['type:application'])).toBeUndefined();
    });

    it('ignores scope, domain and platform tags beside the type tag', () => {
      expect(
        lintLayerOfTags(['scope:domain', 'domain:orders', 'type:core']),
      ).toBe('core');
      expect(
        lintLayerOfTags([
          'scope:domain',
          'domain:orders',
          'type:features',
          'platform:web',
        ]),
      ).toBe('features');
      expect(
        lintLayerOfTags([
          'scope:shared',
          'type:infrastructure',
          'platform:node',
        ]),
      ).toBe('infrastructure');
      expect(lintLayerOfTags(['type:app', 'platform:web'])).toBe('application');
    });

    it('reaches every layer of the table from some type tag', () => {
      const reached = new Set(
        [...libraryLayers.map((layer) => `type:${layer}`), 'type:app'].map(
          (tag) => lintLayerOfTags([tag]),
        ),
      );
      expect(reached).toEqual(new Set(LINT_LAYERS));
    });
  });
});
