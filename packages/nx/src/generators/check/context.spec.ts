import { addProjectConfiguration, type Tree, updateJson } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';

import { buildCheckContext, projectConsumers } from './context';

describe('projectConsumers', () => {
  let tree: Tree;

  const consumersOf = (project: string): string[] =>
    [
      ...(projectConsumers(tree, buildCheckContext(tree)).get(project) ?? []),
    ].sort();

  const library = (name: string, root: string, alias?: string): void => {
    addProjectConfiguration(tree, name, { root, projectType: 'library' });
    tree.write(
      `${root}/src/index.ts`,
      `export const ${name.replace(/-/g, '')} = 1;\n`,
    );
    if (alias !== undefined) {
      updateJson(tree, 'tsconfig.base.json', (json) => {
        json.compilerOptions ??= {};
        json.compilerOptions.paths ??= {};
        json.compilerOptions.paths[alias] = [`${root}/src/index.ts`];
        return json;
      });
    }
  };

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    tree.write('tsconfig.base.json', JSON.stringify({ compilerOptions: {} }));
    library('util', 'libs/misc/util', '@proj/util');
    addProjectConfiguration(tree, 'shop', {
      root: 'apps/shop',
      projectType: 'application',
    });
  });

  it('counts an alias import', () => {
    tree.write('apps/shop/src/main.ts', `import { util } from '@proj/util';\n`);

    expect(consumersOf('util')).toEqual(['shop']);
  });

  it('counts a deep alias/… import', () => {
    tree.write(
      'apps/shop/src/main.ts',
      `export * from '@proj/util/lib/deep';\n`,
    );

    expect(consumersOf('util')).toEqual(['shop']);
  });

  it('counts an import of the package.json name', () => {
    library('named', 'libs/misc/named');
    tree.write(
      'libs/misc/named/package.json',
      JSON.stringify({ name: '@scope/named' }),
    );
    tree.write('apps/shop/src/main.ts', `const n = require('@scope/named');\n`);

    expect(consumersOf('named')).toEqual(['shop']);
  });

  it('counts a package.json dependency on the manifest name', () => {
    library('named', 'libs/misc/named');
    tree.write(
      'libs/misc/named/package.json',
      JSON.stringify({ name: '@scope/named' }),
    );
    tree.write(
      'apps/shop/package.json',
      JSON.stringify({ name: 'shop', dependencies: { '@scope/named': '*' } }),
    );

    expect(consumersOf('named')).toEqual(['shop']);
  });

  it('counts an implicit dependency', () => {
    addProjectConfiguration(tree, 'admin', {
      root: 'apps/admin',
      projectType: 'application',
      implicitDependencies: ['util'],
    });

    expect(consumersOf('util')).toEqual(['admin']);
  });

  it('counts a relative import into another project', () => {
    tree.write(
      'apps/shop/src/main.ts',
      `import { util } from '../../../libs/misc/util/src/index';\n`,
    );

    expect(consumersOf('util')).toEqual(['shop']);
  });

  it('attributes a file to the deepest project root and ignores self-imports', () => {
    library('nested', 'libs/misc/util/nested', '@proj/nested');
    tree.write(
      'libs/misc/util/nested/src/use.ts',
      `import { util } from '@proj/util';\nimport { nested } from '@proj/nested';\n`,
    );
    tree.write(
      'libs/misc/util/src/self.ts',
      `import { util } from '@proj/util';\n`,
    );

    expect(consumersOf('util')).toEqual(['nested']);
    expect(consumersOf('nested')).toEqual([]);
  });

  it('skips commented-out imports but keeps a URL in a string', () => {
    tree.write(
      'apps/shop/src/main.ts',
      `// import { util } from '@proj/util';\n/*\nimport { util } from '@proj/util';\n*/\nconst url = 'https://example.com';\n`,
    );

    expect(consumersOf('util')).toEqual([]);
  });

  it('lists an unparsable root tsconfig and manifest as unreadable', () => {
    tree.write('tsconfig.base.json', '{ "compilerOptions": ');
    tree.write('libs/misc/util/package.json', '{ "name": ');

    const context = buildCheckContext(tree);

    expect([...context.unreadable.keys()].sort()).toEqual([
      'libs/misc/util/package.json',
      'tsconfig.base.json',
    ]);
    expect(context.aliases.size).toBe(0);
  });
});
