import { type Tree, updateJson } from '@nx/devkit';

/** TypeScript jest config file names `@nx/jest` writes, by jest major. */
const TYPESCRIPT_JEST_CONFIG_FILES = ['jest.config.cts', 'jest.config.ts'];

/** The types package a jest config written in TypeScript is compiled against. */
const NODE_TYPES = 'node';

/** The `types` entry TypeScript 6 reads as "every `@types` package". */
const ALL_TYPES = '*';

/**
 * Names the `node` types in the `tsconfig.json` of a library that has a jest
 * config written in TypeScript.
 *
 * Jest compiles `jest.config.cts` with ts-node, which type-checks it against
 * the `tsconfig.json` next to it — the solution-style file `@nx/js` writes
 * with no `types` of its own. The config is CommonJS (`module.exports`), so it
 * needs the node globals. Below TypeScript 6 an absent `types` meant "every
 * `@types` package", `@types/node` included; TypeScript 6 reads it as "none",
 * and the test target of a freshly generated library fails before a single
 * spec runs (TS2591: Cannot find name 'module'). Nx 24 scaffolds workspaces on
 * TypeScript 6 and `@nx/jest` only adds `node` to a `types` that is already
 * there, so the generators name it themselves.
 *
 * The lib and spec configs extending the file carry their own `types`, so
 * nothing they compile changes. No-op for a library without a TypeScript jest
 * config (no test runner, vitest, a `.js` config) or without a `tsconfig.json`.
 * Idempotent: `node` is added once, and a `types` that already covers it —
 * by name or through `*` — is left alone.
 */
export function applyJestConfigNodeTypes(tree: Tree, root: string): void {
  const hasTypeScriptJestConfig = TYPESCRIPT_JEST_CONFIG_FILES.some((file) =>
    tree.exists(`${root}/${file}`),
  );
  const tsConfig = `${root}/tsconfig.json`;

  if (!hasTypeScriptJestConfig || !tree.exists(tsConfig)) {
    return;
  }

  updateJson(tree, tsConfig, (json) => {
    const types: unknown = json.compilerOptions?.types;
    const declared = Array.isArray(types) ? types : [];

    if (declared.includes(NODE_TYPES) || declared.includes(ALL_TYPES)) {
      return json;
    }

    json.compilerOptions = {
      ...json.compilerOptions,
      types: [...declared, NODE_TYPES],
    };

    return json;
  });
}
