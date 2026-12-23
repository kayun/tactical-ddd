import { getProjects, type Tree } from '@nx/devkit';

/** What the check knows about one project, read once from its configuration. */
export interface ProjectContext {
  name: string;
  root: string;
  sourceRoot?: string;
  projectType?: 'application' | 'library';
  /** The raw tags, so a finding can count `scope:*` or `type:*` tags. */
  tags: readonly string[];
  /** The value of the first `scope:` tag, without the prefix. */
  scope?: string;
  /** The value of the first `type:` tag, without the prefix. */
  type?: string;
  /** The value of the first `platform:` tag, without the prefix. */
  platform?: string;
  /** The value of the first `domain:` tag, without the prefix. */
  domain?: string;
}

/** The workspace as every finding function sees it; built once per run. */
export interface CheckContext {
  projects: ReadonlyMap<string, ProjectContext>;
}

/** The value of the first tag that starts with `<prefix>:`, without the prefix. */
function tagValue(tags: readonly string[], prefix: string): string | undefined {
  const tag = tags.find((candidate) => candidate.startsWith(`${prefix}:`));

  return tag === undefined ? undefined : tag.slice(prefix.length + 1);
}

/**
 * Reads every project configuration once. It never throws on a workspace the
 * generators did not shape (missing tags, no `core`): reporting that is the
 * findings' job, which is why it does not reuse `resolveContext`.
 */
export function buildCheckContext(tree: Tree): CheckContext {
  const projects = new Map<string, ProjectContext>();

  for (const [name, configuration] of getProjects(tree)) {
    const tags = [...(configuration.tags ?? [])];

    projects.set(name, {
      name,
      root: configuration.root,
      sourceRoot: configuration.sourceRoot,
      projectType: configuration.projectType,
      tags,
      scope: tagValue(tags, 'scope'),
      type: tagValue(tags, 'type'),
      platform: tagValue(tags, 'platform'),
      domain: tagValue(tags, 'domain'),
    });
  }

  return { projects };
}
