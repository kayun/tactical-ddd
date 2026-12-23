import { execSync } from 'child_process';
import { join, dirname } from 'path';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'fs';
import { tmpdir } from 'os';

/**
 * Major Nx version the e2e workspaces are created and pinned to, taken from the
 * `E2E_NX_VERSION` env var (defaults to `24`). The suite is run once per
 * supported major (see the `generators:e2e:*` scripts) so the generators are
 * verified against every Nx version the plugin claims to support.
 */
export const E2E_NX_VERSION = process.env.E2E_NX_VERSION ?? '24';

/**
 * The two project-linking strategies Nx workspaces can use, which the generators
 * must support equally. Every e2e suite runs against both (see the
 * `describe.each(WORKSPACE_TYPES)` wrappers):
 *
 *   - `ts-solution`     — package-manager workspaces + TS project references
 *     (the modern "TS solution" setup). Libraries are configured through the
 *     `package.json` `nx` block and resolved via the root `workspaces` field.
 *   - `tsconfig-paths`  — the classic integrated monorepo, where libraries are
 *     configured in `project.json` and resolved via `tsconfig.base.json` paths;
 *     a library without a bundler has no `package.json` (see
 *     {@link expectDeclarations}).
 */
export const WORKSPACE_TYPES = ['ts-solution', 'tsconfig-paths'] as const;

export type WorkspaceType = (typeof WORKSPACE_TYPES)[number];

/**
 * The one workspace type of a spec whose checks the linking strategy does not
 * change: the plugin install, `init`'s root files, the framework presets and
 * the workspace check. The specs where it does — `domain`, `domain-platforms`,
 * `shared-kernel`, `composition-root`, `element-generators`, `lint-rules` and
 * `init-existing-react` — keep {@link WORKSPACE_TYPES}, so every generator still
 * runs in both shapes.
 *
 * `ts-solution` is the stricter of the two: a library reaches another only
 * through a dependency declared in its `package.json` and the workspace link,
 * so a missing declaration fails here and would pass under tsconfig paths.
 */
export const SINGLE_WORKSPACE_TYPE: readonly WorkspaceType[] = ['ts-solution'];

// `@nx/*` packages pinned to {@link E2E_NX_VERSION}. Installing the plugin pulls
// the newest version satisfying its `^22 || ^23 || ^24` range (i.e. 24) and its peers
// can drag the whole workspace up with it, so we pin these back to the target
// major to keep the workspace faithfully on the version under test.
const PINNED_NX_PACKAGES = [
  'nx',
  '@nx/devkit',
  '@nx/js',
  '@nx/eslint',
  '@nx/eslint-plugin',
  '@nx/jest',
];

/**
 * `create-nx-workspace` preset and flag selecting the linking strategy. This is
 * the only thing that decides the scaffolded shape — {@link createWorkspaceEnv}
 * exists to keep it that way.
 *
 *   - `ts-solution`: `--preset ts --workspaces` writes the `workspaces` field
 *     of the root `package.json`, a root `tsconfig.json` with project
 *     references, a `tsconfig.base.json` with the workspace's
 *     `customConditions` and the `@nx/js/typescript` plugin; `@nx/js:library`
 *     then gives every library a `package.json` holding its Nx config, with or
 *     without a bundler. `--preset apps --workspaces` writes none of it on Nx
 *     22, 23 or 24: it scaffolds the same integrated workspace as
 *     `--no-workspaces`.
 *   - `tsconfig-paths`: `--preset apps --no-workspaces`, an integrated
 *     workspace; `init` writes its `tsconfig.base.json`, and a library without
 *     a bundler has a `project.json` and no `package.json`.
 */
function workspaceFlags(workspaceType: WorkspaceType): string {
  return workspaceType === 'ts-solution'
    ? '--preset ts --workspaces'
    : '--preset apps --no-workspaces';
}

/**
 * Environment for the `create-nx-workspace` invocation, with the coding-agent
 * signals stripped so the scaffolded workspace shape comes from the CLI flags
 * alone (see {@link workspaceFlags}).
 *
 * `create-nx-workspace` switches to an "agent" mode when it detects a coding
 * agent via `CLAUDECODE`/`OPENCODE`, and that mode is not a stable base for a
 * test harness: as of 23.1 it rewrites `--preset apps` into
 * `--template nrwl/empty-template` and *downloads* the workspace from GitHub
 * instead of generating it. That makes every run depend on an unauthenticated
 * network fetch (which fails under CI rate limits) and on the current HEAD of an
 * external repository, so the workspace under test could change without a commit
 * here.
 *
 * The classic flow needs no such signal to produce either shape: it derives both
 * from the preset and flag we already pass (see {@link workspaceFlags}).
 */
function createWorkspaceEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };

  delete env.CLAUDECODE;
  delete env.CLAUDE_CODE;
  delete env.OPENCODE;

  return env;
}

/** Directory under the OS temp dir that holds every e2e workspace. */
const E2E_ROOT = join(tmpdir(), 'tactical-ddd-e2e');

/**
 * Directory holding this run's template workspaces for {@link E2E_NX_VERSION}.
 * The jest `globalSetup` (`tools/scripts/start-local-registry.ts`) removes the
 * same directory after it publishes, so a template never outlives the build of
 * `@tactical-ddd/nx` it was installed from. It is per Nx major, so runs of
 * different majors in parallel never remove each other's templates.
 */
export const E2E_TEMPLATES_DIR = join(
  E2E_ROOT,
  '.templates',
  `nx${E2E_NX_VERSION}`,
);

/**
 * Name every e2e workspace is scaffolded under — and so its npm scope
 * (`@test-project/...`). The workspaces are copies of one template per
 * workspace type, so they share it; each copy still lives in a directory of its
 * own.
 */
const TEMPLATE_WORKSPACE_NAME = 'test-project';

/**
 * Builds a workspace exactly as a spec used to get it — `create-nx-workspace`,
 * the `@tactical-ddd/nx@e2e` install and the `@nx/*` pin — in `parentDir`.
 *
 * @returns Absolute path to the created workspace.
 */
function scaffoldWorkspace(
  parentDir: string,
  workspaceType: WorkspaceType,
): string {
  const projectDirectory = join(parentDir, TEMPLATE_WORKSPACE_NAME);

  execSync(
    `npx create-nx-workspace@${E2E_NX_VERSION} ${TEMPLATE_WORKSPACE_NAME} ${workspaceFlags(workspaceType)} --nxCloud=skip --no-interactive`,
    {
      cwd: parentDir,
      stdio: 'inherit',
      env: createWorkspaceEnv(),
    },
  );

  // Install the plugin built from the latest source into the test repo.
  execSync(`npm install -D @tactical-ddd/nx@e2e`, {
    cwd: projectDirectory,
    stdio: 'inherit',
    env: process.env,
  });

  // Pin the Nx packages back to the major under test — the plugin install above
  // may otherwise have upgraded them past it.
  const pinned = PINNED_NX_PACKAGES.map(
    (pkg) => `${pkg}@${E2E_NX_VERSION}`,
  ).join(' ');
  execSync(`npm install -D --save-exact --legacy-peer-deps ${pinned}`, {
    cwd: projectDirectory,
    stdio: 'inherit',
    env: process.env,
  });

  return projectDirectory;
}

/** Blocks the calling worker for `ms` milliseconds without spinning. */
function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Whether a process with this id is still running. */
function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: the process exists but belongs to someone else.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * Takes the lock directory of a template for this process. `mkdirSync` without
 * `recursive` is atomic: exactly one of the workers racing for it succeeds. A
 * lock left by a process that is gone (a killed run) is removed and taken.
 *
 * @returns Whether this process now holds the lock.
 */
function tryLock(lockDir: string): boolean {
  try {
    mkdirSync(lockDir);
    writeFileSync(join(lockDir, 'pid'), String(process.pid));
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
      throw error;
    }
  }

  let owner: number;
  try {
    owner = Number(readFileSync(join(lockDir, 'pid'), 'utf-8'));
  } catch {
    // The owner has made the directory and not yet written its pid.
    return false;
  }
  if (!isProcessAlive(owner)) {
    rmSync(lockDir, { recursive: true, force: true });
  }
  return false;
}

/**
 * Builds the template workspace of one type into `templateDir`: in a directory
 * of its own first, renamed into place only when complete, so a failed build
 * leaves no half-made template behind.
 *
 * Before the rename the Nx daemon is stopped and the Nx workspace data removed:
 * both are tied to the template's absolute path, and each copy computes its own.
 */
function buildTemplate(
  templateDir: string,
  workspaceType: WorkspaceType,
): void {
  const buildDir = `${templateDir}.build-${process.pid}`;
  rmSync(buildDir, { recursive: true, force: true });
  mkdirSync(buildDir, { recursive: true });

  try {
    const built = scaffoldWorkspace(buildDir, workspaceType);

    try {
      execSync('npx nx daemon --stop', { cwd: built, stdio: 'ignore' });
    } catch {
      // No daemon was started.
    }
    rmSync(join(built, '.nx'), { recursive: true, force: true });

    renameSync(buildDir, templateDir);
    console.log(
      `Built ${workspaceType} template workspace in "${templateDir}" (Nx ${E2E_NX_VERSION})`,
    );
  } finally {
    rmSync(buildDir, { recursive: true, force: true });
  }
}

/**
 * The template workspace of one type for this run, built on first use.
 *
 * The jest workers run spec files in parallel, so several may ask for the same
 * template at once: the one that takes the template's lock builds it, the
 * others wait for it instead of building it again. A failed build releases the
 * lock and throws; a waiting worker then takes the lock and tries the build
 * itself.
 *
 * @returns Absolute path to the template workspace.
 */
function workspaceTemplate(workspaceType: WorkspaceType): string {
  const templateDir = join(E2E_TEMPLATES_DIR, workspaceType);
  const templateWorkspace = join(templateDir, TEMPLATE_WORKSPACE_NAME);
  const lockDir = `${templateDir}.lock`;

  mkdirSync(E2E_TEMPLATES_DIR, { recursive: true });

  while (!existsSync(templateWorkspace)) {
    if (!tryLock(lockDir)) {
      sleepSync(2_000);
      continue;
    }
    try {
      // The previous holder may have finished the template meanwhile.
      if (!existsSync(templateWorkspace)) {
        buildTemplate(templateDir, workspaceType);
      }
    } finally {
      rmSync(lockDir, { recursive: true, force: true });
    }
  }

  return templateWorkspace;
}

/**
 * Copies a directory tree, symlinks kept as they are. A copy-on-write clone
 * where the file system offers one — APFS `clonefile` on macOS, a reflink on
 * Linux (falling back to a plain copy there) — so a workspace with its
 * `node_modules` is copied in seconds and takes no extra space until written.
 * Anything else, or a failed clone, gets Node's recursive copy.
 */
function cloneDirectory(source: string, destination: string): void {
  const command =
    process.platform === 'darwin'
      ? `cp -cR "${source}" "${destination}"`
      : process.platform === 'linux'
        ? `cp -a --reflink=auto "${source}" "${destination}"`
        : undefined;

  if (command) {
    try {
      execSync(command, { stdio: 'pipe' });
      return;
    } catch {
      rmSync(destination, { recursive: true, force: true });
    }
  }

  cpSync(source, destination, { recursive: true, verbatimSymlinks: true });
}

/**
 * Creates an isolated Nx workspace under
 * `<tmp>/tactical-ddd-e2e/<projectName>-<workspaceType>-nx<major>` with the
 * locally-published `@tactical-ddd/nx` plugin installed.
 *
 * The workspace is a copy of this run's template of the same type (see
 * {@link workspaceTemplate}): `create-nx-workspace` and the installs run once
 * per workspace type and Nx major, not once per spec file. Each spec still gets
 * a directory of its own, so no spec sees another's changes.
 *
 * The plugin is served from the verdaccio registry started in the jest
 * `globalSetup` (`tools/scripts/start-local-registry.ts`) and published under
 * the `@e2e` dist-tag, so the install resolves the latest built source. The
 * workspace is created with — and pinned to — the {@link E2E_NX_VERSION} major.
 *
 * @param projectName Base workspace name — combined with {@link workspaceType}
 *   and the Nx major into the temp sub-directory. Use a distinct name per spec
 *   file so suites never share a directory.
 * @param workspaceType Which project-linking strategy to scaffold (see
 *   {@link WORKSPACE_TYPES}).
 * @returns Absolute path to the created workspace.
 */
export function createTestProject(
  projectName: string,
  workspaceType: WorkspaceType,
): string {
  // Suffix the workspace with the linking strategy and Nx major so the runs
  // never share a directory (and the variant under test is obvious in logs).
  const workspaceName = `${projectName}-${workspaceType}-nx${E2E_NX_VERSION}`;

  // Scaffold outside the repository's working tree: the repo `.gitignore`
  // ignores `tmp/`, and `create-nx-workspace`'s `git add` aborts on ignored
  // paths when it runs inside the parent git repo. The OS temp dir is neutral.
  const projectDirectory = join(E2E_ROOT, workspaceName);

  const template = workspaceTemplate(workspaceType);

  // Ensure the target directory is empty before copying.
  rmSync(projectDirectory, { recursive: true, force: true });
  mkdirSync(dirname(projectDirectory), { recursive: true });
  cloneDirectory(template, projectDirectory);

  console.log(
    `Created ${workspaceType} test project in "${projectDirectory}" (Nx ${E2E_NX_VERSION})`,
  );

  return projectDirectory;
}

/**
 * Removes a test workspace directory. Safe to call from `afterAll` regardless of
 * whether {@link createTestProject} ran — a missing/empty path is a no-op.
 *
 * A workspace that ran generators may still have the Nx daemon (or a lingering
 * package-manager process) writing into the temp dir, so a recursive remove can
 * race and throw `ENOTEMPTY`/`EBUSY` mid-traversal. We stop the daemon first to
 * release its handles, retry the removal, and — since cleaning a temp directory
 * is best-effort — swallow a final failure rather than failing the whole suite
 * from `afterAll`. Any leftovers sit in the OS temp dir and are wiped by the
 * next `createTestProject` that reuses the path.
 */
export function cleanupProject(projectDirectory: string | undefined): void {
  if (!projectDirectory) {
    return;
  }

  try {
    execSync('npx nx daemon --stop', {
      cwd: projectDirectory,
      stdio: 'ignore',
    });
  } catch {
    // The daemon may not be running (or nx may be half-removed already).
  }

  try {
    rmSync(projectDirectory, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 300,
    });
  } catch (error) {
    console.warn(
      `cleanupProject: could not fully remove ${projectDirectory}: ${
        (error as Error).message
      }`,
    );
  }
}

/**
 * Root ESLint config file names a create-nx-workspace may emit — flat config
 * (newest) first, then the legacy `.eslintrc.*` formats. The generators detect
 * and update whichever is present via `@nx/eslint`'s AST utils.
 */
export const ESLINT_CONFIG_FILES = [
  'eslint.config.mjs',
  'eslint.config.js',
  'eslint.config.cjs',
  'eslint.config.ts',
  '.eslintrc.json',
  '.eslintrc.js',
  '.eslintrc.cjs',
  '.eslintrc',
];

/**
 * Bundles the file/lint assertions every e2e spec runs against a generated
 * workspace, bound to its root directory so callers pass only workspace-relative
 * paths.
 *
 * Specs read the generated files directly rather than going through `nx show
 * project`: right after generation the Nx daemon may still serve a graph
 * computed before the libraries existed, so the project list races and can come
 * back empty. The generated files are the source of truth.
 */
export function createWorkspaceReader(projectDirectory: string) {
  /** Absolute path to a workspace-relative location. */
  const resolve = (...segments: string[]): string =>
    join(projectDirectory, ...segments);

  /** Parse a JSON file at a workspace-relative path. */
  const readJson = (relativePath: string) =>
    JSON.parse(readFileSync(resolve(relativePath), 'utf-8'));

  /** Parse a library's `package.json` (libDir is workspace-relative). */
  const readManifest = (libDir: string) =>
    readJson(join(libDir, 'package.json'));

  /**
   * A library's Nx project config, normalized across manifests: `@nx/js:library`
   * writes `project.json` in an integrated (tsconfig-paths) workspace, or the
   * `package.json` `nx` block under package-manager workspaces — and the
   * bundler-less integrated case leaves only `project.json` (no `package.json`
   * at all). `project.json` wins when both exist.
   */
  const readProjectConfig = (
    libDir: string,
  ): { name?: string; tags: string[]; targets: Record<string, unknown> } => {
    const projectJson = resolve(libDir, 'project.json');
    if (existsSync(projectJson)) {
      const json = JSON.parse(readFileSync(projectJson, 'utf-8'));
      return {
        name: json.name,
        tags: json.tags ?? [],
        targets: json.targets ?? {},
      };
    }
    const pkg = readManifest(libDir);
    return {
      name: pkg.name,
      tags: pkg.nx?.tags ?? [],
      targets: pkg.nx?.targets ?? {},
    };
  };

  /** A library's tags, from whichever manifest the workspace shape carries. */
  const readTags = (libDir: string): string[] => readProjectConfig(libDir).tags;

  /**
   * The names of the packages a library's `package.json` declares, across
   * `dependencies`, `devDependencies`, `peerDependencies` and
   * `optionalDependencies`. A bundler-less library of an integrated workspace
   * has no `package.json` and so declares nothing.
   *
   * @param libDir The library's workspace-relative directory.
   */
  const declaredPackages = (libDir: string): string[] => {
    if (!existsSync(resolve(libDir, 'package.json'))) {
      return [];
    }
    const manifest = readManifest(libDir);
    return [
      'dependencies',
      'devDependencies',
      'peerDependencies',
      'optionalDependencies',
    ].flatMap((section) => Object.keys(manifest[section] ?? {}));
  };

  /**
   * Writes `files` into the workspace, calls `run`, and puts the workspace back
   * as it was: a file that existed gets its content back, a file the call
   * created is removed together with the directories created for it. The
   * workspace is restored when `run` throws too, so one test's violation never
   * reaches the next test.
   *
   * `run` is synchronous, as every Nx call of this reader is: the files are
   * restored as soon as it returns.
   *
   * @param files Content by workspace-relative path.
   * @param run What to do while the files are in place.
   * @returns What `run` returned.
   */
  const withFiles = <T>(files: Record<string, string>, run: () => T): T => {
    const restores: Array<() => void> = [];

    try {
      for (const [relativePath, content] of Object.entries(files)) {
        const path = resolve(relativePath);

        if (existsSync(path)) {
          const previous = readFileSync(path);
          restores.push(() => writeFileSync(path, previous));
        } else {
          // The topmost directory `mkdirSync` had to create, if any: removing
          // it removes the file and every directory made on the way to it.
          const created = mkdirSync(dirname(path), { recursive: true });
          restores.push(() =>
            rmSync(created ?? path, { recursive: true, force: true }),
          );
        }

        writeFileSync(path, content);
      }

      return run();
    } finally {
      // Newest first, so a file goes before the directory created for it.
      for (const restore of restores.reverse()) {
        restore();
      }
    }
  };

  /**
   * The content of every file under the given workspace-relative roots, keyed
   * by workspace-relative path. A root may be a file or a directory; a root
   * that does not exist is left out. Directories named `node_modules`, `dist`,
   * `.nx`, `out-tsc`, `test-output` and `tmp` are skipped: they hold installs,
   * build output and caches, not what a generator writes.
   *
   * Two snapshots taken around a generator run compare equal exactly when the
   * run changed no file under the roots.
   *
   * @param roots Workspace-relative files or directories to read.
   */
  const snapshotFiles = (roots: string[]): Record<string, string> => {
    const skipped = new Set([
      'node_modules',
      'dist',
      '.nx',
      'out-tsc',
      'test-output',
      'tmp',
    ]);
    const files: Record<string, string> = {};

    const visit = (relativePath: string): void => {
      const path = resolve(relativePath);
      if (!existsSync(path)) {
        return;
      }
      if (statSync(path).isDirectory()) {
        for (const entry of readdirSync(path).sort()) {
          if (!skipped.has(entry)) {
            visit(join(relativePath, entry));
          }
        }
        return;
      }
      files[relativePath] = readFileSync(path, 'utf-8');
    };

    for (const root of roots) {
      visit(root);
    }
    return files;
  };

  // Walk a tsconfig's `extends` chain until `compilerOptions.module` is found.
  // tsconfigs may be JSONC, so strip comments/trailing commas before parsing.
  const readTsModuleOption = (
    tsConfigPath: string,
    visited = new Set<string>(),
  ): string | undefined => {
    if (visited.has(tsConfigPath) || !existsSync(tsConfigPath)) {
      return undefined;
    }
    visited.add(tsConfigPath);

    const config = JSON.parse(
      readFileSync(tsConfigPath, 'utf-8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:])\/\/.*$/gm, '$1')
        .replace(/,(\s*[}\]])/g, '$1'),
    );

    const localModule = config.compilerOptions?.module;
    if (typeof localModule === 'string') {
      return localModule;
    }

    // TS resolves multiple `extends` left-to-right with later entries winning,
    // so search them in reverse for the effective value.
    const parents = Array.isArray(config.extends)
      ? [...config.extends].reverse()
      : config.extends
        ? [config.extends]
        : [];
    for (const parent of parents) {
      const inherited = readTsModuleOption(
        join(dirname(tsConfigPath), parent),
        visited,
      );
      if (inherited) return inherited;
    }
    return undefined;
  };

  /**
   * The module format a generated library ships in. Mirrors the generator's
   * resolution so the assertion holds across workspace shapes: `package.json`
   * `"type"` first (when that manifest exists), then the `module` compiler
   * option from `tsconfig.lib.json`. An integrated workspace emits no per-lib
   * `package.json`, so the tsconfig signal is what carries the format there.
   */
  const moduleFormat = (libDir: string): 'esm' | 'cjs' => {
    const packageJson = resolve(libDir, 'package.json');
    if (existsSync(packageJson)) {
      const { type } = JSON.parse(readFileSync(packageJson, 'utf-8'));
      if (type === 'module') return 'esm';
      if (type === 'commonjs') return 'cjs';
    }

    const moduleOption = (
      readTsModuleOption(resolve(libDir, 'tsconfig.lib.json')) ?? ''
    ).toLowerCase();
    // commonjs/amd/umd/system are CJS-era module systems; esnext/es*/nodenext/
    // node*/preserve — and the integrated-workspace default — are ESM-oriented.
    return ['commonjs', 'amd', 'umd', 'system'].includes(moduleOption)
      ? 'cjs'
      : 'esm';
  };

  /** Contents of the workspace's root ESLint config (throws if none found). */
  const readEslintConfig = (): string => {
    const file = ESLINT_CONFIG_FILES.map((name) => resolve(name)).find(
      existsSync,
    );
    if (!file) {
      throw new Error('No root ESLint config found in the test workspace');
    }
    return readFileSync(file, 'utf-8');
  };

  /** Whether the workspace links its projects as a TS solution. */
  const isTsSolution = (): boolean =>
    Array.isArray(readJson('package.json').workspaces);

  /**
   * Runs one Nx command in the test workspace with the daemon disabled (so the
   * project graph reflects the files just written). A non-zero exit is
   * captured, never thrown.
   *
   * @param command The full `npx nx …` command line.
   * @param env Variables added on top of `process.env` and `NX_DAEMON=false`.
   * @returns '' when the command exits 0; otherwise the combined stdout/stderr,
   *   or a description of the error when the failed run printed nothing (a
   *   killed process or a failed spawn must never read as a pass).
   */
  const runNx = (command: string, env: NodeJS.ProcessEnv = {}): string => {
    try {
      const options = {
        cwd: projectDirectory,
        stdio: 'pipe' as const,
        env: { ...process.env, NX_DAEMON: 'false', ...env },
      };
      // A generator that adds a library or a dependency between libraries of a
      // TS solution leaves the project references to the
      // `@nx/js:typescript-sync` generator. Without a terminal Nx refuses to
      // run a task while they are stale ("The workspace is out of sync"), and
      // `sync.applyChanges` acts only in interactive runs, so the sync runs
      // here, as a user runs `nx sync` after the generators.
      if (isTsSolution()) {
        execSync('npx nx sync', options);
      }
      execSync(command, options);
      return '';
    } catch (error) {
      const e = error as { stdout?: Buffer | null; stderr?: Buffer | null };
      const output = `${e.stdout?.toString() ?? ''}${e.stderr?.toString() ?? ''}`;
      return output || `nx exited abnormally: ${String(error)}`;
    }
  };

  // Builds a runner for one Nx target: `nxOutput('lint')(project)` returns ''
  // when the target passes and the combined stdout/stderr otherwise (a non-zero
  // exit is captured here, never thrown). The daemon is disabled so the project
  // graph reflects the files we just wrote rather than a stale snapshot; `env`
  // adds what one target needs on top. `--output-style=static` keeps the failed
  // task's own log in that output: Nx 24 otherwise prints a summary with a path
  // to the log, and the specs assert on the rule names the linter reports.
  const nxOutput =
    (target: string, env: NodeJS.ProcessEnv = {}) =>
    (project: string): string =>
      runNx(
        `npx nx ${target} ${project} --skip-nx-cache --output-style=static`,
        env,
      );

  // `nx lint`: the module-boundary assertions.
  const lintOutput = nxOutput('lint');

  // `nx build`: proves the generated code compiles under the workspace's real
  // tsconfig chain (decorators, module resolution).
  const buildOutput = nxOutput('build');

  // `nx test`: proves jest loads the container (ESM only) for the generated
  // library under the workspace's real jest config. `CI` keeps jest out of
  // watch mode.
  const testOutput = nxOutput('test', { CI: 'true' });

  // Lint with plugin isolation off: the boundary lint flakes under isolated
  // plugin workers (the SKILL "Verification commands" note).
  const lintSharedPluginsOutput = nxOutput('lint', {
    NX_ISOLATE_PLUGINS: 'false',
  });

  /**
   * `nx lint <project>` with one immediate retry. The boundary lint is known to
   * flake under isolated plugin workers, so a first output that `accept`
   * rejects is not yet a verdict: the lint runs once more (no delay) and the
   * second output is returned. A first output `accept` takes is returned as is.
   *
   * @param project The Nx project name to lint.
   * @param accept Whether an output is the one the caller expects.
   * @returns The last lint output ('' when the lint passed).
   */
  const lintOutputUntil = (
    project: string,
    accept: (output: string) => boolean,
  ): string => {
    const first = lintSharedPluginsOutput(project);
    return accept(first) ? first : lintSharedPluginsOutput(project);
  };

  /**
   * `nx run-many -t <targets> [-p <projects>]` with the same contract as the
   * single-target runners: '' when every task passes, the combined
   * stdout/stderr otherwise. The daemon and plugin isolation are off for the
   * reasons given on `nxOutput` and `lintOutputUntil`.
   *
   * @param targets The targets to run, e.g. `['lint', 'build']`.
   * @param projects Restrict the run to these projects; every project when
   *   omitted.
   * @param env Variables added on top of `NX_ISOLATE_PLUGINS=false`, e.g.
   *   `CI: 'true'` to keep jest out of watch mode.
   */
  const runManyOutput = (
    targets: string[],
    projects: string[] = [],
    env: NodeJS.ProcessEnv = {},
  ): string => {
    const projectFlag = projects.length > 0 ? ` -p ${projects.join(',')}` : '';
    return runNx(
      `npx nx run-many -t ${targets.join(',')}${projectFlag} --skip-nx-cache --output-style=static`,
      { NX_ISOLATE_PLUGINS: 'false', ...env },
    );
  };

  return {
    resolve,
    readJson,
    readManifest,
    readProjectConfig,
    readTags,
    declaredPackages,
    withFiles,
    snapshotFiles,
    moduleFormat,
    readEslintConfig,
    lintOutput,
    buildOutput,
    testOutput,
    lintOutputUntil,
    runManyOutput,
  };
}

/** The file/lint assertions an e2e spec runs against a generated workspace. */
export type WorkspaceReader = ReturnType<typeof createWorkspaceReader>;

/**
 * Runs `assert` on the packages a library's `package.json` declares, in the
 * workspace type that gives the library one.
 *
 * A `ts-solution` library always has a manifest. A `tsconfig-paths` library
 * generated without a bundler has none, and declaring a dependency there is a
 * no-op by design (`packages/nx/src/utils/declare-dependencies.ts`): in that
 * workspace the check is that the manifest is absent.
 *
 * @param ws The reader of the workspace.
 * @param workspaceType The type the workspace was created as.
 * @param libDir The library's workspace-relative directory.
 * @param assert The expectations on the declared package names.
 */
export function expectDeclarations(
  ws: WorkspaceReader,
  workspaceType: WorkspaceType,
  libDir: string,
  assert: (declared: string[]) => void,
): void {
  if (workspaceType === 'tsconfig-paths') {
    expect(existsSync(ws.resolve(libDir, 'package.json'))).toBe(false);
    return;
  }
  assert(ws.declaredPackages(libDir));
}
