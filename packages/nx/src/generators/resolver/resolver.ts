import { formatFiles, joinPathFragments, names, type Tree } from '@nx/devkit';
import { posix, resolve } from 'path';

import type { ResolverGeneratorSchema } from './schema';
import { ModuleFormat } from '../../types';
import { declareWorkspacePackage } from '../../utils/declare-dependencies';
import { elementNames, generateElementFiles } from '../../utils/element-files';
import { info, warning } from '../../utils/logger';
import { addBinding } from '../../utils/module-bindings';
import { resolveInModuleSpec } from '../../utils/module-spec-resolutions';
import {
  type ContextLibrary,
  resolveContext,
  resolveSharedKernel,
  SHARED_KERNEL_COMMAND,
} from '../../utils/resolve-context';
import { resolveLibraryModuleFormat } from '../../utils/resolve-module-format';
import { workspacePackageRange } from '../../utils/workspace-package-range';
import { appTestRunner } from '../../utils/app-test-runner';
import { portNames } from '../port/port';

/** Where a context's core ports live inside its core source root (TD-0016). */
const CORE_PORTS_DIRECTORY = 'lib/application/ports';

/** Where a context's resolvers live inside its core source root (TD-0016). */
const CORE_RESOLVERS_DIRECTORY = 'lib/infrastructure/resolvers';

/**
 * Adds an HTTP resolver for one endpoint to a context's core (TD-0016,
 * TD-0025 row 8): the port `application/ports/<name>.port.ts`
 * (`type <Name>Port = Resolver<In, Out>` and its `$` token), the resolver
 * `infrastructure/resolvers/<name>.resolver.ts` (an `@injectable()`
 * `HttpResolver` taking `HttpTransport.$` from the shared contracts) and its
 * spec. `<name>CoreModule` binds the port to the resolver through `addBinding`
 * (ADR-0014), and the core manifest declares the shared contracts package.
 * Nothing is exported from the barrel (TD-0017), an existing file is never
 * overwritten and no library is created (TD-0007, ADR-0020).
 */
export async function resolverGenerator(
  tree: Tree,
  options: ResolverGeneratorSchema,
): Promise<void> {
  // Every check before the first write, so a bad name, a missing context or a
  // missing shared kernel leaves the tree as it was (ADR-0015, ADR-0019).
  const { fileName, typeName, className } = resolverNames(options.name);
  const context = resolveContext(tree, options.domain);
  const { contracts } = resolveSharedKernel(tree);
  if (contracts === undefined) {
    throw new Error(
      `No shared contracts library (a project tagged "scope:shared" and ` +
        `"type:contracts") declares HttpTransport, which a resolver takes ` +
        `(TD-0016). Create the shared kernel first: ${SHARED_KERNEL_COMMAND}`,
    );
  }

  const core = context.core;
  const esm =
    resolveLibraryModuleFormat(tree, core.root) === ModuleFormat.EsModule;
  const suffix = esm ? '.js' : '';
  const portsDirectory = joinPathFragments(
    core.sourceRoot,
    CORE_PORTS_DIRECTORY,
  );
  const resolversDirectory = joinPathFragments(
    core.sourceRoot,
    CORE_RESOLVERS_DIRECTORY,
  );
  const portPath = joinPathFragments(portsDirectory, `${fileName}.port.ts`);
  const resolverPath = joinPathFragments(
    resolversDirectory,
    `${fileName}.resolver.ts`,
  );
  const specPath = joinPathFragments(
    resolversDirectory,
    `${fileName}.resolver.spec.ts`,
  );
  const runner = appTestRunner(tree, core.root);
  const moduleName = `${names(context.name).propertyName}CoreModule`;

  const substitutions = {
    fileName,
    typeName,
    className,
    // The context that owns the token prefixes its key (TD-0017).
    tokenOwner: context.name,
    esm,
    moduleName,
    contractsImport: contracts.importPath,
    runnerImport: runner === undefined || runner.globals ? '' : runner.name,
  };
  const written = [
    ...generateElementFiles(
      tree,
      resolve(__dirname, 'files/port'),
      portsDirectory,
      substitutions,
      [portPath],
    ),
    ...generateElementFiles(
      tree,
      resolve(__dirname, 'files/resolver'),
      resolversDirectory,
      substitutions,
      [resolverPath],
    ),
  ];
  for (const [path, result] of written) {
    if (result === 'written') {
      info(`Wrote ${path}.`);
    }
  }
  // A library whose test target finds no spec fails `nx test`, so the resolver
  // brings one; without a runner nothing would run it (as for an adapter).
  if (runner === undefined) {
    info(
      `${core.project} has no jest or vitest configuration: ${specPath} was not written.`,
    );
  } else {
    generateElementFiles(
      tree,
      resolve(__dirname, 'files/spec'),
      resolversDirectory,
      substitutions,
      [specPath],
    );
  }

  bindResolver(tree, core, moduleName, {
    portType: typeName,
    portDirectory: portsDirectory,
    portFile: `${fileName}.port${suffix}`,
    resolverClass: `${className}Resolver`,
    resolverDirectory: resolversDirectory,
    resolverFile: `${fileName}.resolver${suffix}`,
    contractsImport: contracts.importPath,
  });

  // The resolver imports `HttpTransport` from the shared contracts package.
  if (declareWorkspacePackage(tree, core.root, contracts.importPath)) {
    info(
      `Declared ${contracts.importPath}@${workspacePackageRange(tree)} in ${joinPathFragments(core.root, 'package.json')}.`,
    );
  }

  await formatFiles(tree);
}

/**
 * The resolver's file, port type and class names: a trailing `-resolver` is
 * dropped, then `portNames` drops a trailing `-port`, as the `port` generator
 * does (ADR-0020).
 */
function resolverNames(name: string): {
  fileName: string;
  typeName: string;
  className: string;
} {
  const { fileName: kebab } = elementNames(name);
  const suffix = '-resolver';
  const base =
    kebab.endsWith(suffix) && kebab.length > suffix.length
      ? kebab.slice(0, -suffix.length)
      : kebab;
  const { fileName, typeName } = portNames(base, 'core');

  return { fileName, typeName, className: names(fileName).className };
}

/**
 * Binds the port's token to the resolver in the core module through
 * `addBinding`, the one helper that edits a `*.module.ts` (ADR-0014). The port
 * is single-bound, so no `target` is passed. When the module is missing or not
 * in a shape the helper edits, the lines to paste are logged.
 */
function bindResolver(
  tree: Tree,
  core: ContextLibrary,
  moduleName: string,
  resolver: {
    portType: string;
    portDirectory: string;
    portFile: string;
    resolverClass: string;
    resolverDirectory: string;
    resolverFile: string;
    contractsImport: string;
  },
): void {
  const { modulePath } = core;
  const moduleDirectory =
    modulePath === undefined
      ? joinPathFragments(core.sourceRoot, 'lib')
      : posix.dirname(modulePath);
  const token = `${resolver.portType}.$`;
  const call = `bind(${token}).to(${resolver.resolverClass}).inSingletonScope();`;
  const imports = [
    {
      name: resolver.portType,
      from: `${relativeSpecifier(moduleDirectory, resolver.portDirectory)}/${resolver.portFile}`,
    },
    {
      name: resolver.resolverClass,
      from: `${relativeSpecifier(moduleDirectory, resolver.resolverDirectory)}/${resolver.resolverFile}`,
    },
  ];
  const lines =
    imports
      .map(({ name, from }) => `import { ${name} } from '${from}';`)
      .join('\n  ') + `\n  options.${call}`;

  if (modulePath === undefined) {
    warning(
      `No *.module.ts was found in ${moduleDirectory}; bind the resolver in ` +
        `${moduleName} by hand:\n  ${lines}`,
    );
    return;
  }

  const result = addBinding(tree, modulePath, { imports, call, token });
  if (result === 'added') {
    info(`Bound ${token} to ${resolver.resolverClass} in ${modulePath}.`);
  }
  if (result === 'unrecognised') {
    warning(
      `${modulePath} is not in a shape the generator can edit; add these ` +
        `lines to it by hand:\n  ${lines}`,
    );
  } else {
    // Each binding is resolved in the module spec; the transport the resolver
    // injects is bound by the composition root, so the spec binds a double
    // (TD-0017).
    resolveInModuleSpec(tree, modulePath, {
      imports,
      token,
      target: resolver.resolverClass,
      doubles: [
        {
          token: 'HttpTransport.$',
          value: `{ send: () => Promise.reject(new Error('No HTTP transport in this spec.')) }`,
          imports: [{ name: 'HttpTransport', from: resolver.contractsImport }],
        },
      ],
    });
  }
}

/** A `./`-prefixed relative path from one directory to another. */
function relativeSpecifier(from: string, to: string): string {
  const relative = posix.relative(from, to);
  if (relative === '') {
    return '.';
  }
  return relative.startsWith('.') ? relative : `./${relative}`;
}

export default resolverGenerator;
