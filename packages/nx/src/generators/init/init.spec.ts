import { readdirSync } from 'fs';
import { resolve } from 'path';

import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import {
  Tree,
  getProjects,
  readJson,
  readNxJson,
  readProjectConfiguration,
  updateJson,
  updateNxJson,
} from '@nx/devkit';

import { initGenerator } from './init';
import { InitGeneratorSchema } from './schema';
import {
  APP_DEP_CONSTRAINT,
  DEP_CONSTRAINTS,
  PLATFORM_DEP_CONSTRAINTS,
} from './module-boundaries';
import { LibraryScope } from '../../types';
import { depConstraintsOf } from '../../utils/dep-constraints.testing';
import { PLUGIN_NAMESPACE, PLUGIN_PACKAGE } from '../../utils/lint-rules';

// Prettier v3 ships as ESM behind a CJS shim whose top-level `import()` throws
// under jest's VM ("dynamic import callback was invoked without
// --experimental-vm-modules"). The delegated shared-kernel generator loads it
// eagerly via `@nx/js`'s `ensurePackage('prettier')`. Stub it so neither
// `require` nor `import` evaluates the real shim; the no-op formatter is
// irrelevant to what these tests assert.
jest.mock('prettier', () => ({
  __esModule: true,
  resolveConfig: async () => ({}),
  getFileInfo: async () => ({ ignored: false, inferredParser: 'typescript' }),
  format: async (content: string) => content,
}));

const ESLINT_CONFIG = 'eslint.config.mjs';

/** The config text without whitespace, so assertions ignore the printer's layout. */
const compact = (text: string): string => text.replace(/\s/g, '');

/** Matches a `sourceTag` entry whatever quote style the printer used. */
const sourceTagPattern = (tag: string): RegExp =>
  new RegExp(`sourceTag["']?:["']${tag}["']`, 'g');

const ROOT_ESLINT_WITH_RULE = `import nx from '@nx/eslint-plugin';

export default [
  {
    files: ['**/*.ts', '**/*.js'],
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        {
          enforceBuildableLibDependency: true,
          allow: ['^.*/eslint(\\\\.base)?\\\\.config\\\\.[cm]?[jt]s$'],
          depConstraints: [],
        },
      ],
    },
  },
];
`;

describe('init generator', () => {
  let tree: Tree;

  const baseOptions: InitGeneratorSchema = {
    sharedDirectory: 'libs/shared',
    prefix: '@my-org',
    linter: 'eslint',
    unitTestRunner: 'jest',
    bundler: 'none',
  };

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    tree.write(ESLINT_CONFIG, ROOT_ESLINT_WITH_RULE);
  });

  it('should run successfully', async () => {
    // Resolves to the install task; assert on the value rather than `.toThrow()`
    // so the returned callback is not invoked (which would spawn a real install).
    await expect(initGenerator(tree, baseOptions)).resolves.toEqual(
      expect.any(Function),
    );
  });

  describe('AI agent guide', () => {
    it('writes AGENTS.md at the workspace root', async () => {
      await initGenerator(tree, baseOptions);

      expect(tree.exists('AGENTS.md')).toBe(true);
    });

    it('interpolates the prefix into the guide examples', async () => {
      await initGenerator(tree, baseOptions);

      const guide = tree.read('AGENTS.md', 'utf-8') ?? '';
      expect(guide).toContain('@my-org/auth-core');
      expect(guide).toContain('@nx/enforce-module-boundaries');
    });

    it('uses unprefixed package names when no prefix is given', async () => {
      await initGenerator(tree, { ...baseOptions, prefix: '' });

      const guide = tree.read('AGENTS.md', 'utf-8') ?? '';
      expect(guide).toContain('auth-core');
      expect(guide).not.toContain('@my-org/');
    });

    it('never replaces a guide the workspace customized', async () => {
      tree.write('AGENTS.md', 'CUSTOM');

      await initGenerator(tree, baseOptions);

      const guide = tree.read('AGENTS.md', 'utf-8') ?? '';
      expect(guide).toContain('CUSTOM');
      expect(guide).not.toContain('# Architecture Guide for AI Agents');
    });

    it('adds the decision-record pointer to an existing guide', async () => {
      tree.write('AGENTS.md', 'CUSTOM');

      await initGenerator(tree, baseOptions);

      expect(tree.read('AGENTS.md', 'utf-8')).toContain(
        'tactical-ddd:adr-index:start',
      );
    });

    it('syncs the library decision records the guide points at', async () => {
      await initGenerator(tree, baseOptions);

      expect(tree.exists('docs/adr/td/README.md')).toBe(true);
      expect(tree.children('docs/adr/td').length).toBeGreaterThan(1);
      expect(tree.exists('docs/context-map.md')).toBe(true);
    });
  });

  describe('agent skills', () => {
    const SKILLS = '.claude/skills';
    const shippedSkills = (): string[] =>
      readdirSync(resolve(__dirname, '../../../skills'))
        .filter((name) => name.startsWith('tactical-ddd-'))
        .sort();
    const recordedSkillsDirectory = (): unknown =>
      readNxJson(tree)?.generators?.['@tactical-ddd/nx']?.[
        'agents-context-sync'
      ]?.skillsDirectory;
    const filesUnder = (dir: string): string[] =>
      tree
        .children(dir)
        .flatMap((child) => {
          const path = `${dir}/${child}`;
          return tree.isFile(path) ? [path] : filesUnder(path);
        })
        .sort();
    const snapshot = (): Record<string, string | null> =>
      Object.fromEntries(
        ['nx.json', ...filesUnder(SKILLS)].map((path) => [
          path,
          tree.read(path, 'utf-8'),
        ]),
      );

    it.each([undefined, '', '   '])(
      'writes no skill and records none when skillsDirectory is %p',
      async (skillsDirectory) => {
        await initGenerator(tree, { ...baseOptions, skillsDirectory });

        expect(
          tree
            .listChanges()
            .filter((change) => change.path.includes('tactical-ddd-')),
        ).toEqual([]);
        expect(recordedSkillsDirectory()).toBeUndefined();
      },
    );

    it('copies every shipped skill and records the directory as the sync default', async () => {
      await initGenerator(tree, { ...baseOptions, skillsDirectory: SKILLS });

      const skills = shippedSkills();
      expect(skills.length).toBeGreaterThan(0);
      for (const skill of skills) {
        expect(tree.read(`${SKILLS}/${skill}/SKILL.md`, 'utf-8')).toContain(
          '<!-- tactical-ddd:skill v',
        );
      }
      expect(recordedSkillsDirectory()).toBe(SKILLS);
    });

    it('a second init run is a no-op', async () => {
      const options = { ...baseOptions, skillsDirectory: SKILLS };
      await initGenerator(tree, options);
      const first = snapshot();

      await initGenerator(tree, options);

      expect(snapshot()).toEqual(first);
    });

    it('a later init without the option keeps the recorded directory and refreshes its skills', async () => {
      await initGenerator(tree, { ...baseOptions, skillsDirectory: SKILLS });
      const path = `${SKILLS}/tactical-ddd-place/SKILL.md`;
      const stamped = tree.read(path, 'utf-8') ?? '';
      const aged = stamped.replace(
        /tactical-ddd:skill v\S+/,
        'tactical-ddd:skill v0.0.1-ancient',
      );
      expect(aged).not.toBe(stamped);
      tree.write(path, aged);

      await initGenerator(tree, baseOptions);

      expect(recordedSkillsDirectory()).toBe(SKILLS);
      expect(tree.read(path, 'utf-8')).toBe(stamped);
    });

    it('rejects a skillsDirectory outside the workspace', async () => {
      await expect(
        initGenerator(tree, { ...baseOptions, skillsDirectory: '../outside' }),
      ).rejects.toThrow(
        /skillsDirectory must be a folder inside the workspace/,
      );
    });
  });

  describe('generator defaults', () => {
    it('registers the prefix as a default for the shared-kernel generator', async () => {
      await initGenerator(tree, baseOptions);

      expect(readNxJson(tree)?.generators).toMatchObject({
        '@tactical-ddd/nx': {
          'shared-kernel': { prefix: '@my-org' },
        },
      });
    });

    it('registers the linter and unitTestRunner defaults for the shared-kernel generator', async () => {
      await initGenerator(tree, {
        ...baseOptions,
        linter: 'eslint',
        unitTestRunner: 'vitest',
      });

      expect(readNxJson(tree)?.generators).toMatchObject({
        '@tactical-ddd/nx': {
          'shared-kernel': {
            prefix: '@my-org',
            linter: 'eslint',
            unitTestRunner: 'vitest',
          },
        },
      });
    });

    it('preserves unrelated existing generator defaults', async () => {
      const nxJson = readNxJson(tree) ?? {};
      nxJson.generators = {
        '@nx/react': { library: { unitTestRunner: 'jest' } },
      };
      updateNxJson(tree, nxJson);

      await initGenerator(tree, baseOptions);

      expect(readNxJson(tree)?.generators).toMatchObject({
        '@nx/react': { library: { unitTestRunner: 'jest' } },
        '@tactical-ddd/nx': { 'shared-kernel': { prefix: '@my-org' } },
      });
    });

    it('updates the prefix when init runs again with a new value', async () => {
      await initGenerator(tree, { ...baseOptions, prefix: '@old-org' });
      await initGenerator(tree, { ...baseOptions, prefix: '@new-org' });

      const collection = readNxJson(tree)?.generators?.[
        '@tactical-ddd/nx'
      ] as Record<string, { prefix: string }>;

      expect(collection['shared-kernel'].prefix).toBe('@new-org');
    });

    it('registers build/lint/test defaults for the @nx/js:library generator', async () => {
      await initGenerator(tree, {
        ...baseOptions,
        linter: 'eslint',
        unitTestRunner: 'jest',
        bundler: 'none',
      });

      expect(readNxJson(tree)?.generators).toMatchObject({
        '@nx/js:library': {
          bundler: 'none',
          linter: 'eslint',
          unitTestRunner: 'jest',
        },
      });
    });

    it('forwards the chosen linter/test-runner to the library generator defaults', async () => {
      await initGenerator(tree, {
        ...baseOptions,
        linter: 'none',
        unitTestRunner: 'vitest',
        preset: 'react',
      });

      const generators = readNxJson(tree)?.generators as Record<
        string,
        Record<string, unknown>
      >;

      expect(generators['@nx/js:library']).toMatchObject({
        linter: 'none',
        unitTestRunner: 'vitest',
      });
      expect(generators['@nx/react:library']).toMatchObject({
        linter: 'none',
        unitTestRunner: 'vitest',
      });
    });

    it('defaults the library bundler to none when none is provided', async () => {
      const { bundler: _omit, ...withoutBundler } = baseOptions;

      await initGenerator(tree, { ...withoutBundler, preset: 'react' });

      const generators = readNxJson(tree)?.generators as Record<
        string,
        Record<string, unknown>
      >;

      expect(generators['@nx/js:library'].bundler).toBe('none');
      expect(generators['@nx/react:library'].bundler).toBe('none');
    });

    it('omits the @nx/react:library defaults when no preset is selected', async () => {
      await initGenerator(tree, baseOptions);

      const generators = readNxJson(tree)?.generators as Record<
        string,
        Record<string, unknown>
      >;

      expect(generators['@nx/js:library']).toBeDefined();
      expect(generators['@nx/react:library']).toBeUndefined();
    });

    it('registers the @nx/react:library defaults under the react preset', async () => {
      await initGenerator(tree, { ...baseOptions, preset: 'react' });

      expect(readNxJson(tree)?.generators).toMatchObject({
        '@nx/react:library': {
          bundler: 'none',
          linter: 'eslint',
          unitTestRunner: 'jest',
        },
      });
    });

    it('registers the @nx/vue:library defaults under the vue preset', async () => {
      await initGenerator(tree, {
        ...baseOptions,
        preset: 'vue',
        unitTestRunner: 'vitest',
      });

      expect(readNxJson(tree)?.generators).toMatchObject({
        '@nx/vue:library': {
          bundler: 'none',
          linter: 'eslint',
          unitTestRunner: 'vitest',
        },
      });
    });

    it('coerces a non-vitest runner for the Vue library — Vue has no jest path', async () => {
      await initGenerator(tree, {
        ...baseOptions,
        preset: 'vue',
        unitTestRunner: 'jest',
      });

      const generators = readNxJson(tree)?.generators as Record<
        string,
        Record<string, unknown>
      >;

      // `@nx/vue:library` supports only vitest/none, so `jest` is coerced rather
      // than written through as a default Nx would reject. The framework-agnostic
      // libraries keep the workspace's own choice.
      expect(generators['@nx/vue:library'].unitTestRunner).toBe('none');
      expect(generators['@nx/js:library'].unitTestRunner).toBe('jest');
    });

    it('keeps the vite bundler for the Vue library, coercing anything else', async () => {
      await initGenerator(tree, {
        ...baseOptions,
        preset: 'vue',
        bundler: 'vite',
      });
      expect(
        (
          readNxJson(tree)?.generators as Record<
            string,
            Record<string, unknown>
          >
        )['@nx/vue:library'].bundler,
      ).toBe('vite');

      tree = createTreeWithEmptyWorkspace();
      tree.write(ESLINT_CONFIG, ROOT_ESLINT_WITH_RULE);
      // `tsc` is the Tactical DDD standard but not one of `@nx/vue:library`'s two
      // options (`vite`/`none`), so it must not be advertised as a default.
      await initGenerator(tree, {
        ...baseOptions,
        preset: 'vue',
        bundler: 'tsc',
      });
      expect(
        (
          readNxJson(tree)?.generators as Record<
            string,
            Record<string, unknown>
          >
        )['@nx/vue:library'].bundler,
      ).toBe('none');
    });

    it('omits the @nx/vue:library defaults without the vue preset', async () => {
      await initGenerator(tree, { ...baseOptions, preset: 'react' });

      const generators = readNxJson(tree)?.generators as Record<
        string,
        Record<string, unknown>
      >;

      expect(generators['@nx/vue:library']).toBeUndefined();
    });
  });

  describe('module boundaries', () => {
    it('populates depConstraints in the existing enforce-module-boundaries rule', async () => {
      await initGenerator(tree, baseOptions);

      const config = tree.read(ESLINT_CONFIG, 'utf-8') ?? '';

      // Every source tag from the constraint set is now wired into the config.
      for (const { sourceTag } of DEP_CONSTRAINTS) {
        expect(config).toContain(sourceTag);
      }
      expect(config).toContain('onlyDependOnLibsWithTags');
      // The empty default is gone — depConstraints is now populated.
      expect(config).not.toMatch(/depConstraints:\s*\[\s*\]/);
    });

    it('protects against cross-domain imports via the dynamic domain:* tag', async () => {
      await initGenerator(tree, baseOptions);

      const config = tree.read(ESLINT_CONFIG, 'utf-8') ?? '';

      expect(config).toContain(LibraryScope.CrossDomain);
    });

    it('adds an enforce-module-boundaries override when none exists yet', async () => {
      tree.write(ESLINT_CONFIG, `export default [];\n`);

      await initGenerator(tree, baseOptions);

      const config = tree.read(ESLINT_CONFIG, 'utf-8') ?? '';

      expect(config).toContain('@nx/enforce-module-boundaries');
      expect(config).toContain('onlyDependOnLibsWithTags');
      expect(config).toContain(LibraryScope.Shared);
      expect(config).toContain('notDependOnLibsWithTags');
      for (const { sourceTag } of PLATFORM_DEP_CONSTRAINTS) {
        expect(config).toContain(sourceTag);
      }
    });

    it('writes the type:app entry and the three platform exclusions (TD-0018, TD-0021)', async () => {
      await initGenerator(tree, baseOptions);

      const config = compact(tree.read(ESLINT_CONFIG, 'utf-8') ?? '');

      expect(config).toContain('notDependOnLibsWithTags');
      for (const { sourceTag } of [
        APP_DEP_CONSTRAINT,
        ...PLATFORM_DEP_CONSTRAINTS,
      ]) {
        expect(config.match(sourceTagPattern(sourceTag))).toHaveLength(1);
      }
      expect(config.replace(/'/g, '"')).toContain(
        compact(JSON.stringify(APP_DEP_CONSTRAINT.onlyDependOnLibsWithTags)),
      );
    });

    it('writes the TD-0018 lists for features and core', async () => {
      await initGenerator(tree, baseOptions);

      const config = tree.read(ESLINT_CONFIG, 'utf-8') ?? '';
      const listOf = (tag: string): string[] | undefined =>
        depConstraintsOf(config, tag)[0]?.onlyDependOnLibsWithTags;

      expect(listOf('type:features')).toEqual([
        'type:contracts',
        'type:utils',
        'type:ui',
        'type:testing',
        'type:features',
      ]);
      expect(listOf('type:core')).toEqual([
        'type:contracts',
        'type:utils',
        'type:ports',
        'type:core',
      ]);
      expect(listOf('type:core')).not.toContain('type:infrastructure');
    });

    it('writes one type:ports entry and names it only where TD-0024 allows', async () => {
      await initGenerator(tree, baseOptions);

      const config = compact(tree.read(ESLINT_CONFIG, 'utf-8') ?? '').replace(
        /'/g,
        '"',
      );
      const listOf = (tag: string): string[] => {
        const list = depConstraintsOf(config, tag)[0]?.onlyDependOnLibsWithTags;
        expect(list).toBeDefined();
        return list ?? [];
      };

      expect(config.match(sourceTagPattern('type:ports'))).toHaveLength(1);
      expect(listOf('type:ports')).toEqual(['type:contracts', 'type:ports']);
      for (const tag of [
        'type:core',
        'type:infrastructure',
        'type:testing',
        'type:app',
      ]) {
        expect(listOf(tag)).toContain('type:ports');
      }
      for (const tag of [
        'type:features',
        'type:ui',
        'type:utils',
        'type:contracts',
        'scope:shared',
        'scope:domain',
      ]) {
        expect(listOf(tag)).not.toContain('type:ports');
      }
    });

    it('keeps a platform:web entry the workspace extended across re-runs (TD-0021)', async () => {
      tree.write(
        ESLINT_CONFIG,
        ROOT_ESLINT_WITH_RULE.replace(
          'depConstraints: [],',
          `depConstraints: [
            {
              sourceTag: 'platform:web',
              notDependOnLibsWithTags: ['platform:node', 'platform:native'],
              bannedExternalImports: ['react-native', 'react-native-*'],
            },
          ],`,
        ),
      );

      await initGenerator(tree, baseOptions);
      await initGenerator(tree, baseOptions);

      const config = compact(tree.read(ESLINT_CONFIG, 'utf-8') ?? '');

      expect(config).toContain('bannedExternalImports');
      expect(config).toMatch(/["']react-native["']/);
      expect(config).toMatch(/["']react-native-\*["']/);
      expect(config.match(sourceTagPattern('platform:web'))).toHaveLength(1);
      expect(config.match(sourceTagPattern('platform:node'))).toHaveLength(1);
      expect(config.match(sourceTagPattern('platform:native'))).toHaveLength(1);
    });

    it('extends a type row the workspace edited instead of overwriting it (ADR-0012)', async () => {
      tree.write(
        ESLINT_CONFIG,
        ROOT_ESLINT_WITH_RULE.replace(
          'depConstraints: [],',
          `depConstraints: [
            {
              sourceTag: 'type:ui',
              onlyDependOnLibsWithTags: ['type:ui', 'type:design-tokens'],
              bannedExternalImports: ['lodash'],
            },
          ],`,
        ),
      );

      await initGenerator(tree, baseOptions);
      await initGenerator(tree, baseOptions);

      const config = compact(tree.read(ESLINT_CONFIG, 'utf-8') ?? '');
      expect(config.match(sourceTagPattern('type:ui'))).toHaveLength(1);
      expect(
        depConstraintsOf(tree.read(ESLINT_CONFIG, 'utf-8') ?? '', 'type:ui')[0]
          ?.onlyDependOnLibsWithTags,
      ).toEqual([
        'type:ui',
        'type:design-tokens',
        'type:contracts',
        'type:utils',
      ]);
      expect(config).toMatch(
        /["']?bannedExternalImports["']?:\[["']lodash["']\]/,
      );
    });

    it('produces the same config on a second run', async () => {
      await initGenerator(tree, baseOptions);
      const once = tree.read(ESLINT_CONFIG, 'utf-8');

      await initGenerator(tree, baseOptions);

      expect(tree.read(ESLINT_CONFIG, 'utf-8')).toBe(once);
    });

    it('re-running init leaves the module-boundary rule intact (idempotent)', async () => {
      await initGenerator(tree, baseOptions);

      await expect(initGenerator(tree, baseOptions)).resolves.toEqual(
        expect.any(Function),
      );

      const config = tree.read(ESLINT_CONFIG, 'utf-8') ?? '';
      expect(config).toContain('onlyDependOnLibsWithTags');
      expect(config).not.toMatch(/depConstraints:\s*\[\s*\]/);
    });

    it('does not throw when no ESLint config is present', async () => {
      tree.delete(ESLINT_CONFIG);
      expect(tree.exists(ESLINT_CONFIG)).toBe(false);

      await expect(initGenerator(tree, baseOptions)).resolves.toEqual(
        expect.any(Function),
      );
    });
  });

  describe('shared kernel scaffolding', () => {
    it('generates the three shared kernel libraries via the shared-kernel generator', async () => {
      await initGenerator(tree, baseOptions);

      const names = [...getProjects(tree).keys()].sort();

      expect(names).toEqual(
        [
          '@my-org/shared-contracts',
          '@my-org/shared-infrastructure',
          '@my-org/shared-utils',
        ].sort(),
      );
    });

    it('forwards the sharedDirectory option to the kernel libraries', async () => {
      await initGenerator(tree, {
        ...baseOptions,
        sharedDirectory: 'libs/platform',
      });

      expect(
        readProjectConfiguration(tree, '@my-org/shared-contracts').root,
      ).toBe('libs/platform/contracts');
      expect(readProjectConfiguration(tree, '@my-org/shared-utils').root).toBe(
        'libs/platform/utils',
      );
      expect(
        readProjectConfiguration(tree, '@my-org/shared-infrastructure').root,
      ).toBe('libs/platform/infrastructure');
    });

    it('tags the generated libraries as scope:shared', async () => {
      await initGenerator(tree, baseOptions);

      for (const project of [
        '@my-org/shared-contracts',
        '@my-org/shared-utils',
        '@my-org/shared-infrastructure',
      ]) {
        expect(readProjectConfiguration(tree, project).tags).toContain(
          LibraryScope.Shared,
        );
      }
    });

    it('forwards the bundler option so buildable layers get a build target', async () => {
      await initGenerator(tree, { ...baseOptions, bundler: 'tsc' });

      expect(
        readProjectConfiguration(tree, '@my-org/shared-utils').targets?.[
          'build'
        ],
      ).toBeDefined();
    });

    it('forwards the unitTestRunner option so testable layers get a jest config', async () => {
      await initGenerator(tree, { ...baseOptions, unitTestRunner: 'jest' });

      const { root } = readProjectConfiguration(tree, '@my-org/shared-utils');
      const hasJestConfig = [
        'jest.config.ts',
        'jest.config.cts',
        'jest.config.js',
        'jest.config.cjs',
        'jest.config.mjs',
      ].some((name) => tree.exists(`${root}/${name}`));

      expect(hasJestConfig).toBe(true);
    });
  });

  describe('jest preset (TD-0017)', () => {
    it('lets every library on the workspace preset compile the container', async () => {
      await initGenerator(tree, baseOptions);

      // `@nx/jest` wrote the preset with the shared kernel's first jest
      // library; the pattern is appended after the Nx preset spread.
      const preset = tree.read('jest.preset.js', 'utf-8') ?? '';

      expect(preset).toContain(
        "transformIgnorePatterns: ['node_modules/(?!(inversify|@inversifyjs)/)']",
      );
      expect(preset.indexOf('...nxPreset')).toBeLessThan(
        preset.indexOf('transformIgnorePatterns'),
      );
    });

    it('is a no-op on a second run and without a jest preset', async () => {
      await initGenerator(tree, baseOptions);
      const once = tree.read('jest.preset.js', 'utf-8');

      await initGenerator(tree, baseOptions);

      expect(tree.read('jest.preset.js', 'utf-8')).toBe(once);

      const vitest = createTreeWithEmptyWorkspace();
      vitest.write(ESLINT_CONFIG, ROOT_ESLINT_WITH_RULE);
      await initGenerator(vitest, { ...baseOptions, unitTestRunner: 'vitest' });

      expect(vitest.exists('jest.preset.js')).toBe(false);
    });
  });

  describe('dependency installation', () => {
    const devDeps = (): Record<string, string> =>
      readJson(tree, 'package.json').devDependencies ?? {};
    const deps = (): Record<string, string> =>
      readJson(tree, 'package.json').dependencies ?? {};

    it('returns an install task', async () => {
      const task = await initGenerator(tree, baseOptions);

      expect(typeof task).toBe('function');
    });

    it('adds the core generator plugin as a devDependency', async () => {
      await initGenerator(tree, baseOptions);

      expect(devDeps()).toEqual(
        expect.objectContaining({ '@nx/js': expect.any(String) }),
      );
    });

    it('adds the ESLint plugins when the linter is eslint', async () => {
      await initGenerator(tree, { ...baseOptions, linter: 'eslint' });

      expect(devDeps()).toEqual(
        expect.objectContaining({
          '@nx/eslint': expect.any(String),
          '@nx/eslint-plugin': expect.any(String),
        }),
      );
    });

    it('omits the ESLint plugins when the linter is none', async () => {
      // Use a pre-existing flat config so module boundaries are not the reason
      // ESLint is pulled in; with linter:none init must not add the plugins.
      await initGenerator(tree, { ...baseOptions, linter: 'none' });

      expect(devDeps()).not.toHaveProperty('@nx/eslint-plugin');
    });

    it('adds @nx/jest for the jest runner and @nx/vite for vitest', async () => {
      await initGenerator(tree, { ...baseOptions, unitTestRunner: 'jest' });
      expect(devDeps()).toHaveProperty('@nx/jest');

      tree = createTreeWithEmptyWorkspace();
      tree.write(ESLINT_CONFIG, ROOT_ESLINT_WITH_RULE);
      await initGenerator(tree, { ...baseOptions, unitTestRunner: 'vitest' });
      expect(devDeps()).toHaveProperty('@nx/vite');
    });

    it('does not downgrade a dependency that is already present', async () => {
      updateJson(tree, 'package.json', (json) => {
        json.devDependencies = {
          ...json.devDependencies,
          '@nx/js': '999.0.0',
        };
        return json;
      });

      await initGenerator(tree, baseOptions);

      expect(devDeps()['@nx/js']).toBe('999.0.0');
    });

    describe('react preset', () => {
      it('adds @nx/react as a devDependency', async () => {
        await initGenerator(tree, { ...baseOptions, preset: 'react' });

        expect(devDeps()).toHaveProperty('@nx/react');
      });

      it('adds the React runtime and bindings as production dependencies', async () => {
        await initGenerator(tree, { ...baseOptions, preset: 'react' });

        expect(deps()).toEqual(
          expect.objectContaining({
            react: expect.any(String),
            'react-dom': expect.any(String),
            '@tactical-ddd/react': expect.any(String),
          }),
        );
      });

      it('pins react and react-dom to the same specifier when it adds them', async () => {
        await initGenerator(tree, { ...baseOptions, preset: 'react' });

        // We only ever add the two halves of the runtime together and at the
        // same range, so we never introduce a react/react-dom skew of our own.
        expect(deps()['react']).toBe(deps()['react-dom']);
      });

      it('does not add the React runtime when the workspace already has react', async () => {
        updateJson(tree, 'package.json', (json) => {
          // A React app pins its own react exactly; react-dom is absent here so
          // we also prove we never add the missing half on top of it.
          json.dependencies = { ...json.dependencies, react: '19.2.3' };
          return json;
        });

        await initGenerator(tree, { ...baseOptions, preset: 'react' });

        // Existing version is left untouched and react-dom is not introduced —
        // we defer entirely to whatever the workspace already manages.
        expect(deps()['react']).toBe('19.2.3');
        expect(deps()).not.toHaveProperty('react-dom');
      });

      it('does not add the React runtime when the workspace already has react-dom', async () => {
        updateJson(tree, 'package.json', (json) => {
          json.dependencies = { ...json.dependencies, 'react-dom': '^19.0.0' };
          return json;
        });

        await initGenerator(tree, { ...baseOptions, preset: 'react' });

        expect(deps()['react-dom']).toBe('^19.0.0');
        expect(deps()).not.toHaveProperty('react');
      });

      it('still adds the @tactical-ddd/react bindings when react is already present', async () => {
        updateJson(tree, 'package.json', (json) => {
          json.dependencies = { ...json.dependencies, react: '19.2.3' };
          return json;
        });

        await initGenerator(tree, { ...baseOptions, preset: 'react' });

        // Skipping the runtime must not skip our own bindings — they always ship.
        expect(deps()).toHaveProperty('@tactical-ddd/react');
      });

      it('detects an existing React runtime declared as a devDependency', async () => {
        updateJson(tree, 'package.json', (json) => {
          json.devDependencies = { ...json.devDependencies, react: '19.2.3' };
          return json;
        });

        await initGenerator(tree, { ...baseOptions, preset: 'react' });

        expect(deps()).not.toHaveProperty('react');
        expect(deps()).not.toHaveProperty('react-dom');
      });

      it('does not pull in React tooling without the react preset', async () => {
        await initGenerator(tree, baseOptions);

        expect(devDeps()).not.toHaveProperty('@nx/react');
        expect(deps()).not.toHaveProperty('react');
        expect(deps()).not.toHaveProperty('@tactical-ddd/react');
      });
    });

    describe('react-native preset', () => {
      it('adds @nx/react-native as a devDependency', async () => {
        await initGenerator(tree, { ...baseOptions, preset: 'react-native' });

        expect(devDeps()).toHaveProperty('@nx/react-native');
      });

      it('adds react and react-native as production dependencies', async () => {
        await initGenerator(tree, { ...baseOptions, preset: 'react-native' });

        expect(deps()).toEqual(
          expect.objectContaining({
            react: expect.any(String),
            'react-native': expect.any(String),
          }),
        );
      });

      it('never adds react-dom — React Native renders to native views', async () => {
        await initGenerator(tree, { ...baseOptions, preset: 'react-native' });

        expect(deps()).not.toHaveProperty('react-dom');
      });

      it('adds @tactical-ddd/react as production dependencies', async () => {
        await initGenerator(tree, { ...baseOptions, preset: 'react-native' });

        expect(deps()).toHaveProperty('@tactical-ddd/react');
      });

      it('does not add the runtime when the workspace already has react-native', async () => {
        updateJson(tree, 'package.json', (json) => {
          json.dependencies = {
            ...json.dependencies,
            'react-native': '0.84.0',
          };
          return json;
        });

        await initGenerator(tree, { ...baseOptions, preset: 'react-native' });

        expect(deps()['react-native']).toBe('0.84.0');
        expect(deps()).not.toHaveProperty('react');
      });

      it('registers the @nx/react-native:library defaults (no bundler)', async () => {
        await initGenerator(tree, { ...baseOptions, preset: 'react-native' });

        const generators = readNxJson(tree)?.generators as Record<
          string,
          Record<string, unknown>
        >;

        expect(generators['@nx/react-native:library']).toMatchObject({
          linter: 'eslint',
          unitTestRunner: 'jest',
        });
        // Metro is the fixed bundler — no `bundler` default is advertised.
        expect(generators['@nx/react-native:library']).not.toHaveProperty(
          'bundler',
        );
      });

      it('falls back to unitTestRunner: none for the RN library when vitest is chosen', async () => {
        // @nx/react-native:library supports only jest/none, so a vitest choice
        // is coerced rather than written through as an invalid default.
        await initGenerator(tree, {
          ...baseOptions,
          preset: 'react-native',
          unitTestRunner: 'vitest',
        });

        const generators = readNxJson(tree)?.generators as Record<
          string,
          Record<string, unknown>
        >;

        expect(generators['@nx/react-native:library'].unitTestRunner).toBe(
          'none',
        );
      });

      it('does not pull in React Native tooling without the react-native preset', async () => {
        await initGenerator(tree, baseOptions);

        expect(devDeps()).not.toHaveProperty('@nx/react-native');
        expect(deps()).not.toHaveProperty('react-native');

        const generators = readNxJson(tree)?.generators as Record<
          string,
          Record<string, unknown>
        >;
        expect(generators['@nx/react-native:library']).toBeUndefined();
      });
    });

    describe('vue preset', () => {
      it('adds @nx/vue as a devDependency', async () => {
        await initGenerator(tree, { ...baseOptions, preset: 'vue' });

        expect(devDeps()).toHaveProperty('@nx/vue');
      });

      it('adds the Vue runtime and bindings as production dependencies', async () => {
        await initGenerator(tree, { ...baseOptions, preset: 'vue' });

        expect(deps()).toEqual(
          expect.objectContaining({
            vue: expect.any(String),
            '@tactical-ddd/vue': expect.any(String),
          }),
        );
      });

      it('never adds the React bindings under the vue preset', async () => {
        await initGenerator(tree, { ...baseOptions, preset: 'vue' });

        expect(deps()).not.toHaveProperty('@tactical-ddd/react');
        expect(deps()).not.toHaveProperty('react');
        expect(devDeps()).not.toHaveProperty('@nx/react');
      });

      it('does not add the Vue runtime when the workspace already has vue', async () => {
        updateJson(tree, 'package.json', (json) => {
          // A Vue app pins its own vue exactly; we defer to it rather than
          // re-declaring our range on top and forcing a re-resolve.
          json.dependencies = { ...json.dependencies, vue: '3.4.21' };
          return json;
        });

        await initGenerator(tree, { ...baseOptions, preset: 'vue' });

        expect(deps()['vue']).toBe('3.4.21');
      });

      it('still adds the @tactical-ddd/vue bindings when vue is already present', async () => {
        updateJson(tree, 'package.json', (json) => {
          json.dependencies = { ...json.dependencies, vue: '3.4.21' };
          return json;
        });

        await initGenerator(tree, { ...baseOptions, preset: 'vue' });

        // Skipping the runtime must not skip our own bindings — they always ship.
        expect(deps()).toHaveProperty('@tactical-ddd/vue');
      });

      it('detects an existing Vue runtime declared as a devDependency', async () => {
        updateJson(tree, 'package.json', (json) => {
          json.devDependencies = { ...json.devDependencies, vue: '3.4.21' };
          return json;
        });

        await initGenerator(tree, { ...baseOptions, preset: 'vue' });

        expect(deps()).not.toHaveProperty('vue');
      });

      it('does not pull in Vue tooling without the vue preset', async () => {
        await initGenerator(tree, baseOptions);

        expect(devDeps()).not.toHaveProperty('@nx/vue');
        expect(deps()).not.toHaveProperty('vue');
        expect(deps()).not.toHaveProperty('@tactical-ddd/vue');
      });
    });

    describe('lit preset', () => {
      it('adds the Lit runtime, the context protocol and the bindings as production dependencies', async () => {
        await initGenerator(tree, { ...baseOptions, preset: 'lit' });

        expect(deps()).toEqual(
          expect.objectContaining({
            lit: expect.any(String),
            '@lit/context': expect.any(String),
            '@tactical-ddd/lit': expect.any(String),
          }),
        );
      });

      it('adds no framework generator plugin — Lit libraries come from @nx/js', async () => {
        await initGenerator(tree, { ...baseOptions, preset: 'lit' });

        expect(devDeps()).toHaveProperty('@nx/js');
        expect(devDeps()).not.toHaveProperty('@nx/vue');
        expect(devDeps()).not.toHaveProperty('@nx/react');
        expect(deps()).not.toHaveProperty('@tactical-ddd/vue');
        expect(deps()).not.toHaveProperty('@tactical-ddd/react');
      });

      it('leaves a lit version the workspace already manages untouched, and still adds the rest', async () => {
        updateJson(tree, 'package.json', (json) => {
          json.dependencies = { ...json.dependencies, lit: '3.1.0' };
          return json;
        });

        await initGenerator(tree, { ...baseOptions, preset: 'lit' });

        expect(deps()['lit']).toBe('3.1.0');
        expect(deps()).toHaveProperty('@lit/context');
        expect(deps()).toHaveProperty('@tactical-ddd/lit');
      });

      it('hands the preset on to the domain generator through nx.json', async () => {
        await initGenerator(tree, { ...baseOptions, preset: 'lit' });

        const generators = readNxJson(tree)?.generators as Record<
          string,
          Record<string, Record<string, unknown>>
        >;

        expect(generators['@tactical-ddd/nx']['domain']['preset']).toBe('lit');
        // The composition root classifies an app by the preset when its
        // configuration does not (TD-0021); it takes no prefix or tooling.
        expect(generators['@tactical-ddd/nx']['composition-root']).toEqual({
          preset: 'lit',
        });
      });

      it('does not pull in Lit without the lit preset', async () => {
        await initGenerator(tree, baseOptions);

        expect(deps()).not.toHaveProperty('lit');
        expect(deps()).not.toHaveProperty('@lit/context');
        expect(deps()).not.toHaveProperty('@tactical-ddd/lit');
      });
    });
  });

  describe('lint plugin (TD-0028)', () => {
    const manifest = (): {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    } => readJson(tree, 'package.json');
    const config = (): string => tree.read(ESLINT_CONFIG, 'utf-8') ?? '';
    const declare = (
      half: 'dependencies' | 'devDependencies',
      range: string,
    ): void => {
      updateJson(tree, 'package.json', (json) => {
        json[half] = { ...json[half], [PLUGIN_PACKAGE]: range };
        return json;
      });
    };

    it('imports the plugin into the root config and registers it under its namespace', async () => {
      await initGenerator(tree, baseOptions);

      expect(config()).toMatch(
        /import\s+\w+\s+from\s+["']@tactical-ddd\/eslint-plugin["']/,
      );
      expect(compact(config())).toMatch(
        new RegExp(`plugins:\\{["']?${PLUGIN_NAMESPACE}["']?:`),
      );
    });

    it('keeps the boundary rule next to the registration', async () => {
      await initGenerator(tree, baseOptions);

      expect(config()).toContain('@nx/enforce-module-boundaries');
      expect(config()).toContain('onlyDependOnLibsWithTags');
    });

    it('declares the plugin as a root devDependency only', async () => {
      await initGenerator(tree, baseOptions);

      expect(manifest().devDependencies?.[PLUGIN_PACKAGE]).toMatch(/^\^\d/);
      expect(manifest().dependencies ?? {}).not.toHaveProperty(PLUGIN_PACKAGE);
    });

    it('keeps a range the workspace already declares in devDependencies', async () => {
      declare('devDependencies', '~0.1.0');

      await initGenerator(tree, baseOptions);

      expect(manifest().devDependencies?.[PLUGIN_PACKAGE]).toBe('~0.1.0');
    });

    it('keeps a range the workspace already declares in dependencies', async () => {
      declare('dependencies', '~0.1.0');

      await initGenerator(tree, baseOptions);

      expect(manifest().dependencies?.[PLUGIN_PACKAGE]).toBe('~0.1.0');
      expect(manifest().devDependencies ?? {}).not.toHaveProperty(
        PLUGIN_PACKAGE,
      );
    });

    it('changes nothing on a second run', async () => {
      await initGenerator(tree, baseOptions);
      const packageJson = tree.read('package.json', 'utf-8');
      const eslintConfig = config();

      await initGenerator(tree, baseOptions);

      expect(tree.read('package.json', 'utf-8')).toBe(packageJson);
      expect(config()).toBe(eslintConfig);
      expect(config().split(PLUGIN_PACKAGE)).toHaveLength(2);
    });

    it('neither declares nor registers the plugin when the linter is none', async () => {
      await initGenerator(tree, { ...baseOptions, linter: 'none' });

      expect(manifest().devDependencies ?? {}).not.toHaveProperty(
        PLUGIN_PACKAGE,
      );
      expect(config()).not.toContain(PLUGIN_NAMESPACE);
    });

    it('warns and leaves the config untouched when the root config is not one it can edit', async () => {
      const legacyConfig = `module.exports = { root: true };\n`;
      tree.delete(ESLINT_CONFIG);
      tree.write('.eslintrc.js', legacyConfig);
      const warn = jest.spyOn(console, 'warn').mockReturnValue(undefined);

      try {
        await initGenerator(tree, baseOptions);

        expect(warn).toHaveBeenCalledWith(
          expect.stringContaining(`the ${PLUGIN_PACKAGE} plugin was not added`),
        );
        expect(tree.read('.eslintrc.js', 'utf-8')).toBe(legacyConfig);
        expect(tree.exists(ESLINT_CONFIG)).toBe(false);
        expect(manifest().devDependencies?.[PLUGIN_PACKAGE]).toMatch(/^\^\d/);
      } finally {
        warn.mockRestore();
      }
    });
  });
});
