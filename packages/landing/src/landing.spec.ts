import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

import { LAYER_ROWS, LAYER_RULES } from './data/layers';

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

  it('keeps layer-rules.json, which the init spec in packages/nx checks, equal to the matrix on the page', () => {
    // The depConstraints of `init` are not part of the published API of
    // @tactical-ddd/nx, so the two projects meet in this data file instead of
    // importing each other's source.
    const rules = readJson<Record<string, string[]>>(
      path.join(landingRoot, 'src/data/layer-rules.json'),
    );
    expect(Object.keys(rules)).toEqual(LAYER_ROWS);
    for (const row of LAYER_ROWS) {
      expect(rules[row], row).toEqual(LAYER_RULES[row]);
    }
  });
});
