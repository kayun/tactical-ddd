import type { Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';

import { CONTEXT_MAP_PATH, ensureContextMap } from './context-map';

const TD_0019 = 'TD-0019-libraries-are-organised-by-bounded-context.md';

const TEMPLATE = [
  '# Context map',
  '',
  `One row per bounded context (\`domain:<name>\` tag), as [TD-0019](adr/td/${TD_0019}) requires. The team keeps it.`,
  '',
  '| Context | Responsible for | Libraries | Consumers |',
  '| --- | --- | --- | --- |',
  '',
].join('\n');

function readMap(tree: Tree): string {
  return tree.read(CONTEXT_MAP_PATH, 'utf-8') ?? '';
}

describe('ensureContextMap', () => {
  let tree: Tree;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  it('writes the empty template with the four columns when the map is missing', () => {
    expect(ensureContextMap(tree, 'docs/adr/td')).toBe(true);
    expect(readMap(tree)).toBe(TEMPLATE);
  });

  it('links TD-0019 inside a custom ADR directory', () => {
    ensureContextMap(tree, './architecture/decisions/');

    expect(readMap(tree)).toContain(
      `[TD-0019](../architecture/decisions/${TD_0019})`,
    );
  });

  it('leaves an existing map untouched', () => {
    const team = '# Our contexts\n\nfree text, no table\n';
    tree.write(CONTEXT_MAP_PATH, team);
    const before = tree.listChanges().length;

    expect(ensureContextMap(tree, 'docs/adr/td')).toBe(false);
    expect(readMap(tree)).toBe(team);
    expect(tree.listChanges()).toHaveLength(before);
  });

  it('writes the template into an existing whitespace-only map', () => {
    tree.write(CONTEXT_MAP_PATH, '\n');

    expect(ensureContextMap(tree, 'docs/adr/td')).toBe(true);
    expect(readMap(tree)).toBe(TEMPLATE);
  });
});
