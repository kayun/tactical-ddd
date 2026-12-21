import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

// The matrix on the page must match what `init` writes, and that table is not
// part of the published API of @tactical-ddd/nx, so this spec (and nothing the
// site ships) reads it from the source.
// eslint-disable-next-line @nx/enforce-module-boundaries
import {
  APP_DEP_CONSTRAINT,
  DEP_CONSTRAINTS,
} from '../../nx/src/generators/init/module-boundaries';
import { LAYER_COLUMNS, LAYER_ROWS, LAYER_RULES } from './data/layers';

const landingRoot = path.resolve(import.meta.dirname, '..');
const workspaceRoot = path.resolve(landingRoot, '../..');

const readJson = <T>(file: string): T =>
  JSON.parse(readFileSync(file, 'utf-8')) as T;

describe('@tactical-ddd/landing', () => {
  it('is private and excluded from nx release, like the docs site (ADR-0010)', () => {
    const pkg = readJson<{ private?: boolean }>(
      path.join(landingRoot, 'package.json'),
    );
    expect(pkg.private).toBe(true);

    const nxJson = readJson<{ release?: { projects?: string[] } }>(
      path.join(workspaceRoot, 'nx.json'),
    );
    expect(nxJson.release?.projects).toContain('!@tactical-ddd/landing');
    expect(nxJson.release?.projects).toContain('!@tactical-ddd/site-theme');
  });

  it('declares astro at the root version so `astro build` resolves its virtual modules', () => {
    const pkg = readJson<{ devDependencies?: Record<string, string> }>(
      path.join(landingRoot, 'package.json'),
    );
    const rootPkg = readJson<{ devDependencies?: Record<string, string> }>(
      path.join(workspaceRoot, 'package.json'),
    );
    expect(pkg.devDependencies?.['astro']).toBe(
      rootPkg.devDependencies?.['astro'],
    );
  });

  it('draws the import matrix from the depConstraints that init writes', () => {
    const byTag = new Map(
      [...DEP_CONSTRAINTS, APP_DEP_CONSTRAINT].map((c) => [c.sourceTag, c]),
    );
    const columnTags = new Set(LAYER_COLUMNS.map((c) => `type:${c}`));

    for (const row of LAYER_ROWS) {
      const constraint = byTag.get(`type:${row}`);
      expect(constraint, `no depConstraint for type:${row}`).toBeDefined();

      const expected = (constraint?.onlyDependOnLibsWithTags ?? [])
        .filter((tag) => columnTags.has(tag))
        .map((tag) => tag.replace(/^type:/, ''))
        .sort();
      expect([...LAYER_RULES[row]].sort(), `type:${row}`).toEqual(expected);
    }
  });
});
