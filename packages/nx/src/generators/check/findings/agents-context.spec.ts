import {
  addProjectConfiguration,
  getProjects,
  readNxJson,
  updateNxJson,
  type Tree,
} from '@nx/devkit';

import { agentsContextSyncGenerator } from '../../agents-context-sync/agents-context-sync';
import {
  POINTER_END,
  POINTER_START,
} from '../../agents-context-sync/legacy-guide';
import {
  SCAFFOLDED_DOMAIN,
  changesDuring,
  scaffoldedTree,
} from '../check.testing';
import { buildCheckContext } from '../context';
import type { Finding } from '../finding';
import { LibraryType } from '../../../types';
import { agentsContext } from './agents-context';

// See init.spec.ts: prettier's ESM shim does not load under jest's VM, and the
// delegated `@nx/js` generators load it eagerly.
jest.mock('prettier', () => ({
  __esModule: true,
  resolveConfig: async () => ({}),
  getFileInfo: async () => ({ ignored: false, inferredParser: 'typescript' }),
  format: async (content: string) => content,
}));

jest.setTimeout(60_000);

const ADR_DIRECTORY = 'docs/adr/td';
const FIX = 'nx g @tactical-ddd/nx:agents-context-sync';
const TEAM_RULE = 'Our team rule: never call the api.';

describe('agents-context findings', () => {
  let tree: Tree;
  let findings: Finding[];

  const run = (): Finding[] => agentsContext(tree, buildCheckContext(tree));

  const ids = (): string[] =>
    [...new Set(findings.map((finding) => finding.id))].sort();

  const read = (path: string): string => tree.read(path, 'utf-8') ?? '';

  const firstCopy = (directory = ADR_DIRECTORY): string => {
    const child = tree
      .children(directory)
      .filter((name) => name.startsWith('TD-') && name.endsWith('.md'))
      .sort()[0];

    expect(child).toBeDefined();

    return `${directory}/${child}`;
  };

  beforeEach(async () => {
    tree = await scaffoldedTree();
  });

  afterEach(async () => {
    expect(
      await changesDuring(tree, async () => {
        findings = run();
      }),
    ).toEqual([]);
  });

  it('reports nothing on the scaffolded baseline', () => {
    findings = run();

    expect(findings).toEqual([]);
  });

  it('reports agents-context-drift for an edit inside the AGENTS.md markers', () => {
    const guide = read('AGENTS.md');
    const edited = guide.replace(
      /(<!-- tactical-ddd:guide:start [^\n]*sha256:)([0-9a-f])/,
      (_, head: string, digit: string) => `${head}${digit === '0' ? '1' : '0'}`,
    );
    expect(edited).not.toEqual(guide);
    tree.write('AGENTS.md', edited);

    findings = run();

    expect(ids()).toEqual(['agents-context-drift']);
    expect(findings).toEqual([
      {
        id: 'agents-context-drift',
        record: 'TD-0007',
        project: '.',
        file: 'AGENTS.md',
        message: expect.stringMatching(
          /^TD-0007: out of date: generated section of AGENTS\.md — /,
        ),
        fix: FIX,
      },
    ]);
  });

  describe('library guides', () => {
    /** The guide of the scaffolded domain's core library, from its root. */
    const coreGuide = (): string => {
      const core = [...getProjects(tree).values()].find(
        ({ tags = [] }) =>
          tags.includes(`domain:${SCAFFOLDED_DOMAIN}`) &&
          tags.includes(LibraryType.Core),
      );
      expect(core).toBeDefined();

      return `${core?.root ?? ''}/AGENTS.md`;
    };

    it('reports agents-context-drift for a word added inside the markers of a library guide', () => {
      const path = coreGuide();
      const guide = read(path);
      expect(guide).toContain('<!-- tactical-ddd:guide:end -->');
      tree.write(
        path,
        guide.replace(
          '<!-- tactical-ddd:guide:end -->',
          `${TEAM_RULE}\n<!-- tactical-ddd:guide:end -->`,
        ),
      );

      findings = run();

      expect(findings).toEqual([
        {
          id: 'agents-context-drift',
          record: 'TD-0007',
          project: '.',
          file: path,
          message: `TD-0007: edited: generated section of ${path} — generated agent context is re-rendered by ${FIX}, not edited`,
          fix: FIX,
        },
      ]);
    });

    it('names a deleted library guide', () => {
      const path = coreGuide();
      expect(tree.exists(path)).toBe(true);
      tree.delete(path);

      findings = run();

      expect(findings).toEqual([
        expect.objectContaining({
          id: 'agents-context-drift',
          file: path,
          message: expect.stringMatching(/^TD-0007: missing library guide: /),
        }),
      ]);
    });

    it('ignores team text outside the markers of a library guide', () => {
      const path = coreGuide();
      tree.write(path, `# Team notes\n\n${TEAM_RULE}\n\n${read(path)}`);

      findings = run();

      expect(findings).toEqual([]);
    });
  });

  it('reports agents-context-drift for an edited stamped copy under docs/adr/td', () => {
    const copy = firstCopy();
    const [stamp, ...rest] = read(copy).split('\n');
    const edited = stamp.replace(/ v\S+ /, ' v0.0.0-edited ');
    expect(edited).not.toEqual(stamp);
    tree.write(copy, [edited, ...rest].join('\n'));

    findings = run();

    expect(ids()).toEqual(['agents-context-drift']);
    expect(findings).toEqual([
      {
        id: 'agents-context-drift',
        record: 'TD-0007',
        project: '.',
        file: copy,
        message: `TD-0007: out of date: ${copy} — generated agent context is re-rendered by ${FIX}, not edited`,
        fix: FIX,
      },
    ]);
  });

  it('reports agents-context-drift once for a deleted copy', () => {
    const copy = firstCopy();
    tree.delete(copy);

    findings = run();

    expect(ids()).toEqual(['agents-context-drift']);
    expect(findings).toEqual([
      expect.objectContaining({
        file: copy,
        message: expect.stringMatching(/^TD-0007: missing or unstamped: /),
      }),
    ]);
  });

  it('reports agents-context-drift for a rule written inside the AGENTS.md markers', () => {
    tree.write(
      'AGENTS.md',
      read('AGENTS.md').replace(
        '<!-- tactical-ddd:guide:end -->',
        `${TEAM_RULE}\n<!-- tactical-ddd:guide:end -->`,
      ),
    );

    findings = run();

    expect(findings).toEqual([
      {
        id: 'agents-context-drift',
        record: 'TD-0007',
        project: '.',
        file: 'AGENTS.md',
        message: `TD-0007: edited: generated section of AGENTS.md — generated agent context is re-rendered by ${FIX}, not edited`,
        fix: FIX,
      },
    ]);
  });

  it('reports agents-context-drift for a body edit of a copy under an unchanged stamp', () => {
    const copy = firstCopy();
    tree.write(copy, `${read(copy)}\n${TEAM_RULE}\n`);

    findings = run();

    expect(findings).toEqual([
      expect.objectContaining({
        file: copy,
        message: expect.stringMatching(/^TD-0007: edited: /),
      }),
    ]);
  });

  it('reads the adrDirectory a previous sync recorded in nx.json', async () => {
    const directory = 'docs/decisions';
    await agentsContextSyncGenerator(tree, { adrDirectory: directory });

    expect(run()).toEqual([]);

    const copy = firstCopy(directory);
    tree.write(copy, `${read(copy)}\n${TEAM_RULE}\n`);

    findings = run();

    expect(findings).toEqual([
      expect.objectContaining({
        file: copy,
        message: expect.stringMatching(/^TD-0007: edited: docs\/decisions\//),
      }),
    ]);
  });

  describe('skills', () => {
    const SKILLS = '.claude/skills';
    const PLACE = `${SKILLS}/tactical-ddd-place/SKILL.md`;

    beforeEach(async () => {
      await agentsContextSyncGenerator(tree, { skillsDirectory: SKILLS });
    });

    it('reports agents-context-drift for an edited stamped skill', () => {
      expect(read(PLACE)).toContain('<!-- tactical-ddd:skill ');
      tree.write(PLACE, `${read(PLACE)}\n${TEAM_RULE}\n`);

      findings = run();

      expect(findings).toEqual([
        {
          id: 'agents-context-drift',
          record: 'TD-0007',
          project: '.',
          file: PLACE,
          message: `TD-0007: edited: ${PLACE} — generated agent context is re-rendered by ${FIX}, not edited`,
          fix: FIX,
        },
      ]);
    });

    it('reports nothing for a foreign skill folder', () => {
      tree.write(`${SKILLS}/my-skill/SKILL.md`, '---\nname: my-skill\n---\n');

      findings = run();

      expect(findings).toEqual([]);
    });

    it('reports a recorded skillsDirectory outside the workspace instead of throwing', () => {
      const nxJson = readNxJson(tree) ?? {};
      updateNxJson(tree, {
        ...nxJson,
        generators: {
          ...nxJson.generators,
          '@tactical-ddd/nx': {
            'agents-context-sync': { skillsDirectory: '../shared-skills' },
          },
        },
      });

      findings = run();

      expect(findings).toEqual([
        {
          id: 'agents-context-drift',
          record: 'TD-0007',
          project: '.',
          message: `TD-0007: invalid skillsDirectory: "../shared-skills" is not a folder inside the workspace — generated agent context is re-rendered by ${FIX}, not edited`,
          fix: FIX,
        },
      ]);
    });
  });

  it('names the project rooted at the workspace root as the owner', () => {
    addProjectConfiguration(tree, 'workspace', { root: '.' });
    const copy = firstCopy();
    tree.delete(copy);

    findings = run();

    expect(findings).toEqual([
      expect.objectContaining({ project: 'workspace', file: copy }),
    ]);
  });

  it('names the guide when its decision pointer was removed', () => {
    const guide = read('AGENTS.md');
    const start = guide.indexOf(POINTER_START);
    const end = guide.indexOf(POINTER_END) + POINTER_END.length;
    expect(start).toBeGreaterThan(-1);
    tree.write('AGENTS.md', guide.slice(0, start) + guide.slice(end));

    findings = run();

    expect(findings).toEqual([
      expect.objectContaining({
        file: 'AGENTS.md',
        message: expect.stringMatching(
          /^TD-0007: missing decision pointer: AGENTS\.md — /,
        ),
      }),
    ]);
  });

  it('names a copy this release no longer ships', () => {
    const stale = `${ADR_DIRECTORY}/TD-9999.md`;
    tree.write(stale, 'withdrawn');

    findings = run();

    expect(findings).toEqual([
      expect.objectContaining({
        file: stale,
        message: expect.stringMatching(/^TD-0007: no longer shipped: /),
      }),
    ]);
  });

  it('reports agents-context-drift without a file when no guide exists', () => {
    tree.delete('AGENTS.md');

    findings = run();

    expect(ids()).toEqual(['agents-context-drift']);
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toMatch(
      /^TD-0007: missing guide: AGENTS\.md or CLAUDE\.md — /,
    );
    expect(findings[0].file).toBeUndefined();
  });
});
