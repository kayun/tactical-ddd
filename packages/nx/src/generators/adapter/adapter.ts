import {
  formatFiles,
  joinPathFragments,
  names,
  readJson,
  type Tree,
} from '@nx/devkit';
import { posix, resolve } from 'path';

import type { AdapterGeneratorSchema } from './schema';
import { ModuleFormat, type PlatformOption } from '../../types';
import { declareDependencies } from '../../utils/declare-dependencies';
import { elementNames, generateElementFiles } from '../../utils/element-files';
import { info, warning } from '../../utils/logger';
import { addBinding } from '../../utils/module-bindings';
import {
  type ContextLibrary,
  type ResolvedContext,
  resolveContext,
} from '../../utils/resolve-context';
import { resolveLibraryModuleFormat } from '../../utils/resolve-module-format';
import { workspacePackageRange } from '../../utils/workspace-package-range';
import { appTestRunner } from '../composition-root/composition-root';
import { portNames } from '../port/port';

const PLATFORMS: readonly PlatformOption[] = ['node', 'web', 'native'];

/** Where a context's core ports live inside its core source root (TD-0025 row 1). */
const CORE_PORTS_DIRECTORY = 'lib/application/ports';

/** Where a context's core adapters live inside its core source root (TD-0004). */
const CORE_ADAPTERS_DIRECTORY = 'lib/infrastructure/adapters';

/** The port the adapter implements, as found in the context. */
interface FoundPort {
  typeName: string;
  fileName: string;
  /** The library the port file is in. */
  library: ContextLibrary;
  /** The directory of the port file. */
  directory: string;
}

/** Where the adapter goes and what it is bound in. */
interface Placement {
  library: ContextLibrary;
  directory: string;
  moduleName: string;
}

/**
 * Adds an adapter for an existing port (TD-0025): a core port gets
 * `core/src/lib/infrastructure/adapters/<name>.adapter.ts` bound in
 * `<name>CoreModule` (row 1); a `ports` port with `--platform` gets
 * `infrastructure-<platform>/src/lib/<name>.adapter.ts` bound in
 * `<name><Platform>InfrastructureModule`, with the ports package declared in
 * that library's manifest (row 2, TD-0024). The binding is
 * `bind(<Port>.$).to(<Name>Adapter).inSingletonScope()` through `addBinding`
 * (ADR-0014). Nothing is exported from a barrel (TD-0017), an existing file is
 * never overwritten and no library is created (TD-0007, ADR-0016).
 */
export async function adapterGenerator(
  tree: Tree,
  options: AdapterGeneratorSchema,
): Promise<void> {
  // Every check before the first write, so a bad option, a missing context,
  // port or library leaves the tree as it was (ADR-0015).
  const { fileName, className } = adapterNames(options.name);
  const platform = normalizePlatform(options.platform);
  const port = portNames(options.port, 'ports');
  const context = resolveContext(tree, options.domain);
  const found = findPort(tree, context, options.port, port);
  const placement = placeAdapter(context, found, platform);

  const esm =
    resolveLibraryModuleFormat(tree, placement.library.root) ===
    ModuleFormat.EsModule;
  const suffix = esm ? '.js' : '';
  const adapterPath = joinPathFragments(
    placement.directory,
    `${fileName}.adapter.ts`,
  );
  const specPath = joinPathFragments(
    placement.directory,
    `${fileName}.adapter.spec.ts`,
  );
  const runner = appTestRunner(tree, placement.library.root);
  const portSpecifierFrom = (directory: string): string =>
    platform === undefined
      ? `${relativeSpecifier(directory, found.directory)}/${found.fileName}.port${suffix}`
      : found.library.importPath;

  const substitutions = {
    fileName,
    className,
    esm,
    portType: found.typeName,
    portSpecifier: portSpecifierFrom(placement.directory),
    platform: platform ?? '',
    moduleName: placement.moduleName,
    runnerImport: runner === undefined || runner.globals ? '' : runner.name,
  };
  const results = generateElementFiles(
    tree,
    resolve(__dirname, 'files/adapter'),
    placement.directory,
    substitutions,
    [adapterPath],
  );
  if (results.get(adapterPath) === 'written') {
    info(`Wrote ${adapterPath}.`);
  }
  // A library whose test target finds no spec fails `nx test`, so the adapter
  // brings one; without a runner nothing would run it (as for a use case).
  if (runner === undefined) {
    info(
      `${placement.library.project} has no jest or vitest configuration: ${specPath} was not written.`,
    );
  } else {
    generateElementFiles(
      tree,
      resolve(__dirname, 'files/spec'),
      placement.directory,
      substitutions,
      [specPath],
    );
  }

  bindAdapter(tree, placement, {
    adapterClass: `${className}Adapter`,
    adapterDirectory: placement.directory,
    adapterFile: `${fileName}.adapter${suffix}`,
    portType: found.typeName,
    portSpecifierFrom,
  });

  if (platform !== undefined) {
    declarePortsPackage(tree, placement.library.root, found.library.importPath);
  }

  await formatFiles(tree);
}

/**
 * The platform of a row 2 adapter, or `undefined` for a core adapter (row 1):
 * the prompt's `core` item and an omitted `--platform` mean the same thing
 * (ADR-0005). Anything else outside `PLATFORMS` is rejected.
 */
function normalizePlatform(
  platform: AdapterGeneratorSchema['platform'],
): PlatformOption | undefined {
  if (platform === undefined || platform === 'core') {
    return undefined;
  }
  if (!PLATFORMS.includes(platform)) {
    throw new Error(
      `"${String(platform)}" is not a platform: use one of ${PLATFORMS.join(', ')}, ` +
        `or core (or no --platform) for a core adapter (TD-0020, TD-0025).`,
    );
  }
  return platform;
}

/** The adapter's file and class names; a trailing `-adapter` is dropped. */
function adapterNames(name: string): { fileName: string; className: string } {
  const { fileName } = elementNames(name);
  const suffix = '-adapter';
  const base =
    fileName.endsWith(suffix) && fileName.length > suffix.length
      ? fileName.slice(0, -suffix.length)
      : fileName;

  return elementNames(base);
}

/**
 * The port `--port` names, in the context's core or ports library. Fails
 * naming the option when it is in neither, and rejects a config port, which
 * the application implements and binds (TD-0025 row 4).
 */
function findPort(
  tree: Tree,
  context: ResolvedContext,
  option: string,
  port: { fileName: string; typeName: string },
): FoundPort {
  const candidates: FoundPort[] = [
    {
      ...port,
      library: context.core,
      directory: joinPathFragments(
        context.core.sourceRoot,
        CORE_PORTS_DIRECTORY,
      ),
    },
  ];
  if (context.ports) {
    candidates.push({
      ...port,
      library: context.ports,
      directory: joinPathFragments(context.ports.sourceRoot, 'lib'),
    });
  }
  const pathOf = (candidate: FoundPort, fileName = candidate.fileName) =>
    joinPathFragments(candidate.directory, `${fileName}.port.ts`);

  // The core is checked first: it is what this context's own code imports.
  const found = candidates.find((candidate) => tree.exists(pathOf(candidate)));
  const config = portNames(option, 'config');
  const isConfigPort =
    found === undefined
      ? candidates.some(
          (candidate) =>
            candidate.library.layer === 'ports' &&
            tree.exists(pathOf(candidate, config.fileName)),
        )
      : found.library.layer === 'ports' && found.fileName.endsWith('-config');

  if (isConfigPort) {
    throw new Error(
      `--port=${option} is a config port (${config.typeName}): the ` +
        `application implements and binds it, an adapter of a library does ` +
        `not (TD-0025 row 4).`,
    );
  }
  if (found === undefined) {
    throw new Error(
      `--port=${option}: context "${context.name}" has no port ` +
        `"${port.typeName}" (looked for ` +
        `${candidates.map((candidate) => pathOf(candidate)).join(' and ')}). ` +
        `Create it first: nx g @tactical-ddd/nx:port ${port.fileName} ` +
        `--domain=${context.name} [--placement=ports] (TD-0025).`,
    );
  }

  return found;
}

/**
 * The library and directory the adapter goes to, by the TD-0025 table: a core
 * port's adapter in the same core (row 1), a `ports` port's adapter in an
 * `infrastructure-<platform>` library (row 2). Any other pairing is rejected.
 */
function placeAdapter(
  context: ResolvedContext,
  port: FoundPort,
  platform: PlatformOption | undefined,
): Placement {
  const { propertyName } = names(context.name);

  if (platform === undefined) {
    if (port.library.layer !== 'core') {
      throw new Error(
        `${port.typeName} is declared in ${port.library.project}, so its ` +
          `adapter imports a platform SDK and lives in an ` +
          `infrastructure-<platform> library (TD-0025 row 2); an adapter in ` +
          `core would leave the port's only implements in core. Pass ` +
          `--platform=node|web|native.`,
      );
    }
    return {
      library: context.core,
      directory: joinPathFragments(
        context.core.sourceRoot,
        CORE_ADAPTERS_DIRECTORY,
      ),
      moduleName: `${propertyName}CoreModule`,
    };
  }

  if (port.library.layer === 'core') {
    throw new Error(
      `${port.typeName} is a core port: its adapter lives in the same core, ` +
        `under infrastructure/adapters/ (TD-0025 row 1). A platform adapter ` +
        `implements a port of the ports library (TD-0025 row 2): leave ` +
        `--platform empty, or declare the port with ` +
        `nx g @tactical-ddd/nx:port ${port.fileName} --domain=${context.name} --placement=ports.`,
    );
  }

  const infrastructure = context.infrastructure[platform];
  if (!infrastructure) {
    throw new Error(
      `Context "${context.name}" has no infrastructure-${platform} library ` +
        `(no project tagged "domain:${context.name}", "type:infrastructure" ` +
        `and "platform:${platform}"). Create it with: nx g ` +
        `@tactical-ddd/nx:domain ${context.name} --directory=${context.directory} ` +
        `--layers=infrastructure --platform=${platform}`,
    );
  }

  return {
    library: infrastructure,
    directory: joinPathFragments(infrastructure.sourceRoot, 'lib'),
    moduleName: `${propertyName}${names(platform).className}InfrastructureModule`,
  };
}

/**
 * Binds the adapter to the port's token in the placement's module through
 * `addBinding`, the one helper that edits a `*.module.ts` (ADR-0014). When the
 * module is missing or not in a shape the helper edits, the lines to paste are
 * logged.
 */
function bindAdapter(
  tree: Tree,
  placement: Placement,
  adapter: {
    adapterClass: string;
    adapterDirectory: string;
    adapterFile: string;
    portType: string;
    portSpecifierFrom: (directory: string) => string;
  },
): void {
  const { modulePath } = placement.library;
  const moduleDirectory =
    modulePath === undefined
      ? joinPathFragments(placement.library.sourceRoot, 'lib')
      : posix.dirname(modulePath);
  const token = `${adapter.portType}.$`;
  const call = `bind(${token}).to(${adapter.adapterClass}).inSingletonScope();`;
  const imports = [
    {
      name: adapter.portType,
      from: adapter.portSpecifierFrom(moduleDirectory),
    },
    {
      name: adapter.adapterClass,
      from: `${relativeSpecifier(moduleDirectory, adapter.adapterDirectory)}/${adapter.adapterFile}`,
    },
  ];
  const lines =
    imports
      .map(({ name, from }) => `import { ${name} } from '${from}';`)
      .join('\n  ') + `\n  options.${call}`;

  if (modulePath === undefined) {
    warning(
      `No *.module.ts was found in ${moduleDirectory}; bind the adapter in ` +
        `${placement.moduleName} by hand:\n  ${lines}`,
    );
    return;
  }

  const result = addBinding(tree, modulePath, { imports, call, token });
  if (result === 'added') {
    info(`Bound ${token} to ${adapter.adapterClass} in ${modulePath}.`);
  } else if (result === 'unrecognised') {
    warning(
      `${modulePath} is not in a shape the generator can edit; add these ` +
        `lines to it by hand:\n  ${lines}`,
    );
  }
}

/**
 * Declares the ports package in the infrastructure library's manifest: the
 * adapter imports its port from it (TD-0024). A range already declared is
 * kept; a library without a manifest is left alone.
 */
function declarePortsPackage(
  tree: Tree,
  root: string,
  portsPackage: string,
): void {
  const manifest = joinPathFragments(root, 'package.json');
  if (!tree.exists(manifest)) {
    return;
  }

  const pkg = readJson<{
    dependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
  }>(tree, manifest);
  if (
    pkg.dependencies?.[portsPackage] !== undefined ||
    pkg.peerDependencies?.[portsPackage] !== undefined
  ) {
    return;
  }

  const range = workspacePackageRange(tree);
  declareDependencies(tree, root, { [portsPackage]: range });
  info(`Declared ${portsPackage}@${range} in ${manifest}.`);
}

/** A `./`-prefixed relative path from one directory to another. */
function relativeSpecifier(from: string, to: string): string {
  const relative = posix.relative(from, to);
  if (relative === '') {
    return '.';
  }
  return relative.startsWith('.') ? relative : `./${relative}`;
}

export default adapterGenerator;
