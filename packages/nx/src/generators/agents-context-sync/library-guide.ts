import { resolve } from 'path';

import { LibraryPlatform, LibraryScope, LibraryType } from '../../types';
import {
  BASELINE_DEP_CONSTRAINTS,
  domainDepConstraint,
  type DepConstraint,
} from '../init/module-boundaries';
import { readShippedFiles, stampedSection } from './guide-stamp';

/**
 * The library layers a guide is written for: one template each under
 * `library-guides/files/<id>/`, never one per library (TD-0007). A platform
 * is part of the id only where the layer exists per platform; the concrete
 * platform is rendered into the text.
 */
export type LibraryLayerId =
  | 'contracts'
  | 'ports'
  | 'core'
  | 'ui'
  | 'features'
  | 'infrastructure-platform'
  | 'shared-contracts'
  | 'shared-infrastructure'
  | 'shared-infrastructure-platform'
  | 'shared-ui-platform'
  | 'shared-utils';

export interface LibraryLayer {
  id: LibraryLayerId;
  scope: LibraryScope.Domain | LibraryScope.Shared;
  type: LibraryType;
  platform: LibraryPlatform | null;
}

/**
 * One entry of the boundary table that matches a layer's tags. Nx requires
 * every matching entry to allow an import, so they are listed one by one,
 * never merged.
 */
export interface ImportRule {
  sourceTag: string;
  only?: string[];
  never?: string[];
}

/** An element generator that writes files into a layer, with the flag that picks it. */
interface LayerGenerator {
  generator: string;
  args?: string;
}

interface LayerFacts {
  generators: LayerGenerator[];
  /** Three to five records, each matched to its own "Read it before…" scope. */
  records: string[];
}

/** The placeholder a domain layer's guide shows when no domain name is given. */
const DOMAIN_PLACEHOLDER = '<name>';

const PLUGIN = '@tactical-ddd/nx';

/**
 * Which generators write each layer's files (confirmed against each
 * generator and `generators.json`) and which records to read first.
 */
export const LAYER_FACTS: Readonly<Record<LibraryLayerId, LayerFacts>> = {
  contracts: {
    generators: [{ generator: 'domain' }, { generator: 'event' }],
    records: ['TD-0001', 'TD-0002', 'TD-0003', 'TD-0022', 'TD-0023'],
  },
  ports: {
    generators: [
      { generator: 'port', args: '--placement=ports' },
      { generator: 'port', args: '--placement=config' },
    ],
    records: ['TD-0024', 'TD-0025', 'TD-0001', 'TD-0012'],
  },
  core: {
    generators: [
      { generator: 'use-case' },
      { generator: 'port', args: '--placement=core' },
      { generator: 'adapter' },
      { generator: 'resolver' },
      { generator: 'interceptor', args: '--domain' },
      { generator: 'event', args: '--subscriber' },
    ],
    records: ['TD-0004', 'TD-0011', 'TD-0016', 'TD-0017', 'TD-0018'],
  },
  ui: {
    generators: [{ generator: 'domain', args: '--layers=ui' }],
    records: ['TD-0006', 'TD-0018', 'TD-0020', 'TD-0021'],
  },
  features: {
    generators: [{ generator: 'domain', args: '--layers=features' }],
    records: ['TD-0008', 'TD-0017', 'TD-0018', 'TD-0020'],
  },
  'infrastructure-platform': {
    generators: [{ generator: 'adapter', args: '--platform' }],
    records: ['TD-0020', 'TD-0021', 'TD-0024', 'TD-0025'],
  },
  'shared-contracts': {
    generators: [{ generator: 'shared-kernel' }],
    records: ['TD-0005', 'TD-0001', 'TD-0003', 'TD-0022'],
  },
  'shared-infrastructure': {
    generators: [{ generator: 'interceptor' }, { generator: 'shared-kernel' }],
    records: ['TD-0005', 'TD-0018', 'TD-0026', 'TD-0027'],
  },
  'shared-infrastructure-platform': {
    generators: [{ generator: 'shared-kernel', args: '--platforms' }],
    records: ['TD-0005', 'TD-0020', 'TD-0021', 'TD-0026'],
  },
  'shared-ui-platform': {
    generators: [{ generator: 'shared-kernel', args: '--platforms' }],
    records: ['TD-0005', 'TD-0020', 'TD-0021'],
  },
  'shared-utils': {
    generators: [{ generator: 'shared-kernel' }],
    records: ['TD-0005', 'TD-0003', 'TD-0006'],
  },
};

const SCOPES: readonly string[] = Object.values(LibraryScope);
const TYPES: readonly string[] = Object.values(LibraryType);
const PLATFORMS: readonly string[] = Object.values(LibraryPlatform);

function isScope(tag: string): tag is LibraryScope {
  return SCOPES.includes(tag);
}

function isType(tag: string): tag is LibraryType {
  return TYPES.includes(tag);
}

function isPlatform(tag: string): tag is LibraryPlatform {
  return PLATFORMS.includes(tag);
}

/** The single tag of a kind, or `null` when there is none or more than one. */
function single<T extends string>(
  tags: readonly string[],
  guard: (tag: string) => tag is T,
): T | null {
  const found = [...new Set(tags.filter(guard))];
  return found.length === 1 ? found[0] : null;
}

/**
 * Classifies a project by its `scope:*`, `type:*` and `platform:*` tags into
 * the layer whose guide it gets, or `null` for an untagged project, an
 * application, a testing library and any other combination the `domain` and
 * `shared-kernel` generators never write.
 */
export function libraryLayer(tags: readonly string[]): LibraryLayer | null {
  const scope = single(tags, isScope);
  const type = single(tags, isType);
  const platforms = [...new Set(tags.filter(isPlatform))];

  if (platforms.length > 1 || type === null) {
    return null;
  }
  const platform = platforms[0] ?? null;

  if (scope === LibraryScope.Domain) {
    return domainLayer(type, platform);
  }
  if (scope === LibraryScope.Shared) {
    return sharedLayer(type, platform);
  }
  return null;
}

function domainLayer(
  type: LibraryType,
  platform: LibraryPlatform | null,
): LibraryLayer | null {
  const layer = (id: LibraryLayerId): LibraryLayer => ({
    id,
    scope: LibraryScope.Domain,
    type,
    platform,
  });

  switch (type) {
    case LibraryType.Contracts:
      return platform === null ? layer('contracts') : null;
    case LibraryType.Ports:
      return platform === null ? layer('ports') : null;
    case LibraryType.Core:
      return platform === null ? layer('core') : null;
    case LibraryType.Ui:
      return layer('ui');
    case LibraryType.Features:
      return layer('features');
    case LibraryType.Infrastructure:
      return platform === null ? null : layer('infrastructure-platform');
    default:
      return null;
  }
}

function sharedLayer(
  type: LibraryType,
  platform: LibraryPlatform | null,
): LibraryLayer | null {
  const layer = (id: LibraryLayerId): LibraryLayer => ({
    id,
    scope: LibraryScope.Shared,
    type,
    platform,
  });

  switch (type) {
    case LibraryType.Contracts:
      return platform === null ? layer('shared-contracts') : null;
    case LibraryType.Utils:
      return platform === null ? layer('shared-utils') : null;
    case LibraryType.Infrastructure:
      return layer(
        platform === null
          ? 'shared-infrastructure'
          : 'shared-infrastructure-platform',
      );
    case LibraryType.Ui:
      return platform === null ? null : layer('shared-ui-platform');
    default:
      return null;
  }
}

/** The tags a library of `layer` carries, `domain:<domain>` included. */
function layerTags(layer: LibraryLayer, domain: string): string[] {
  return [
    layer.scope,
    ...(layer.scope === LibraryScope.Domain ? [`domain:${domain}`] : []),
    layer.type,
    ...(layer.platform === null ? [] : [layer.platform]),
  ];
}

/** Nx's source-tag match for the patterns the table uses: exact or a trailing `*`. */
function matchesSourceTag(pattern: string, tag: string): boolean {
  return pattern.endsWith('*')
    ? tag.startsWith(pattern.slice(0, -1))
    : pattern === tag;
}

/**
 * Every entry of the boundary table `init` and `domain` write
 * ({@link BASELINE_DEP_CONSTRAINTS} and the per-domain
 * {@link domainDepConstraint}) whose source tag matches one of the layer's
 * tags, in table order, so the guide cannot drift from the lint rule.
 */
export function allowedImports(
  layer: LibraryLayer,
  domain?: string,
): ImportRule[] {
  const name = domain ?? DOMAIN_PLACEHOLDER;
  const tags = layerTags(layer, name);
  const table: readonly DepConstraint[] =
    layer.scope === LibraryScope.Domain
      ? [...BASELINE_DEP_CONSTRAINTS, domainDepConstraint(name)]
      : BASELINE_DEP_CONSTRAINTS;

  return table
    .filter((entry) =>
      tags.some((tag) => matchesSourceTag(entry.sourceTag, tag)),
    )
    .map((entry) => ({
      sourceTag: entry.sourceTag,
      ...(entry.onlyDependOnLibsWithTags
        ? { only: [...entry.onlyDependOnLibsWithTags] }
        : {}),
      ...(entry.notDependOnLibsWithTags
        ? { never: [...entry.notDependOnLibsWithTags] }
        : {}),
    }));
}

const code = (text: string): string => `\`${text}\``;

function importLine(rule: ImportRule): string {
  const parts = [
    ...(rule.only ? [`only ${rule.only.map(code).join(', ')}`] : []),
    ...(rule.never ? [`never ${rule.never.map(code).join(', ')}`] : []),
  ];
  return `- as ${code(rule.sourceTag)}: ${parts.join('; ')}`;
}

function generatorsLine(generators: readonly LayerGenerator[]): string {
  return generators
    .map(({ generator, args }) =>
      code(`nx g ${PLUGIN}:${generator}${args ? ` ${args}` : ''}`),
    )
    .join(', ');
}

export interface LibrarySectionOptions {
  /** The plugin version stamped into the start marker. */
  version: string;
  /** The root guide's path relative to the library root. */
  guidePath: string;
  /** The context name of a domain layer; a placeholder is shown without it. */
  domain?: string;
}

/**
 * The generated section of a library guide: the layer's template rendered
 * with its import rules, generators, records and the root guide's path,
 * wrapped in the same stamped markers as the root guide (TD-0007). Writes
 * nothing; merging it into a guide file is the caller's.
 */
export function librarySection(
  layer: LibraryLayer,
  options: LibrarySectionOptions,
): string {
  const facts = LAYER_FACTS[layer.id];
  const domain = options.domain ?? DOMAIN_PLACEHOLDER;
  const rendered = readShippedFiles(
    resolve(__dirname, 'library-guides/files', layer.id),
    {
      tags: layerTags(layer, domain).map(code).join(', '),
      imports: allowedImports(layer, domain).map(importLine).join('\n'),
      generators: generatorsLine(facts.generators),
      records: facts.records.join(', '),
      guidePath: options.guidePath,
    },
  ).get('AGENTS.md');

  if (rendered === undefined) {
    throw new Error(
      `[tactical-ddd] the library guide template for layer "${layer.id}" is missing from ${PLUGIN} (looked in library-guides/files/${layer.id}/AGENTS.md relative to ${__dirname}).`,
    );
  }

  return stampedSection(rendered.trim(), options.version, `layer=${layer.id}`);
}
