import manifest from '../package.json' with { type: 'json' };

export interface PackageMeta {
  readonly name: string;
  readonly version: string;
}

/**
 * The plugin's `name` and `version`, imported from its own manifest. The build
 * keeps the `src/` segment, so `../package.json` is the package root's manifest
 * both in the source tree and in the published package, where `nx release`
 * writes the released version.
 */
export const packageMeta: PackageMeta = {
  name: manifest.name,
  version: manifest.version,
};
