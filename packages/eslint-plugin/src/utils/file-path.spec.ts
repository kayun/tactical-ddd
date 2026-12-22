import {
  classifyFilePath,
  filePathOf,
  LAYERS,
  toPosixPath,
  workspaceRelativePath,
  type FilePath,
  type Layer,
  type Platform,
} from './file-path.js';

const WS = '/ws';

function classify(relative: string): FilePath {
  return classifyFilePath(`${WS}/${relative}`, WS);
}

function library(relative: string) {
  const result = classify(relative);
  if (result.kind !== 'library') {
    throw new Error(`expected a library path, got ${result.kind}`);
  }
  return result;
}

function application(relative: string) {
  const result = classify(relative);
  if (result.kind !== 'application') {
    throw new Error(`expected an application path, got ${result.kind}`);
  }
  return result;
}

describe('toPosixPath', () => {
  it.each([
    ['C:\\ws\\libs\\a\\core\\src\\x.ts', 'c:/ws/libs/a/core/src/x.ts'],
    ['C:/ws\\libs/a\\core/src\\x.ts', 'c:/ws/libs/a/core/src/x.ts'],
    ['/ws/libs/a/../b/./core//src/x.ts', '/ws/libs/b/core/src/x.ts'],
    ['/ws/libs/a/', '/ws/libs/a'],
    ['/../ws', '/ws'],
    ['../a/./b', '../a/b'],
    ['libs\\a\\core', 'libs/a/core'],
    ['C:\\', 'c:/'],
    ['/', '/'],
    ['', ''],
  ])('normalises %j to %j', (input, expected) => {
    expect(toPosixPath(input)).toBe(expected);
  });
});

describe('workspaceRelativePath', () => {
  it('reads a path under a workspace-root cwd', () => {
    expect(
      workspaceRelativePath('/ws/libs/orders/core/src/index.ts', '/ws'),
    ).toBe('libs/orders/core/src/index.ts');
    expect(workspaceRelativePath('/ws/tools/x.ts', '/ws')).toBe('tools/x.ts');
  });

  it('finds the workspace root above a project-root cwd (nx lint)', () => {
    expect(
      workspaceRelativePath(
        '/ws/libs/orders/core/src/index.ts',
        '/ws/libs/orders/core',
      ),
    ).toBe('libs/orders/core/src/index.ts');
    expect(
      workspaceRelativePath('/ws/apps/web/src/main.ts', '/ws/apps/web'),
    ).toBe('apps/web/src/main.ts');
  });

  it('keeps a workspace that sits inside a parent directory named apps', () => {
    expect(
      workspaceRelativePath(
        '/home/u/apps/ws/libs/orders/core/src/index.ts',
        '/home/u/apps/ws',
      ),
    ).toBe('libs/orders/core/src/index.ts');
    expect(
      workspaceRelativePath(
        '/home/u/apps/ws/libs/orders/core/src/index.ts',
        '/home/u/apps/ws/libs/orders/core',
      ),
    ).toBe('libs/orders/core/src/index.ts');
  });

  it.each(['/home/u/apps/ws', '/home/u/libs/ws'])(
    'keeps non-project files of a workspace under %s relative to it',
    (cwd) => {
      expect(workspaceRelativePath(`${cwd}/tools/x.ts`, cwd)).toBe(
        'tools/x.ts',
      );
      expect(workspaceRelativePath(`${cwd}/eslint.config.mjs`, cwd)).toBe(
        'eslint.config.mjs',
      );
      expect(classifyFilePath(`${cwd}/tools/x.ts`, cwd)).toMatchObject({
        kind: 'none',
        path: 'tools/x.ts',
      });
      expect(classifyFilePath(`${cwd}/eslint.config.mjs`, cwd)).toMatchObject({
        kind: 'none',
        path: 'eslint.config.mjs',
        isEslintConfig: true,
      });
    },
  );

  it('compares a lower-case cwd drive with an upper-case filename drive', () => {
    expect(
      workspaceRelativePath('C:\\ws\\libs\\orders\\core\\src\\x.ts', 'c:\\ws'),
    ).toBe('libs/orders/core/src/x.ts');
  });

  it('reads a relative filename as relative to the workspace', () => {
    expect(workspaceRelativePath('libs/orders/core/src/x.ts', '/ws')).toBe(
      'libs/orders/core/src/x.ts',
    );
    expect(workspaceRelativePath('../outside.ts', '/ws')).toBeUndefined();
  });

  it.each(['<input>', '<text>', ''])('gives undefined for %j', (name) => {
    expect(workspaceRelativePath(name, '/ws')).toBeUndefined();
  });

  it('gives undefined for a file outside the workspace', () => {
    expect(workspaceRelativePath('/elsewhere/x.ts', '/ws')).toBeUndefined();
    expect(
      workspaceRelativePath('/elsewhere/x.ts', '/ws/libs/orders/core'),
    ).toBeUndefined();
  });
});

describe('classifyFilePath', () => {
  describe('libraries', () => {
    it.each(LAYERS.map((layer) => [layer]))(
      'reads the %s layer under a context',
      (layer: Layer) => {
        const result = library(`libs/orders/${layer}/src/lib/x.ts`);
        expect(result).toMatchObject({
          root: `libs/orders/${layer}`,
          scope: 'context',
          context: 'orders',
          contextDirectory: 'libs/orders',
          layer,
          platform: undefined,
          isSource: true,
        });
      },
    );

    it.each(LAYERS.map((layer) => [layer]))(
      'reads the %s layer under shared',
      (layer: Layer) => {
        const result = library(`libs/shared/${layer}/src/index.ts`);
        expect(result).toMatchObject({
          root: `libs/shared/${layer}`,
          scope: 'shared',
          context: undefined,
          contextDirectory: 'libs/shared',
          layer,
          platform: undefined,
          isSource: true,
          isBarrel: true,
        });
      },
    );

    const suffixed: [string, Layer, Platform][] = [];
    for (const scope of ['orders', 'shared']) {
      for (const layer of ['ui', 'features', 'infrastructure'] as const) {
        for (const platform of ['web', 'node', 'native'] as const) {
          suffixed.push([scope, layer, platform]);
        }
      }
    }

    it.each(suffixed)(
      'reads libs/%s/%s-%s',
      (scope, layer: Layer, platform: Platform) => {
        const result = library(`libs/${scope}/${layer}-${platform}/src/x.ts`);
        expect(result).toMatchObject({
          root: `libs/${scope}/${layer}-${platform}`,
          scope: scope === 'shared' ? 'shared' : 'context',
          layer,
          platform,
        });
      },
    );

    it('parses a suffix on a layer that may not take one as written', () => {
      expect(library('libs/orders/core-web/src/x.ts')).toMatchObject({
        layer: 'core',
        platform: 'web',
      });
    });

    it.each(['features-mobile', 'testing', 'data-access'])(
      'gives no layer for libs/orders/%s',
      (directory) => {
        expect(library(`libs/orders/${directory}/src/x.ts`)).toMatchObject({
          root: `libs/orders/${directory}`,
          layer: undefined,
          platform: undefined,
        });
      },
    );

    it('allows a nested context directory', () => {
      expect(library('libs/team/orders/core/src/lib/x.ts')).toMatchObject({
        root: 'libs/team/orders/core',
        scope: 'context',
        context: 'orders',
        contextDirectory: 'libs/team/orders',
        layer: 'core',
      });
    });

    it.each([
      ['domain/order.ts', 'domain', ['domain']],
      ['application/place-order.ts', 'application', ['application']],
      ['infrastructure/repo.ts', 'infrastructure', ['infrastructure']],
      [
        'infrastructure/interceptors/log.ts',
        'infrastructure',
        ['infrastructure', 'interceptors'],
      ],
      ['facade.ts', undefined, []],
    ])('reads src/lib/%s', (file, libFolder, libSubpath) => {
      expect(library(`libs/orders/core/src/lib/${file}`)).toMatchObject({
        libFolder,
        libSubpath,
      });
    });

    it('takes only src/index.ts as the barrel', () => {
      expect(library('libs/orders/core/src/index.ts').isBarrel).toBe(true);
      expect(library('libs/orders/core/src/lib/index.ts').isBarrel).toBe(false);
      expect(library('libs/orders/core/src/index.spec.ts').isBarrel).toBe(
        false,
      );
    });

    it('reads a library file outside src', () => {
      expect(library('libs/orders/core/jest.config.ts')).toMatchObject({
        root: 'libs/orders/core',
        layer: 'core',
        isSource: false,
        isEslintConfig: false,
      });
      expect(library('libs/orders/core/eslint.config.mjs')).toMatchObject({
        root: 'libs/orders/core',
        isSource: false,
        isEslintConfig: true,
      });
    });

    it.each([
      ['libs/orders/core/src/lib/domain/order.spec.ts', true, false],
      ['libs/orders/core/src/lib/domain/order.test.tsx', true, false],
      ['libs/orders/core/src/lib/domain/order.testing.ts', false, true],
      ['libs/orders/core/src/lib/domain/order.ts', false, false],
    ])('reads the roles of %s', (relative, isSpec, isTesting) => {
      expect(library(relative)).toMatchObject({ isSpec, isTesting });
    });

    it.each([
      ['libs/orders/core/src/lib/orders-core.module.spec.ts', true],
      ['libs/orders/core/src/lib/orders-core.module.test.mts', true],
      ['libs/orders/core/src/lib/orders-core.module.ts', false],
      [
        'libs/billing/core/src/lib/application/order-placed.event-handler.spec.ts',
        false,
      ],
    ])('reads whether %s is a module spec', (relative, isModuleSpec) => {
      expect(library(relative).isModuleSpec).toBe(isModuleSpec);
    });
  });

  describe('applications', () => {
    it('reads the composition root', () => {
      expect(application('apps/web/src/composition-root.ts')).toMatchObject({
        root: 'apps/web',
        app: 'web',
        isSource: true,
        isCompositionRoot: true,
        isSpec: false,
      });
    });

    it('does not take the composition root spec as a root', () => {
      expect(
        application('apps/web/src/composition-root.spec.ts'),
      ).toMatchObject({ isCompositionRoot: false, isSpec: true });
    });

    it('reads another source file', () => {
      expect(application('apps/web/src/main.ts')).toMatchObject({
        app: 'web',
        isSource: true,
        isCompositionRoot: false,
      });
    });

    it('reads a testing file and a file outside src', () => {
      expect(application('apps/web/src/app.testing.ts').isTesting).toBe(true);
      expect(application('apps/web/eslint.config.mjs')).toMatchObject({
        isSource: false,
        isEslintConfig: true,
      });
    });

    it('works when cwd is the application directory', () => {
      expect(
        classifyFilePath(
          '/ws/apps/web/src/composition-root.ts',
          '/ws/apps/web',
        ),
      ).toMatchObject({ kind: 'application', isCompositionRoot: true });
    });
  });

  describe('files outside libs and apps', () => {
    it.each(['tools/x.ts', 'packages/nx/src/x.ts', 'libs/README.md'])(
      'gives kind none for %s',
      (relative) => {
        expect(classify(relative)).toEqual({
          kind: 'none',
          path: relative,
          isSpec: false,
          isModuleSpec: false,
          isTesting: false,
          isEslintConfig: false,
        });
      },
    );

    it('flags the root ESLint config', () => {
      expect(classify('eslint.config.mjs')).toEqual({
        kind: 'none',
        path: 'eslint.config.mjs',
        isSpec: false,
        isModuleSpec: false,
        isTesting: false,
        isEslintConfig: true,
      });
    });

    it('gives kind none for a virtual file name', () => {
      expect(classifyFilePath('<input>', WS)).toMatchObject({
        kind: 'none',
        path: '<input>',
      });
    });
  });

  describe('Windows paths', () => {
    it.each([
      'libs/orders/features-web/src/lib/application/x.ts',
      'libs/team/orders/core/src/index.ts',
      'libs/shared/contracts/src/lib/x.spec.ts',
      'apps/web/src/composition-root.ts',
      'tools/x.ts',
    ])('reads %s as its POSIX form', (relative) => {
      const windows = classifyFilePath(
        `C:\\ws\\${relative.replace(/\//g, '\\')}`,
        'c:\\ws',
      );
      expect(windows).toEqual(classify(relative));
    });

    it('reads a Windows project-root cwd', () => {
      expect(
        classifyFilePath(
          'C:\\ws\\libs\\orders\\core\\src\\index.ts',
          'C:\\ws\\libs\\orders\\core',
        ),
      ).toEqual(classify('libs/orders/core/src/index.ts'));
    });
  });
});

describe('filePathOf', () => {
  it('reads filename and cwd from a rule context', () => {
    const context = {
      filename: '/ws/libs/orders/core/src/lib/domain/order.ts',
      cwd: '/ws',
    };
    expect(filePathOf(context)).toEqual(
      classifyFilePath(context.filename, context.cwd),
    );
  });
});
