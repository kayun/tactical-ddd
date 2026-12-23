/**
 * This script starts a local registry for e2e testing purposes.
 * It is meant to be called in jest's globalSetup.
 */

// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="registry.d.ts" />

import { workspaceRoot } from '@nx/devkit';
import { startLocalRegistry } from '@nx/js/plugins/jest/local-registry';
import { releasePublish, releaseVersion } from 'nx/release';
import { execSync } from 'child_process';
import {
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

/**
 * Port the local verdaccio registry listens on: the `port` of the root
 * `local-registry` target, which `startLocalRegistry` runs (Nx default 4873).
 * Reading it from the target keeps one source, so a checkout that moves its
 * registry to another port (e.g. one worktree per Nx major, run in parallel)
 * neither publishes to nor frees the port of another checkout.
 */
const REGISTRY_PORT = readRegistryPort();

function readRegistryPort(): number {
  const rootPackageJson = JSON.parse(
    readFileSync(join(workspaceRoot, 'package.json'), 'utf-8'),
  ) as { nx?: { targets?: Record<string, { options?: { port?: number } }> } };
  return rootPackageJson.nx?.targets?.['local-registry']?.options?.port ?? 4873;
}

/**
 * Frees the local registry port if an orphaned verdaccio is still holding it.
 *
 * A previous e2e run that was killed from the IDE (so jest's globalTeardown
 * never ran) leaves verdaccio listening on {@link REGISTRY_PORT}. The next run
 * then can't bind the port and hangs until the jest timeout. Reclaim it up
 * front so the run starts cleanly. No-op when the port is free.
 */
function freeRegistryPort(): void {
  let pids: string;
  try {
    pids = execSync(`lsof -nP -iTCP:${REGISTRY_PORT} -sTCP:LISTEN -t`, {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim();
  } catch {
    // lsof exits non-zero when nothing is listening — the happy path.
    return;
  }

  if (!pids) return;

  console.warn(
    `Local registry port ${REGISTRY_PORT} is busy (orphaned verdaccio from a previous run?). Killing PID(s): ${pids.replace(/\n/g, ', ')}`,
  );
  for (const pid of pids.split('\n')) {
    try {
      process.kill(Number(pid));
    } catch {
      // Process already gone — ignore.
    }
  }
}

/**
 * Captures the current contents of every packages/&#42;/package.json so they can
 * be restored after the e2e release. `releaseVersion` writes the e2e specifier
 * (0.0.0-e2e) into the source manifests (via `manifestRootsToUpdate`), which we
 * do not want left behind in the committed sources — only the published
 * artifacts under dist should carry the e2e version.
 */
function snapshotPackageManifests(): Map<string, string> {
  const packagesDir = join(workspaceRoot, 'packages');
  const snapshots = new Map<string, string>();
  for (const name of readdirSync(packagesDir)) {
    const manifestPath = join(packagesDir, name, 'package.json');
    if (existsSync(manifestPath)) {
      snapshots.set(manifestPath, readFileSync(manifestPath, 'utf-8'));
    }
  }
  return snapshots;
}

function restorePackageManifests(snapshots: Map<string, string>): void {
  snapshots.forEach((content, manifestPath) => {
    writeFileSync(manifestPath, content);
  });
}

/**
 * Version every package in this workspace is released under for an e2e run.
 *
 * Cross-package peers (`@tactical-ddd/react` → `@tactical-ddd/core`) are declared
 * as `^0.x` ranges that this version can never satisfy. Nothing is done about it
 * here: `release.version.preserveMatchingDependencyRanges: false` in `nx.json`
 * lets the release rewrite those ranges to the version being published, which is
 * required for real 0.x major releases anyway (`^0.1.5` excludes `0.2.0`) and
 * covers this run for free.
 */
const E2E_VERSION = '0.0.0-e2e';

/**
 * The template workspaces of the Nx major under test, which every spec copies
 * (`E2E_TEMPLATES_DIR` in `apps/nx-e2e/src/test-utils.ts`, kept equal to this
 * path). They carry the `@tactical-ddd/nx` of the run that built them, so each
 * run starts and ends without them. Only this major's are touched: runs of
 * other majors may be using theirs.
 */
export function clearWorkspaceTemplates(): void {
  rmSync(
    join(
      tmpdir(),
      'tactical-ddd-e2e',
      '.templates',
      `nx${process.env.E2E_NX_VERSION ?? '24'}`,
    ),
    { recursive: true, force: true },
  );
}

const NPMRC_PATH = join(workspaceRoot, '.npmrc');

/**
 * Pins the `@tactical-ddd` scope to the local registry for the duration of the
 * e2e publish and returns the original `.npmrc` content (or `null` if there was
 * none) so it can be restored afterwards.
 *
 * The committed `.npmrc` points `@tactical-ddd:registry` at the public npm
 * registry for real releases; that scoped override beats the default registry
 * set by `startLocalRegistry`, so without this the e2e publish would push to
 * npmjs.org instead of the local verdaccio.
 */
function overrideScopedRegistry(registry: string): string | null {
  const original = existsSync(NPMRC_PATH)
    ? readFileSync(NPMRC_PATH, 'utf-8')
    : null;

  const lines = (original ?? '')
    .split('\n')
    .filter((line) => !/^\s*@tactical-ddd:registry=/.test(line));
  lines.push(`@tactical-ddd:registry=${registry}`);

  writeFileSync(NPMRC_PATH, lines.join('\n'));
  return original;
}

function restoreNpmrc(original: string | null): void {
  if (original === null) {
    rmSync(NPMRC_PATH, { force: true });
  } else {
    writeFileSync(NPMRC_PATH, original);
  }
}

/**
 * The suite needs npm 11: npm 10 fails `npm install` in the generated
 * workspaces with "Cannot read properties of null (reading 'edgesOut')", deep
 * into the run. Fail before building and publishing instead.
 */
function assertNpmMajor(min: number): void {
  const version = execSync('npm --version', {
    stdio: ['ignore', 'pipe', 'ignore'],
  })
    .toString()
    .trim();
  if (Number(version.split('.')[0]) < min) {
    throw new Error(
      `The e2e suite needs npm >= ${min}; found npm ${version}. Install it (npm install -g npm@${min}) or put an npm ${min} binary first on PATH.`,
    );
  }
}

/**
 * The suite needs a Node that strips TypeScript types itself — 22.18 or later
 * on the 22 line, 23.6 or later on 23, any release from 24 on. jest-config
 * loads the libraries' `jest.config.cts` with Node there; an older Node makes
 * it fall back to ts-node with `moduleResolution: node10`, which TypeScript 6
 * (the one `--preset ts` installs on Nx 24) rejects with TS5107, and every
 * `nx test` of a TS solution workspace fails deep into the run. Fail before
 * building and publishing instead.
 */
function assertNodeStripsTypes(): void {
  const [major, minor] = process.versions.node.split('.').map(Number);
  const supported =
    major >= 24 ||
    (major === 23 && minor >= 6) ||
    (major === 22 && minor >= 18);

  if (!supported) {
    throw new Error(
      `The e2e suite needs Node >= 22.18 (or >= 23.6); found Node ${process.versions.node}. Install a newer Node 22 (e.g. nvm install 22) with npm 11.`,
    );
  }
}

/**
 * Removes the npm cache entries of the `@tactical-ddd` packages served by
 * `registry` — their packuments and tarballs. Every run publishes a new build
 * under the same version, so an entry left by an earlier run describes another
 * build; under `--prefer-offline` npm would install it without asking the
 * registry. The cached entries of every other package stay.
 */
function purgeCachedScope(registry: string): void {
  const prefix = `make-fetch-happen:request-cache:${registry.replace(/\/$/, '')}/@tactical-ddd`;
  const keys = execSync('npm cache ls', {
    stdio: ['ignore', 'pipe', 'ignore'],
  })
    .toString()
    .split('\n')
    .map((key) => key.trim())
    .filter((key) => key.startsWith(prefix));

  for (const key of keys) {
    execSync(`npm cache clean "${key}"`, { stdio: 'ignore' });
  }
}

/**
 * npm settings for every install the suite runs — the specs' own and the ones
 * the generators start — set as `npm_config_*` variables, which the jest
 * workers inherit like the `npm_config_registry` that `startLocalRegistry`
 * sets: no audit and no funding message, and `prefer-offline`, so a package
 * whose packument is cached is resolved without asking the registry.
 *
 * `prefer-offline` is left out when `npm_config_prefer_online` is set: the
 * Docker image sets it because its containers share one npm cache while each
 * publishes its own build under the same version, and under `prefer-offline`
 * one container would install another's build. Set it too for two local runs
 * at once, or to resolve every third-party package afresh.
 */
function configureNpm(registry: string): void {
  process.env.npm_config_audit = 'false';
  process.env.npm_config_fund = 'false';

  if (process.env.npm_config_prefer_online) {
    console.log('npm: prefer-online (npm_config_prefer_online is set)');
    return;
  }
  purgeCachedScope(registry);
  process.env.npm_config_prefer_offline = 'true';
}

export default async () => {
  assertNodeStripsTypes();
  assertNpmMajor(11);

  // Templates of an earlier run hold an earlier build of the plugin.
  clearWorkspaceTemplates();

  // Reclaim the port from an orphaned registry (e.g. an IDE-killed run) so we
  // don't hang waiting to bind it.
  freeRegistryPort();

  // local registry target to run
  const localRegistryTarget = '@tactical-ddd/source:local-registry';
  // Storage of the local registry. It is kept between runs: verdaccio's copies
  // of the npmjs packages it proxied spare the next run the downloads (the
  // uplink `maxage` in .verdaccio/config.yml bounds how old they get). Only the
  // scope this run publishes is removed, since a version cannot be published
  // over itself.
  const storage = join(workspaceRoot, 'tmp/local-registry/storage');
  rmSync(join(storage, '@tactical-ddd'), { recursive: true, force: true });

  global.stopLocalRegistry = await startLocalRegistry({
    localRegistryTarget,
    storage,
    verbose: false,
    clearStorage: false,
  });

  // The e2e version bump must not be persisted to the source manifests, so we
  // snapshot them and restore them once publishing is done. The package is
  // published from dist, which keeps the e2e version.
  const manifestSnapshots = snapshotPackageManifests();
  // Redirect the scoped registry to the local one for the publish (see above).
  const localRegistry =
    process.env.npm_config_registry ?? `http://localhost:${REGISTRY_PORT}`;
  const originalNpmrc = overrideScopedRegistry(localRegistry);
  try {
    await releaseVersion({
      specifier: E2E_VERSION,
      stageChanges: false,
      gitCommit: false,
      gitTag: false,
      firstRelease: true,
      versionActionsOptionsOverrides: {
        skipLockFileUpdate: true,
      },
    });
    await releasePublish({
      tag: 'e2e',
      firstRelease: true,
    });
  } finally {
    restorePackageManifests(manifestSnapshots);
    restoreNpmrc(originalNpmrc);
  }

  configureNpm(localRegistry);
};
