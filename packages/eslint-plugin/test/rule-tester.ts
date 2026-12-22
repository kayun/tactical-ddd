/**
 * The RuleTester every rule spec of this plugin runs on. Test-only: it lives
 * under `test/`, outside `src/**` (ADR-0013) and outside the lib build
 * (`tsconfig.lib.json`, `.swcrc`), so nothing here ships and no rule imports it.
 *
 * `TSESLint.RuleTester` is, at run time, the `RuleTester` of the workspace's
 * root `eslint` (8.57, eslintrc-style), typed to accept the `RuleModule`
 * `createRule` returns; the root `eslint`'s own `RuleTester` types come from
 * `@types/eslint@9` (flat config) and do not match that runtime. It drives
 * the global `describe`/`it` of jest. The parser is `@typescript-eslint/parser`,
 * given as the absolute path eslintrc-style config needs; `require.resolve` is
 * available because jest runs the specs as CommonJS (`@swc/jest`).
 *
 * When the root moves to ESLint 9 this set-up changes with it.
 */
import { TSESLint } from '@typescript-eslint/utils';

export const ruleTester = new TSESLint.RuleTester({
  parser: require.resolve('@typescript-eslint/parser'),
  parserOptions: { ecmaVersion: 2022, sourceType: 'module' },
});
