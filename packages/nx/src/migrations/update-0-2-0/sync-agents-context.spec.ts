import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import {
  addProjectConfiguration,
  readNxJson,
  updateNxJson,
  type Tree,
} from '@nx/devkit';
import { readFileSync } from 'fs';
import { resolve } from 'path';

import syncAgentsContext from './sync-agents-context';
import agentsContextSyncGenerator from '../../generators/agents-context-sync/agents-context-sync';
import { LibraryScope, LibraryType } from '../../types';

const TARGET = 'docs/adr/td';
const ORDERS_CORE = 'libs/orders/core';
const SHARED_CONTRACTS = 'libs/shared/contracts';
const UNTAGGED = 'libs/misc';
const GUIDE_START = '<!-- tactical-ddd:guide:start';

/** Two libraries tagged as `domain` and `shared-kernel` tag them, one untagged. */
const addTaggedLibraries = (target: Tree): void => {
  addProjectConfiguration(target, 'orders-core', {
    root: ORDERS_CORE,
    tags: [LibraryScope.Domain, 'domain:orders', LibraryType.Core],
  });
  addProjectConfiguration(target, 'shared-contracts', {
    root: SHARED_CONTRACTS,
    tags: [LibraryScope.Shared, LibraryType.Contracts],
  });
  addProjectConfiguration(target, 'misc', { root: UNTAGGED });
};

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

    it('syncs the skills into the recorded skillsDirectory', async () => {
      const nxJson = readNxJson(tree) ?? {};
      updateNxJson(tree, {
        ...nxJson,
        generators: {
          ...nxJson.generators,
          '@tactical-ddd/nx': {
            'agents-context-sync': { skillsDirectory: '.claude/skills' },
          },
        },
      });

      await syncAgentsContext(tree);

      expect(tree.exists('.claude/skills/tactical-ddd-place/SKILL.md')).toBe(
        true,
      );
    });

    it('runs again for 0.6.0, from the same factory', () => {
      const { generators } = JSON.parse(
        readFileSync(resolve(__dirname, '../../../migrations.json'), 'utf-8'),
      );

      expect(generators['0-6-0-sync-agents-context']).toMatchObject({
        version: '0.6.0',
        factory: generators['0-2-0-sync-agents-context'].factory,
      });
      const { description } = generators['0-6-0-sync-agents-context'];
      expect(description).toMatch(/every library/);
      expect(description).toContain('tactical-ddd:guide markers');
      expect(description).toMatch(/tactical-ddd-\*/);
      expect(description).toMatch(/skills directory/);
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

  describe('a workspace with agent context and tagged libraries', () => {
    beforeEach(async () => {
      addTaggedLibraries(tree);
      await agentsContextSyncGenerator(tree);
      tree.delete(`${ORDERS_CORE}/AGENTS.md`);
      tree.delete(`${SHARED_CONTRACTS}/AGENTS.md`);
    });

    it('writes the guide at the root of every tagged library', async () => {
      await syncAgentsContext(tree);

      expect(tree.read(`${ORDERS_CORE}/AGENTS.md`, 'utf-8')).toContain(
        GUIDE_START,
      );
      expect(tree.read(`${SHARED_CONTRACTS}/AGENTS.md`, 'utf-8')).toContain(
        GUIDE_START,
      );
      expect(tree.exists(`${UNTAGGED}/AGENTS.md`)).toBe(false);
    });

    it('refreshes a stale library section and keeps the team text around it', async () => {
      await syncAgentsContext(tree);
      const path = `${ORDERS_CORE}/AGENTS.md`;
      const stale = (tree.read(path, 'utf-8') ?? '').replace(
        / v[\d.]+(-\w+)? sha256:[0-9a-f]+ /,
        ' v0.0.1 sha256:000000000000 ',
      );
      expect(stale).toContain('sha256:000000000000');
      tree.write(path, `${stale}\n## Team notes\n\nKeep orders pure.\n`);

      await syncAgentsContext(tree);

      const refreshed = tree.read(path, 'utf-8') ?? '';
      expect(refreshed).not.toContain('sha256:000000000000');
      expect(refreshed).toContain(GUIDE_START);
      expect(refreshed).toContain('## Team notes');
      expect(refreshed).toContain('Keep orders pure.');
    });

    it('changes nothing on a second run', async () => {
      await syncAgentsContext(tree);
      const contents = (): Record<string, string | null> =>
        Object.fromEntries(
          tree
            .listChanges()
            .map((change) => [change.path, tree.read(change.path, 'utf-8')]),
        );
      const first = contents();

      await syncAgentsContext(tree);

      expect(contents()).toEqual(first);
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

    it('writes no library guide for tagged libraries', async () => {
      addTaggedLibraries(tree);

      await syncAgentsContext(tree);

      expect(tree.exists(`${ORDERS_CORE}/AGENTS.md`)).toBe(false);
      expect(tree.exists(`${SHARED_CONTRACTS}/AGENTS.md`)).toBe(false);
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
