import {
  addProjectConfiguration,
  getProjects,
  removeProjectConfiguration,
  type Tree,
  writeJson,
} from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';

import { useCaseGenerator } from './use-case';
import { domainGenerator } from '../domain/domain';
import type { DomainGeneratorSchema } from '../domain/schema';
import { filesWithoutRole, hasFileRole } from '../../utils/file-roles.testing';
import { loadEnsureTypescript } from '../../utils/module-bindings';

// See domain.spec.ts: prettier's ESM shim does not load under jest's VM, and the
// delegated `@nx/js` generator loads it eagerly.
jest.mock('prettier', () => ({
  __esModule: true,
  resolveConfig: async () => ({}),
  getFileInfo: async () => ({ ignored: false, inferredParser: 'typescript' }),
  format: async (content: string) => content,
}));

const CORE = 'libs/orders/core';
const MODULE = `${CORE}/src/lib/orders-core.module.ts`;
const BARREL = `${CORE}/src/index.ts`;
const USE_CASES = `${CORE}/src/lib/application/use-cases`;
const USE_CASE = `${USE_CASES}/place-order.use-case.ts`;
const SPEC = `${USE_CASES}/place-order.use-case.spec.ts`;
const BIND = 'bind(PlaceOrderUseCase).toSelf().inSingletonScope();';

// TypeScript is reached the way the generator reaches it, through `@nx/js`
// (ADR-0014): the plugin does not declare it as a dependency.
const ts = loadEnsureTypescript()();
type Node = Parameters<typeof ts.forEachChild>[0];

/** The module's import declarations, as `<names> from <specifier>`. */
function importsOf(source: string): string[] {
  const file = ts.createSourceFile('m.ts', source, ts.ScriptTarget.Latest);
  return file.statements.filter(ts.isImportDeclaration).map((statement) => {
    const from = ts.isStringLiteral(statement.moduleSpecifier)
      ? statement.moduleSpecifier.text
      : '';
    const bindings = statement.importClause?.namedBindings;
    const names =
      bindings && ts.isNamedImports(bindings)
        ? bindings.elements.map((element) => element.name.text).join(',')
        : '';
    return `${names} from ${from}`;
  });
}

/** How many `bind(<token>)` calls the module makes (comments excluded). */
function bindCount(source: string, token: string): number {
  const file = ts.createSourceFile(
    'm.ts',
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  let count = 0;
  const visit = (node: Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'bind' &&
      node.arguments[0]?.getText(file) === token
    ) {
      count++;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return count;
}

describe('use-case generator', () => {
  let tree: Tree;
  let log: jest.SpyInstance;
  let warn: jest.SpyInstance;

  const read = (path: string): string => tree.read(path, 'utf-8') ?? '';

  const domain = (
    directory = 'libs/orders',
    unitTestRunner: DomainGeneratorSchema['unitTestRunner'] = 'jest',
  ) =>
    domainGenerator(tree, {
      name: 'orders',
      directory,
      layers: ['contracts', 'core'],
      preset: 'none',
      linter: 'none',
      unitTestRunner,
      bundler: 'tsc',
      prefix: '@proj',
    } satisfies DomainGeneratorSchema);

  const run = (name = 'place-order') =>
    useCaseGenerator(tree, { domain: 'orders', name });

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('in a generated context', () => {
    beforeEach(async () => {
      await domain();
      log.mockClear();
      warn.mockClear();
    });

    it('writes the use case and its spec under application/use-cases with TD-0023 names', async () => {
      await run();

      expect(tree.exists(USE_CASE)).toBe(true);
      expect(tree.exists(SPEC)).toBe(true);
      expect(hasFileRole(USE_CASE)).toBe(true);
      expect(hasFileRole(SPEC)).toBe(true);
      expect(filesWithoutRole(tree)).toEqual([]);
    });

    it('writes an injectable class implementing the kernel UseCase', async () => {
      await run();

      const content = read(USE_CASE);
      expect(content).toContain("import { injectable } from 'inversify';");
      expect(content).toContain(
        "import type { UseCase } from '@tactical-ddd/core';",
      );
      expect(content).toContain('@injectable()');
      expect(content).toContain(
        'export class PlaceOrderUseCase implements UseCase<[], Promise<void>>',
      );
      expect(read(SPEC)).toContain(
        "import { PlaceOrderUseCase } from './place-order.use-case';",
      );
    });

    it('normalises a PascalCase name to the same file', async () => {
      await run('PlaceOrder');

      expect(tree.exists(USE_CASE)).toBe(true);
      expect(read(USE_CASE)).toContain('export class PlaceOrderUseCase');
    });

    it('adds one import and one bind to the core module and keeps the rest', async () => {
      const before = read(MODULE);

      await run();

      const after = read(MODULE);
      const added = importsOf(after).filter(
        (line) => !importsOf(before).includes(line),
      );
      expect(added).toEqual([
        'PlaceOrderUseCase from ./application/use-cases/place-order.use-case',
      ]);
      expect(bindCount(after, 'PlaceOrderUseCase')).toBe(1);
      expect(after).toContain(`options.${BIND}`);
      // Insertions only: every line of the module is still there, in order.
      const lines = before.split('\n');
      let cursor = 0;
      for (const line of after.split('\n')) {
        if (line === lines[cursor]) {
          cursor++;
        }
      }
      expect(cursor).toBe(lines.length);
    });

    it('leaves the core barrel untouched (TD-0002)', async () => {
      const before = read(BARREL);

      await run();

      expect(read(BARREL)).toBe(before);
    });

    it('is a no-op on a second run', async () => {
      await run();
      const snapshot = [USE_CASE, SPEC, MODULE, BARREL].map(read);

      await run();

      expect([USE_CASE, SPEC, MODULE, BARREL].map(read)).toEqual(snapshot);
      expect(bindCount(read(MODULE), 'PlaceOrderUseCase')).toBe(1);
    });

    it('keeps an existing use case file and still binds it', async () => {
      tree.write(USE_CASE, '// hand-written\n');

      await run();

      expect(read(USE_CASE)).toBe('// hand-written\n');
      expect(log.mock.calls.map(([line]) => String(line))).toEqual(
        expect.arrayContaining([
          expect.stringContaining(`${USE_CASE} exists; kept as it is.`),
        ]),
      );
      expect(bindCount(read(MODULE), 'PlaceOrderUseCase')).toBe(1);
    });

    it('writes the files and logs the lines to paste when the module is unrecognised', async () => {
      const unrecognised = 'export const ordersCoreModule = undefined;\n';
      tree.write(MODULE, unrecognised);

      await run();

      expect(tree.exists(USE_CASE)).toBe(true);
      expect(tree.exists(SPEC)).toBe(true);
      expect(read(MODULE)).toBe(unrecognised);
      // `warning` from utils/logger writes through console.warn.
      expect(warn).toHaveBeenCalledTimes(1);
      const message = String(warn.mock.calls[0][0]);
      expect(message).toContain(MODULE);
      expect(message).toContain(BIND);
      expect(message).toContain(
        "import { PlaceOrderUseCase } from './application/use-cases/place-order.use-case';",
      );
    });
  });

  it('logs the lines to paste when the core has no *.module.ts', async () => {
    await domain();
    tree.delete(MODULE);
    warn.mockClear();

    await run();

    expect(tree.exists(USE_CASE)).toBe(true);
    expect(tree.exists(SPEC)).toBe(true);
    expect(tree.exists(MODULE)).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    const message = String(warn.mock.calls[0][0]);
    expect(message).toContain(`No *.module.ts was found in ${CORE}/src/lib`);
    expect(message).toContain(BIND);
    expect(message).toContain(
      "import { PlaceOrderUseCase } from './application/use-cases/place-order.use-case';",
    );
  });

  it('does not write a spec when the core has no test runner', async () => {
    await domain('libs/orders', 'none');
    log.mockClear();

    await run();

    expect(tree.exists(USE_CASE)).toBe(true);
    expect(tree.exists(SPEC)).toBe(false);
    expect(log.mock.calls.map(([line]) => String(line))).toEqual(
      expect.arrayContaining([
        expect.stringContaining(`${SPEC} was not written.`),
      ]),
    );
  });

  it('imports the vitest API in the spec when vitest has no globals', async () => {
    await domain('libs/orders', 'none');
    tree.write(
      `${CORE}/vitest.config.ts`,
      "export default { test: { environment: 'node' } };\n",
    );

    await run();

    expect(read(SPEC)).toContain(
      "import { describe, expect, it } from 'vitest';",
    );
  });

  it('relies on the globals of a jest core', async () => {
    await domain();

    await run();

    expect(read(SPEC)).not.toContain('import { describe');
  });

  it.each(['../../../apps/x/evil', 'a/b', "a'); x //", 'a.b'])(
    'rejects the name %j and writes nothing',
    async (name) => {
      await domain();
      const before = tree.listChanges().length;

      await expect(run(name)).rejects.toThrow('is not a valid element name');
      expect(tree.listChanges().length).toBe(before);
    },
  );

  it('uses .js specifiers in an ES module core', async () => {
    await domain();
    writeJson(tree, `${CORE}/package.json`, {
      ...JSON.parse(read(`${CORE}/package.json`)),
      type: 'module',
    });

    await run();

    expect(importsOf(read(MODULE))).toContain(
      'PlaceOrderUseCase from ./application/use-cases/place-order.use-case.js',
    );
    expect(read(SPEC)).toContain(
      "import { PlaceOrderUseCase } from './place-order.use-case.js';",
    );
  });

  it('rejects a missing context and writes nothing', async () => {
    await expect(run()).rejects.toThrow('nx g @tactical-ddd/nx:domain');
    expect(tree.exists(USE_CASES)).toBe(false);
    expect(
      tree.listChanges().some((change) => change.path.includes('use-cases')),
    ).toBe(false);
  });

  it('finds a core outside libs/<name> by its tags (ADR-0015)', async () => {
    await domain();
    const module = read(MODULE);
    const root = 'packages/sales-core';
    addProjectConfiguration(tree, 'sales-core', {
      root,
      sourceRoot: `${root}/src`,
      projectType: 'library',
      tags: ['scope:orders', 'domain:orders', 'type:core'],
    });
    tree.write(`${root}/src/lib/orders-core.module.ts`, module);
    tree.write(`${root}/src/index.ts`, '');
    // Only the moved library carries the context's core tags now.
    tree.delete(CORE);
    for (const [name, project] of getProjects(tree)) {
      if (project.root === CORE) {
        removeProjectConfiguration(tree, name);
      }
    }

    await run();

    const moved = `${root}/src/lib/application/use-cases/place-order.use-case.ts`;
    expect(tree.exists(moved)).toBe(true);
    expect(
      bindCount(
        read(`${root}/src/lib/orders-core.module.ts`),
        'PlaceOrderUseCase',
      ),
    ).toBe(1);
  });

  describe('module spec (TD-0017)', () => {
    /** Whitespace dropped, so the assertions do not depend on Prettier's wrapping. */
    const squash = (text: string): string => text.replace(/\s+/g, '');
    const count = (text: string, needle: string): number =>
      squash(text).split(squash(needle)).length - 1;
    const warned = (): string =>
      warn.mock.calls.map(([line]) => String(line)).join('\n');
    const HAND_WRITTEN = `describe('module', () => {
  it('is hand-written', () => {
    expect(true).toBe(true);
  });
});
`;

    const MODULE_SPEC = `${CORE}/src/lib/orders-core.module.spec.ts`;
    const LINE =
      'expect(container.get(PlaceOrderUseCase)).toBeInstanceOf(PlaceOrderUseCase);';

    beforeEach(async () => {
      await domain();
      log.mockClear();
      warn.mockClear();
    });

    it('resolves the use case once, and a second run is a no-op', async () => {
      await run();

      const spec = read(MODULE_SPEC);
      expect(count(spec, LINE)).toBe(1);
      expect(spec).toContain(
        "import { PlaceOrderUseCase } from './application/use-cases/place-order.use-case';",
      );

      await run();
      expect(read(MODULE_SPEC)).toBe(spec);
    });

    it('logs the lines for a spec it does not recognise and leaves it byte-identical', async () => {
      tree.write(MODULE_SPEC, HAND_WRITTEN);

      await run();

      expect(tree.exists(USE_CASE)).toBe(true);
      expect(read(MODULE_SPEC)).toBe(HAND_WRITTEN);
      expect(warned()).toContain(MODULE_SPEC);
      expect(count(warned(), LINE)).toBe(1);
    });

    it('leaves the spec byte-identical when the module is unrecognised', async () => {
      const scaffolded = read(MODULE_SPEC);
      tree.write(MODULE, 'export const ordersCoreModule = undefined;\n');

      await run();

      expect(tree.exists(USE_CASE)).toBe(true);
      expect(read(MODULE_SPEC)).toBe(scaffolded);
      // The warning names the module only: no spec line for a binding the
      // module does not hold.
      expect(warned()).toContain(MODULE);
      expect(warned()).not.toContain(MODULE_SPEC);
      expect(count(warned(), LINE)).toBe(0);
    });
  });
});
