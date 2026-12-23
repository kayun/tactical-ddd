import { joinPathFragments, readJson, readNxJson, type Tree } from '@nx/devkit';

import {
  CONTEXT_MAP_COLUMNS,
  CONTEXT_MAP_PATH,
} from '../../../utils/context-map';
import {
  type CheckContext,
  type ProjectContext,
  projectConsumers,
} from '../context';
import type { Finding, FindingFunction } from '../finding';

/**
 * The check-column ids of the TD-0028 signal inventory this module reports,
 * one per `id` it emits; registered with `tagsAndPaths` in `./index.ts`.
 */
export const ids = [
  'library-path',
  'scope-and-type-tags',
  'tsconfig-referenced',
  'domain-tag-matches-folder',
  'platform-tag-matches-suffix',
  'no-platform-tag-on-core-layers',
  'type-tag-without-suffix',
  'one-platform-tag',
  'one-library-per-layer-and-platform',
  'shared-scope-placement',
  'context-map-rows',
  'app-has-platform-tag',
] as const;

/** The platform suffixes a library folder may carry (TD-0020). */
const PLATFORM_SUFFIX = /-(node|web|native)$/;

/** Folders under `libs/` that name a platform or an app tier, not a context (TD-0019). */
const NON_CONTEXT_FOLDERS: ReadonlySet<string> = new Set([
  'web',
  'mobile',
  'server',
  'common',
  'native',
  'node',
]);

/** The folder of the shared kernel (TD-0019). */
const SHARED_FOLDER = 'shared';

/** The layers that never carry a platform suffix or tag (TD-0020, TD-0024). */
const PLATFORM_FREE_LAYERS: ReadonlySet<string> = new Set([
  'contracts',
  'core',
  'ports',
]);

/** The collection the `domain` generator is published under. */
const COLLECTION = '@tactical-ddd/nx';

/** The root flat ESLint configs `@nx/eslint` writes. */
const ROOT_ESLINT_CONFIGS = ['js', 'cjs', 'mjs', 'ts', 'cts', 'mts'].map(
  (extension) => `eslint.config.${extension}`,
);

/** A string field of an unknown JSON object. */
function stringField(value: unknown, field: string): string | undefined {
  if (typeof value !== 'object' || value === null || !(field in value)) {
    return undefined;
  }

  const entry: unknown = Reflect.get(value, field);
  return typeof entry === 'string' ? entry : undefined;
}

/** An object field of an unknown JSON object. */
function objectField(value: unknown, field: string): unknown {
  return typeof value === 'object' && value !== null && field in value
    ? Reflect.get(value, field)
    : undefined;
}

/** The `@scope` part of a package name, when it has one. */
function scopeOf(name: string | undefined): string | undefined {
  return name === undefined ? undefined : /^(@[^/]+)\//.exec(name)?.[1];
}

/**
 * The `domain` options the schema requires and `nx g` would otherwise prompt
 * for (`prefix`, `linter`): the `nx.json` generator defaults `init` writes,
 * else the scope of the workspace's aliases or root manifest, and `eslint`
 * when a root flat config exists. `undefined` when no prefix can be read.
 */
function domainOptions(
  tree: Tree,
  context: CheckContext,
): { prefix: string; linter: string } | undefined {
  const generators: unknown = readNxJson(tree)?.generators;
  const defaults =
    objectField(objectField(generators, COLLECTION), 'domain') ??
    objectField(generators, `${COLLECTION}:domain`);

  let rootName: string | undefined;
  if (tree.exists('package.json')) {
    try {
      rootName = stringField(readJson(tree, 'package.json'), 'name');
    } catch {
      // The root manifest is not where the check reads tags or aliases; an
      // unreadable one only removes this fallback for the prefix.
      rootName = undefined;
    }
  }

  const prefix =
    stringField(defaults, 'prefix') ??
    [...context.aliases.values()].map(scopeOf).find(Boolean) ??
    scopeOf(rootName);
  if (prefix === undefined) {
    return undefined;
  }

  const linter =
    stringField(defaults, 'linter') ??
    (ROOT_ESLINT_CONFIGS.some((file) => tree.exists(file)) ? 'eslint' : 'none');

  return { prefix, linter };
}

/** The command that writes the libraries of context `domain` (TD-0019). */
function domainCommand(
  domain: string,
  layers: string,
  options: { prefix: string; linter: string },
): string {
  return `nx g @tactical-ddd/nx:domain --name=${domain} --directory=libs/${domain} --layers=${layers} --prefix=${options.prefix} --linter=${options.linter}`;
}

function segments(root: string): string[] {
  return root.split('/').filter((segment) => segment !== '' && segment !== '.');
}

function isApp(project: ProjectContext): boolean {
  return project.type === 'app' || project.projectType === 'application';
}

function isLibrary(project: ProjectContext): boolean {
  return (
    !isApp(project) &&
    (project.projectType === 'library' || segments(project.root)[0] === 'libs')
  );
}

/** `libs/<folder>/<layer>` split, when the root has exactly that shape. */
function libraryPath(
  project: ProjectContext,
): { folder: string; layer: string } | undefined {
  const parts = segments(project.root);

  return parts.length === 3 && parts[0] === 'libs'
    ? { folder: parts[1], layer: parts[2] }
    : undefined;
}

/** The `-<platform>` suffix of a library's last folder, without the dash. */
function folderSuffix(project: ProjectContext): string | undefined {
  const last = segments(project.root).at(-1) ?? '';

  return PLATFORM_SUFFIX.exec(last)?.[1];
}

function platformTags(project: ProjectContext): string[] {
  return project.tags.filter((tag) => tag.startsWith('platform:'));
}

function finding(
  id: (typeof ids)[number],
  record: Finding['record'],
  project: string,
  message: string,
  extra: Pick<Finding, 'file' | 'fix'> = {},
): Finding {
  return { id, record, project, message: `${record}: ${message}`, ...extra };
}

/** TD-0019 #1/#2, TD-0020 #2/#8, TD-0024 #5: where a library lives. */
function libraryPathFindings(
  libraries: readonly ProjectContext[],
  apps: readonly ProjectContext[],
): Finding[] {
  const appFolders = new Set(
    apps.flatMap((app) => [app.name, segments(app.root).at(-1) ?? app.name]),
  );
  const findings: Finding[] = [];

  for (const library of libraries) {
    const path = libraryPath(library);
    const report = (record: Finding['record'], message: string): void => {
      findings.push(finding('library-path', record, library.name, message));
    };

    if (path === undefined) {
      report(
        'TD-0019',
        `${library.root} is not a three-segment library path — move it to libs/<context>/<layer> or libs/shared/<layer>`,
      );
      continue;
    }

    const { folder, layer } = path;
    if (NON_CONTEXT_FOLDERS.has(folder) || appFolders.has(folder)) {
      report(
        'TD-0019',
        `${library.root} lives under libs/${folder}/, which names a platform or an application, not a bounded context — move it to libs/<context>/${layer} or into the application`,
      );
      continue;
    }

    const base = layer.replace(PLATFORM_SUFFIX, '');
    const suffix = folderSuffix(library);
    if (suffix !== undefined && (base === 'contracts' || base === 'core')) {
      report(
        'TD-0020',
        `${library.root} gives the platform-free ${base} layer a -${suffix} suffix — move it to libs/${folder}/${base}`,
      );
    } else if (suffix !== undefined && base === 'ports') {
      report(
        'TD-0024',
        `${library.root} gives the ports layer a -${suffix} suffix — ports are platform-free; move it to libs/${folder}/ports`,
      );
    } else if (layer === 'infrastructure' && folder !== SHARED_FOLDER) {
      report(
        'TD-0020',
        `${library.root} has no platform suffix — rename it libs/${folder}/infrastructure-<platform> and tag it platform:<platform>`,
      );
    }
  }

  return findings;
}

/** TD-0006 #3, TD-0007 #2: one `scope:*` and one `type:*` tag. */
function scopeAndTypeTags(libraries: readonly ProjectContext[]): Finding[] {
  return libraries.flatMap((library) => {
    if (library.tags.length === 0) {
      return [
        finding(
          'scope-and-type-tags',
          'TD-0007',
          library.name,
          `${library.name} has no tags — add scope:* and type:* to its project.json`,
        ),
      ];
    }

    const missing = [
      ...(library.scope === undefined ? ['scope:*'] : []),
      ...(library.type === undefined ? ['type:*'] : []),
    ];

    return missing.length === 0
      ? []
      : [
          finding(
            'scope-and-type-tags',
            'TD-0006',
            library.name,
            `${library.name} has no ${missing.join(' or ')} tag — add it to its project.json`,
          ),
        ];
  });
}

/**
 * The `references[].path` of the root `tsconfig.json`, normalised;
 * `references` is `undefined` without a `references` array, and `error` holds
 * the parser's message when the file does not parse.
 */
function rootReferences(tree: Tree): {
  references?: string[];
  error?: string;
} {
  if (!tree.exists('tsconfig.json')) {
    return {};
  }

  try {
    const references = readJson<{ references?: unknown }>(
      tree,
      'tsconfig.json',
    ).references;
    if (!Array.isArray(references)) {
      return {};
    }

    return {
      references: references.flatMap((reference: unknown) =>
        typeof reference === 'object' &&
        reference !== null &&
        'path' in reference &&
        typeof reference.path === 'string'
          ? [
              joinPathFragments(reference.path).replace(
                /\/tsconfig[^/]*\.json$/,
                '',
              ),
            ]
          : [],
      ),
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * TD-0007 #2: the root tsconfig the generators write knows every library.
 * When a root tsconfig does not parse, a library neither file is known to
 * register is reported with the parse error, not as unregistered.
 */
function tsconfigReferenced(
  tree: Tree,
  context: CheckContext,
  libraries: readonly ProjectContext[],
): Finding[] {
  const targets = [...context.aliases.keys()];
  const { references, error } = rootReferences(tree);
  const unparsed = new Map<string, string>();
  const aliasError =
    context.rootTsconfig === undefined
      ? undefined
      : context.unreadable.get(context.rootTsconfig);
  if (context.rootTsconfig !== undefined && aliasError !== undefined) {
    unparsed.set(context.rootTsconfig, aliasError);
  }
  if (error !== undefined && !unparsed.has('tsconfig.json')) {
    unparsed.set('tsconfig.json', error);
  }

  return libraries.flatMap((library) => {
    const tsconfig = joinPathFragments(library.root, 'tsconfig.json');
    if (!tree.exists(tsconfig)) {
      return [];
    }

    const root = joinPathFragments(library.root);
    const aliased = targets.some((target) => target.startsWith(`${root}/`));
    const referenced = (references ?? []).includes(root);
    if (aliased || referenced) {
      return [];
    }

    if (unparsed.size > 0) {
      return [...unparsed].map(([file, message]) =>
        finding(
          'tsconfig-referenced',
          'TD-0007',
          library.name,
          `${file} does not parse (${message}) — fix it, then run the check again to see whether ${tsconfig} is registered there`,
          { file },
        ),
      );
    }

    return [
      finding(
        'tsconfig-referenced',
        'TD-0007',
        library.name,
        `${tsconfig} is neither a paths target of the root tsconfig nor in its references — register the library there`,
        {
          file: tsconfig,
          ...(references === undefined ? {} : { fix: 'nx sync' }),
        },
      ),
    ];
  });
}

/** TD-0019 #2: the `domain:` tag is the context folder. */
function domainTagMatchesFolder(
  libraries: readonly ProjectContext[],
): Finding[] {
  return libraries.flatMap((library) => {
    const path = libraryPath(library);
    if (
      path === undefined ||
      path.folder === SHARED_FOLDER ||
      library.domain === undefined ||
      library.domain === path.folder
    ) {
      return [];
    }

    return [
      finding(
        'domain-tag-matches-folder',
        'TD-0019',
        library.name,
        `${library.name} is tagged domain:${library.domain} but lives under libs/${path.folder}/ — tag it domain:${path.folder} or move it to libs/${library.domain}/`,
      ),
    ];
  });
}

/** TD-0020 #1, TD-0021 #2: a `-<platform>` folder carries `platform:<platform>`. */
function platformTagMatchesSuffix(
  libraries: readonly ProjectContext[],
): Finding[] {
  return libraries.flatMap((library) => {
    const suffix = folderSuffix(library);
    const layer = libraryPath(library)?.layer.replace(PLATFORM_SUFFIX, '');
    if (
      suffix === undefined ||
      library.tags.includes(`platform:${suffix}`) ||
      // library-path already moves a suffixed platform-free layer; asking for
      // the tag here would contradict no-platform-tag-on-core-layers.
      (layer !== undefined && PLATFORM_FREE_LAYERS.has(layer))
    ) {
      return [];
    }

    const tags = platformTags(library);

    return [
      tags.length === 0
        ? finding(
            'platform-tag-matches-suffix',
            'TD-0021',
            library.name,
            `${library.root} is suffixed -${suffix} but has no platform:* tag — add platform:${suffix} to its project.json`,
          )
        : finding(
            'platform-tag-matches-suffix',
            'TD-0020',
            library.name,
            `${library.root} is suffixed -${suffix} but tagged ${tags.join(', ')} — tag it platform:${suffix} or rename the folder`,
          ),
    ];
  });
}

/** TD-0020 #2, TD-0021 #1, TD-0024 #5: no `platform:*` on a platform-free library. */
function noPlatformTagOnCoreLayers(
  libraries: readonly ProjectContext[],
): Finding[] {
  return libraries.flatMap((library) => {
    const tags = platformTags(library);
    if (tags.length === 0) {
      return [];
    }

    const report = (record: Finding['record'], what: string): Finding[] => [
      finding(
        'no-platform-tag-on-core-layers',
        record,
        library.name,
        `${library.name} is ${what} but tagged ${tags.join(', ')} — remove the platform tag; platform code goes in an infrastructure-<platform> library`,
      ),
    ];

    if (library.type === 'ports') {
      return report('TD-0024', 'a ports library');
    }

    const sharedPlatformFree =
      library.scope === SHARED_FOLDER &&
      (library.type === 'contracts' ||
        library.type === 'utils' ||
        (library.type === 'infrastructure' &&
          folderSuffix(library) === undefined));
    if (sharedPlatformFree) {
      return report('TD-0021', `the platform-free shared ${library.type}`);
    }

    if (library.type !== undefined && PLATFORM_FREE_LAYERS.has(library.type)) {
      return report('TD-0020', `a ${library.type} library`);
    }

    return [];
  });
}

/** TD-0020 #3: a `type:` tag names the layer, never the platform. */
function typeTagWithoutSuffix(libraries: readonly ProjectContext[]): Finding[] {
  return libraries.flatMap((library) => {
    const suffixed = library.tags.filter(
      (tag) => tag.startsWith('type:') && PLATFORM_SUFFIX.test(tag),
    );

    return suffixed.length === 0
      ? []
      : [
          finding(
            'type-tag-without-suffix',
            'TD-0020',
            library.name,
            `${library.name} is tagged ${suffixed.join(', ')} — use ${suffixed
              .map((tag) => tag.replace(PLATFORM_SUFFIX, ''))
              .join(', ')} and a platform:* tag`,
          ),
        ];
  });
}

/** TD-0021 #1: at most one `platform:*` tag. */
function onePlatformTag(projects: readonly ProjectContext[]): Finding[] {
  return projects.flatMap((project) => {
    const tags = platformTags(project);

    return tags.length > 1
      ? [
          finding(
            'one-platform-tag',
            'TD-0021',
            project.name,
            `${project.name} carries ${tags.join(', ')} — keep one platform:* tag; split the code by platform`,
          ),
        ]
      : [];
  });
}

/** TD-0020 #8: one library per context, `type:` and `platform:`. */
function oneLibraryPerLayerAndPlatform(
  libraries: readonly ProjectContext[],
): Finding[] {
  const groups = new Map<string, ProjectContext[]>();

  for (const library of libraries) {
    const path = libraryPath(library);
    if (
      path === undefined ||
      path.folder === SHARED_FOLDER ||
      library.type === undefined
    ) {
      continue;
    }

    const key = `${path.folder}|${library.type}|${library.platform ?? ''}`;
    groups.set(key, [...(groups.get(key) ?? []), library]);
  }

  return [...groups.values()]
    .filter((group) => group.length > 1)
    .flatMap((group) => {
      const names = group.map((library) => library.name).sort();

      return group.map((library) =>
        finding(
          'one-library-per-layer-and-platform',
          'TD-0020',
          library.name,
          `${names.join(', ')} share type:${library.type}${
            library.platform === undefined
              ? ''
              : ` and platform:${library.platform}`
          } in libs/${libraryPath(library)?.folder ?? ''}/ — merge them into one library`,
        ),
      );
    });
}

/** TD-0019 #4: `scope:shared` lives in libs/shared; a one-app library lives in the app. */
function sharedScopePlacement(
  tree: Tree,
  context: CheckContext,
  libraries: readonly ProjectContext[],
): Finding[] {
  const findings: Finding[] = [];
  const outside = libraries.filter(
    (library) => segments(library.root)[1] !== SHARED_FOLDER,
  );

  for (const library of outside) {
    if (library.scope === SHARED_FOLDER) {
      findings.push(
        finding(
          'shared-scope-placement',
          'TD-0019',
          library.name,
          `${library.name} is tagged scope:shared but lives at ${library.root} — move it to libs/shared/ or tag it scope:domain and domain:<context>`,
        ),
      );
    }
  }

  const candidates = outside.filter(
    (library) =>
      library.scope !== SHARED_FOLDER &&
      library.domain === undefined &&
      segments(library.root)[0] === 'libs',
  );
  if (candidates.length === 0) {
    return findings;
  }

  const [unparsed] = [...context.unreadable];
  if (unparsed !== undefined) {
    const [file, message] = unparsed;
    return [
      ...findings,
      ...candidates.map((library) =>
        finding(
          'shared-scope-placement',
          'TD-0019',
          library.name,
          `${library.name} belongs to no context, and its consumers cannot be counted because ${file} does not parse (${message}) — fix it, then run the check again`,
          { file },
        ),
      ),
    ];
  }

  const consumers = projectConsumers(tree, context);
  for (const library of candidates) {
    const importers = [...(consumers.get(library.name) ?? [])];
    const app =
      importers.length === 1 ? context.projects.get(importers[0]) : undefined;
    if (app !== undefined && isApp(app)) {
      findings.push(
        finding(
          'shared-scope-placement',
          'TD-0019',
          library.name,
          `${library.name} belongs to no context and only ${app.name} imports it — move it into ${app.root}`,
        ),
      );
    }
  }

  return findings;
}

/** The cells of one markdown table row, trimmed, without the outer pipes. */
function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

/** A context name as written in the map, without backticks or a link. */
function contextName(cell: string): string {
  return cell
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`/g, '')
    .replace(/\s+/g, '');
}

/** The first cell of every body row of the TD-0019 table in the map. */
function contextMapRows(tree: Tree): string[] {
  const lines = (tree.read(CONTEXT_MAP_PATH, 'utf-8') ?? '').split(/\r?\n/);
  const header = CONTEXT_MAP_COLUMNS.join('|');
  const start = lines.findIndex(
    (line) => line.trim().startsWith('|') && cells(line).join('|') === header,
  );
  if (start === -1) {
    return [];
  }

  const rows: string[] = [];
  for (const line of lines.slice(start + 2)) {
    if (!line.trim().startsWith('|')) {
      break;
    }
    const name = contextName(cells(line)[0] ?? '');
    if (name !== '') {
      rows.push(name);
    }
  }

  return rows;
}

/** TD-0019 #6: every `domain:` tag has a row in the map, and every row a library. */
function contextMapRowFindings(
  tree: Tree,
  context: CheckContext,
  projects: readonly ProjectContext[],
): Finding[] {
  const options = domainOptions(tree, context);
  const rows = new Set(contextMapRows(tree));
  const owners = new Map<string, string>();

  for (const project of [...projects].sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    for (const tag of project.tags) {
      if (tag.startsWith('domain:') && !owners.has(tag.slice(7))) {
        owners.set(tag.slice(7), project.name);
      }
    }
  }

  const missingRows = [...owners]
    .filter(([domain]) => !rows.has(domain))
    .map(([domain, project]) =>
      finding(
        'context-map-rows',
        'TD-0019',
        project,
        `domain:${domain} has no row in ${CONTEXT_MAP_PATH} — add the row (${CONTEXT_MAP_COLUMNS.join(', ')}); the team writes it`,
        { file: CONTEXT_MAP_PATH },
      ),
    );

  const missingLibraries = [...rows]
    .filter((row) => !owners.has(row))
    .map((row) =>
      finding(
        'context-map-rows',
        'TD-0019',
        row,
        `${CONTEXT_MAP_PATH} has a row for ${row} but no library is tagged domain:${row} — create the context or delete the row`,
        {
          file: CONTEXT_MAP_PATH,
          ...(options === undefined
            ? {}
            : { fix: domainCommand(row, 'contracts,core', options) }),
        },
      ),
    );

  return [...missingRows, ...missingLibraries];
}

/** TD-0021 #7: an app with a composition root names its platform. */
function appHasPlatformTag(
  tree: Tree,
  apps: readonly ProjectContext[],
): Finding[] {
  return apps.flatMap((app) => {
    const root = joinPathFragments(
      app.sourceRoot ?? joinPathFragments(app.root, 'src'),
      'composition-root.ts',
    );
    if (
      app.type !== 'app' ||
      !tree.exists(root) ||
      platformTags(app).length > 0
    ) {
      return [];
    }

    return [
      finding(
        'app-has-platform-tag',
        'TD-0021',
        app.name,
        `${app.name} has ${root} and type:app but no platform:* tag — add platform:node, platform:web or platform:native to its project.json`,
      ),
    ];
  });
}

/**
 * The tag, path and context-map findings of the TD-0028 inventory: where a
 * library lives, which `scope:`/`type:`/`domain:`/`platform:` tags it carries,
 * whether the root tsconfig knows it, and whether `docs/context-map.md` and the
 * `domain:` tags agree. Each finding names the record of its inventory row and
 * is reported once per offending project or file. It only reads the tree.
 */
export const tagsAndPaths: FindingFunction = (tree, context) => {
  const projects = [...context.projects.values()];
  const libraries = projects.filter(isLibrary);
  const apps = projects.filter(isApp);

  return [
    ...libraryPathFindings(libraries, apps),
    ...scopeAndTypeTags(libraries),
    ...tsconfigReferenced(tree, context, libraries),
    ...domainTagMatchesFolder(libraries),
    ...platformTagMatchesSuffix(libraries),
    ...noPlatformTagOnCoreLayers(libraries),
    ...typeTagWithoutSuffix(libraries),
    ...onePlatformTag(projects),
    ...oneLibraryPerLayerAndPlatform(libraries),
    ...sharedScopePlacement(tree, context, libraries),
    ...contextMapRowFindings(tree, context, projects),
    ...appHasPlatformTag(tree, apps),
  ];
};
