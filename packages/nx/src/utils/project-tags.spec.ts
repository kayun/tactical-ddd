import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { readJson, Tree, writeJson } from '@nx/devkit';

import { addProjectTags } from './project-tags';

describe('addProjectTags', () => {
  let tree: Tree;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  describe('a project.json project', () => {
    beforeEach(() => {
      writeJson(tree, 'apps/web/project.json', {
        name: 'web',
        tags: ['scope:x', 'platform:web'],
      });
    });

    it('appends the missing tags after the existing ones, in order', () => {
      const added = addProjectTags(tree, { root: 'apps/web' }, [
        'type:app',
        'platform:web',
      ]);

      expect(added).toEqual(['type:app']);
      expect(readJson(tree, 'apps/web/project.json').tags).toEqual([
        'scope:x',
        'platform:web',
        'type:app',
      ]);
    });

    it('creates the tags list when the project has none', () => {
      writeJson(tree, 'apps/api/project.json', { name: 'api' });

      expect(addProjectTags(tree, { root: 'apps/api' }, ['type:app'])).toEqual([
        'type:app',
      ]);
      expect(readJson(tree, 'apps/api/project.json').tags).toEqual([
        'type:app',
      ]);
    });

    it('adds a tag listed twice only once', () => {
      addProjectTags(tree, { root: 'apps/web' }, ['type:app', 'type:app']);

      expect(readJson(tree, 'apps/web/project.json').tags).toEqual([
        'scope:x',
        'platform:web',
        'type:app',
      ]);
    });

    it('writes nothing on a second call', () => {
      addProjectTags(tree, { root: 'apps/web' }, ['type:app']);
      const before = tree.read('apps/web/project.json', 'utf-8');

      expect(addProjectTags(tree, { root: 'apps/web' }, ['type:app'])).toEqual(
        [],
      );
      expect(tree.read('apps/web/project.json', 'utf-8')).toBe(before);
    });
  });

  describe('a package.json project', () => {
    it('appends to nx.tags and keeps the other nx keys', () => {
      writeJson(tree, 'apps/web/package.json', {
        name: 'web',
        nx: { projectType: 'application', tags: ['scope:x'] },
      });

      expect(addProjectTags(tree, { root: 'apps/web' }, ['type:app'])).toEqual([
        'type:app',
      ]);
      expect(readJson(tree, 'apps/web/package.json').nx).toEqual({
        projectType: 'application',
        tags: ['scope:x', 'type:app'],
      });
    });

    it('creates nx.tags when the manifest has no nx key', () => {
      writeJson(tree, 'apps/web/package.json', { name: 'web' });

      addProjectTags(tree, { root: 'apps/web' }, ['type:app']);

      expect(readJson(tree, 'apps/web/package.json')).toEqual({
        name: 'web',
        nx: { tags: ['type:app'] },
      });
    });

    it('prefers project.json when both files exist', () => {
      writeJson(tree, 'apps/web/project.json', { name: 'web' });
      writeJson(tree, 'apps/web/package.json', { name: 'web' });

      addProjectTags(tree, { root: 'apps/web' }, ['type:app']);

      expect(readJson(tree, 'apps/web/project.json').tags).toEqual([
        'type:app',
      ]);
      expect(readJson(tree, 'apps/web/package.json').nx).toBeUndefined();
    });

    it('writes to nx.tags when only the manifest lists tags', () => {
      writeJson(tree, 'apps/web/project.json', { name: 'web' });
      writeJson(tree, 'apps/web/package.json', {
        name: 'web',
        nx: { tags: ['scope:x'] },
      });

      addProjectTags(tree, { root: 'apps/web' }, ['type:app']);

      expect(readJson(tree, 'apps/web/package.json').nx.tags).toEqual([
        'scope:x',
        'type:app',
      ]);
      expect(readJson(tree, 'apps/web/project.json').tags).toBeUndefined();
    });

    it('keeps project.json when both files list tags', () => {
      writeJson(tree, 'apps/web/project.json', { name: 'web', tags: [] });
      writeJson(tree, 'apps/web/package.json', {
        name: 'web',
        nx: { tags: ['scope:x'] },
      });

      addProjectTags(tree, { root: 'apps/web' }, ['type:app']);

      expect(readJson(tree, 'apps/web/project.json').tags).toEqual([
        'type:app',
      ]);
      expect(readJson(tree, 'apps/web/package.json').nx.tags).toEqual([
        'scope:x',
      ]);
    });
  });

  it('throws, naming the root, when the project has neither file', () => {
    expect(() =>
      addProjectTags(tree, { root: 'apps/ghost' }, ['type:app']),
    ).toThrow('apps/ghost');
  });
});
