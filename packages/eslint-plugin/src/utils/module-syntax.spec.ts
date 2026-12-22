import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { parseNodes } from '../../test/parse-nodes.js';
import {
  hasFunctionKeyword,
  isBareSpecifier,
  isPackage,
  isValueImport,
  type ModuleNode,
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
