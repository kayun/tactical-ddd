import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { LibraryPlatform, LibraryScope, LibraryType } from '../../types';
import {
  BASELINE_DEP_CONSTRAINTS,
  domainDepConstraint,
} from '../init/module-boundaries';
import { GUIDE_END, GUIDE_START, digest } from './guide-stamp';
import {
  LAYER_FACTS,
  allowedImports,
  libraryLayer,
  librarySection,
  type LibraryLayer,
  type LibraryLayerId,
} from './library-guide';

const VERSION = '9.9.9';
const GUIDE_PATH = '../../AGENTS.md';
const DOMAIN = 'orders';
const DOMAIN_TAG = `domain:${DOMAIN}`;

/** The exact tag sets `domain.ts` and `shared-kernel.ts` write, per layer. */
const CASES: Record<
  LibraryLayerId,
  { tags: string[]; heading: string; domain: boolean }
> = {
  contracts: {
    tags: [LibraryScope.Domain, DOMAIN_TAG, LibraryType.Contracts],
    heading: '# Contracts library',
    domain: true,
  },
  ports: {
    tags: [LibraryScope.Domain, DOMAIN_TAG, LibraryType.Ports],
    heading: '# Ports library',
    domain: true,
  },
  core: {
    tags: [LibraryScope.Domain, DOMAIN_TAG, LibraryType.Core],
    heading: '# Core library',
    domain: true,
  },
  ui: {
    tags: [
      LibraryScope.Domain,
      DOMAIN_TAG,
      LibraryType.Ui,
      LibraryPlatform.Web,
    ],
    heading: '# UI library',
    domain: true,
  },
  features: {
    tags: [
      LibraryScope.Domain,
      DOMAIN_TAG,
      LibraryType.Features,
      LibraryPlatform.Native,
    ],
    heading: '# Features library',
    domain: true,
  },
  'infrastructure-platform': {
    tags: [
      LibraryScope.Domain,
      DOMAIN_TAG,
      LibraryType.Infrastructure,
      LibraryPlatform.Web,
    ],
    heading: '# Infrastructure library',
    domain: true,
  },
  'shared-contracts': {
    tags: [LibraryScope.Shared, LibraryType.Contracts],
    heading: '# Shared contracts library',
    domain: false,
  },
  'shared-infrastructure': {
    tags: [LibraryScope.Shared, LibraryType.Infrastructure],
    heading: '# Shared infrastructure library',
    domain: false,
  },
  'shared-infrastructure-platform': {
    tags: [
      LibraryScope.Shared,
      LibraryType.Infrastructure,
      LibraryPlatform.Node,
    ],
    heading: '# Shared platform infrastructure library',
    domain: false,
  },
  'shared-ui-platform': {
    tags: [LibraryScope.Shared, LibraryType.Ui, LibraryPlatform.Web],
    heading: '# Shared platform UI library',
    domain: false,
  },
  'shared-utils': {
    tags: [LibraryScope.Shared, LibraryType.Utils],
    heading: '# Shared utils library',
    domain: false,
  },
};

const LAYER_IDS = Object.keys(CASES) as LibraryLayerId[];

function layerOf(id: LibraryLayerId): LibraryLayer {
  const layer = libraryLayer(CASES[id].tags);
  if (layer === null) {
    throw new Error(`no layer for ${id}`);
  }
  return layer;
}

/** The lines strictly between the two markers. */
function bodyLines(section: string): string[] {
  return section.split('\n').slice(1, -1);
}

describe('libraryLayer', () => {
  it.each(LAYER_IDS)('classifies the tags of a %s library', (id) => {
    expect(libraryLayer(CASES[id].tags)?.id).toBe(id);
  });

  it('keeps the platform of a platform layer', () => {
    expect(layerOf('infrastructure-platform').platform).toBe(
      LibraryPlatform.Web,
    );
    expect(layerOf('core').platform).toBeNull();
  });

  it('accepts unsuffixed ui and features without a platform tag', () => {
    expect(
      libraryLayer([LibraryScope.Domain, DOMAIN_TAG, LibraryType.Ui])?.id,
    ).toBe('ui');
  });

  it.each([
    ['an untagged project', []],
    ['an application', [LibraryType.App]],
    ['a testing library', [LibraryScope.Domain, LibraryType.Testing]],
    [
      'domain infrastructure without a platform',
      [LibraryScope.Domain, DOMAIN_TAG, LibraryType.Infrastructure],
    ],
    ['a shared ui without a platform', [LibraryScope.Shared, LibraryType.Ui]],
    [
      'two platforms',
      [
        LibraryScope.Shared,
        LibraryType.Infrastructure,
        LibraryPlatform.Web,
        LibraryPlatform.Node,
      ],
    ],
  ])('gives null for %s', (_, tags) => {
    expect(libraryLayer(tags)).toBeNull();
  });
});

describe('allowedImports', () => {
  it.each(LAYER_IDS)(
    'lists exactly the table entries matching the %s tags',
    (id) => {
      const tags = CASES[id].tags;
      const table = CASES[id].domain
        ? [...BASELINE_DEP_CONSTRAINTS, domainDepConstraint(DOMAIN)]
        : [...BASELINE_DEP_CONSTRAINTS];
      const expected = table
        .filter((entry) =>
          tags.some((tag) =>
            entry.sourceTag.endsWith('*')
              ? tag.startsWith(entry.sourceTag.slice(0, -1))
              : tag === entry.sourceTag,
          ),
        )
        .map((entry) => ({
          sourceTag: entry.sourceTag,
          only: entry.onlyDependOnLibsWithTags,
          never: entry.notDependOnLibsWithTags,
        }));

      const actual = allowedImports(layerOf(id), DOMAIN).map((rule) => ({
        sourceTag: rule.sourceTag,
        only: rule.only,
        never: rule.never,
      }));

      expect(actual).toEqual(expected);
      expect(actual.length).toBeGreaterThan(0);
    },
  );

  it('lets core reach ports but not infrastructure', () => {
    const core = allowedImports(layerOf('core'), DOMAIN).find(
      (rule) => rule.sourceTag === LibraryType.Core,
    );
    expect(core?.only).toContain(LibraryType.Ports);
    expect(core?.only).not.toContain(LibraryType.Infrastructure);
  });

  it('keeps core and ports out of features', () => {
    const features = allowedImports(layerOf('features'), DOMAIN).find(
      (rule) => rule.sourceTag === LibraryType.Features,
    );
    expect(features?.only).not.toContain(LibraryType.Core);
    expect(features?.only).not.toContain(LibraryType.Ports);
  });

  it('gives web infrastructure the platform exclusion', () => {
    const web = allowedImports(layerOf('infrastructure-platform'), DOMAIN).find(
      (rule) => rule.sourceTag === LibraryPlatform.Web,
    );
    expect(web?.never).toEqual([LibraryPlatform.Node, LibraryPlatform.Native]);
  });

  it('gives a domain layer the per-domain silo and a shared layer none', () => {
    expect(
      allowedImports(layerOf('contracts'), DOMAIN).map(
        (rule) => rule.sourceTag,
      ),
    ).toEqual([
      LibraryScope.Domain,
      LibraryScope.CrossDomain,
      LibraryType.Contracts,
      DOMAIN_TAG,
    ]);
    expect(
      allowedImports(layerOf('shared-utils')).some((rule) =>
        rule.sourceTag.startsWith('domain:'),
      ),
    ).toBe(false);
  });

  it('shows a placeholder domain when none is given', () => {
    expect(
      allowedImports(layerOf('core')).map((rule) => rule.sourceTag),
    ).toContain('domain:<name>');
  });
});

describe('LAYER_FACTS', () => {
  const generators = Object.keys(
    (
      JSON.parse(
        readFileSync(join(__dirname, '../../../generators.json'), 'utf8'),
      ) as { generators: Record<string, unknown> }
    ).generators,
  );
  const recordIds = readdirSync(join(__dirname, '../../../adr'))
    .map((file) => /^(TD-\d{4})-/.exec(file)?.[1])
    .filter((id): id is string => id !== undefined);

  it.each(LAYER_IDS)('names existing generators and records for %s', (id) => {
    const facts = LAYER_FACTS[id];
    expect(facts.generators.length).toBeGreaterThan(0);
    for (const { generator } of facts.generators) {
      expect(generators).toContain(generator);
    }
    expect(facts.records.length).toBeGreaterThanOrEqual(3);
    expect(facts.records.length).toBeLessThanOrEqual(5);
    for (const record of facts.records) {
      expect(recordIds).toContain(record);
    }
  });
});

describe('librarySection', () => {
  it.each(LAYER_IDS)('renders the %s guide', (id) => {
    const layer = layerOf(id);
    const section = librarySection(layer, {
      version: VERSION,
      guidePath: GUIDE_PATH,
      domain: DOMAIN,
    });
    const body = bodyLines(section).join('\n');

    expect(body.startsWith(CASES[id].heading)).toBe(true);
    for (const tag of CASES[id].tags) {
      expect(body).toContain(`\`${tag}\``);
    }
    for (const { generator } of LAYER_FACTS[id].generators) {
      expect(body).toContain(`nx g @tactical-ddd/nx:${generator}`);
    }
    for (const record of LAYER_FACTS[id].records) {
      expect(body).toContain(record);
    }
    for (const rule of allowedImports(layer, DOMAIN)) {
      expect(body).toContain(`- as \`${rule.sourceTag}\`:`);
      for (const tag of [...(rule.only ?? []), ...(rule.never ?? [])]) {
        expect(body).toContain(`\`${tag}\``);
      }
    }
    expect(body).toContain(`\`${GUIDE_PATH}\``);
    expect(body).not.toMatch(/<%|%>/);
  });

  it.each(LAYER_IDS)(
    'keeps the %s section at most 25 lines between the markers',
    (id) => {
      const section = librarySection(layerOf(id), {
        version: VERSION,
        guidePath: '../../../AGENTS.md',
        domain: 'a-very-long-bounded-context-name-for-the-line-limit',
      });
      expect(bodyLines(section).length).toBeLessThanOrEqual(25);
    },
  );

  it('wraps the body in the stamped markers of the root guide', () => {
    const lines = librarySection(layerOf('core'), {
      version: VERSION,
      guidePath: GUIDE_PATH,
      domain: DOMAIN,
    }).split('\n');
    const body = lines.slice(1, -1).join('\n');

    expect(lines[0].startsWith(GUIDE_START)).toBe(true);
    expect(lines[0]).toContain(`v${VERSION} ${digest(body)} layer=core`);
    expect(lines[lines.length - 1]).toBe(GUIDE_END);
  });

  it('renders deterministically', () => {
    const options = { version: VERSION, guidePath: GUIDE_PATH, domain: DOMAIN };
    const first = librarySection(layerOf('features'), options);
    const second = librarySection(layerOf('features'), options);
    const other = librarySection(layerOf('features'), {
      ...options,
      guidePath: '../../CLAUDE.md',
    });

    expect(second).toBe(first);
    expect(digest(bodyLines(second).join('\n'))).toBe(
      digest(bodyLines(first).join('\n')),
    );
    expect(first.split('\n')[0]).not.toBe(other.split('\n')[0]);
  });

  it('shows the domain placeholder when no domain is given', () => {
    expect(
      librarySection(layerOf('core'), {
        version: VERSION,
        guidePath: GUIDE_PATH,
      }),
    ).toContain('`domain:<name>`');
  });
});
