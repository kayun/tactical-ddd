import { formatFiles, joinPathFragments, names, type Tree } from '@nx/devkit';
import { posix, resolve } from 'path';

import type { InterceptorGeneratorSchema } from './schema';
import { ModuleFormat } from '../../types';
import { declareWorkspacePackage } from '../../utils/declare-dependencies';
import {
  type ElementFileResult,
  elementNames,
  ensureBarrelExport,
  generateElementFiles,
} from '../../utils/element-files';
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

/** Where a context's interceptors live inside its core source root (TD-0027). */
const CORE_INTERCEPTORS_DIRECTORY = 'lib/infrastructure/interceptors';

/** Where a shared interceptor lives inside the shared infrastructure (TD-0027). */
const SHARED_INTERCEPTORS_DIRECTORY = 'lib';

/** The multi-bound token every interceptor is bound on (TD-0027). */
const INTERCEPTOR_TOKEN = 'HttpInterceptor.$';

/**
 * Adds an HTTP interceptor (TD-0027, ADR-0021). With `domain`, the interceptor
 * goes to `<core>/src/lib/infrastructure/interceptors/<x>.interceptor.ts` with
 * a spec beside it, is bound on `HttpInterceptor.$` in `<name>CoreModule`
 * through `addBinding` with `target`, and is not exported (TD-0017). Without
 * one (or with an empty answer), it goes to the platform-free shared
 * infrastructure, its barrel exports it, and the binding line for the
 * composition root is logged: the root belongs to the application and is
 * never opened. An existing file is never overwritten and no library is
 * created (TD-0007).
 */
export async function interceptorGenerator(
  tree: Tree,
  options: InterceptorGeneratorSchema,
): Promise<void> {
  // Every check before the first write, so a bad name, a missing context or a
  // missing shared library leaves the tree as it was (ADR-0015, ADR-0019).
  const { fileName, className } = interceptorNames(options.name);
  // An empty prompt answer is the "shared" answer (ADR-0005, ADR-0021).
  const domain = options.domain?.trim() || undefined;
  const { contracts, infrastructure } = resolveSharedKernel(tree);
  if (contracts === undefined) {
    throw new Error(
      `No shared contracts library (a project tagged "scope:shared" and ` +
        `"type:contracts") declares HttpInterceptor, which an interceptor ` +
        `implements (TD-0027). Create the shared kernel first: ${SHARED_KERNEL_COMMAND}`,
    );
  }

  if (domain === undefined) {
    if (infrastructure === undefined) {
      throw new Error(
        `No platform-free shared infrastructure library (a project tagged ` +
          `"scope:shared" and "type:infrastructure" with no platform) to ` +
          `hold a shared interceptor (TD-0027). Create the shared kernel ` +
          `first: ${SHARED_KERNEL_COMMAND}, or pass --domain for a context's interceptor.`,
      );
    }
    writeSharedInterceptor(tree, {
      fileName,
      className,
      contracts,
      infrastructure,
    });
  } else {
    const context = resolveContext(tree, domain);
    writeDomainInterceptor(tree, {
      fileName,
      className,
      contracts,
      core: context.core,
      moduleName: `${names(context.name).propertyName}CoreModule`,
    });
  }

  await formatFiles(tree);
}

/**
 * The interceptor's file and class names: a trailing `-interceptor` is
 * dropped, so `auth-interceptor` writes `auth.interceptor.ts` and
 * `AuthInterceptor` (ADR-0021).
 */
export function interceptorNames(name: string): {
  fileName: string;
  className: string;
} {
  const { fileName: kebab } = elementNames(name);
  const suffix = '-interceptor';
  const fileName =
    kebab.endsWith(suffix) && kebab.length > suffix.length
      ? kebab.slice(0, -suffix.length)
      : kebab;

  return { fileName, className: names(fileName).className };
}

interface DomainInterceptor {
  fileName: string;
  className: string;
  contracts: ContextLibrary;
  core: ContextLibrary;
  moduleName: string;
}

/** The domain placement: the file, its spec, the binding and the manifest. */
function writeDomainInterceptor(
  tree: Tree,
  interceptor: DomainInterceptor,
): void {
  const { fileName, className, contracts, core, moduleName } = interceptor;
  const esm =
    resolveLibraryModuleFormat(tree, core.root) === ModuleFormat.EsModule;
  const directory = joinPathFragments(
    core.sourceRoot,
    CORE_INTERCEPTORS_DIRECTORY,
  );
  const filePath = joinPathFragments(directory, `${fileName}.interceptor.ts`);
  const specPath = joinPathFragments(
    directory,
    `${fileName}.interceptor.spec.ts`,
  );
  const runner = appTestRunner(tree, core.root);
  const substitutions = {
    fileName,
    className,
    esm,
    moduleName,
    contractsImport: contracts.importPath,
    runnerImport: runner === undefined || runner.globals ? '' : runner.name,
  };

  logWritten(
    generateElementFiles(
      tree,
      resolve(__dirname, 'files/domain'),
      directory,
      substitutions,
      [filePath],
    ),
  );
  // A library whose test target finds no spec fails `nx test`, so the
  // interceptor brings one; without a runner nothing would run it.
  if (runner === undefined) {
    info(
      `${core.project} has no jest or vitest configuration: ${specPath} was not written.`,
    );
  } else {
    logWritten(
      generateElementFiles(
        tree,
        resolve(__dirname, 'files/spec'),
        directory,
        substitutions,
        [specPath],
      ),
    );
  }

  bindInterceptor(tree, core, moduleName, {
    className: `${className}Interceptor`,
    contractsImport: contracts.importPath,
    directory,
    file: `${fileName}.interceptor${esm ? '.js' : ''}`,
  });

  // The interceptor imports `HttpInterceptor` from the shared contracts.
  declareContracts(tree, core.root, contracts.importPath);
}

interface SharedInterceptor {
  fileName: string;
  className: string;
  contracts: ContextLibrary;
  infrastructure: ContextLibrary;
}

/**
 * The shared placement: the file, its barrel export and the manifest. The
 * binding belongs to the composition root (TD-0017, TD-0027), so its line is
 * logged; no composition root is read or written.
 */
function writeSharedInterceptor(
  tree: Tree,
  interceptor: SharedInterceptor,
): void {
  const { fileName, className, contracts, infrastructure } = interceptor;
  const directory = joinPathFragments(
    infrastructure.sourceRoot,
    SHARED_INTERCEPTORS_DIRECTORY,
  );
  const filePath = joinPathFragments(directory, `${fileName}.interceptor.ts`);

  logWritten(
    generateElementFiles(
      tree,
      resolve(__dirname, 'files/shared'),
      directory,
      { fileName, className, contractsImport: contracts.importPath },
      [filePath],
    ),
  );

  const specifier = `./${posix.relative(
    infrastructure.sourceRoot,
    joinPathFragments(directory, `${fileName}.interceptor`),
  )}`;
  if (ensureBarrelExport(tree, infrastructure.barrel, specifier) === 'added') {
    info(`Exported ${specifier} from ${infrastructure.barrel}.`);
  }

  declareContracts(tree, infrastructure.root, contracts.importPath);

  const interceptorClass = `${className}Interceptor`;
  info(
    `Bind ${interceptorClass} in the composition root, before the domain ` +
      `modules are loaded (the order of the bindings is the order of the ` +
      `interceptors, TD-0027):\n` +
      `  import { HttpInterceptor } from '${contracts.importPath}';\n` +
      `  import { ${interceptorClass} } from '${infrastructure.importPath}';\n` +
      `  container.bind(${INTERCEPTOR_TOKEN}).to(${interceptorClass}).inSingletonScope();`,
  );
}

/**
 * Binds the interceptor on `HttpInterceptor.$` in the core module through
 * `addBinding` (ADR-0014). The token is multi-bound, so `target` makes a
 * second interceptor of the module an addition, not `present`. When the module
 * is missing or not in a shape the helper edits, the lines are logged.
 */
function bindInterceptor(
  tree: Tree,
  core: ContextLibrary,
  moduleName: string,
  interceptor: {
    className: string;
    contractsImport: string;
    directory: string;
    file: string;
  },
): void {
  const { modulePath } = core;
  const moduleDirectory =
    modulePath === undefined
      ? joinPathFragments(core.sourceRoot, 'lib')
      : posix.dirname(modulePath);
  const call = `bind(${INTERCEPTOR_TOKEN}).to(${interceptor.className}).inSingletonScope();`;
  const imports = [
    { name: 'HttpInterceptor', from: interceptor.contractsImport },
    {
      name: interceptor.className,
      from: `${relativeSpecifier(moduleDirectory, interceptor.directory)}/${interceptor.file}`,
    },
  ];
  const lines =
    imports
      .map(({ name, from }) => `import { ${name} } from '${from}';`)
      .join('\n  ') + `\n  options.${call}`;

  if (modulePath === undefined) {
    warning(
      `No *.module.ts was found in ${moduleDirectory}; bind the interceptor ` +
        `in ${moduleName} by hand:\n  ${lines}`,
    );
    return;
  }

  const result = addBinding(tree, modulePath, {
    imports,
    call,
    token: INTERCEPTOR_TOKEN,
    target: interceptor.className,
  });
  if (result === 'added') {
    info(
      `Bound ${INTERCEPTOR_TOKEN} to ${interceptor.className} in ${modulePath}.`,
    );
  }
  if (result === 'unrecognised') {
    warning(
      `${modulePath} is not in a shape the generator can edit; add these ` +
        `lines to it by hand:\n  ${lines}`,
    );
  } else {
    // Each binding is resolved in the module spec; the token is multi-bound,
    // so the spec asserts the class among all of them (TD-0017, TD-0027).
    resolveInModuleSpec(tree, modulePath, {
      imports,
      token: INTERCEPTOR_TOKEN,
      target: interceptor.className,
      multi: true,
    });
  }
}

/** Declares the shared contracts package in a library's manifest. */
function declareContracts(
  tree: Tree,
  root: string,
  contractsImport: string,
): void {
  if (declareWorkspacePackage(tree, root, contractsImport)) {
    info(
      `Declared ${contractsImport}@${workspacePackageRange(tree)} in ${joinPathFragments(root, 'package.json')}.`,
    );
  }
}

/** Logs each file a writer wrote; a kept file was logged by the writer. */
function logWritten(results: Map<string, ElementFileResult>): void {
  for (const [path, result] of results) {
    if (result === 'written') {
      info(`Wrote ${path}.`);
    }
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

export default interceptorGenerator;
