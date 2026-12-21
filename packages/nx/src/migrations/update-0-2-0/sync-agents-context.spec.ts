import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { readNxJson, updateNxJson, type Tree } from '@nx/devkit';
import { readFileSync } from 'fs';
import { resolve } from 'path';

import syncAgentsContext from './sync-agents-context';
import agentsContextSyncGenerator from '../../generators/agents-context-sync/agents-context-sync';

const TARGET = 'docs/adr/td';

let tree: Tree;

beforeEach(() => {
  tree = createTreeWithEmptyWorkspace();
});

describe('0-2-0-sync-agents-context', () => {
  describe('a workspace that already has an agent context', () => {
    beforeEach(async () => {
      await agentsContextSyncGenerator(tree);
    });

    it('replaces a record left over from an older plugin version', async () => {
      const [first] = tree.children(TARGET);
      const stale = (tree.read(`${TARGET}/${first}`, 'utf-8') ?? '').replace(
        /v[\d.]+(-\w+)? sha256:[0-9a-f]+/,
        'v0.0.1 sha256:000000000000',
      );
      tree.write(`${TARGET}/${first}`, stale);

      await syncAgentsContext(tree);

      expect(tree.read(`${TARGET}/${first}`, 'utf-8')).not.toContain(
        'sha256:000000000000',
      );
    });

    it('re-renders the generated section of the guide and keeps the team text', async () => {
      const guide = (tree.read('AGENTS.md', 'utf-8') ?? '')
        .replace(
          / v[\d.]+(-\w+)? sha256:[0-9a-f]+ /,
          ' v0.0.1 sha256:000000000000 ',
        )
        .replace('# Architecture Guide for AI Agents', '# Stale guide');
      tree.write('AGENTS.md', `${guide}\n## Team rules\n`);

      await syncAgentsContext(tree);

      const refreshed = tree.read('AGENTS.md', 'utf-8') ?? '';
      expect(refreshed).toContain('# Architecture Guide for AI Agents');
      expect(refreshed).not.toContain('sha256:000000000000');
      expect(refreshed).toContain('## Team rules');
    });

    it('runs again for 0.6.0, from the same factory', () => {
      const { generators } = JSON.parse(
        readFileSync(resolve(__dirname, '../../../migrations.json'), 'utf-8'),
      );

      expect(generators['0-6-0-sync-agents-context']).toMatchObject({
        version: '0.6.0',
        factory: generators['0-2-0-sync-agents-context'].factory,
      });
    });

    it('restores a pointer someone removed from the guide', async () => {
      tree.write('AGENTS.md', '# Guide\n\nNo pointer here.\n');

      await syncAgentsContext(tree);

      const guide = tree.read('AGENTS.md', 'utf-8') ?? '';

      expect(guide).toContain('## Architecture decisions');
      expect(guide).toContain('No pointer here.');
    });

    it('drops a record the plugin no longer ships', async () => {
      tree.write(`${TARGET}/TD-9999-withdrawn.md`, 'stale');

      await syncAgentsContext(tree);

      expect(tree.exists(`${TARGET}/TD-9999-withdrawn.md`)).toBe(false);
    });
  });

  describe('a workspace with a custom target directory', () => {
    beforeEach(async () => {
      await agentsContextSyncGenerator(tree, {
        adrDirectory: 'docs/decisions',
      });
    });

    it('records the choice so it can be repeated', () => {
      expect(readNxJson(tree)?.generators).toMatchObject({
        '@tactical-ddd/nx': {
          'agents-context-sync': { adrDirectory: 'docs/decisions' },
        },
      });
    });

    it('refreshes that directory instead of creating the default one', async () => {
      await syncAgentsContext(tree);

      expect(tree.exists(TARGET)).toBe(false);
      expect(tree.children('docs/decisions').length).toBeGreaterThan(1);
    });
  });

  describe('a workspace with no agent context', () => {
    it('is left untouched', async () => {
      await syncAgentsContext(tree);

      expect(tree.exists(TARGET)).toBe(false);
      expect(tree.exists('AGENTS.md')).toBe(false);
    });

    it('is still recognized by a recorded custom guide', async () => {
      tree.write('docs/AGENT_RULES.md', '# Rules\n');
      const nxJson = readNxJson(tree) ?? {};
      nxJson.generators = {
        '@tactical-ddd/nx': {
          'agents-context-sync': { guide: 'docs/AGENT_RULES.md' },
        },
      };
      updateNxJson(tree, nxJson);

      await syncAgentsContext(tree);

      expect(tree.read('docs/AGENT_RULES.md', 'utf-8')).toContain(
        '## Architecture decisions',
      );
      expect(tree.exists('AGENTS.md')).toBe(false);
    });
  });
});
