import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { parseNodes } from '../../test/parse-nodes.js';
import {
  boundTokenOwner,
  hasFunctionKeyword,
  importedNames,
  isBareSpecifier,
  isContainerReceiver,
  isPackage,
  isUseContainerCall,
  isValueImport,
  lastSegment,
  localNamesOf,
  type ModuleNode,
  packageNameOf,
} from './module-syntax.js';

function moduleNode(code: string): ModuleNode {
  const node = parseNodes(code).find(
    (candidate): candidate is ModuleNode =>
      candidate.type === AST_NODE_TYPES.ImportDeclaration ||
      candidate.type === AST_NODE_TYPES.ExportNamedDeclaration ||
      candidate.type === AST_NODE_TYPES.ExportAllDeclaration,
  );
  if (node === undefined) throw new Error(`no module node in "${code}"`);
  return node;
}

function functionExpression(code: string): TSESTree.FunctionExpression {
  const node = parseNodes(code).find(
    (candidate): candidate is TSESTree.FunctionExpression =>
      candidate.type === AST_NODE_TYPES.FunctionExpression,
  );
  if (node === undefined)
    throw new Error(`no function expression in "${code}"`);
  return node;
}

describe('isPackage', () => {
  it.each([
    ['inversify', true],
    ['inversify/lib/x', true],
    ['inversify-react', false],
    ['@inversifyjs/core', false],
  ])('%s is inversify: %s', (source, expected) => {
    expect(isPackage(source, 'inversify')).toBe(expected);
  });
});

describe('isBareSpecifier', () => {
  it.each([
    ['@org/orders-contracts', true],
    ['inversify', true],
    ['node:fs', true],
    ['./lib/x.port', false],
    ['../x', false],
    ['/abs/x', false],
  ])('%s: %s', (source, expected) => {
    expect(isBareSpecifier(source)).toBe(expected);
  });
});

describe('packageNameOf', () => {
  it.each([
    ['@acme/shared-infrastructure-node', '@acme/shared-infrastructure-node'],
    [
      '@acme/shared-infrastructure-web/src/lib/x',
      '@acme/shared-infrastructure-web',
    ],
    ['shared-infrastructure-native', 'shared-infrastructure-native'],
    ['pkg/sub/path', 'pkg'],
    ['node:fs', 'node:fs'],
    ['./x', undefined],
    ['../x/y', undefined],
    ['/abs/x', undefined],
  ])('%s gives %j', (specifier, name) => {
    expect(packageNameOf(specifier)).toBe(name);
  });
});

describe('lastSegment', () => {
  it.each([
    ['a', 'a'],
    ['@s/p', 'p'],
    ['./x/y.testing', 'y.testing'],
    ['pkg/', ''],
  ])('%s gives %j', (specifier, last) => {
    expect(lastSegment(specifier)).toBe(last);
  });
});

describe('isValueImport', () => {
  it.each([
    ["import { a } from 'x';", true],
    ["import a from 'x';", true],
    ["import * as a from 'x';", true],
    ["import 'x';", true],
    ["import { type a, b } from 'x';", true],
    ["export { a } from 'x';", true],
    ["export * from 'x';", true],
    ["export * as a from 'x';", true],
    ["import type { a } from 'x';", false],
    ["import { type a, type b } from 'x';", false],
    ["export type { a } from 'x';", false],
    ["export { type a } from 'x';", false],
    ["export type * from 'x';", false],
  ])('%s: %s', (code, expected) => {
    expect(isValueImport(moduleNode(code))).toBe(expected);
  });
});

describe('hasFunctionKeyword', () => {
  it.each([
    ['const f = function () {};', true],
    ['const o = { f: function () {} };', true],
    ['call(function () {});', true],
    ['const o = { f() {} };', false],
    ['const o = { get f() { return 1; } };', false],
    ['const o = { set f(v) {} };', false],
    ['class C { m() {} }', false],
    ['class C { get v() { return 1; } }', false],
  ])('%s: %s', (code, expected) => {
    expect(hasFunctionKeyword(functionExpression(code))).toBe(expected);
  });
});

describe('importedNames', () => {
  it('maps every local name of a named import to its imported name', () => {
    const [program] = parseNodes(
      "import { A as B, C } from 'x';\nimport D from 'y';\nimport * as E from 'z';",
    );
    if (program?.type !== AST_NODE_TYPES.Program) throw new Error('no program');
    expect([...importedNames(program)]).toEqual([
      ['B', 'A'],
      ['C', 'C'],
    ]);
  });
});

describe('localNamesOf', () => {
  function program(code: string): TSESTree.Program {
    const [node] = parseNodes(code);
    if (node?.type !== AST_NODE_TYPES.Program) throw new Error('no program');
    return node;
  }
  const fromKernel = (source: string) =>
    isPackage(source, '@tactical-ddd/core');

  it('collects the local names of the export from every accepted source', () => {
    const code = [
      "import { DomainEventBus } from '@tactical-ddd/core';",
      "import { DomainEventBus as Bus } from '@tactical-ddd/core/lib';",
      "import type { DomainEventBus as TypedBus } from '@tactical-ddd/core';",
    ].join('\n');
    expect([
      ...localNamesOf(program(code), 'DomainEventBus', fromKernel),
    ]).toEqual(['DomainEventBus', 'Bus', 'TypedBus']);
  });

  it('ignores another source, another name, default and namespace imports', () => {
    const code = [
      "import { DomainEventBus } from 'other-bus';",
      "import { EventBus } from '@tactical-ddd/core';",
      "import DomainEventBus2 from '@tactical-ddd/core';",
      "import * as core from '@tactical-ddd/core';",
    ].join('\n');
    expect(localNamesOf(program(code), 'DomainEventBus', fromKernel).size).toBe(
      0,
    );
  });
});

describe('boundTokenOwner', () => {
  function call(code: string): TSESTree.CallExpression {
    const node = parseNodes(code).find(
      (candidate): candidate is TSESTree.CallExpression =>
        candidate.type === AST_NODE_TYPES.CallExpression,
    );
    if (node === undefined) throw new Error(`no call in "${code}"`);
    return node;
  }

  it.each([
    ['bind(X.$);', 'X'],
    ['c.bind(X.$);', 'X'],
    ['bind(X);', undefined],
    ['bind(a.b.$);', undefined],
    ['bind(X[$]);', undefined],
    ['c[bind](X.$);', undefined],
    ['bind();', undefined],
    ['rebind(X.$);', undefined],
  ])('%s gives %s', (code, expected) => {
    expect(boundTokenOwner(call(code))).toBe(expected);
  });
});

describe('isContainerReceiver', () => {
  /** The receiver of the `.load(…)` call in `code`. */
  function receiver(code: string): TSESTree.Expression {
    const node = parseNodes(code).find(
      (candidate): candidate is TSESTree.MemberExpression =>
        candidate.type === AST_NODE_TYPES.MemberExpression &&
        candidate.property.type === AST_NODE_TYPES.Identifier &&
        candidate.property.name === 'load',
    );
    if (node === undefined) throw new Error(`no .load in "${code}"`);
    return node.object;
  }

  it.each([
    ['container.load(m);', true],
    ['appContainer.load(m);', true],
    ['class A { f() { this.container.load(m); } }', true],
    ['useContainer().load(m);', true],
    ['useContainer(select).load(m);', false],
    ['this[container].load(m);', false],
    ['foo.load(m);', false],
  ])('%s: %s', (code, expected) => {
    expect(isContainerReceiver(receiver(code))).toBe(expected);
  });
});

describe('isUseContainerCall', () => {
  function call(code: string): TSESTree.CallExpression {
    const node = parseNodes(code).find(
      (candidate): candidate is TSESTree.CallExpression =>
        candidate.type === AST_NODE_TYPES.CallExpression,
    );
    if (node === undefined) throw new Error(`no call in "${code}"`);
    return node;
  }

  it.each([
    ['useContainer();', true],
    ['useContainer((c) => c.get(X.$));', true],
    ['di.useContainer();', false],
    ['useInjection(X.$);', false],
  ])('%s: %s', (code, expected) => {
    expect(isUseContainerCall(call(code))).toBe(expected);
  });
});
