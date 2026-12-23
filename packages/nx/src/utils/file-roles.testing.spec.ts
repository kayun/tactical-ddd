import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';

import {
  TD0023_ROLE_SUFFIXES,
  filesWithoutRole,
  hasFileRole,
} from './file-roles.testing';

describe('file roles (TD-0023)', () => {
  describe('hasFileRole', () => {
    it.each(TD0023_ROLE_SUFFIXES)('accepts a .%s.ts file', (suffix) => {
      expect(hasFileRole(`libs/x/src/lib/sign-in.${suffix}.ts`)).toBe(true);
    });

    it.each([
      'index.ts',
      'use-orders-facade.ts',
      '.gitkeep',
      'orders.facade.spec.ts',
    ])('accepts %s, kept outside the table', (name) => {
      expect(hasFileRole(`libs/x/src/lib/${name}`)).toBe(true);
    });

    it.each([
      'auth.types.ts',
      'x.events.ts',
      'x.usecase.ts',
      'sign-in-use-case.ts',
      'orders-ui.ts',
      'orders.facade.tsx',
      'Orders.facade.ts',
    ])('rejects %s', (name) => {
      expect(hasFileRole(`libs/x/src/lib/${name}`)).toBe(false);
    });
  });

  describe('filesWithoutRole', () => {
    it('returns only the written source files without a role', () => {
      const tree = createTreeWithEmptyWorkspace();
      tree.write('libs/x/src/lib/x-sample.ts', '');
      tree.delete('libs/x/src/lib/x-sample.ts');
      tree.write('libs/x/project.json', '{}');
      tree.write('libs/x/src/lib/project.json', '{}');
      tree.write('libs/x/src/tsconfig.lib.json', '{}');
      tree.write('libs/x/src/README.md', '');
      tree.write('libs/x/src/vite.config.mts', '');
      tree.write('docs/src/notes.ts', '');
      tree.write('libs/x/src/index.ts', '');
      tree.write('libs/x/src/lib/x.module.ts', '');
      tree.write('libs/x/src/lib/x-helpers.ts', '');
      tree.write('libs/x/src/lib/auth.types.ts', '');

      expect(filesWithoutRole(tree)).toEqual([
        'libs/x/src/lib/auth.types.ts',
        'libs/x/src/lib/x-helpers.ts',
      ]);
    });

    it('leaves out the library guide at the library root and reports one inside src/ (TD-0023)', () => {
      const tree = createTreeWithEmptyWorkspace();
      tree.write('libs/x/AGENTS.md', '');
      tree.write('libs/y/CLAUDE.md', '');
      tree.write('libs/x/src/AGENTS.md', '');
      tree.write('libs/y/src/CLAUDE.md', '');
      tree.write('libs/x/src/lib/x-helpers.ts', '');

      expect(filesWithoutRole(tree)).toEqual([
        'libs/x/src/AGENTS.md',
        'libs/x/src/lib/x-helpers.ts',
        'libs/y/src/CLAUDE.md',
      ]);
    });
  });
});
