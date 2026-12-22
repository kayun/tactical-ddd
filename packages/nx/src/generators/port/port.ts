import {
  formatFiles,
  type GeneratorCallback,
  joinPathFragments,
  names,
  readJson,
  type Tree,
} from '@nx/devkit';
import { resolve } from 'path';

import type { PortGeneratorSchema, PortPlacement } from './schema';
import { LibraryType } from '../../types';
import { domainGenerator } from '../domain/domain';
import { declareDependencies } from '../../utils/declare-dependencies';
import {
  elementNames,
  ensureBarrelExport,
  generateElementFiles,
} from '../../utils/element-files';
import {
  INVERSIFY_PACKAGE,
  inversifyVersion,
} from '../../utils/inversify-runtime';
import { info } from '../../utils/logger';
import {
  type ContextLibrary,
  type ResolvedContext,
  resolveContext,
} from '../../utils/resolve-context';

/** Where a context's core ports live inside its core source root (TD-0025 row 1). */
const CORE_PORTS_DIRECTORY = 'lib/application/ports';

const PLACEMENTS: readonly PortPlacement[] = ['core', 'ports', 'config'];

/** The flat ESLint config files `@nx/eslint` writes into a project root. */
const ESLINT_CONFIG_FILES = [
  'eslint.config.mjs',
  'eslint.config.cjs',
  'eslint.config.js',
  'eslint.config.ts',
  '.eslintrc.json',
];

/**
 * Adds a port to a context (TD-0025): `core/src/lib/application/ports/<name>.port.ts`
 * (placement `core`, row 1), or `ports/src/lib/<name>.port.ts` (`ports`, row 2)
 * / `ports/src/lib/<name>-config.port.ts` (`config`, row 4) exported from the
 * ports barrel. The file holds the type and its `$` token only (TD-0001,
 * TD-0024); nothing is bound, the adapter or the application binds it. A
 * `ports`/`config` port in a context without a `ports` library first runs
 * `domain --layers=ports` in the context's directory (CLAUDE §3, ADR-0007).
 * An existing file is never overwritten (TD-0007).
 */
export async function portGenerator(
  tree: Tree,
  options: PortGeneratorSchema,
): Promise<GeneratorCallback> {
  // All before the first write, so a bad option or a missing context leaves
  // the tree as it was (ADR-0015).
  const placement = options.placement ?? 'core';
  if (!PLACEMENTS.includes(placement)) {
    throw new Error(
      `"${String(placement)}" is not a port placement: use one of ${PLACEMENTS.join(', ')} (TD-0025).`,
    );
  }
  const port = portNames(options.name, placement);
  const context = resolveContext(tree, options.domain);

  const substitutions = {
    ...port,
    placement,
    // The context that owns the token prefixes its key (TD-0017).
    tokenOwner: context.name,
    coreModuleName: `${names(options.domain).propertyName}CoreModule`,
  };

  if (placement === 'core') {
    const directory = joinPathFragments(
      context.core.sourceRoot,
      CORE_PORTS_DIRECTORY,
    );
    writePortFile(tree, directory, placement, substitutions, port.fileName);
    await formatFiles(tree);
    return () => undefined;
  }

  const { ports, callback } = await ensurePortsLibrary(tree, context);
  const directory = joinPathFragments(ports.sourceRoot, 'lib');
  writePortFile(tree, directory, placement, substitutions, port.fileName);

  if (
    ensureBarrelExport(tree, ports.barrel, `./lib/${port.fileName}.port`) ===
    'added'
  ) {
    info(`Exported ${port.typeName} from ${ports.barrel}.`);
  }
  declareInversify(tree, ports.root);

  await formatFiles(tree);
  return callback;
}

/**
 * The file and type names of a port. A trailing `-port` (and, for a config
 * port, `-config`) in the name is dropped, so neither doubles in the file or
 * the type: `payment-config` with placement `config` is
 * `payment-config.port.ts` / `PaymentConfigPort`. The `adapter` generator
 * finds a port by the same names.
 */
export function portNames(
  name: string,
  placement: PortPlacement,
): { fileName: string; typeName: string; configName: string } {
  const { fileName } = elementNames(name);
  const withoutPort = stripSuffix(fileName, '-port');
  const base =
    placement === 'config' ? stripSuffix(withoutPort, '-config') : withoutPort;
  const { className } = names(base);

  return placement === 'config'
    ? {
        fileName: `${base}-config`,
        typeName: `${className}ConfigPort`,
        configName: `${className}Config`,
      }
    : { fileName: base, typeName: `${className}Port`, configName: '' };
}

/** `value` without `suffix`, unless that would leave nothing. */
function stripSuffix(value: string, suffix: string): string {
  return value.endsWith(suffix) && value.length > suffix.length
    ? value.slice(0, -suffix.length)
    : value;
}

function writePortFile(
  tree: Tree,
  directory: string,
  placement: PortPlacement,
  substitutions: Record<string, unknown>,
  fileName: string,
): void {
  const path = joinPathFragments(directory, `${fileName}.port.ts`);
  const results = generateElementFiles(
    tree,
    resolve(
      __dirname,
      placement === 'config' ? 'files/config-port' : 'files/port',
    ),
    directory,
    substitutions,
    [path],
  );
  if (results.get(path) === 'written') {
    info(`Wrote ${path}.`);
  }
}

/**
 * The context's `ports` library, created with the base `domain` generator
 * (`--layers=ports`, in the context's directory) when the context has none:
 * the generator writes the library its output lives in (TD-0007, ADR-0007).
 * It is created only next to a core at `<directory>/core`; any other layout
 * fails before the first write with the `domain` command to run.
 */
async function ensurePortsLibrary(
  tree: Tree,
  context: ResolvedContext,
): Promise<{ ports: ContextLibrary; callback: GeneratorCallback }> {
  if (context.ports) {
    return { ports: context.ports, callback: () => undefined };
  }

  // `domain --layers=ports` writes `<directory>/ports`, which is this
  // context's own path only when its core sits at `<directory>/core` (TD-0019,
  // TD-0024). For a core placed elsewhere, `<directory>/ports` could belong to
  // another context, so nothing is written.
  if (context.core.root !== joinPathFragments(context.directory, 'core')) {
    throw new Error(
      `Context "${context.name}" has no ports library, and its core ` +
        `(${context.core.root}) is not at <directory>/core, so the generator ` +
        `cannot tell where the ports library belongs (TD-0024). Create it, ` +
        `then run the generator again: nx g @tactical-ddd/nx:domain ` +
        `${context.name} --directory=libs/${context.name} --layers=ports`,
    );
  }

  const callback = await domainGenerator(tree, {
    name: context.name,
    directory: context.directory,
    layers: ['ports'],
    prefix: prefixOf(context),
    linter: hasEslintConfig(tree, context.core.root) ? 'eslint' : 'none',
    bundler: 'tsc',
  });

  const { ports } = resolveContext(tree, context.name);
  if (!ports) {
    throw new Error(
      `Context "${context.name}" still has no ports library: ` +
        `${joinPathFragments(context.directory, 'ports')} exists but is not ` +
        `tagged "domain:${context.name}" and "${LibraryType.Ports}" (TD-0024). ` +
        `Add the tags to its project.json and run the generator again.`,
    );
  }

  return { ports, callback };
}

/**
 * The organisation prefix the context was generated with: the part of the
 * core's import path before `/<context>-core`, or none.
 */
function prefixOf(context: ResolvedContext): string {
  const suffix = `/${context.name}-core`;
  const { importPath } = context.core;

  return importPath.endsWith(suffix) ? importPath.slice(0, -suffix.length) : '';
}

function hasEslintConfig(tree: Tree, root: string): boolean {
  return ESLINT_CONFIG_FILES.some((file) =>
    tree.exists(joinPathFragments(root, file)),
  );
}

/**
 * Declares `inversify` in the ports library's manifest once it holds a port:
 * the token's type-only import needs it (TD-0024, TD-0017). A range already
 * declared is kept.
 */
function declareInversify(tree: Tree, root: string): void {
  const manifest = joinPathFragments(root, 'package.json');
  if (!tree.exists(manifest)) {
    return;
  }

  const pkg = readJson<{
    dependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
  }>(tree, manifest);
  if (
    pkg.dependencies?.[INVERSIFY_PACKAGE] !== undefined ||
    pkg.peerDependencies?.[INVERSIFY_PACKAGE] !== undefined
  ) {
    return;
  }

  const version = inversifyVersion(tree);
  declareDependencies(tree, root, { [INVERSIFY_PACKAGE]: version });
  info(`Declared ${INVERSIFY_PACKAGE}@${version} in ${manifest}.`);
}

export default portGenerator;
