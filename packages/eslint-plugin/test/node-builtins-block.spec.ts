/**
 * `platform-free-layers` does not duplicate a report of the generated `node:*`
 * block (A4.6, "Done when"): a file is linted with both enabled, the way a
 * scaffolded workspace's `eslint.config` enables them, and every import line
 * yields exactly one message.
 *
 * - TD-0021: the generators write a `no-restricted-imports` block with the
 *   `node:*` group into every `type:core`, `type:contracts` and `type:ports`
 *   library; `node:` there is that block's report alone.
 * - TD-0028: every report names exactly one record; a signal the generated
 *   config already enforces keeps that rule's id and is not reported twice.
 * - TD-0026: `libs/shared/infrastructure` gets no `node:*` block, so `node:`
 *   in its fetch transport is `platform-free-layers`' report.
 *
 * Test-only: under `test/`, outside `src/**` and the lib build (ADR-0013); the
 * plugin imports nothing from `@tactical-ddd/nx`, so the block is copied by
 * hand below (TD-0007). The fetch transport comes from `renderGroup` alone
 * (ADR-0027). The root runs ESLint 8.57, whose `Linter` needs
 * `configType: 'flat'` and a `files` glob for flat config (ADR-0024); a file
 * no block matches gives a `ruleId: null` message, which the exact-list
 * assertions catch.
 */
import * as tsParser from '@typescript-eslint/parser';
import { TSESLint } from '@typescript-eslint/utils';
import plugin from '../src/index.js';
import { renderGroup } from './render-template.js';

const PREFIX = '@tactical-ddd';
const PLATFORM_FREE_LAYERS = `${PREFIX}/platform-free-layers`;
const NO_RESTRICTED_IMPORTS = 'no-restricted-imports';

/*
 * The TD-0021 block, copied by hand from
 * `packages/nx/src/utils/eslint-module-boundaries.ts` (`NODE_BUILTINS_GROUP`,
 * `NODE_BUILTINS_MESSAGE`, `NODE_BUILTINS_IGNORES`, `applyNodeBuiltinsBlock`).
 * `packages/nx/src/utils/eslint-module-boundaries.spec.ts`
 * (`applyNodeBuiltinsBlock`, "writes a block the AST helpers read back as one
 * node:* pattern") pins the group and the message, so this copy cannot drift
 * unnoticed. `files` is narrowed from `NODE_BUILTINS_FILES` to the projects
 * that get the block: `core`, `contracts` (`libs/shared/contracts` included)
 * and `ports`, not `libs/shared/infrastructure`.
 */
const NODE_BUILTINS_MESSAGE =
  'Node built-in: not available in a browser or React Native bundle (TD-0021).';
const NODE_BUILTINS_BLOCK: TSESLint.FlatConfig.Config = {
  files: [
    'libs/*/core/**/*.ts',
    'libs/*/contracts/**/*.ts',
    'libs/*/ports/**/*.ts',
  ],
  ignores: ['**/*.spec.*', '**/*.test.*'],
  rules: {
    [NO_RESTRICTED_IMPORTS]: [
      'error',
      { patterns: [{ group: ['node:*'], message: NODE_BUILTINS_MESSAGE }] },
    ],
  },
};

const CONFIG: TSESLint.FlatConfig.ConfigArray = [
  {
    files: ['**/*.ts'],
    languageOptions: {
      parser: tsParser,
      ecmaVersion: 2022,
      sourceType: 'module',
    },
    plugins: { [PREFIX]: plugin },
    rules: { [PLATFORM_FREE_LAYERS]: 'error' },
  },
  NODE_BUILTINS_BLOCK,
];

const linter = new TSESLint.Linter({ configType: 'flat', cwd: process.cwd() });

interface Report {
  readonly line: number;
  readonly ruleId: string | null;
  readonly messageId: string | undefined;
}

/** The messages of `code` at `filename`, reduced to what the cases assert. */
function reportsOf(code: string, filename: string): Report[] {
  return linter.verify(code, CONFIG, filename).map((message) => ({
    line: message.line,
    ruleId: message.ruleId,
    messageId:
      message.ruleId === NO_RESTRICTED_IMPORTS ? undefined : message.messageId,
  }));
}

/** The number of messages on each line of `reports`. */
function countsByLine(reports: readonly Report[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const { line } of reports) {
    counts.set(line, (counts.get(line) ?? 0) + 1);
  }
  return counts;
}

const nodeBuiltin = (line: number): Report => ({
  line,
  ruleId: NO_RESTRICTED_IMPORTS,
  messageId: undefined,
});

const platformFree = (line: number, messageId: string): Report => ({
  line,
  ruleId: PLATFORM_FREE_LAYERS,
  messageId,
});

interface Case {
  readonly layer: string;
  readonly filename: string;
  readonly code: string;
  readonly expected: readonly Report[];
}

const CASES: readonly Case[] = [
  {
    layer: 'core',
    filename: 'libs/orders/core/src/lib/domain/x.ts',
    code: [
      "import { readFileSync } from 'node:fs';",
      "import { Platform } from 'react-native';",
      "import { Pool } from 'pg';",
      '',
    ].join('\n'),
    expected: [
      nodeBuiltin(1),
      platformFree(2, 'platformImportInCore'),
      platformFree(3, 'platformImportInCore'),
    ],
  },
  {
    layer: 'contracts',
    filename: 'libs/shared/contracts/src/lib/x.ts',
    code: [
      "import { readFileSync } from 'node:fs';",
      "import { Platform } from 'react-native';",
      "import { Pool } from 'pg';",
      '',
    ].join('\n'),
    expected: [
      nodeBuiltin(1),
      platformFree(2, 'platformImportInFreeLayer'),
      platformFree(3, 'platformTypeInPort'),
    ],
  },
  {
    layer: 'ports',
    filename: 'libs/orders/ports/src/lib/x.port.ts',
    code: [
      "import { readFileSync } from 'node:fs';",
      "import { Platform } from 'react-native';",
      "import type { Pool } from 'pg';",
      '',
    ].join('\n'),
    expected: [
      nodeBuiltin(1),
      platformFree(2, 'platformImportInFreeLayer'),
      platformFree(3, 'platformTypeInPort'),
    ],
  },
];

describe('platform-free-layers with the generated node:* block', () => {
  it.each(CASES)(
    'reports each import of a $layer file once',
    ({ filename, code, expected }) => {
      const reports = reportsOf(code, filename);

      expect(reports).toEqual(expected);
      expect([...countsByLine(reports).values()]).toEqual([1, 1, 1]);
    },
  );

  it.each(CASES)(
    'leaves node: in a $layer file to no-restricted-imports (TD-0021)',
    ({ filename, code }) => {
      const messages = linter
        .verify(code, CONFIG, filename)
        .filter((message) => message.line === 1);

      expect(messages).toHaveLength(1);
      expect(messages[0]?.ruleId).toBe(NO_RESTRICTED_IMPORTS);
      expect(messages[0]?.message).toContain('TD-0021');
    },
  );

  describe('the shared-infrastructure fetch transport (no node:* block)', () => {
    const transport = renderGroup('shared-infrastructure').find((file) =>
      file.filename.endsWith('/fetch-http-transport.adapter.ts'),
    );

    it('is rendered under libs/shared/infrastructure', () => {
      expect(transport?.filename).toBe(
        'libs/shared/infrastructure/src/lib/fetch-http-transport.adapter.ts',
      );
    });

    it('lints clean as rendered', () => {
      if (transport === undefined) throw new Error('no fetch transport');

      expect(reportsOf(transport.code, transport.filename)).toEqual([]);
    });

    it('reports node: once, from platform-free-layers (TD-0026)', () => {
      if (transport === undefined) throw new Error('no fetch transport');
      const code = `import { URL } from 'node:url';\n${transport.code}`;

      const messages = linter.verify(code, CONFIG, transport.filename);

      expect(
        messages.map(({ line, ruleId, messageId }) => ({
          line,
          ruleId,
          messageId,
        })),
      ).toEqual([
        {
          line: 1,
          ruleId: PLATFORM_FREE_LAYERS,
          messageId: 'clientInFetchTransport',
        },
      ]);
      expect(messages[0]?.message).toContain('TD-0026');
      expect(
        messages.some((message) => message.ruleId === NO_RESTRICTED_IMPORTS),
      ).toBe(false);
    });
  });
});
