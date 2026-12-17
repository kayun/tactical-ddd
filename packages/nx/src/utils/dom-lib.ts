import { type Tree, updateJson } from '@nx/devkit';

/**
 * Adds the `DOM` lib to a library's tsconfigs — `tsconfig.lib.json` unless told
 * otherwise; a file the library does not have is skipped (idempotent).
 */
export function addDomLibToTsConfig(
  tree: Tree,
  root: string,
  files: string[] = ['tsconfig.lib.json'],
): void {
  for (const file of files) {
    const path = `${root}/${file}`;

    if (!tree.exists(path)) {
      continue;
    }

    updateJson(tree, path, (json) => {
      json.compilerOptions ??= {};
      if (!json.compilerOptions.lib) {
        json.compilerOptions.lib = ['ESNext', 'DOM'];
      } else if (!json.compilerOptions.lib.includes('DOM')) {
        json.compilerOptions.lib.push('DOM');
      }
      return json;
    });
  }
}
