import { SKILL_STAMP, stampedSkill } from './guide-stamp';

describe('stampedSkill', () => {
  it('puts the stamp on the line right after the closing frontmatter fence', () => {
    const body = '---\nname: x\ndescription: y\n---\n\n# X\n';

    const lines = stampedSkill(body, '1.2.3', 'tactical-ddd-x').split('\n');

    expect(lines.slice(0, 4)).toEqual([
      '---',
      'name: x',
      'description: y',
      '---',
    ]);
    expect(lines[4].startsWith(`${SKILL_STAMP} v1.2.3 `)).toBe(true);
    expect(lines.slice(5).join('\n')).toBe('\n# X\n');
  });

  it('throws for a body with no frontmatter', () => {
    expect(() =>
      stampedSkill('# X\n\n---\n', '1.2.3', 'tactical-ddd-x'),
    ).toThrow(/tactical-ddd-x has no frontmatter/);
  });

  it('throws for a frontmatter that is never closed', () => {
    expect(() =>
      stampedSkill('---\nname: x\n\n# X\n', '1.2.3', 'tactical-ddd-x'),
    ).toThrow(/tactical-ddd-x has no frontmatter/);
  });
});
