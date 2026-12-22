import { type Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import {
  elementNames,
  ensureBarrelExport,
  generateElementFiles,
  writeElementFile,
} from './element-files';

describe('elementNames', () => {
  it.each([
    ['place-order', 'place-order', 'PlaceOrder'],
    ['PlaceOrder', 'place-order', 'PlaceOrder'],
    ['placeOrder2', 'place-order2', 'PlaceOrder2'],
  ])('names %j %j / %j', (name, fileName, className) => {
    expect(elementNames(name)).toEqual({ fileName, className });
  });

  it.each(['', '../x', 'a/b', 'a\\b', "a'b", 'a.b', '1st'])(
    'rejects %j',
    (name) => {
      expect(() => elementNames(name)).toThrow('is not a valid element name');
    },
  );
});

describe('writeElementFile', () => {
  let tree: Tree;
  let log: jest.SpyInstance;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    log.mockRestore();
  });

  it('writes a new file', () => {
    const result = writeElementFile(
      tree,
      'libs/sales/core/src/lib/place-order.use-case.ts',
      'export class PlaceOrder {}\n',
    );

    expect(result).toBe('written');
    expect(
      tree.read('libs/sales/core/src/lib/place-order.use-case.ts', 'utf-8'),
    ).toBe('export class PlaceOrder {}\n');
    expect(log).not.toHaveBeenCalled();
  });

  it('keeps an existing file and logs its path', () => {
    const path = 'libs/sales/core/src/lib/place-order.use-case.ts';
    tree.write(path, '// hand-written\n');

    const result = writeElementFile(tree, path, 'export class PlaceOrder {}\n');

    expect(result).toBe('kept');
    expect(tree.read(path, 'utf-8')).toBe('// hand-written\n');
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).toContain(
      `${path} exists; kept as it is.`,
    );
  });
});

describe('generateElementFiles', () => {
  const directory = 'libs/sales/core/src/lib/application/use-cases';
  const useCase = `${directory}/place-order.use-case.ts`;
  const spec = `${directory}/place-order.use-case.spec.ts`;
  let tree: Tree;
  let log: jest.SpyInstance;
  let templates: string;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    // The templates are read from disk by `generateFiles`, as a generator's are.
    templates = mkdtempSync(join(tmpdir(), 'element-files-'));
    mkdirSync(templates, { recursive: true });
    writeFileSync(
      join(templates, '__fileName__.use-case.ts.template'),
      'export class <%= className %>UseCase {}\n',
    );
    writeFileSync(
      join(templates, '__fileName__.use-case.spec.ts.template'),
      "it('<%= className %>', () => undefined);\n",
    );
  });

  afterEach(() => {
    log.mockRestore();
    rmSync(templates, { recursive: true, force: true });
  });

  const render = () =>
    generateElementFiles(
      tree,
      templates,
      directory,
      { fileName: 'place-order', className: 'PlaceOrder' },
      [useCase, spec],
    );

  it('writes every missing target', () => {
    const results = render();

    expect(results.get(useCase)).toBe('written');
    expect(results.get(spec)).toBe('written');
    expect(tree.read(useCase, 'utf-8')).toBe(
      'export class PlaceOrderUseCase {}\n',
    );
    expect(tree.read(spec, 'utf-8')).toBe(
      "it('PlaceOrder', () => undefined);\n",
    );
    expect(log).not.toHaveBeenCalled();
  });

  it('keeps an existing target byte-identical and logs it once', () => {
    tree.write(useCase, '// hand-written\n');

    const results = render();

    expect(results.get(useCase)).toBe('kept');
    expect(results.get(spec)).toBe('written');
    expect(tree.read(useCase, 'utf-8')).toBe('// hand-written\n');
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).toContain(
      `${useCase} exists; kept as it is.`,
    );
  });
});

describe('ensureBarrelExport', () => {
  let tree: Tree;
  let warn: jest.SpyInstance;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  function cjsLibrary(): string {
    tree.write(
      'libs/sales/core/package.json',
      JSON.stringify({ name: '@acme/sales-core', type: 'commonjs' }),
    );
    const barrel = 'libs/sales/core/src/index.ts';
    tree.write(barrel, "export * from './lib/order';\n");
    return barrel;
  }

  function esmLibrary(): string {
    tree.write(
      'libs/sales/core/package.json',
      JSON.stringify({ name: '@acme/sales-core', type: 'module' }),
    );
    const barrel = 'libs/sales/core/src/index.ts';
    tree.write(barrel, "export * from './lib/order.js';\n");
    return barrel;
  }

  it('appends the export without a suffix in a CommonJS library', () => {
    const barrel = cjsLibrary();

    const result = ensureBarrelExport(
      tree,
      barrel,
      './lib/place-order.use-case',
    );

    expect(result).toBe('added');
    expect(tree.read(barrel, 'utf-8')).toBe(
      "export * from './lib/order';\n" +
        "export * from './lib/place-order.use-case';\n",
    );
  });

  it('appends the export with the .js suffix in an ES module library', () => {
    const barrel = esmLibrary();

    const result = ensureBarrelExport(
      tree,
      barrel,
      './lib/place-order.use-case',
    );

    expect(result).toBe('added');
    expect(tree.read(barrel, 'utf-8')).toBe(
      "export * from './lib/order.js';\n" +
        "export * from './lib/place-order.use-case.js';\n",
    );
  });

  it('adds the export once', () => {
    const barrel = cjsLibrary();
    ensureBarrelExport(tree, barrel, './lib/place-order.use-case');
    const afterFirst = tree.read(barrel, 'utf-8');

    const result = ensureBarrelExport(
      tree,
      barrel,
      './lib/place-order.use-case',
    );

    expect(result).toBe('present');
    expect(tree.read(barrel, 'utf-8')).toBe(afterFirst);
  });

  it('counts an existing .js or double-quoted export as present', () => {
    const barrel = cjsLibrary();
    tree.write(
      barrel,
      'export * from \'./lib/order.js\';\nexport * from "./lib/customer";\n',
    );

    expect(ensureBarrelExport(tree, barrel, './lib/order')).toBe('present');
    expect(ensureBarrelExport(tree, barrel, './lib/customer')).toBe('present');
    expect(tree.read(barrel, 'utf-8')).toBe(
      'export * from \'./lib/order.js\';\nexport * from "./lib/customer";\n',
    );
  });

  it('adds a newline before the export when the barrel does not end with one', () => {
    const barrel = cjsLibrary();
    tree.write(barrel, "export * from './lib/order';");

    ensureBarrelExport(tree, barrel, './lib/customer');

    expect(tree.read(barrel, 'utf-8')).toBe(
      "export * from './lib/order';\nexport * from './lib/customer';\n",
    );
  });

  it('writes nothing and logs the line to add when the barrel is missing', () => {
    const barrel = 'libs/sales/core/src/index.ts';

    const result = ensureBarrelExport(tree, barrel, './lib/order');

    expect(result).toBe('missing');
    expect(tree.exists(barrel)).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain(
      "export * from './lib/order';",
    );
  });
});
