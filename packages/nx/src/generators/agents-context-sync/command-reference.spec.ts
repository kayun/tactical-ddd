import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { LAYER_FACTS } from './library-guide';

/** `packages/nx`, the root of the shipped plugin. */
const NX_ROOT = join(__dirname, '../../..');
const SKILLS_DIR = join(NX_ROOT, 'skills');
const GUIDE_TEMPLATE = join(__dirname, 'files', 'AGENTS.md');
const LIBRARY_GUIDES_DIR = join(__dirname, 'library-guides', 'files');

/** Flags every `nx g` accepts, whatever the generator's schema says. */
const GLOBAL_FLAGS: readonly string[] = [
  'dryRun',
  'interactive',
  'noInteractive',
  'verbose',
  'quiet',
  'help',
  'version',
];

const COMMAND = /nx g(?:enerate)? @tactical-ddd\/nx:([a-z][a-z-]*)/g;
const FLAG = /(?:^|\s)--([A-Za-z][\w-]*)/g;

interface SchemaProperty {
  type?: string;
}

type Schemas = ReadonlyMap<string, Readonly<Record<string, SchemaProperty>>>;

interface Command {
  generator: string;
  options: string[];
  line: number;
}

interface Source {
  file: string;
  text: string;
}

function readSchemas(): Schemas {
  const manifest = JSON.parse(
    readFileSync(join(NX_ROOT, 'generators.json'), 'utf8'),
  ) as { generators: Record<string, { schema: string }> };
  return new Map(
    Object.entries(manifest.generators).map(([name, { schema }]) => {
      const parsed = JSON.parse(
        readFileSync(join(NX_ROOT, schema), 'utf8'),
      ) as { properties?: Record<string, SchemaProperty> };
      return [name, parsed.properties ?? {}];
    }),
  );
}

function camelCase(flag: string): string {
  return flag.replace(/-([a-z0-9])/g, (_, char: string) => char.toUpperCase());
}

/**
 * Every `nx g @tactical-ddd/nx:<generator>` in `text` with the `--<option>`
 * flags of that command. A command inside an inline code span ends at the
 * closing backtick; anywhere else it ends at the end of the line. A line
 * ending in ` \` continues on the next one.
 */
function commandsIn(text: string): Command[] {
  const lines = text.split('\n');
  const commands: Command[] = [];
  for (let index = 0; index < lines.length; index++) {
    const lineNumber = index + 1;
    let line = lines[index];
    while (line.endsWith(' \\') && index + 1 < lines.length) {
      index++;
      line = `${line.slice(0, -1)}${lines[index]}`;
    }
    for (const match of line.matchAll(COMMAND)) {
      const start = match.index;
      const insideCodeSpan =
        (line.slice(0, start).match(/`/g)?.length ?? 0) % 2 === 1;
      const close = insideCodeSpan ? line.indexOf('`', start) : -1;
      const slice = line.slice(start, close === -1 ? line.length : close);
      commands.push({
        generator: match[1],
        options: [...slice.matchAll(FLAG)].map((flag) => flag[1]),
        line: lineNumber,
      });
    }
  }
  return commands;
}

/** One readable message per generator or option the schemas do not know. */
function unknownIn(file: string, text: string, schemas: Schemas): string[] {
  const failures: string[] = [];
  for (const { generator, options, line } of commandsIn(text)) {
    const properties = schemas.get(generator);
    const where = `${file}:${line} nx g @tactical-ddd/nx:${generator}`;
    if (properties === undefined) {
      failures.push(`\`${where}\` is not in generators.json`);
      continue;
    }
    for (const option of options) {
      const name = camelCase(option);
      if (GLOBAL_FLAGS.includes(name) || name in properties) continue;
      const negated = /^no[A-Z]/.test(name)
        ? name.charAt(2).toLowerCase() + name.slice(3)
        : undefined;
      if (negated !== undefined && properties[negated]?.type === 'boolean') {
        continue;
      }
      failures.push(`\`${where} --${option}\` is not in schema.json`);
    }
  }
  return failures;
}

function readSources(): { skills: Source[]; guides: Source[] } {
  const read = (path: string): Source => ({
    file: relative(NX_ROOT, path),
    text: readFileSync(path, 'utf8'),
  });
  const skills = readdirSync(SKILLS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => read(join(SKILLS_DIR, entry.name, 'SKILL.md')));
  const libraryGuides = readdirSync(LIBRARY_GUIDES_DIR, { recursive: true })
    .map((entry) => join(LIBRARY_GUIDES_DIR, String(entry)))
    .filter((path) => statSync(path).isFile())
    .map(read);
  return { skills, guides: [read(GUIDE_TEMPLATE), ...libraryGuides] };
}

const schemas = readSchemas();
const { skills, guides } = readSources();
const sources = [...skills, ...guides];
const layers = Object.entries(LAYER_FACTS);

describe('the nx g @tactical-ddd/nx: commands in the shipped skills and guides', () => {
  it('reads every source it checks', () => {
    expect(skills.length).toBeGreaterThanOrEqual(7);
    const guideDirs = new Set(
      guides
        .map((source) =>
          relative(LIBRARY_GUIDES_DIR, join(NX_ROOT, source.file)),
        )
        .filter((path) => !path.startsWith('..'))
        .map((path) => path.split(/[\\/]/)[0]),
    );
    for (const [id] of layers) expect(guideDirs).toContain(id);
    const mentions = sources.flatMap((source) => commandsIn(source.text));
    expect(mentions.length).toBeGreaterThan(0);
  });

  it('extracts the generator and the flags of each command', () => {
    const text = [
      '| A port | `nx g @tactical-ddd/nx:port <n> --domain=<c> --placement=<core\\|ports>` |',
      'nx g @tactical-ddd/nx:domain orders --unit-test-runner=jest --dry-run --no-interactive',
      'Run `nx g @tactical-ddd/nx:check`, then add `--preset` for ui.',
      'nx g @tactical-ddd/nx:event placed \\',
      '  --subscriber=billing',
    ].join('\n');
    expect(commandsIn(text)).toEqual([
      { generator: 'port', options: ['domain', 'placement'], line: 1 },
      {
        generator: 'domain',
        options: ['unit-test-runner', 'dry-run', 'no-interactive'],
        line: 2,
      },
      { generator: 'check', options: [], line: 3 },
      { generator: 'event', options: ['subscriber'], line: 4 },
    ]);
    expect(unknownIn('x.md', text, schemas)).toEqual([]);
  });

  it('reports an unknown generator and an unknown option', () => {
    const text = [
      'nx g @tactical-ddd/nx:aggregate order',
      'nx g @tactical-ddd/nx:port order --domain=a --layer=core',
    ].join('\n');
    expect(unknownIn('x.md', text, schemas)).toEqual([
      '`x.md:1 nx g @tactical-ddd/nx:aggregate` is not in generators.json',
      '`x.md:2 nx g @tactical-ddd/nx:port --layer` is not in schema.json',
    ]);
  });

  it.each(sources.map((source) => [source.file, source.text]))(
    'names only existing generators and options in %s',
    (file, text) => {
      expect(unknownIn(file, text, schemas)).toEqual([]);
    },
  );

  it.each(layers)(
    'names only existing generators and options in the %s library guide facts',
    (id, facts) => {
      const text = facts.generators
        .map(
          ({ generator, args }) =>
            `\`nx g @tactical-ddd/nx:${generator}${args ? ` ${args}` : ''}\``,
        )
        .join('\n');
      expect(unknownIn(`LAYER_FACTS.${id}`, text, schemas)).toEqual([]);
    },
  );
});

describe('the shipped skills', () => {
  const entries = readdirSync(SKILLS_DIR, { withFileTypes: true });

  it('holds only skill folders', () => {
    expect(
      entries.filter((entry) => !entry.isDirectory()).map((e) => e.name),
    ).toEqual([]);
  });

  it.each(entries.filter((entry) => entry.isDirectory()).map((e) => e.name))(
    'names the %s folder and its frontmatter alike',
    (folder) => {
      expect(folder).toMatch(/^tactical-ddd-[a-z0-9-]+$/);
      const text = readFileSync(join(SKILLS_DIR, folder, 'SKILL.md'), 'utf8');
      expect(text.startsWith('---\n')).toBe(true);
      const end = text.indexOf('\n---\n', 3);
      expect(end).toBeGreaterThan(0);
      const frontmatter = text.slice(4, end).split('\n');
      expect(frontmatter).toContain(`name: ${folder}`);
    },
  );
});
