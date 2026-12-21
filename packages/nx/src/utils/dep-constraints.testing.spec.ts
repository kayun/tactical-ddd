import {
  depConstraintsOf,
  normaliseEslintConfig,
} from './dep-constraints.testing';

describe('dep-constraints.testing', () => {
  describe('normaliseEslintConfig', () => {
    it('drops whitespace, quotes bare keys, unifies quotes and drops trailing commas', () => {
      expect(
        normaliseEslintConfig(`{
  sourceTag: 'type:core',
  "onlyDependOnLibsWithTags": ['type:contracts', "type:utils",],
}`),
      ).toBe(
        '{"sourceTag":"type:core","onlyDependOnLibsWithTags":["type:contracts","type:utils"]}',
      );
    });
  });

  describe('depConstraintsOf', () => {
    const config = `export default [
  {
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        {
          depConstraints: [
            { sourceTag: '*', onlyDependOnLibsWithTags: ['*'] },
            {
              sourceTag: 'type:core',
              onlyDependOnLibsWithTags: ['type:contracts', 'type:core',],
            },
            { "sourceTag": "type:ports", "onlyDependOnLibsWithTags": ["type:contracts"] },
            { sourceTag: 'type:ports', notDependOnLibsWithTags: ['type:core'] },
          ],
        },
      ],
    },
  },
];
`;

    it('parses an entry written with single quotes, bare keys and a trailing comma', () => {
      expect(depConstraintsOf(config, 'type:core')).toEqual([
        {
          sourceTag: 'type:core',
          onlyDependOnLibsWithTags: ['type:contracts', 'type:core'],
        },
      ]);
    });

    it('returns every entry of a tag in order, double-quoted ones included', () => {
      expect(depConstraintsOf(config, 'type:ports')).toEqual([
        {
          sourceTag: 'type:ports',
          onlyDependOnLibsWithTags: ['type:contracts'],
        },
        { sourceTag: 'type:ports', notDependOnLibsWithTags: ['type:core'] },
      ]);
    });

    it('matches the * tag literally', () => {
      expect(depConstraintsOf(config, '*')).toEqual([
        { sourceTag: '*', onlyDependOnLibsWithTags: ['*'] },
      ]);
    });

    it('returns [] for an absent tag', () => {
      expect(depConstraintsOf(config, 'type:app')).toEqual([]);
      expect(depConstraintsOf(config, 'type:.*')).toEqual([]);
    });
  });
});
