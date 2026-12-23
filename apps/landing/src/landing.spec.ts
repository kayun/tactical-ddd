import { existsSync, readdirSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

import { LAYER_ROWS, LAYER_RULES } from './data/layers';
import {
  AGENT_COMMANDS,
  AGENT_GENERATOR,
  ELEMENT_GENERATORS,
  GENERATOR_COMMANDS,
  START_COMMANDS,
  LAYERS_COMMAND,
  LINT_PLUGIN,
  SKILLS,
} from './data/tooling';

const landingRoot = path.resolve(import.meta.dirname, '..');
const workspaceRoot = path.resolve(landingRoot, '../..');

const readJson = <T>(file: string): T =>
  JSON.parse(readFileSync(file, 'utf-8')) as T;

describe('@tactical-ddd/landing', () => {
  it('is private and excluded from nx release, like the docs site (ADR-0010)', () => {
    const pkg = readJson<{ private?: boolean }>(
      path.join(landingRoot, 'package.json'),
    );
    expect(pkg.private).toBe(true);

    const nxJson = readJson<{ release?: { projects?: string[] } }>(
      path.join(workspaceRoot, 'nx.json'),
    );
    expect(nxJson.release?.projects).toContain('!@tactical-ddd/landing');
    expect(nxJson.release?.projects).toContain('!@tactical-ddd/site-theme');
  });

  it('declares astro at the root version so `astro build` resolves its virtual modules', () => {
    const pkg = readJson<{ devDependencies?: Record<string, string> }>(
      path.join(landingRoot, 'package.json'),
    );
    const rootPkg = readJson<{ devDependencies?: Record<string, string> }>(
      path.join(workspaceRoot, 'package.json'),
    );
    expect(pkg.devDependencies?.['astro']).toBe(
      rootPkg.devDependencies?.['astro'],
    );
  });

  it('keeps layer-rules.json, which the init spec in packages/nx checks, equal to the matrix on the page', () => {
    // The depConstraints of `init` are not part of the published API of
    // @tactical-ddd/nx, so the two projects meet in this data file instead of
    // importing each other's source.
    const rules = readJson<Record<string, string[]>>(
      path.join(landingRoot, 'src/data/layer-rules.json'),
    );
    expect(Object.keys(rules)).toEqual(LAYER_ROWS);
    for (const row of LAYER_ROWS) {
      expect(rules[row], row).toEqual(LAYER_RULES[row]);
    }
  });

  it('ships a 1200x630 PNG social card per language', () => {
    for (const file of ['og.png', 'og-ru.png']) {
      const png = readFileSync(path.join(landingRoot, 'public', file));
      expect(png.subarray(1, 4).toString('latin1')).toBe('PNG');
      expect(png.readUInt32BE(16)).toBe(1200);
      expect(png.readUInt32BE(20)).toBe(630);
    }
  });
});

interface GeneratorSchema {
  properties: Record<
    string,
    {
      type?: string;
      enum?: string[];
      $default?: { $source?: string; index?: number };
      'x-prompt'?: unknown;
    }
  >;
  required?: string[];
}

interface ParsedCommand {
  generator: string;
  positional: string | undefined;
  options: [string, string][];
}

const COMMAND_PATTERN =
  /^nx g @tactical-ddd\/nx:([a-z-]+)(?: ([a-z0-9-]+))?((?: --[a-zA-Z]+=\S+)*)$/;

const parseCommand = (command: string): ParsedCommand => {
  const match = COMMAND_PATTERN.exec(command);
  if (!match) {
    throw new Error(`Cannot parse the generator command "${command}"`);
  }
  const [, generator, positional, rest] = match;
  const options = (rest ?? '')
    .trim()
    .split(' ')
    .filter((part) => part.length > 0)
    .map((part): [string, string] => {
      const [key, ...value] = part.slice(2).split('=');
      return [key, value.join('=')];
    });
  return { generator, positional, options };
};

/**
 * The `en` and `ru` blocks of `STRINGS` in `i18n.ts`, read as text: the spec
 * cannot import `i18n.ts`, which reads `astro:env`.
 */
const stringsByLang = (source: string): { en: string; ru: string } => {
  const en = source.search(/^ {2}en: \{$/m);
  const ru = source.search(/^ {2}ru: \{$/m);
  if (en < 0 || ru < en) {
    throw new Error('Cannot find the en and ru blocks of STRINGS in i18n.ts');
  }
  return { en: source.slice(en, ru), ru: source.slice(ru) };
};

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(file);
    return /\.(astro|ts)$/.test(entry.name) ? [file] : [];
  });

describe('data/tooling.ts', () => {
  const nxRoot = path.join(workspaceRoot, 'packages/nx');
  const skillsRoot = path.join(nxRoot, 'skills');

  /** `command` runs the generator `key` with options its schema.json backs. */
  const expectBackedBySchema = (key: string, command: string): void => {
    const { generators } = readJson<{ generators: Record<string, unknown> }>(
      path.join(nxRoot, 'generators.json'),
    );
    expect(Object.keys(generators)).toContain(key);

    const parsed = parseCommand(command);
    expect(parsed.generator).toBe(key);

    const schema = readJson<GeneratorSchema>(
      path.join(nxRoot, 'src/generators', key, 'schema.json'),
    );
    const nameDefault = schema.properties['name']?.$default;
    const positionalName =
      nameDefault?.$source === 'argv' && nameDefault.index === 0;
    if (parsed.positional !== undefined) {
      expect(positionalName, `${key} takes no positional name`).toBe(true);
    }

    for (const [option, value] of parsed.options) {
      const property = schema.properties[option];
      expect(property, `--${option} of ${key}`).toBeDefined();
      if (property?.enum) {
        expect(property.enum, `--${option}=${value} of ${key}`).toContain(
          value,
        );
      }
      if (property?.type === 'boolean') {
        expect(['true', 'false'], `--${option}=${value} of ${key}`).toContain(
          value,
        );
      }
    }

    const given = new Set(parsed.options.map(([option]) => option));
    if (parsed.positional !== undefined) {
      given.add('name');
    }
    // A required option the generator prompts for may be left out: Nx asks
    // for it through `x-prompt` (ADR-0036).
    for (const required of schema.required ?? []) {
      if (schema.properties[required]?.['x-prompt'] !== undefined) continue;
      expect(given.has(required), `${key} requires --${required}`).toBe(true);
    }
  };

  it.each(Object.entries(GENERATOR_COMMANDS))(
    'shows `%s` with a generator and options its schema.json backs',
    (key, command) => expectBackedBySchema(key, command),
  );

  it.each(Object.entries(START_COMMANDS))(
    'backs the start step %s with generators.json and its schema.json',
    (key, command) => expectBackedBySchema(key, command),
  );

  it('backs the layer-stack command with the domain schema.json', () =>
    expectBackedBySchema('domain', LAYERS_COMMAND));

  it.each(Object.entries(AGENT_COMMANDS))(
    'shows the `%s` run of agents-context-sync with options its schema.json backs',
    (_run, command) => expectBackedBySchema(AGENT_GENERATOR, command),
  );

  it('lists only element generators that have a command', () => {
    for (const generator of ELEMENT_GENERATORS) {
      expect(Object.keys(GENERATOR_COMMANDS)).toContain(generator);
    }
  });

  it('names the lint plugin as its package.json does', () => {
    const pkg = readJson<{ name: string }>(
      path.join(workspaceRoot, 'packages/eslint-plugin/package.json'),
    );
    expect(LINT_PLUGIN).toBe(pkg.name);
  });

  const i18nFile = path.join(landingRoot, 'src/i18n.ts');
  const pageFiles = (): string[] => [
    i18nFile,
    ...sourceFiles(path.join(landingRoot, 'src/components')),
    ...sourceFiles(path.join(landingRoot, 'src/pages')),
  ];

  it.each([
    ['the lint plugin name', LINT_PLUGIN],
    ...[
      ...Object.values(START_COMMANDS),
      LAYERS_COMMAND,
      ...Object.values(GENERATOR_COMMANDS),
      ...Object.values(AGENT_COMMANDS),
    ].map((command) => ['a command', command]),
    ...SKILLS.map((skill) => ['a skill name', skill]),
  ])('shows %s (%s) only through data/tooling.ts (ADR-0036)', (_kind, name) => {
    for (const file of pageFiles()) {
      const source = readFileSync(file, 'utf-8');
      for (const quote of ["'", '"', '`']) {
        expect(source, path.relative(landingRoot, file)).not.toContain(
          `${quote}${name}`,
        );
      }
    }
  });

  it('writes no skill name or skill prefix as a literal (ADR-0036)', () => {
    for (const file of pageFiles()) {
      expect(
        readFileSync(file, 'utf-8'),
        path.relative(landingRoot, file),
      ).not.toMatch(/['"`]tactical-ddd-/);
    }
  });

  it('names agents-context-sync and its options only through AGENT_COMMANDS (ADR-0036)', () => {
    for (const file of pageFiles()) {
      const source = readFileSync(file, 'utf-8');
      for (const literal of [AGENT_GENERATOR, '--skillsDirectory', '--check']) {
        expect(source, path.relative(landingRoot, file)).not.toContain(literal);
      }
    }
  });

  it('names the lint plugin card through LINT_PLUGIN', () => {
    expect(readFileSync(i18nFile, 'utf-8')).toContain('name: LINT_PLUGIN');
  });

  it('shows every command and the skills in both languages', () => {
    const halves = stringsByLang(readFileSync(i18nFile, 'utf-8'));
    for (const [lang, half] of Object.entries(halves)) {
      for (const marker of [
        'then: {',
        'thenSteps(',
        'SKILLS.join(',
        'GENERATOR_COMMANDS.check',
        'AGENT_COMMANDS.sync',
        'AGENT_COMMANDS.skills',
        'AGENT_COMMANDS.check',
        'DOCS_PAGES.agentTooling',
        'DOCS_PAGES.upgrading060',
      ]) {
        expect(half, `${lang}: ${marker}`).toContain(marker);
      }
    }
    const steps = readFileSync(
      path.join(landingRoot, 'src/components/Steps.astro'),
      'utf-8',
    );
    expect(steps).toContain('t.then.items.map(');
    expect(steps).toContain('{item.cmd}');
  });

  it('gives a text for every command, in GENERATOR_COMMANDS order', () => {
    const source = readFileSync(i18nFile, 'utf-8');
    expect(source).toContain(
      'const thenSteps = (texts: Record<ToolingGenerator, string>): Step[] =>',
    );
    expect(source).toContain('Object.keys(GENERATOR_COMMANDS)');
  });

  it.each(SKILLS)('ships the skill %s with a SKILL.md', (skill) => {
    expect(existsSync(path.join(skillsRoot, skill, 'SKILL.md'))).toBe(true);
  });

  it('lists every tactical-ddd-* skill in packages/nx/skills, no more and no fewer', () => {
    const shipped = readdirSync(skillsRoot, { withFileTypes: true })
      .filter(
        (entry) =>
          entry.isDirectory() && entry.name.startsWith('tactical-ddd-'),
      )
      .map((entry) => entry.name)
      .sort();
    expect([...SKILLS].sort()).toEqual(shipped);
  });

  it('re-runs the landing tests when a manifest these names come from changes', () => {
    const pkg = readJson<{
      nx?: { targets?: { test?: { inputs?: unknown[] } } };
    }>(path.join(landingRoot, 'package.json'));
    const inputs = pkg.nx?.targets?.test?.inputs;
    for (const input of [
      '{workspaceRoot}/packages/nx/generators.json',
      '{workspaceRoot}/packages/nx/src/generators/*/schema.json',
      '{workspaceRoot}/packages/eslint-plugin/package.json',
      '{workspaceRoot}/packages/nx/skills/*/SKILL.md',
    ]) {
      expect(inputs).toContain(input);
    }
  });
});
