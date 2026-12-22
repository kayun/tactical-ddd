import type { TSESTree } from '@typescript-eslint/utils';
import { parseComments } from '../../test/parse-nodes.js';
import {
  disableDirectivesOf,
  parseDisableDirective,
} from './disable-directives.js';

function sourceOf(code: string): { getAllComments(): TSESTree.Comment[] } {
  const comments = parseComments(code);
  return { getAllComments: () => comments };
}

function only(code: string): ReturnType<typeof parseDisableDirective> {
  const comments = parseComments(code);
  expect(comments).toHaveLength(1);
  const [comment] = comments;
  if (comment === undefined) throw new Error(`no comment in "${code}"`);
  return parseDisableDirective(comment);
}

describe('parseDisableDirective', () => {
  it.each([
    ['eslint-disable', '// eslint-disable a/b', 'Line'],
    ['eslint-disable', '/* eslint-disable a/b */', 'Block'],
    ['eslint-disable-line', 'x; // eslint-disable-line a/b', 'Line'],
    ['eslint-disable-line', 'x; /* eslint-disable-line a/b */', 'Block'],
    ['eslint-disable-next-line', '// eslint-disable-next-line a/b', 'Line'],
    ['eslint-disable-next-line', '/* eslint-disable-next-line a/b */', 'Block'],
  ] as const)('reads %s in "%s"', (kind, code, type) => {
    const directive = only(code);
    expect(directive?.kind).toBe(kind);
    expect(directive?.rules).toEqual(['a/b']);
    expect(directive?.comment.type).toBe(type);
  });

  it('reads a comma list with spaces', () => {
    expect(only('/* eslint-disable  a/b ,c,  @x/y-z  */')?.rules).toEqual([
      'a/b',
      'c',
      '@x/y-z',
    ]);
  });

  it('drops empty list entries', () => {
    expect(only('/* eslint-disable a,, b, */')?.rules).toEqual(['a', 'b']);
  });

  it('strips the -- reason suffix, a comma in the reason included', () => {
    expect(
      only('// eslint-disable-next-line a/b, c -- legacy, see docs')?.rules,
    ).toEqual(['a/b', 'c']);
    expect(only('/* eslint-disable a/b --- why */')?.rules).toEqual(['a/b']);
  });

  it('strips an empty -- description at the end of a block comment', () => {
    expect(only('/* eslint-disable a/b -- */')?.rules).toEqual(['a/b']);
    expect(only('x; /* eslint-disable-line a/b, c -- */')?.rules).toEqual([
      'a/b',
      'c',
    ]);
  });

  it('keeps a dash inside a rule name', () => {
    expect(only('/* eslint-disable a/no-x--y */')?.rules).toEqual([
      'a/no-x--y',
    ]);
  });

  it('gives no rule for a bare directive', () => {
    expect(only('/* eslint-disable */')?.rules).toEqual([]);
    expect(only('x; // eslint-disable-line')?.rules).toEqual([]);
    expect(only('// eslint-disable-next-line -- because')?.rules).toEqual([]);
  });

  it('reads a multi-line block comment as is', () => {
    expect(only('/* eslint-disable\n  a/b,\n  c\n*/')?.rules).toEqual([
      'a/b',
      'c',
    ]);
  });

  it.each([
    '/* eslint-enable a/b */',
    '// eslint-disabled a/b',
    '// eslint-disable-nextline a/b',
    '// a plain comment',
    '/** eslint-disable a/b */',
    '// see eslint-disable a/b',
  ])('reads no directive in "%s"', (code) => {
    expect(only(code)).toBeUndefined();
  });
});

describe('disableDirectivesOf', () => {
  it('lists the directives of a file in source order', () => {
    const code = `/* eslint-disable a */
// a plain comment
const x = 1; // eslint-disable-line b
/* eslint-enable a */
// eslint-disable-next-line c, d -- reason
const y = 2;
`;
    expect(
      disableDirectivesOf(sourceOf(code)).map(({ kind, rules, comment }) => ({
        kind,
        rules,
        line: comment.loc.start.line,
      })),
    ).toEqual([
      { kind: 'eslint-disable', rules: ['a'], line: 1 },
      { kind: 'eslint-disable-line', rules: ['b'], line: 3 },
      { kind: 'eslint-disable-next-line', rules: ['c', 'd'], line: 5 },
    ]);
  });

  it('lists nothing for a file without directives', () => {
    expect(disableDirectivesOf(sourceOf('const x = 1; // note\n'))).toEqual([]);
  });
});
