import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Tree } from '@nx/devkit';

import { checkGenerator } from './check';
import { changesDuring, scaffoldedTree } from './check.testing';
import { buildCheckContext } from './context';
import type { Finding, FindingFunction } from './finding';

// See init.spec.ts: prettier's ESM shim does not load under jest's VM, and the
// delegated `@nx/js` generators load it eagerly.
jest.mock('prettier', () => ({
  __esModule: true,
  resolveConfig: async () => ({}),
  getFileInfo: async () => ({ ignored: false, inferredParser: 'typescript' }),
  format: async (content: string) => content,
}));

let mockFindings: FindingFunction[] = [];
jest.mock('./findings', () => ({
  get FINDINGS() {
    return mockFindings;
  },
}));

const STUB: Finding = {
  id: 'stub-finding',
  record: 'TD-0029',
  project: 'orders-core',
  file: 'libs/orders/core/src/index.ts',
  message: 'TD-0029: stub',
  fix: 'nx g @tactical-ddd/nx:domain orders --layers=contracts',
};

const FINDING_KEYS = ['file', 'fix', 'id', 'message', 'project', 'record'];

describe('check generator', () => {
  let tree: Tree;
  let log: jest.SpyInstance;
  let stdout: jest.SpyInstance;

  /** Everything printed through the logger, one entry per line. */
  const printed = (): string[] => log.mock.calls.map(([line]) => String(line));

  beforeAll(async () => {
    // Built once and reused: the check never writes, which every case asserts.
    tree = await scaffoldedTree();
  });

  beforeEach(() => {
    mockFindings = [];
    log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    stdout = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    log.mockRestore();
    stdout.mockRestore();
  });

  describe('on the scaffolded baseline', () => {
    it('prints the one-line pass and does not throw', async () => {
      await expect(checkGenerator(tree, {})).resolves.toBeUndefined();

      expect(printed()).toEqual([
        expect.stringContaining('check: no findings'),
      ]);
      expect(stdout).not.toHaveBeenCalled();
    });

    it('prints { findings: [] } as the only output with --format=json', async () => {
      await expect(
        checkGenerator(tree, { format: 'json' }),
      ).resolves.toBeUndefined();

      expect(stdout).toHaveBeenCalledTimes(1);
      expect(JSON.parse(String(stdout.mock.calls[0][0]))).toEqual({
        findings: [],
      });
      expect(log).not.toHaveBeenCalled();
    });

    it('leaves the tree unchanged', async () => {
      const write = jest.spyOn(tree, 'write');
      const remove = jest.spyOn(tree, 'delete');
      const rename = jest.spyOn(tree, 'rename');

      await expect(
        changesDuring(tree, () => checkGenerator(tree, {})),
      ).resolves.toEqual([]);
      expect(write).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
      expect(rename).not.toHaveBeenCalled();

      write.mockRestore();
      remove.mockRestore();
      rename.mockRestore();
    });
  });

  describe('the context', () => {
    it('reads each project once with its type, domain and platform tags', () => {
      const projects = [...buildCheckContext(tree).projects.values()];
      const core = projects.find(
        (project) => project.root === 'libs/orders/core',
      );
      const infrastructure = projects.find(
        (project) => project.root === 'libs/orders/infrastructure-node',
      );

      expect(core).toMatchObject({ type: 'core', domain: 'orders' });
      expect(core?.tags).toContain('type:core');
      expect(infrastructure).toMatchObject({
        type: 'infrastructure',
        domain: 'orders',
        platform: 'node',
      });
    });
  });

  describe('with a finding', () => {
    beforeEach(() => {
      mockFindings = [() => [STUB]];
    });

    it('throws naming the count and prints record, id, project, file and fix', async () => {
      await expect(checkGenerator(tree, {})).rejects.toThrow(/1 finding/);

      expect(printed()).toEqual([
        expect.stringContaining(
          'TD-0029 stub-finding orders-core libs/orders/core/src/index.ts: TD-0029: stub',
        ),
        expect.stringContaining(
          '  fix: nx g @tactical-ddd/nx:domain orders --layers=contracts',
        ),
      ]);
    });

    it('prints exactly one JSON document with the Finding fields', async () => {
      await expect(checkGenerator(tree, { format: 'json' })).rejects.toThrow(
        /1 finding/,
      );

      expect(stdout).toHaveBeenCalledTimes(1);
      expect(log).not.toHaveBeenCalled();
      const document = JSON.parse(String(stdout.mock.calls[0][0])) as {
        findings: Finding[];
      };
      expect(Object.keys(document)).toEqual(['findings']);
      expect(document.findings).toEqual([STUB]);
      expect(Object.keys(document.findings[0]).sort()).toEqual(FINDING_KEYS);
    });

    it('leaves the tree unchanged when it throws', async () => {
      await expect(
        changesDuring(tree, () =>
          expect(checkGenerator(tree, {})).rejects.toThrow(/1 finding/),
        ),
      ).resolves.toEqual([]);
    });

    it('reports the same finding once', async () => {
      mockFindings = [() => [STUB, { ...STUB }], () => [STUB]];

      await expect(checkGenerator(tree, { format: 'json' })).rejects.toThrow(
        /1 finding/,
      );
      const document = JSON.parse(String(stdout.mock.calls[0][0])) as {
        findings: Finding[];
      };
      expect(document.findings).toHaveLength(1);
    });

    it('keeps findings of one id and file that differ in message', async () => {
      mockFindings = [
        () => [STUB, { ...STUB, message: 'TD-0029: another stub' }],
      ];

      await expect(checkGenerator(tree, { format: 'json' })).rejects.toThrow(
        /2 finding/,
      );
      const document = JSON.parse(String(stdout.mock.calls[0][0])) as {
        findings: Finding[];
      };
      expect(document.findings.map(({ message }) => message)).toEqual([
        STUB.message,
        'TD-0029: another stub',
      ]);
    });

    it('sorts by project, then id', async () => {
      mockFindings = [
        () => [
          { ...STUB, project: 'b' },
          { ...STUB, project: 'a', id: 'z-finding' },
          { ...STUB, project: 'a' },
        ],
      ];

      await expect(checkGenerator(tree, { format: 'json' })).rejects.toThrow(
        /3 finding/,
      );
      const document = JSON.parse(String(stdout.mock.calls[0][0])) as {
        findings: Finding[];
      };
      expect(
        document.findings.map(({ project, id }) => `${project} ${id}`),
      ).toEqual(['a stub-finding', 'a z-finding', 'b stub-finding']);
    });

    it('omits file and fix from the line and the document when unset', async () => {
      mockFindings = [
        () => [
          { id: STUB.id, record: STUB.record, project: 'a', message: 'm' },
        ],
      ];

      await expect(checkGenerator(tree, {})).rejects.toThrow(/1 finding/);
      expect(printed()).toEqual([
        expect.stringContaining('TD-0029 stub-finding a: m'),
      ]);
    });

    it('does not report or throw on a skipped id', async () => {
      await expect(
        checkGenerator(tree, { skip: ['stub-finding'] }),
      ).resolves.toBeUndefined();
      expect(printed()).toEqual([
        expect.stringContaining('check: no findings'),
      ]);
    });
  });

  describe('schema', () => {
    const schema = JSON.parse(
      readFileSync(join(__dirname, 'schema.json'), 'utf-8'),
    ) as {
      additionalProperties: boolean;
      properties: Record<string, { 'x-prompt'?: unknown; default?: unknown }>;
    };

    it('has an x-prompt on every option except skip and no other properties', () => {
      expect(schema.additionalProperties).toBe(false);
      for (const [name, property] of Object.entries(schema.properties)) {
        if (name === 'skip') continue;
        expect([name, property['x-prompt']]).toEqual([name, expect.anything()]);
      }
    });

    it('never prompts for skip: the only opt-out is nx.json plus a record (TD-0029)', () => {
      expect(schema.properties.skip['x-prompt']).toBeUndefined();
    });

    it('defaults format to text', () => {
      expect(schema.properties.format.default).toBe('text');
    });
  });
});
