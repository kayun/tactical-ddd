import type { Tree } from '@nx/devkit';

import { JEST_CONFIG_FILES } from './jest-container-transform';
import { warning } from './logger';

/**
 * Vitest config file names: the ones `@nx/vitest` writes for a library
 * without a vite bundler, read before `vite.config.*` as vitest itself does.
 */
const VITEST_CONFIG_FILES = [
  'vitest.config.ts',
  'vitest.config.mts',
  'vitest.config.js',
  'vitest.config.mjs',
];

/** Vite config file names; one is a test config only with a `test` block. */
const VITE_CONFIG_FILES = [
  'vite.config.ts',
  'vite.config.mts',
  'vite.config.js',
  'vite.config.mjs',
];

/** A `passWithNoTests` key already set, whatever its value. */
const PASS_WITH_NO_TESTS = /\bpassWithNoTests\s*:/;

/** The object a jest config exports. */
const JEST_CONFIG_OBJECT = /(module\.exports\s*=\s*\{|export\s+default\s+\{)/;

/** A `test` key of a vite/vitest config, whatever its value. */
const TEST_KEY = /\btest\s*:/;

/** The opening of the `test` block of a vite/vitest config. */
const TEST_BLOCK = /\btest\s*:\s*\{/;

/** The entry, indented one level deeper than the line that opens the block. */
const entry = (indent: string): string => `
${indent}  // No spec yet: the test target passes until the library's first one.
${indent}  passWithNoTests: true,`;

/**
 * Lets the test target of a library created without a spec pass (ADR-0018).
 * A library whose template writes a `*.module.ts` gets a spec loading that
 * module instead, so this is for the others only: `features` under preset
 * `none`, the shared `utils` and `ui-<platform>`. `passWithNoTests: true` goes into the object its `jest.config.*` exports, or
 * into the `test` block of its `vitest.config.*` / `vite.config.*`. Only the
 * key is added: a config that already sets it, with any value, is left as it
 * is, so a second run writes nothing. A library with no test config (runner
 * `none`) is left alone. A test config the generator does not recognise is
 * reported with the line to add by hand, and left unchanged.
 */
export function applyPassWithNoTests(tree: Tree, root: string): void {
  const config = testConfigFile(tree, root);

  if (config === undefined) {
    return;
  }

  if (isJestConfig(config)) {
    insertAfter(tree, config, JEST_CONFIG_OBJECT, 'exported config object');
  } else {
    insertAfter(tree, config, TEST_BLOCK, '`test` block');
  }
}

/**
 * The test config of the library at `root` that {@link applyPassWithNoTests}
 * writes into, looked up in the same order: its `jest.config.*`, else its
 * `vitest.config.*`, else a `vite.config.*` that has a `test` key (one
 * without builds the library and tests nothing). `undefined` when there is
 * none (runner `none`). Reads only.
 */
export function testConfigFile(tree: Tree, root: string): string | undefined {
  const existing = (files: readonly string[]): string | undefined =>
    files.map((name) => `${root}/${name}`).find((path) => tree.exists(path));

  const config = existing(JEST_CONFIG_FILES) ?? existing(VITEST_CONFIG_FILES);

  if (config !== undefined) {
    return config;
  }

  const viteConfig = existing(VITE_CONFIG_FILES);

  return viteConfig !== undefined &&
    TEST_KEY.test(tree.read(viteConfig, 'utf-8') ?? '')
    ? viteConfig
    : undefined;
}

/**
 * Whether the test config `file` already sets `passWithNoTests`, whatever its
 * value: the check {@link applyPassWithNoTests} makes before it writes, so the
 * writer and a reader agree. `false` for a missing file. Reads only.
 */
export function setsPassWithNoTests(tree: Tree, file: string): boolean {
  return PASS_WITH_NO_TESTS.test(tree.read(file, 'utf-8') ?? '');
}

function isJestConfig(file: string): boolean {
  return JEST_CONFIG_FILES.some((name) => file.endsWith(`/${name}`));
}

/** Inserts the entry right after the `{` that `anchor` ends with. */
function insertAfter(
  tree: Tree,
  file: string,
  anchor: RegExp,
  where: string,
): void {
  if (setsPassWithNoTests(tree, file)) {
    return;
  }

  const content = tree.read(file, 'utf-8') ?? '';

  const opening = anchor.exec(content);

  if (!opening) {
    warning(
      `${file} has no ${where} the generator recognises. Add \`passWithNoTests: true\` to it so the test target passes until the library's first spec is written (ADR-0018).`,
    );
    return;
  }

  const index = opening.index + opening[0].length;
  const lineStart = content.lastIndexOf('\n', opening.index) + 1;
  const indent = /^[ \t]*/.exec(content.slice(lineStart))?.[0] ?? '';

  tree.write(
    file,
    `${content.slice(0, index)}${entry(indent)}${content.slice(index)}`,
  );
}
