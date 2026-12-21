import type { DepConstraint } from './eslint-module-boundaries';

/**
 * Turns ESLint config text (raw or Prettier-formatted: single quotes, bare
 * keys, trailing commas) into compact JSON-like text, so the
 * `@nx/enforce-module-boundaries` entries can be parsed back. Spec-only
 * helper — imported by specs, never shipped.
 */
export const normaliseEslintConfig = (text: string): string =>
  text
    .replace(/\s/g, '')
    .replace(/'/g, '"')
    .replace(/([{,])([A-Za-z]\w*):/g, '$1"$2":')
    .replace(/,(?=[\]}])/g, '');

const escapeRegExp = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The dependency constraints whose `sourceTag` is `sourceTag`, parsed from the
 * ESLint config text `config`, in the order they appear; `[]` when there is
 * none. Spec-only helper.
 */
export const depConstraintsOf = (
  config: string,
  sourceTag: string,
): DepConstraint[] =>
  (
    normaliseEslintConfig(config).match(
      new RegExp(`\\{"sourceTag":"${escapeRegExp(sourceTag)}"[^{}]*\\}`, 'g'),
    ) ?? []
  ).map((entry) => JSON.parse(entry) as DepConstraint);
