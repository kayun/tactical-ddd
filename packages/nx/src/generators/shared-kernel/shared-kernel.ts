import {
  addDependenciesToPackageJson,
  formatFiles,
  generateFiles,
  getProjects,
  names,
  OverwriteStrategy,
  runTasksInSerial,
  type GeneratorCallback,
  type Tree,
} from '@nx/devkit';
import { libraryGenerator } from '@nx/js';
import { resolve } from 'path';

import type { SharedKernelGeneratorSchema } from './schema';
import {
  LibraryScope,
  LibraryType,
  libraryPlatformFromOption,
  ModuleFormat,
  type PlatformOption,
} from '../../types';
import { resolveLibraryModuleFormat } from '../../utils/resolve-module-format';
import { libraryExists } from '../../utils/library-exist';
import { info, warning } from '../../utils/logger';
import { declareDependencies } from '../../utils/declare-dependencies';
import { workspacePackageRange } from '../../utils/workspace-package-range';
import { writeLibraryGuides } from '../agents-context-sync/agents-context-sync';
import {
  applyDecoratorCompilerOptions,
  applyExportsAwareResolution,
} from '../../utils/decorator-compiler-options';
import { applyJestConfigNodeTypes } from '../../utils/jest-config-types';
import { applyContainerJestTransform } from '../../utils/jest-container-transform';
import { applyPassWithNoTests } from '../../utils/pass-with-no-tests';
import { moduleSpecRunnerImport } from '../../utils/module-spec';
import { applyNodeBuiltinsBlockOrWarn } from '../../utils/eslint-module-boundaries';
import {
  addLayerRuleKeys,
  registerTacticalPlugin,
  type LintConfigEdit,
} from '../../utils/eslint-lint-rules';
import { eslintPluginDevDependencies } from '../../utils/eslint-plugin-runtime';
import type { LintLayer } from '../../utils/lint-rules';
import { addDomLibToTsConfig } from '../../utils/dom-lib';
import {
  PLATFORM_DEP_CONSTRAINTS,
  extendBoundaryRule,
} from '../init/module-boundaries';
import {
  INVERSIFY_PACKAGE,
  inversifyRuntimeDependencies,
  inversifyVersion,
} from '../../utils/inversify-runtime';
import {
  CORE_PACKAGE,
  coreRuntimeDependencies,
  coreVersion,
} from '../../utils/core-runtime';

/** The bus port the contracts library declares (TD-0022). */
const EVENT_BUS_INTERFACE = 'src/lib/interfaces/event-bus.interface.ts';

/** The transport port the contracts library declares (TD-0016). */
const HTTP_TRANSPORT_INTERFACE =
  'src/lib/interfaces/http-transport.interface.ts';

/** The transport adapter the infrastructure library carries (TD-0016, TD-0025). */
const FETCH_HTTP_TRANSPORT_ADAPTER = 'src/lib/fetch-http-transport.adapter.ts';

/** The config port declared beside it (TD-0005). */
const FETCH_HTTP_TRANSPORT_CONFIG_PORT =
  'src/lib/fetch-http-transport-config.port.ts';

/** The adapter's spec, deleted when the library has no test runner. */
const FETCH_HTTP_TRANSPORT_ADAPTER_SPEC = FETCH_HTTP_TRANSPORT_ADAPTER.replace(
  /\.ts$/,
  '.spec.ts',
);

/**
 * A port the contracts library declares, as an existing library is checked
 * for it: a generator never writes into a library it did not create, so a
 * library of an earlier release gets a hint naming what to add by hand.
 */
interface ContractsPortHint {
  /** The port file, relative to the contracts root. */
  readonly file: string;
  /** The hint when the file is missing; `path` is its workspace path. */
  readonly missing: (path: string) => string;
  /** A later addition to the file, and the hint when the file lacks it. */
  readonly lacking?: {
    readonly name: RegExp;
    readonly hint: (path: string) => string;
  };
}

/** TD-0016, TD-0027: the transport port and the interceptor it gained later. */
const HTTP_TRANSPORT_PORT_HINT: ContractsPortHint = {
  file: HTTP_TRANSPORT_INTERFACE,
  missing: (path) =>
    `Add ${path} by hand (HttpTransport and HttpInterceptor aliases over the kernel ports, HttpRequest/HttpMethod/HttpQuery/HttpNext and HttpError type re-exports, HttpTransport.$ and HttpInterceptor.$ tokens) and export it from the barrel; an existing http-client.interface.ts or store.interface.ts may stay (TD-0016, TD-0027).`,
  lacking: {
    name: /\bHttpInterceptor\b/,
    hint: (path) =>
      `Add to ${path} by hand the HttpInterceptor alias over the kernel port, the HttpNext and HttpError type re-exports and the HttpInterceptor.$ token (TD-0027).`,
  },
};

/** The ports an existing contracts library is checked for, in hint order. */
const CONTRACTS_PORT_HINTS: readonly ContractsPortHint[] = [
  // TD-0022: a library generated before the record gets the bus port by hand.
  {
    file: EVENT_BUS_INTERFACE,
    missing: (path) =>
      `Add ${path} by hand (EventBus alias, EventHandler re-export, EventBus.$ token), export it from the barrel and declare ${CORE_PACKAGE} in its package.json (TD-0022).`,
  },
  // TD-0016: no generator deletes a file, so the ports of an earlier release
  // stay where they are.
  HTTP_TRANSPORT_PORT_HINT,
];

/** What an existing contracts library lacks of `hint`'s port, if anything. */
function contractsPortGap(
  tree: Tree,
  contractsRoot: string,
  hint: ContractsPortHint,
): 'missing' | 'lacking' | undefined {
  const path = `${contractsRoot}/${hint.file}`;
  if (!tree.exists(path)) {
    return 'missing';
  }
  if (hint.lacking && !hint.lacking.name.test(tree.read(path, 'utf-8') ?? '')) {
    return 'lacking';
  }
  return undefined;
}

export async function sharedKernelGenerator(
  tree: Tree,
  options: SharedKernelGeneratorSchema,
): Promise<GeneratorCallback> {
  const sharedDirectory = options.directory;
  const contractsRoot = `${sharedDirectory}/contracts`;
  const utilsRoot = `${sharedDirectory}/utils`;
  const infrastructureRoot = `${sharedDirectory}/infrastructure`;
  // The package the transport adapter takes its port from (TD-0005).
  const contractsPackage = sharedLibraryName(options, 'contracts');
  // ADR-0033: the projects that exist before this run, so the libraries it
  // creates — and only those — get a library guide at the end.
  const existingProjects = new Set(getProjects(tree).keys());

  // Install callbacks returned by the delegated `@nx/js:library` generator.
  // They must be returned to Nx so the packages backing the inferred plugins
  // registered via `addPlugin` — `@nx/eslint`, `@nx/jest` — actually get
  // installed; otherwise nx.json references plugins Nx cannot load on the next
  // command. Every library also passes `addPlugin: true`: the `@nx/js` public
  // wrapper defaults it to `false`, which makes the delegated generators emit
  // deprecated executor targets instead of inferred tasks (Project Crystal).
  const tasks: GeneratorCallback[] = [];
  // TD-0028: what each library this run creates got of its layer's
  // `@tactical-ddd/*` keys. Libraries that already existed are left alone.
  const lintEdits: LintConfigEdit[] = [];

  if (!libraryExists(tree, contractsRoot)) {
    info(`Creating contracts library at ${contractsRoot}...`);

    tasks.push(
      await libraryGenerator(tree, {
        name: options.prefix
          ? `${options.prefix}/shared-contracts`
          : 'shared-contracts',
        directory: contractsRoot,
        addPlugin: true,
        unitTestRunner: 'none',
        bundler: options.bundler,
        linter: options.linter,
        tags: `${LibraryScope.Shared},${LibraryType.Contracts}`,
      }),
    );

    const type = resolveLibraryModuleFormat(tree, contractsRoot);

    tree.delete(`${contractsRoot}/src/lib/shared-contracts.ts`);
    generateFiles(
      tree,
      resolve(__dirname, 'files/contracts'),
      contractsRoot,
      { esm: type === ModuleFormat.EsModule, prefix: options.prefix ?? '' },
      { overwriteStrategy: OverwriteStrategy.Overwrite },
    );

    // The port tokens are typed with the kernel's `ServiceToken` and the
    // transport and bus aliases with its `HttpTransport` and `EventBus` —
    // type-only imports, which `@nx/dependency-checks` counts all the same;
    // nothing here imports the container (TD-0001, TD-0016, TD-0017, TD-0022).
    declareDependencies(tree, contractsRoot, {
      [CORE_PACKAGE]: coreVersion(tree),
    });
    // Type-only or not, the import has to resolve: the classic `node`
    // resolution an integrated workspace inherits cannot find the container's
    // `exports`-only manifest (TS2307).
    applyExportsAwareResolution(tree, contractsRoot);
    // TD-0021: `shared/contracts` is imported on every platform and carries no
    // platform tag, so it never reaches for a Node.js built-in.
    applyNodeBuiltinsBlockOrWarn(tree, contractsRoot, options.linter);
    lintEdits.push(
      addLintKeysOrReport(tree, contractsRoot, 'contracts', options.linter),
    );
  } else {
    info(`Contracts library already exists at ${contractsRoot}`);

    // An existing library is not rewritten: each port it lacks gets a hint.
    for (const hint of CONTRACTS_PORT_HINTS) {
      const path = `${contractsRoot}/${hint.file}`;
      const gap = contractsPortGap(tree, contractsRoot, hint);
      if (gap === 'missing') {
        info(hint.missing(path));
      } else if (gap === 'lacking' && hint.lacking) {
        info(hint.lacking.hint(path));
      }
    }
  }

  if (!libraryExists(tree, utilsRoot)) {
    info(`Creating utils library at ${utilsRoot}...`);

    tasks.push(
      await libraryGenerator(tree, {
        name: options.prefix
          ? `${options.prefix}/shared-utils`
          : 'shared-utils',
        directory: utilsRoot,
        addPlugin: true,
        unitTestRunner: options.unitTestRunner,
        // Named, not left to the default: the schema's `node` applies on the
        // command line only, and a programmatic call without it makes the
        // Vitest configuration fall back to `jsdom`. The kernel needs no DOM.
        testEnvironment: 'node',
        bundler: options.bundler,
        linter: options.linter,
        tags: `${LibraryScope.Shared},${LibraryType.Utils}`,
      }),
    );

    // The jest config `@nx/jest` writes is compiled against the library's
    // `tsconfig.json`, which names no types — TypeScript 6 (Nx 24) then finds no
    // `module` in it and the test target fails before a spec runs.
    applyJestConfigNodeTypes(tree, utilsRoot);
    // The sample spec goes below and `files/utils` brings none (ADR-0018).
    applyPassWithNoTests(tree, utilsRoot);

    tree.delete(`${utilsRoot}/src/lib/shared-utils.ts`);
    tree.delete(`${utilsRoot}/src/lib/shared-utils.spec.ts`);
    tree.write(`${utilsRoot}/src/index.ts`, '');
    generateFiles(
      tree,
      resolve(__dirname, 'files/utils'),
      utilsRoot,
      { prefix: options.prefix ?? '' },
      { overwriteStrategy: OverwriteStrategy.Overwrite },
    );
    lintEdits.push(
      addLintKeysOrReport(tree, utilsRoot, 'utils', options.linter),
    );
  } else {
    info(`Utils library already exists at ${utilsRoot}`);
  }

  if (!libraryExists(tree, infrastructureRoot)) {
    info(`Creating infrastructure library at ${infrastructureRoot}...`);

    tasks.push(
      await libraryGenerator(tree, {
        name: options.prefix
          ? `${options.prefix}/shared-infrastructure`
          : 'shared-infrastructure',
        directory: infrastructureRoot,
        addPlugin: true,
        unitTestRunner: options.unitTestRunner,
        // As for utils: `node`, or Vitest falls back to `jsdom`.
        testEnvironment: 'node',
        bundler: options.bundler,
        linter: options.linter,
        tags: `${LibraryScope.Shared},${LibraryType.Infrastructure}`,
      }),
    );

    applyJestConfigNodeTypes(tree, infrastructureRoot);

    const type = resolveLibraryModuleFormat(tree, infrastructureRoot);

    tree.delete(`${infrastructureRoot}/src/lib/shared-infrastructure.ts`);
    tree.delete(`${infrastructureRoot}/src/lib/shared-infrastructure.spec.ts`);
    // The transport adapter, its config port, its spec and the barrel that
    // exports the first two (TD-0005, TD-0016, TD-0025). The adapter
    // implements the port the contracts library declares, so it takes the
    // port's types and the `HttpInterceptor.$` token from that package; from
    // the kernel it takes the values `HttpError` and `interceptTransport`
    // (TD-0026, TD-0027).
    generateFiles(
      tree,
      resolve(__dirname, 'files/infrastructure'),
      infrastructureRoot,
      {
        esm: type === ModuleFormat.EsModule,
        prefix: options.prefix ?? '',
        contractsPackage,
      },
      { overwriteStrategy: OverwriteStrategy.Overwrite },
    );

    // A library without a test runner has no spec tsconfig and no test
    // target: the spec would be linted and built as a source file.
    if (options.unitTestRunner === 'none') {
      tree.delete(`${infrastructureRoot}/${FETCH_HTTP_TRANSPORT_ADAPTER_SPEC}`);
    }

    // Exactly what the generated files import (TD-0024): the adapter names
    // the port's types and the `HttpInterceptor.$` token of the contracts
    // library, the container's decorators, and `HttpError` and
    // `interceptTransport` of the kernel — values, so the kernel is declared
    // (TD-0026, TD-0027); the config port types its token with the kernel's
    // `ServiceToken`. The sibling library goes in through the workspace
    // protocol (TD-0017).
    declareDependencies(tree, infrastructureRoot, {
      [contractsPackage]: workspacePackageRange(tree),
      [INVERSIFY_PACKAGE]: inversifyVersion(tree),
      [CORE_PACKAGE]: coreVersion(tree),
    });
    // A contracts library of an earlier release is not rewritten, so it may
    // lack the port, or the interceptor, the adapter was just written against.
    const httpTransportInterface = `${contractsRoot}/${HTTP_TRANSPORT_INTERFACE}`;
    const transportGap = contractsPortGap(
      tree,
      contractsRoot,
      HTTP_TRANSPORT_PORT_HINT,
    );
    if (transportGap === 'missing') {
      warning(
        `${infrastructureRoot}/${FETCH_HTTP_TRANSPORT_ADAPTER} imports HttpTransport from ${contractsPackage}, which does not declare it: the library will not compile until ${httpTransportInterface} is added with the HttpTransport.$ and HttpInterceptor.$ tokens and exported from the barrel (TD-0016, TD-0027).`,
      );
    } else if (transportGap === 'lacking') {
      warning(
        `${infrastructureRoot}/${FETCH_HTTP_TRANSPORT_ADAPTER} imports HttpInterceptor from ${contractsPackage}, which does not declare it: the library will not compile until ${httpTransportInterface} adds the HttpInterceptor alias and the HttpInterceptor.$ token (TD-0027).`,
      );
    }
    // The same sequence a domain's `core` gets: `@injectable()`/`@inject()`
    // compile, the container's `exports`-only manifest resolves, and jest
    // compiles the container and the kernel, which the adapter loads as a
    // value, for its spec (ADR-0008, ADR-0011, TD-0027). Only this library's
    // own config names the kernel; the workspace preset names the container.
    applyDecoratorCompilerOptions(tree, infrastructureRoot);
    const installTransform = applyContainerJestTransform(
      tree,
      infrastructureRoot,
      { kernel: true },
    );
    if (installTransform) {
      tasks.push(installTransform);
    }
    lintEdits.push(
      addLintKeysOrReport(
        tree,
        infrastructureRoot,
        'infrastructure',
        options.linter,
      ),
    );
  } else {
    info(`Infrastructure library already exists at ${infrastructureRoot}`);

    // TD-0016: an existing library is not written to; one generated before
    // the transport adapter may take it by hand, or keep the transport it has.
    const adapter = `${infrastructureRoot}/${FETCH_HTTP_TRANSPORT_ADAPTER}`;
    if (!tree.exists(adapter)) {
      info(
        `Optional: add ${adapter} by hand (FetchHttpTransport, the HttpTransport of ${contractsPackage} over the global fetch) with ${infrastructureRoot}/${FETCH_HTTP_TRANSPORT_CONFIG_PORT} beside it, export both from the barrel and declare ${contractsPackage}, ${INVERSIFY_PACKAGE} and ${CORE_PACKAGE} in its package.json (TD-0005, TD-0016, TD-0025, TD-0027).`,
      );
    }
  }

  // TD-0020: the platform variants of `infrastructure` (every platform) and
  // `ui` (web and native). The base `infrastructure` library and its barrel are
  // never touched here — it re-exports no variant.
  let wrotePlatformProject = false;

  for (const platform of normalizePlatforms(options.platforms)) {
    if (
      await generateInfrastructurePlatform(
        tree,
        options,
        contractsRoot,
        platform,
        tasks,
        lintEdits,
      )
    ) {
      wrotePlatformProject = true;
    }

    if (
      platform !== 'node' &&
      (await generateUiPlatform(tree, options, platform, tasks, lintEdits))
    ) {
      wrotePlatformProject = true;
    }
  }

  // TD-0021: a run that wrote a `platform:*` project makes sure the three
  // platform constraints exist. Only adds, so a workspace's own extension of
  // an entry survives (ADR-0012).
  if (wrotePlatformProject) {
    extendBoundaryRule(tree, PLATFORM_DEP_CONSTRAINTS);
  }

  // The workspace needs the container the tokens are typed for and the kernel
  // the bus alias names — on the same terms as the domain generator: only when
  // it manages no version yet, so a pinned range is never bumped.
  const runtime = {
    ...inversifyRuntimeDependencies(tree),
    ...coreRuntimeDependencies(tree),
  };
  if (Object.keys(runtime).length > 0) {
    tasks.push(addDependenciesToPackageJson(tree, runtime, {}));
  }

  // TD-0028: a config that holds the keys needs the plugin declared at the
  // root and registered in the root config. Only adds: a declared range is
  // kept (ADR-0013), a registered plugin is left as written.
  const lintPluginTask = ensureLintPlugin(tree, lintEdits);
  if (lintPluginTask) {
    tasks.push(lintPluginTask);
  }

  // ADR-0033, TD-0007: each library this run created gets its layer's guide,
  // in a workspace whose root guide holds the generated section; the helper
  // writes nothing otherwise and keeps a guide's team text. Always an explicit
  // list: an omitted one would refresh the guides of libraries left alone.
  const createdProjects = [...getProjects(tree).keys()].filter(
    (name) => !existingProjects.has(name),
  );
  if (createdProjects.length > 0) {
    writeLibraryGuides(tree, createdProjects);
  }

  await formatFiles(tree);

  return runTasksInSerial(...tasks);
}

/** The requested platforms, unique and in the order given (TD-0020). */
function normalizePlatforms(
  platforms: PlatformOption[] | undefined,
): PlatformOption[] {
  return [...new Set(platforms ?? [])];
}

/** `<prefix>/shared-<base>`, or `shared-<base>` without a prefix. */
function sharedLibraryName(
  options: SharedKernelGeneratorSchema,
  base: string,
): string {
  return options.prefix ? `${options.prefix}/shared-${base}` : `shared-${base}`;
}

/**
 * Writes `<directory>/infrastructure-<platform>` (TD-0020): one business-agnostic
 * `ContainerModule` and a barrel that exports it. Returns whether the library
 * was created by this call; an existing one is left alone.
 */
async function generateInfrastructurePlatform(
  tree: Tree,
  options: SharedKernelGeneratorSchema,
  contractsRoot: string,
  platform: PlatformOption,
  tasks: GeneratorCallback[],
  lintEdits: LintConfigEdit[],
): Promise<boolean> {
  const root = `${options.directory}/infrastructure-${platform}`;
  const base = `infrastructure-${platform}`;

  if (libraryExists(tree, root)) {
    info(`Infrastructure library for ${platform} already exists at ${root}`);
    return false;
  }

  info(`Creating infrastructure library for ${platform} at ${root}...`);

  tasks.push(
    await libraryGenerator(tree, {
      name: sharedLibraryName(options, base),
      directory: root,
      addPlugin: true,
      unitTestRunner: options.unitTestRunner,
      // As for utils: `node`, or Vitest falls back to `jsdom`.
      testEnvironment: 'node',
      bundler: options.bundler,
      linter: options.linter,
      tags: `${LibraryScope.Shared},${LibraryType.Infrastructure},${libraryPlatformFromOption(platform)}`,
    }),
  );
  applyJestConfigNodeTypes(tree, root);

  const type = resolveLibraryModuleFormat(tree, root);
  // A module, its spec and the barrel (TD-0020, ADR-0018): the spec takes the
  // place of the deleted sample one, so no `passWithNoTests`.
  const runnerImport = moduleSpecRunnerImport(tree, root);

  tree.delete(`${root}/src/lib/shared-${base}.ts`);
  tree.delete(`${root}/src/lib/shared-${base}.spec.ts`);
  generateFiles(
    tree,
    resolve(__dirname, 'files/infrastructure-platform'),
    root,
    {
      platform,
      platformClassName: names(platform).className,
      contractsPackage: sharedLibraryName(options, 'contracts'),
      prefix: options.prefix ?? '',
      esm: type === ModuleFormat.EsModule,
      runnerImport: runnerImport ?? '',
    },
    { overwriteStrategy: OverwriteStrategy.Overwrite },
  );
  // A library without a test runner has no spec tsconfig and no test
  // target: the spec would be linted and built as a source file.
  if (runnerImport === undefined) {
    tree.delete(`${root}/src/lib/shared-${base}.module.spec.ts`);
  }

  // The module imports the container and nothing else, so that is the one
  // dependency `@nx/dependency-checks` expects declared (TD-0017).
  declareDependencies(tree, root, {
    [INVERSIFY_PACKAGE]: inversifyVersion(tree),
  });
  applyDecoratorCompilerOptions(tree, root);
  // A platform adapter may load the kernel as a value (`HttpError`), so its
  // spec needs the kernel compiled as well as the container (ADR-0008).
  const installTransform = applyContainerJestTransform(tree, root, {
    kernel: true,
  });
  if (installTransform) {
    tasks.push(installTransform);
  }

  applyPlatformLintRules(tree, options, root, platform);
  lintEdits.push(
    addLintKeysOrReport(tree, root, 'infrastructure', options.linter),
  );

  if (!libraryExists(tree, contractsRoot)) {
    warning(
      `No contracts library at ${contractsRoot}: the ports ${sharedLibraryName(options, base)} implements are declared there (TD-0005, TD-0020).`,
    );
  }

  return true;
}

/**
 * Writes `<directory>/ui-<platform>` for `web` or `native` (TD-0020): a design
 * system with an empty barrel, on `@nx/js` with no framework plugin; the web
 * one compiles against the DOM lib. Returns whether the library was created by
 * this call; an existing one is left alone.
 */
async function generateUiPlatform(
  tree: Tree,
  options: SharedKernelGeneratorSchema,
  platform: Exclude<PlatformOption, 'node'>,
  tasks: GeneratorCallback[],
  lintEdits: LintConfigEdit[],
): Promise<boolean> {
  const root = `${options.directory}/ui-${platform}`;
  const base = `ui-${platform}`;

  if (libraryExists(tree, root)) {
    info(`UI library for ${platform} already exists at ${root}`);
    return false;
  }

  info(`Creating UI library for ${platform} at ${root}...`);

  tasks.push(
    await libraryGenerator(tree, {
      name: sharedLibraryName(options, base),
      directory: root,
      addPlugin: true,
      unitTestRunner: options.unitTestRunner,
      // A web design system reads the DOM in its specs; a native one does not.
      testEnvironment: platform === 'web' ? 'jsdom' : 'node',
      bundler: options.bundler,
      linter: options.linter,
      tags: `${LibraryScope.Shared},${LibraryType.Ui},${libraryPlatformFromOption(platform)}`,
    }),
  );
  applyJestConfigNodeTypes(tree, root);
  // The sample spec goes below and `files/ui-platform` brings none (ADR-0018).
  applyPassWithNoTests(tree, root);

  tree.delete(`${root}/src/lib/shared-${base}.ts`);
  tree.delete(`${root}/src/lib/shared-${base}.spec.ts`);
  tree.write(`${root}/src/index.ts`, '');
  generateFiles(
    tree,
    resolve(__dirname, 'files/ui-platform'),
    root,
    { platform, prefix: options.prefix ?? '' },
    { overwriteStrategy: OverwriteStrategy.Overwrite },
  );

  if (platform === 'web') {
    addDomLibToTsConfig(tree, root);
  }

  applyPlatformLintRules(tree, options, root, platform);
  lintEdits.push(addLintKeysOrReport(tree, root, 'ui', options.linter));

  return true;
}

/**
 * Writes the TD-0021 `node:*` block into the ESLint config of a freshly created
 * `platform:web` or `platform:native` library; warns when an ESLint run left
 * the library without a config the block could go into.
 */
function applyPlatformLintRules(
  tree: Tree,
  options: SharedKernelGeneratorSchema,
  root: string,
  platform: PlatformOption,
): void {
  if (platform !== 'node') {
    applyNodeBuiltinsBlockOrWarn(tree, root, options.linter);
  }
}

/**
 * Adds the `@tactical-ddd/*` keys of `layer` to the library at `root` (TD-0028)
 * and reports what it could not do: a missing config, when the run asked for
 * ESLint, and the keys left as the workspace wrote them.
 */
function addLintKeysOrReport(
  tree: Tree,
  root: string,
  layer: LintLayer,
  linter: SharedKernelGeneratorSchema['linter'],
): LintConfigEdit {
  const edit = addLayerRuleKeys(tree, root, layer);
  if (edit.status === 'no-config') {
    if (linter === 'eslint') {
      warning(edit.warning);
    }
  } else if (edit.skipped.length > 0) {
    info(`${root}: kept ${edit.skipped.join(', ')} as written (TD-0028).`);
  }
  return edit;
}

/**
 * When some config of `edits` holds the keys, declares the lint plugin in the
 * root `devDependencies` (unless the workspace already does) and registers it
 * in the root ESLint config (TD-0028). Returns the install task, if any.
 */
function ensureLintPlugin(
  tree: Tree,
  edits: readonly LintConfigEdit[],
): GeneratorCallback | undefined {
  if (edits.every((edit) => edit.status === 'no-config')) {
    return undefined;
  }

  const registered = registerTacticalPlugin(tree);
  if (registered.status === 'no-config') {
    warning(registered.warning);
  }

  const plugin = eslintPluginDevDependencies(tree);
  return Object.keys(plugin).length > 0
    ? addDependenciesToPackageJson(tree, {}, plugin)
    : undefined;
}

export default sharedKernelGenerator;
