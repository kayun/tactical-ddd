import {
  joinPathFragments,
  readJson,
  updateJson,
  type ProjectConfiguration,
  type Tree,
} from '@nx/devkit';

interface ProjectJson {
  tags?: string[];
}

interface PackageJson {
  nx?: { tags?: string[] };
}

/**
 * Adds the `tags` a project does not carry yet, where the workspace keeps its
 * tags: the file that already lists them — `<root>/project.json` `tags`, else
 * `<root>/package.json` `nx.tags` — and, when neither does, `project.json` if
 * the project has one, else `package.json`. A tag is never removed or
 * reordered, and a call that adds nothing writes nothing. Returns the tags it
 * added.
 *
 * `updateProjectConfiguration` is not used: on the `package.json` shape it
 * writes the whole configuration `getProjects` read back into `nx`.
 */
export function addProjectTags(
  tree: Tree,
  project: Pick<ProjectConfiguration, 'root'>,
  tags: readonly string[],
): string[] {
  const projectJson = joinPathFragments(project.root, 'project.json');
  const packageJson = joinPathFragments(project.root, 'package.json');

  const hasProjectJson = tree.exists(projectJson);
  const hasPackageJson = tree.exists(packageJson);
  // A project.json without `tags` beside a package.json that lists `nx.tags`:
  // the tags live in the manifest, so they are added there.
  const tagsInManifest =
    hasPackageJson &&
    readJson<PackageJson>(tree, packageJson).nx?.tags !== undefined &&
    (!hasProjectJson ||
      readJson<ProjectJson>(tree, projectJson).tags === undefined);

  if (hasProjectJson && !tagsInManifest) {
    return appendMissing<ProjectJson>(
      tree,
      projectJson,
      tags,
      (json) => json.tags ?? [],
      (json, next) => ({ ...json, tags: next }),
    );
  }

  if (hasPackageJson) {
    return appendMissing<PackageJson>(
      tree,
      packageJson,
      tags,
      (json) => json.nx?.tags ?? [],
      (json, next) => ({ ...json, nx: { ...json.nx, tags: next } }),
    );
  }

  throw new Error(
    `Cannot tag the project at "${project.root}": it has neither a project.json nor a package.json.`,
  );
}

function appendMissing<T extends object>(
  tree: Tree,
  path: string,
  tags: readonly string[],
  read: (json: T) => string[],
  write: (json: T, next: string[]) => T,
): string[] {
  const current = read(readJson<T>(tree, path));
  const added = [...new Set(tags)].filter((tag) => !current.includes(tag));

  if (added.length > 0) {
    updateJson<T, T>(tree, path, (json) =>
      write(json, [...read(json), ...added]),
    );
  }

  return added;
}
