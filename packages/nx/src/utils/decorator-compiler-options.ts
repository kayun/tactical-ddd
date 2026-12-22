import { joinPathFragments, readJson, type Tree, updateJson } from '@nx/devkit';
import { dirname } from 'path';

/** TypeScript `target`s below the one decorator metadata is emitted for. */
const TARGETS_BELOW_ES2022 = [
  'es3',
  'es5',
  'es6',
  'es2015',
  'es2016',
  'es2017',
  'es2018',
  'es2019',
  'es2020',
  'es2021',
];

/** Module resolutions that honour a package's `exports` map. */
const EXPORTS_AWARE_RESOLUTIONS = ['bundler', 'node16', 'nodenext'];

/**
 * `module` kinds TypeScript accepts next to `moduleResolution: bundler`
 * (TS5095 for every other one — `commonjs` included, below TypeScript 6).
 */
const BUNDLER_COMPATIBLE_MODULES = [
  'es2015',
  'es6',
  'es2020',
  'es2022',
  'esnext',
  'preserve',
];

type ChainedOption = 'module' | 'moduleResolution';

/** The tsconfigs of a library the helpers below update by default. */
const LIBRARY_TSCONFIGS = ['tsconfig.lib.json', 'tsconfig.spec.json'] as const;

/** The tsconfigs of an application, for the `composition-root` generator. */
export const APPLICATION_TSCONFIGS = [
  'tsconfig.app.json',
  'tsconfig.spec.json',
] as const;

/**
 * The value a tsconfig ends up with for `option`, following its `extends`
 * chain through the tree. `undefined` when no file in the chain sets one (or
 * the chain leaves the tree, e.g. a package-provided base).
 */
function effectiveCompilerOption(
  tree: Tree,
  file: string,
  option: ChainedOption,
  visited = new Set<string>(),
): string | undefined {
  if (visited.has(file) || !tree.exists(file)) {
    return undefined;
  }
  visited.add(file);

  const json = readJson<{
    extends?: string | string[];
    compilerOptions?: Partial<Record<ChainedOption, unknown>>;
  }>(tree, file);
  const own = json.compilerOptions?.[option];

  if (typeof own === 'string') {
    return own;
  }

  // Later `extends` entries win, so search them in reverse.
  const parents = Array.isArray(json.extends)
    ? [...json.extends].reverse()
    : json.extends
      ? [json.extends]
      : [];

  for (const parent of parents) {
    if (!parent.startsWith('.')) {
      continue;
    }

    const inherited = effectiveCompilerOption(
      tree,
      joinPathFragments(dirname(file), parent),
      option,
      visited,
    );

    if (inherited) {
      return inherited;
    }
  }

  return undefined;
}

/**
 * Gives a library's lib and spec tsconfigs a `moduleResolution` that honours
 * `exports` (TD-0017): inversify 8 publishes nothing else, so the classic
 * `node` resolution an integrated workspace inherits cannot find it. A
 * `contracts` or `ports` library gets it too, for the type-only imports of
 * the kernel (`ServiceToken`, ADR-0011), which ships ESM only as well. Which
 * one depends on the `module` the config inherits: `bundler` next to an ES
 * module kind, and `nodenext` (for both options) next to `commonjs`, where
 * `bundler` is rejected (TS5095) — `nodenext` reads `exports`, still emits
 * CommonJS for a `"type": "commonjs"` library, and TypeScript ≥ 5.8 accepts a
 * `require()` of an ESM-only package under it. A chain whose resolution
 * already reads `exports` is left alone. Idempotent: every write is a set,
 * never an append. `files` names the tsconfigs to update: a library's by
 * default, an application's (`tsconfig.app.json`) from `composition-root`.
 */
export function applyExportsAwareResolution(
  tree: Tree,
  root: string,
  files: readonly string[] = LIBRARY_TSCONFIGS,
): void {
  for (const file of files) {
    const path = `${root}/${file}`;

    if (!tree.exists(path)) {
      continue;
    }

    updateJson(tree, path, (json) => {
      json.compilerOptions ??= {};

      const resolution = effectiveCompilerOption(
        tree,
        path,
        'moduleResolution',
      );
      if (
        resolution === undefined ||
        !EXPORTS_AWARE_RESOLUTIONS.includes(resolution.toLowerCase())
      ) {
        const module = effectiveCompilerOption(tree, path, 'module');

        if (
          module !== undefined &&
          BUNDLER_COMPATIBLE_MODULES.includes(module.toLowerCase())
        ) {
          json.compilerOptions.moduleResolution = 'bundler';
        } else {
          // `commonjs`, or no `module` at all (which TypeScript defaults to
          // `commonjs` below `target: es2015`).
          json.compilerOptions.module = 'nodenext';
          json.compilerOptions.moduleResolution = 'nodenext';

          // ts-jest compiles a `nodenext` config only in transpile mode, which
          // it reads from `isolatedModules` (a TS-solution base already sets
          // it workspace-wide); it would otherwise fall back to the classic
          // resolution and lose the container's types again.
          if (file === 'tsconfig.spec.json') {
            json.compilerOptions.isolatedModules = true;
          }
        }
      }

      return json;
    });
  }
}

/**
 * Turns on the compiler support the container needs (TD-0017) in a library's
 * lib and spec tsconfigs, and in its SWC configs when the library is built or
 * tested with SWC: the `@injectable()`/`@inject()` decorators, decorator
 * metadata, a `target` the library sets below `es2022` raised to it (one it
 * inherits is left to the base config), and — through
 * {@link applyExportsAwareResolution} — a `moduleResolution` that finds the
 * container. Idempotent: every write is a set, never an append. `files` as for
 * {@link applyExportsAwareResolution}.
 */
export function applyDecoratorCompilerOptions(
  tree: Tree,
  root: string,
  files: readonly string[] = LIBRARY_TSCONFIGS,
): void {
  for (const file of files) {
    const path = `${root}/${file}`;

    if (!tree.exists(path)) {
      continue;
    }

    updateJson(tree, path, (json) => {
      json.compilerOptions ??= {};
      json.compilerOptions.experimentalDecorators = true;
      json.compilerOptions.emitDecoratorMetadata = true;

      const target: unknown = json.compilerOptions.target;
      if (
        typeof target === 'string' &&
        TARGETS_BELOW_ES2022.includes(target.toLowerCase())
      ) {
        json.compilerOptions.target = 'es2022';
      }

      return json;
    });
  }

  applyExportsAwareResolution(tree, root, files);

  for (const file of ['.swcrc', '.spec.swcrc']) {
    const path = `${root}/${file}`;

    if (!tree.exists(path)) {
      continue;
    }

    updateJson(tree, path, (json) => {
      json.jsc ??= {};
      json.jsc.parser ??= { syntax: 'typescript' };
      json.jsc.parser.decorators = true;
      json.jsc.transform ??= {};
      json.jsc.transform.legacyDecorator = true;
      json.jsc.transform.decoratorMetadata = true;
      return json;
    });
  }
}
