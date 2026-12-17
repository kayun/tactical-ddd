import {
  APP_DEP_CONSTRAINT,
  DEP_CONSTRAINTS,
  PLATFORM_DEP_CONSTRAINTS,
  type DepConstraint,
} from './module-boundaries';
import { LibraryType } from '../../types';

const entryFor = (sourceTag: string): DepConstraint | undefined =>
  DEP_CONSTRAINTS.find((constraint) => constraint.sourceTag === sourceTag);

describe('DEP_CONSTRAINTS (TD-0018)', () => {
  it('lets core reach contracts, utils and core only', () => {
    expect(entryFor('type:core')?.onlyDependOnLibsWithTags).toEqual([
      'type:contracts',
      'type:utils',
      'type:core',
    ]);
  });

  it('lets features reach contracts, utils, ui, testing and features only', () => {
    expect(entryFor('type:features')?.onlyDependOnLibsWithTags).toEqual([
      'type:contracts',
      'type:utils',
      'type:ui',
      'type:testing',
      'type:features',
    ]);
  });

  it('keeps infrastructure out of core and features, and core out of features', () => {
    expect(entryFor('type:core')?.onlyDependOnLibsWithTags).not.toContain(
      LibraryType.Infrastructure,
    );
    expect(entryFor('type:features')?.onlyDependOnLibsWithTags).not.toContain(
      LibraryType.Infrastructure,
    );
    expect(entryFor('type:features')?.onlyDependOnLibsWithTags).not.toContain(
      LibraryType.Core,
    );
  });

  it('lists type:core as a target only for type:app and type:testing (besides core itself)', () => {
    const sources = DEP_CONSTRAINTS.filter(
      (constraint) =>
        constraint.sourceTag !== LibraryType.Core &&
        constraint.onlyDependOnLibsWithTags?.includes(LibraryType.Core),
    ).map((constraint) => constraint.sourceTag);

    expect(new Set(sources)).toEqual(new Set(['type:app', 'type:testing']));
  });

  it('carries the type:app entry exactly as TD-0018 shows it', () => {
    expect(DEP_CONSTRAINTS).toContain(APP_DEP_CONSTRAINT);
    expect(APP_DEP_CONSTRAINT).toEqual({
      sourceTag: 'type:app',
      onlyDependOnLibsWithTags: [
        'type:contracts',
        'type:utils',
        'type:infrastructure',
        'type:core',
        'type:ui',
        'type:features',
        'type:testing',
      ],
    });
    expect(APP_DEP_CONSTRAINT.onlyDependOnLibsWithTags).not.toContain(
      'type:app',
    );
  });

  it('has one entry per source tag', () => {
    const tags = DEP_CONSTRAINTS.map((constraint) => constraint.sourceTag);

    expect(new Set(tags).size).toBe(tags.length);
  });

  it('holds no platform entry — those are added only when missing', () => {
    expect(
      DEP_CONSTRAINTS.filter((constraint) =>
        constraint.sourceTag.startsWith('platform:'),
      ),
    ).toEqual([]);
  });
});

describe('PLATFORM_DEP_CONSTRAINTS (TD-0021)', () => {
  it('holds the three platform exclusions exactly as TD-0021 writes them', () => {
    expect(PLATFORM_DEP_CONSTRAINTS).toEqual([
      {
        sourceTag: 'platform:web',
        notDependOnLibsWithTags: ['platform:node', 'platform:native'],
      },
      {
        sourceTag: 'platform:native',
        notDependOnLibsWithTags: ['platform:node', 'platform:web'],
      },
      {
        sourceTag: 'platform:node',
        notDependOnLibsWithTags: ['platform:web', 'platform:native'],
      },
    ]);
  });

  it('writes no onlyDependOnLibsWithTags and no bannedExternalImports', () => {
    for (const constraint of PLATFORM_DEP_CONSTRAINTS) {
      expect(constraint).not.toHaveProperty('onlyDependOnLibsWithTags');
      expect(constraint).not.toHaveProperty('bannedExternalImports');
    }
  });
});
