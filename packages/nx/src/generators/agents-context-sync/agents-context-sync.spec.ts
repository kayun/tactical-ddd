import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import * as devkit from '@nx/devkit';
import { logger, type Tree } from '@nx/devkit';
import { readFileSync, readdirSync } from 'fs';
import { resolve } from 'path';

import { CONTEXT_MAP_PATH } from '../../utils/context-map';
import { agentsContextSyncGenerator } from './agents-context-sync';

jest.mock('@nx/devkit', () => ({
  ...jest.requireActual('@nx/devkit'),
  formatFiles: jest.fn(async () => undefined),
}));

const formatFiles = devkit.formatFiles as jest.MockedFunction<
  typeof devkit.formatFiles
>;

const ADR_SOURCE = resolve(__dirname, '../../../adr');
const TARGET = 'docs/adr/td';
const TD_0019 = 'TD-0019-libraries-are-organised-by-bounded-context.md';

/** Derived from the package, so adding a record does not break these tests. */
const shippedRecords = () =>
  readdirSync(ADR_SOURCE)
    .filter((file) => file.endsWith('.md'))
    .sort();

const pluginVersion = () =>
  JSON.parse(readFileSync(resolve(ADR_SOURCE, '../package.json'), 'utf-8'))
    .version;

let tree: Tree;

beforeEach(() => {
  tree = createTreeWithEmptyWorkspace();
});

describe('agentsContextSyncGenerator', () => {
  it('copies every shipped record into the workspace', async () => {
    await agentsContextSyncGenerator(tree);

    expect(tree.children(TARGET).sort()).toEqual(shippedRecords());
  });

  it('copies the index alongside the records', async () => {
    await agentsContextSyncGenerator(tree);

    expect(tree.exists(`${TARGET}/README.md`)).toBe(true);
  });

  it('the copied index links every shipped record', async () => {
    await agentsContextSyncGenerator(tree);

    const index = tree.read(`${TARGET}/README.md`, 'utf-8') ?? '';
    const unlinked = shippedRecords().filter(
      (file) => file !== 'README.md' && !index.includes(`](./${file})`),
    );

    expect(unlinked).toEqual([]);
  });

  it('stamps each copy with the plugin version and a source digest', async () => {
    await agentsContextSyncGenerator(tree);

    const [first] = shippedRecords();
    const header = tree.read(`${TARGET}/${first}`, 'utf-8')?.split('\n')[0];

    expect(header).toContain(`v${pluginVersion()}`);
    expect(header).toMatch(/sha256:[0-9a-f]{12}/);
    expect(header).toContain('do not edit');
  });

  it('keeps every record body byte-identical to the package source', async () => {
    await agentsContextSyncGenerator(tree);

    const changed = shippedRecords().filter(
      (file) =>
        !(tree.read(`${TARGET}/${file}`, 'utf-8') ?? '').includes(
          readFileSync(resolve(ADR_SOURCE, file), 'utf-8'),
        ),
    );

    expect(changed).toEqual([]);
  });

  it('reads the shipped files without the fs module (TD-0007)', () => {
    const generator = readFileSync(
      resolve(__dirname, 'agents-context-sync.ts'),
      'utf-8',
    );

    expect(generator).not.toMatch(/from '(node:)?fs'|require\('(node:)?fs'\)/);
  });

  it('runs formatFiles as its last step', async () => {
    const order: string[] = [];
    const write = tree.write.bind(tree);
    jest.spyOn(tree, 'write').mockImplementation((path, content) => {
      order.push(`write ${path}`);
      write(path, content);
    });
    formatFiles.mockImplementationOnce(async () => {
      order.push('formatFiles');
    });

    await agentsContextSyncGenerator(tree);

    expect(formatFiles).toHaveBeenCalledWith(tree);
    expect(order.at(-1)).toBe('formatFiles');
  });

  it('honours a custom target directory', async () => {
    await agentsContextSyncGenerator(tree, { adrDirectory: 'docs/decisions' });

    expect(tree.children('docs/decisions').length).toBe(
      shippedRecords().length,
    );
    expect(tree.exists(TARGET)).toBe(false);
  });

  it('is idempotent', async () => {
    await agentsContextSyncGenerator(tree);
    const first = tree.read('AGENTS.md', 'utf-8');

    await agentsContextSyncGenerator(tree);

    expect(tree.read('AGENTS.md', 'utf-8')).toBe(first);
  });

  describe('the guide', () => {
    it('is created when the workspace has none', async () => {
      await agentsContextSyncGenerator(tree);

      expect(tree.read('AGENTS.md', 'utf-8')).toContain(
        '# Architecture Guide for AI Agents',
      );
    });

    it('interpolates the organization prefix into its examples', async () => {
      await agentsContextSyncGenerator(tree, { prefix: '@my-org' });

      expect(tree.read('AGENTS.md', 'utf-8')).toContain('@my-org/auth-core');
    });

    it('uses unprefixed package names when no prefix is given', async () => {
      await agentsContextSyncGenerator(tree);

      const guide = tree.read('AGENTS.md', 'utf-8') ?? '';

      expect(guide).toContain('auth-core');
      expect(guide).not.toContain('@my-org/');
    });

    it('wraps its generated part in markers stamped with the version and prefix', async () => {
      await agentsContextSyncGenerator(tree, { prefix: '@my-org' });

      const guide = tree.read('AGENTS.md', 'utf-8') ?? '';
      const header = guide.split('\n', 1)[0];

      expect(header).toContain('<!-- tactical-ddd:guide:start');
      expect(header).toContain(`v${pluginVersion()}`);
      expect(header).toMatch(/sha256:[0-9a-f]{12}/);
      expect(header).toContain('prefix=@my-org');
      expect(guide).toContain('<!-- tactical-ddd:guide:end -->');
      expect(guide.indexOf('<!-- tactical-ddd:guide:end -->')).toBeLessThan(
        guide.indexOf('tactical-ddd:adr-index:start'),
      );
    });

    it('re-renders a stale generated part and keeps the text around it', async () => {
      await agentsContextSyncGenerator(tree, { prefix: '@my-org' });
      const fresh = tree.read('AGENTS.md', 'utf-8') ?? '';
      const stale = fresh
        .replace(`v${pluginVersion()}`, 'v0.0.1-ancient')
        .replace('# Architecture Guide for AI Agents', '# Old guide')
        .replace(
          '<!-- tactical-ddd:guide:end -->',
          '<!-- tactical-ddd:guide:end -->\n\n## Our own rules\n\nKeep me.',
        );
      tree.write('AGENTS.md', `Team preface.\n\n${stale}`);

      await agentsContextSyncGenerator(tree);

      const guide = tree.read('AGENTS.md', 'utf-8') ?? '';

      expect(guide).toContain('# Architecture Guide for AI Agents');
      expect(guide).not.toContain('# Old guide');
      expect(guide).not.toContain('v0.0.1-ancient');
      expect(guide).toContain('Team preface.');
      expect(guide).toContain('## Our own rules\n\nKeep me.');
      // The migration passes no prefix: the recorded one is reused.
      expect(guide).toContain('@my-org/auth-core');
    });

    it('leaves a generated guide without markers alone and says how to refresh it', async () => {
      const info = jest
        .spyOn(logger, 'info')
        .mockImplementation(() => undefined);
      tree.write('AGENTS.md', '# Architecture Guide for AI Agents\n\nOld.\n');

      await agentsContextSyncGenerator(tree);

      expect(tree.read('AGENTS.md', 'utf-8')).toContain('Old.');
      expect(
        info.mock.calls.some(([message]) =>
          String(message).includes('has no generated section'),
        ),
      ).toBe(true);
      info.mockRestore();
    });

    it('is never replaced once the workspace has customized it', async () => {
      tree.write('AGENTS.md', 'CUSTOM');

      await agentsContextSyncGenerator(tree);

      const guide = tree.read('AGENTS.md', 'utf-8') ?? '';

      expect(guide).toContain('CUSTOM');
      expect(guide).not.toContain('# Architecture Guide for AI Agents');
    });

    it('is not duplicated beside an existing CLAUDE.md', async () => {
      tree.write('CLAUDE.md', '# Guide\n');

      await agentsContextSyncGenerator(tree);

      expect(tree.exists('AGENTS.md')).toBe(false);
      expect(tree.read('CLAUDE.md', 'utf-8')).toContain(
        '## Architecture decisions',
      );
    });

    it('refuses a --guide that does not exist', async () => {
      await expect(
        agentsContextSyncGenerator(tree, { guide: 'docs/MISSING.md' }),
      ).rejects.toThrow("guide 'docs/MISSING.md' does not exist");
    });

    it('points an explicitly named guide at the records', async () => {
      tree.write('docs/AGENT_RULES.md', '# Rules\n');

      await agentsContextSyncGenerator(tree, { guide: 'docs/AGENT_RULES.md' });

      expect(tree.read('docs/AGENT_RULES.md', 'utf-8')).toContain(
        '## Architecture decisions',
      );
      expect(tree.exists('AGENTS.md')).toBe(false);
    });
  });

  describe('the guide content', () => {
    const createdGuide = async (): Promise<string> => {
      await agentsContextSyncGenerator(tree);
      return tree.read('AGENTS.md', 'utf-8') ?? '';
    };

    it('points to the context map and lists no contexts', async () => {
      const guide = await createdGuide();

      expect(guide).toContain(`(./${CONTEXT_MAP_PATH})`);
      expect(guide).toContain('--directory=libs/<name>');
      expect(guide).toContain('libs/<context>/<layer>');
      expect(guide).toContain('apps/<app>/src');
    });

    it('describes platform tags and boundaries', async () => {
      const guide = await createdGuide();

      expect(guide).toContain('platform:web');
      expect(guide).toContain('platform:native');
      expect(guide).toContain('platform:node');
      expect(guide).toContain('<layer>-<platform>');
      expect(guide).toContain('type:app');
      expect(guide).toContain('`node:*`');
      expect(guide).toContain('notDependOnLibsWithTags');
      expect(guide).not.toContain('still permits');
    });

    it('declares ports in application/ports', async () => {
      const guide = await createdGuide();

      expect(guide).toContain('application/ports/<x>.port.ts');
      expect(guide).toContain(
        'infrastructure/{resolvers,repositories,adapters}',
      );
      expect(guide).toContain('infrastructure-<platform>');
      expect(guide).not.toContain('`domain`/`application`');
      expect(guide).not.toContain('domain/application');
    });

    it('describes the ports library and its row in the matrix', async () => {
      const guide = await createdGuide();

      expect(guide).toContain('type:ports');
      expect(guide).toContain('--layers=ports');
      expect(guide).toContain('ports/src/lib/<x>.port.ts');
      expect(guide).toContain('src/lib/<x>-config.port.ts');
      // Ports reach contracts only; core and infrastructure-<p> reach ports
      // (the `type:ports` entries of `DEP_CONSTRAINTS`).
      expect(guide).toContain(
        '| **`<domain>/ports`** (`type:ports`) | ✅ | ❌ | ❌ | ✅ | ❌ | — | ❌ | ✅ | ❌ |',
      );
      expect(guide).toContain(
        '| **`<domain>/core`** | ✅ | ✅ | ❌ | ✅ | — | ✅ | ❌ | ✅ | ❌ |',
      );
      expect(guide).toContain(
        '| **`<domain>/infrastructure-<p>`** | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ | — | ✅ | ❌ |',
      );
      // A platform port is no longer a `contracts` interface (TD-0024).
      expect(guide).not.toContain('src/lib/interfaces/<x>.interface.ts');
    });

    it('declares a sibling from the first file that imports it', async () => {
      await agentsContextSyncGenerator(tree, { prefix: '@my-org' });

      const guide = tree.read('AGENTS.md', 'utf-8') ?? '';

      expect(guide).toContain('@my-org/<context>-ports');
      expect(guide).toContain('from the first file');
      expect(guide).toContain('@nx/dependency-checks');
    });

    it('names the HTTP transport and the resolver base', async () => {
      const guide = await createdGuide();

      expect(guide).toContain('HttpTransport.$');
      expect(guide).toContain('FetchHttpTransport');
      expect(guide).toContain('FetchHttpTransportConfigPort');
      // An older workspace may implement `HttpTransport` with another class.
      expect(guide).toContain(
        '`FetchHttpTransport` when the shared kernel scaffolded it',
      );
      expect(guide).toContain('extends HttpResolver');
      expect(guide).not.toContain('HttpClient');
      expect(guide).not.toContain('`Store`');
    });

    it('describes the HTTP boundary: HttpError, the failure hook and interceptors bound on HttpInterceptor.$ (TD-0027)', async () => {
      const guide = await createdGuide();

      expect(guide).toContain('HttpError');
      expect(guide).toContain('failure(');
      expect(guide).toContain('HttpInterceptor.$');
      expect(guide).toContain(
        'core/src/lib/infrastructure/interceptors/<x>.interceptor.ts',
      );
      expect(guide).toContain('`.interceptor.ts`');
      expect(guide).toContain('bound by `<name>CoreModule`');
      expect(guide.replace(/\s+/g, ' ')).toContain('names no status code');
      expect(guide).toContain('TD-0027');
      expect(guide).not.toContain('FetchHttpTransportError');
      expect(guide).not.toContain('attaches policies');
      expect(guide).not.toContain('attached by `start<Name>`');
    });

    it('says where Loadable is created', async () => {
      const guide = await createdGuide();

      expect(guide).toContain('`Loadable`');
      expect(guide).toContain('loading()');
      expect(guide).toContain('ready(');
      expect(guide).toContain('failed(');
      expect(guide).toContain('returns the watch unchanged');
    });

    it('cites only shipped, accepted records', async () => {
      const guide = await createdGuide();
      const cited = [...new Set(guide.match(/TD-\d{4}/g) ?? [])];

      expect(cited.length).toBeGreaterThan(0);
      for (const id of cited) {
        const file = shippedRecords().find((name) => name.startsWith(`${id}-`));
        expect({ id, shipped: file !== undefined }).toEqual({
          id,
          shipped: true,
        });
        const status = readFileSync(resolve(ADR_SOURCE, file ?? ''), 'utf-8')
          .split('\n')
          .find((line) => line.startsWith('- **Status:**'));
        expect({
          id,
          status: status?.replace('- **Status:**', '').trim(),
        }).toEqual({ id, status: expect.stringMatching(/^accepted/) });
      }
    });

    it('says a facade carries no lifecycle', async () => {
      const guide = await createdGuide();

      expect(guide).toContain('A facade carries no lifecycle');
      expect(guide).toContain('`dispose`');
      expect(guide).toContain('start<Name>(container)');
    });

    it('points to the TD-0023 file-role table', async () => {
      const guide = await createdGuide();

      expect(guide).toContain('TD-0023');
      expect(guide).toContain('.port.ts');
      expect(guide).toContain('.use-case.ts');
      expect(guide).toContain('(#architecture-decisions)');
    });

    it('leaves no EJS tag, one pointer block and the numbered headings', async () => {
      const guide = await createdGuide();

      expect(guide).not.toMatch(/<%|%>/);
      expect(guide.split('tactical-ddd:adr-index:start').length - 1).toBe(1);
      for (const heading of [
        '## 2. Workspace layout',
        '## 3. Tags & boundaries (the law)',
        '## 6. Cross-domain communication',
        '## 7. "Where do I put …?"',
        '## 8. Adding things — use the generators',
        '## 9. Conventions',
        "## 10. Do / Don't",
      ]) {
        expect(guide).toContain(`\n${heading}\n`);
      }
    });
  });

  it('removes a copy the plugin no longer ships', async () => {
    tree.write(`${TARGET}/TD-9999-withdrawn.md`, 'stale');

    await agentsContextSyncGenerator(tree);

    expect(tree.exists(`${TARGET}/TD-9999-withdrawn.md`)).toBe(false);
  });

  describe('the guide pointer', () => {
    it('appends a block to a guide that has no markers yet', async () => {
      tree.write('AGENTS.md', '# Guide\n\nProject rules.\n');

      await agentsContextSyncGenerator(tree);

      const guide = tree.read('AGENTS.md', 'utf-8') ?? '';

      expect(guide).toContain('## Architecture decisions');
      expect(guide).toContain(`./${TARGET}/README.md`);
      expect(guide).toContain('Project rules.');
    });

    it('replaces the block in place instead of appending a second one', async () => {
      await agentsContextSyncGenerator(tree);
      await agentsContextSyncGenerator(tree);

      const guide = tree.read('AGENTS.md', 'utf-8') ?? '';
      const occurrences = guide.split('## Architecture decisions').length - 1;

      expect(occurrences).toBe(1);
    });

    it('points at the custom directory when one is given', async () => {
      await agentsContextSyncGenerator(tree, {
        adrDirectory: 'docs/decisions',
      });

      expect(tree.read('AGENTS.md', 'utf-8')).toContain(
        './docs/decisions/README.md',
      );
    });

    it('lands in the guide the generator has just created', async () => {
      await agentsContextSyncGenerator(tree);

      expect(tree.read('AGENTS.md', 'utf-8')).toContain(
        '## Architecture decisions',
      );
    });
  });

  describe('check mode', () => {
    it('passes on a workspace that is in sync', async () => {
      await agentsContextSyncGenerator(tree);

      await expect(
        agentsContextSyncGenerator(tree, { check: true }),
      ).resolves.toBeUndefined();
    });

    it('fails when the records were never synced', async () => {
      await expect(
        agentsContextSyncGenerator(tree, { check: true }),
      ).rejects.toThrow('missing or unstamped');
    });

    it('fails when a copy came from another plugin version', async () => {
      await agentsContextSyncGenerator(tree);

      const [first] = shippedRecords();
      const path = `${TARGET}/${first}`;
      const stamped = tree.read(path, 'utf-8') ?? '';

      tree.write(
        path,
        stamped.replace(`v${pluginVersion()}`, 'v0.0.1-ancient'),
      );

      await expect(
        agentsContextSyncGenerator(tree, { check: true }),
      ).rejects.toThrow('out of date');
    });

    it('fails when a record the plugin dropped is still present', async () => {
      await agentsContextSyncGenerator(tree);
      tree.write(`${TARGET}/TD-9999-withdrawn.md`, 'stale');

      await expect(
        agentsContextSyncGenerator(tree, { check: true }),
      ).rejects.toThrow('no longer shipped');
    });

    it('fails when the workspace has no guide', async () => {
      await expect(
        agentsContextSyncGenerator(tree, { check: true }),
      ).rejects.toThrow('missing guide');
    });

    it('fails when the generated part of the guide came from another plugin version', async () => {
      await agentsContextSyncGenerator(tree);
      const guide = tree.read('AGENTS.md', 'utf-8') ?? '';

      tree.write(
        'AGENTS.md',
        guide.replace(`v${pluginVersion()}`, 'v0.0.1-ancient'),
      );

      await expect(
        agentsContextSyncGenerator(tree, { check: true }),
      ).rejects.toThrow('out of date: generated section of AGENTS.md');
    });

    it('fails when someone removed the pointer from the guide', async () => {
      await agentsContextSyncGenerator(tree);
      tree.write('AGENTS.md', '# Guide without a pointer\n');

      await expect(
        agentsContextSyncGenerator(tree, { check: true }),
      ).rejects.toThrow('missing decision pointer');
    });

    it('changes nothing while reporting', async () => {
      await expect(
        agentsContextSyncGenerator(tree, { check: true }),
      ).rejects.toThrow();

      expect(tree.exists(TARGET)).toBe(false);
      expect(tree.exists('AGENTS.md')).toBe(false);
      expect(tree.exists(CONTEXT_MAP_PATH)).toBe(false);
    });

    it('neither recreates nor reports a context map that was deleted', async () => {
      await agentsContextSyncGenerator(tree);
      tree.delete(CONTEXT_MAP_PATH);

      await expect(
        agentsContextSyncGenerator(tree, { check: true }),
      ).resolves.toBeUndefined();
      expect(tree.exists(CONTEXT_MAP_PATH)).toBe(false);
    });
  });

  describe('the context map', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    const createdMessages = (info: jest.SpyInstance) =>
      info.mock.calls.filter(([message]) =>
        String(message).includes(`created ${CONTEXT_MAP_PATH}`),
      );

    it('is created with its header on a fresh tree', async () => {
      await agentsContextSyncGenerator(tree);

      const map = tree.read(CONTEXT_MAP_PATH, 'utf-8') ?? '';

      expect(tree.exists(CONTEXT_MAP_PATH)).toBe(true);
      expect(map).toContain('# Context map');
      expect(map).toContain(
        '| Context | Responsible for | Libraries | Consumers |',
      );
      expect(map).toContain(`(adr/td/${TD_0019})`);
    });

    it('leaves an existing map byte-identical', async () => {
      const custom = [
        '# Our contexts',
        '',
        'Maintained by the platform team.',
        '',
        '| Context | Responsible for | Libraries | Consumers |',
        '| ------- | --------------- | --------- | --------- |',
        '| billing | Invoices        | core      | orders    |',
        '',
      ].join('\n');
      tree.write(CONTEXT_MAP_PATH, custom);

      await agentsContextSyncGenerator(tree);

      expect(tree.read(CONTEXT_MAP_PATH, 'utf-8')).toBe(custom);
    });

    it('leaves an existing map without a table byte-identical', async () => {
      const prose = 'We describe our contexts in prose for now.\n';
      tree.write(CONTEXT_MAP_PATH, prose);

      await agentsContextSyncGenerator(tree);

      expect(tree.read(CONTEXT_MAP_PATH, 'utf-8')).toBe(prose);
    });

    it('is a no-op on a second run and logs its creation once', async () => {
      const info = jest.spyOn(logger, 'info');

      await agentsContextSyncGenerator(tree);
      const first = tree.read(CONTEXT_MAP_PATH, 'utf-8');
      expect(createdMessages(info)).toHaveLength(1);

      await agentsContextSyncGenerator(tree);

      expect(tree.read(CONTEXT_MAP_PATH, 'utf-8')).toBe(first);
      expect(createdMessages(info)).toHaveLength(1);
    });

    it('links TD-0019 in a custom ADR directory', async () => {
      await agentsContextSyncGenerator(tree, {
        adrDirectory: 'docs/decisions',
      });

      expect(tree.read(CONTEXT_MAP_PATH, 'utf-8')).toContain(
        `(decisions/${TD_0019})`,
      );
    });

    it('links TD-0019 in an ADR directory outside docs', async () => {
      await agentsContextSyncGenerator(tree, { adrDirectory: 'adr' });

      expect(tree.read(CONTEXT_MAP_PATH, 'utf-8')).toContain(
        `(../adr/${TD_0019})`,
      );
    });
  });
});
