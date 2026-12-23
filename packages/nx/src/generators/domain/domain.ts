import {
  addDependenciesToPackageJson,
  ensurePackage,
  formatFiles,
  generateFiles,
  getProjects,
  names,
  NX_VERSION,
  OverwriteStrategy,
  runTasksInSerial,
  type GeneratorCallback,
  type Tree,
} from '@nx/devkit';
import { libraryGenerator as jsLibraryGenerator } from '@nx/js';
import { resolve } from 'path';

import type { DomainGeneratorSchema } from './schema';
import { libraryExists } from '../../utils/library-exist';
import {
  applyCleanArchitectureBoundaries,
  applyNodeBuiltinsBlockOrWarn,
} from '../../utils/eslint-module-boundaries';
import { info, warning } from '../../utils/logger';
import {
  addLayerRuleKeys,
  registerTacticalPlugin,
  type LintConfigEdit,
} from '../../utils/eslint-lint-rules';
import { eslintPluginDevDependencies } from '../../utils/eslint-plugin-runtime';
import type { LintLayer } from '../../utils/lint-rules';
import {
  LibraryPlatform,
  libraryPlatformFromOption,
  LibraryScope,
  LibraryType,
  ModuleFormat,
  PlatformOption,
  platformOptionFromLibrary,
} from '../../types';
import { platformFromPreset } from '../../utils/classify-app-platform';
import {
  applyPortsDepConstraints,
  domainDepConstraint,
  PLATFORM_DEP_CONSTRAINTS,
  extendBoundaryRule,
} from '../init/module-boundaries';
import { resolveLibraryModuleFormat } from '../../utils/resolve-module-format';
import {
  reactNativeRuntimeDependencies,
  reactTypesDependencies,
  reactRuntimeDependencies,
} from '../../utils/react-runtime';
import { jestEnvironmentDependencies } from '../../utils/jest-environment';
import {
  CORE_PACKAGE,
  coreRuntimeDependencies,
  coreVersion,
} from '../../utils/core-runtime';
import {
  INVERSIFY_PACKAGE,
  inversifyRuntimeDependencies,
  inversifyVersion,
} from '../../utils/inversify-runtime';
import {
  bindingsPackage,
  bindingsRuntimeDependencies,
  bindingsVersion,
} from '../../utils/bindings-runtime';
import {
  applyDecoratorCompilerOptions,
  applyExportsAwareResolution,
} from '../../utils/decorator-compiler-options';
import { applyContainerJestTransform } from '../../utils/jest-container-transform';
import { litRuntimeDependencies } from '../../utils/lit-runtime';
import { applyJestConfigNodeTypes } from '../../utils/jest-config-types';
import { applyPassWithNoTests } from '../../utils/pass-with-no-tests';
import { moduleSpecRunnerImport } from '../../utils/module-spec';
import { declareDependencies } from '../../utils/declare-dependencies';
import { addDomLibToTsConfig } from '../../utils/dom-lib';
import { workspacePackageRange } from '../../utils/workspace-package-range';
import { writeLibraryGuides } from '../agents-context-sync/agents-context-sync';

/** Conventional location of the shared kernel's contracts library. */
const SHARED_CONTRACTS_ROOT = 'libs/shared/contracts';

/**
 * The options after `--platform=preset` (the prompt's "use the preset's
 * platform" answer) is folded into an omitted `--platform`.
 */
type NormalizedDomainOptions = Omit<DomainGeneratorSchema, 'platform'> & {
  platform?: PlatformOption;
};

/** The layers whose library is bound to a platform (TD-0020). */
type PlatformLayer = 'ui' | 'features' | 'infrastructure';

const LIBRARY_TYPE_BY_PLATFORM_LAYER: Record<PlatformLayer, LibraryType> = {
  ui: LibraryType.Ui,
  features: LibraryType.Features,
  infrastructure: LibraryType.Infrastructure,
};

/**
 * Scaffolds the libraries of bounded context `name` (CLAUDE.md §7.2) with its
 * tags and boundaries.
 */
export async function domainGenerator(
  tree: Tree,
  schema: DomainGeneratorSchema,
): Promise<GeneratorCallback> {
  const options = normalizeOptions(schema);
  assertDomainName(options.name);

  // TD-0020: validated before anything is written, so a rejected run leaves
  // the tree as it found it.
  //
  // The effective platform tags this run's ui/features: an unsuffixed library
  // carries the preset's, a suffixed one (`--platform`) the option's. `none`
  // without `--platform` writes no framework code, so it writes no platform
  // tag.
  const platform = resolvePlatform(options);
  // ADR-0033: the projects that exist before this run, so the libraries it
  // creates — and only those — get a library guide at the end.
  const existingProjects = new Set(getProjects(tree).keys());
  const platformTagSuffix = platform ? `,${platform}` : '';
  let wrotePlatformProject = false;

  // Implicit existence check (CLAUDE.md 7.3.1): domain libraries depend on the
  // shared kernel, so warn if it has not been generated yet rather than
  // producing libraries whose boundary constraints reference tags nothing
  // carries.
  if (!libraryExists(tree, SHARED_CONTRACTS_ROOT)) {
    warning(
      `Shared kernel not found at ${SHARED_CONTRACTS_ROOT}. Run \`nx g @tactical-ddd/nx:init\` (or the \`shared-kernel\` generator) first so domain libraries can depend on the shared contracts.`,
    );
  }

  const contractsRoot = `${options.directory}/contracts`;
  const coreRoot = `${options.directory}/core`;
  // ADR-0005: the suffix follows the option, never what the tree holds.
  const uiRoot = layerRoot(options, 'ui', options.platform);
  const featuresRoot = layerRoot(options, 'features', options.platform);
  // TD-0020: a context has no unsuffixed `infrastructure`, so its suffix is
  // the effective platform, whether `--platform` or the preset named it.
  const infrastructurePlatform = platform
    ? platformOptionFromLibrary(platform)
    : undefined;
  const infrastructureRoot = layerRoot(
    options,
    'infrastructure',
    infrastructurePlatform,
  );
  const infrastructureName = layerName(
    options,
    'infrastructure',
    infrastructurePlatform,
  );
  // TD-0024: one `ports` library per context, platform-neutral, so neither its
  // root nor its name ever takes a platform suffix.
  const portsRoot = `${options.directory}/ports`;
  const portsPackage = layerName(options, 'ports');
  const domainTag = `domain:${options.name}`;
  const domainNames = names(options.name);
  const facadeDomainInterfaceVariants = names(`${options.name}Facade`);
  const contractsPackage = layerName(options, 'contracts');

  // Decided once, before anything is written: a run that writes
  // `infrastructure-<platform>` brings the context's `ports` library with it
  // (ADR-0007), and the TD-0020 "Skipped" warning is logged a single time. The
  // check reads the infrastructure root and the projects' tags, which no
  // earlier step of this run changes.
  const writesInfrastructure = Boolean(
    platform &&
    infrastructurePlatform &&
    shouldCreatePlatformLayer(
      tree,
      options,
      'infrastructure',
      { root: infrastructureRoot, name: infrastructureName },
      platform,
    ),
  );
  let createdPorts = false;

  // Install callbacks from the delegated library generators — returned to Nx so
  // the packages backing the inferred plugins (`@nx/eslint`, `@nx/jest`) the
  // libraries register via `addPlugin` get installed.
  const tasks: GeneratorCallback[] = [];

  // TD-0028: what each library this run creates got of its layer's
  // `@tactical-ddd/*` keys. Libraries that already existed are left alone.
  const lintEdits: LintConfigEdit[] = [];
  const addLintKeys = (root: string, layer: LintLayer): void => {
    lintEdits.push(addLintKeysOrReport(tree, root, layer, options.linter));
  };

  // `core` and the framework `features` scaffolding import the context's
  // `<Name>Facade` from `contracts`, so a run that writes either brings the
  // contracts library along when the context has none, as `infrastructure`
  // brings `ports` (CLAUDE §3: a generator composes what it needs; TD-0007).
  const writesFacadeConsumer =
    (options.layers.includes('core') && !libraryExists(tree, coreRoot)) ||
    (options.layers.includes('features') &&
      featuresTemplateGroup(options) !== undefined &&
      !libraryExists(tree, featuresRoot));

  if (
    !libraryExists(tree, contractsRoot) &&
    (options.layers.includes('contracts') || writesFacadeConsumer)
  ) {
    if (!options.layers.includes('contracts')) {
      info(
        `Creating ${contractsRoot}: the ${options.name} context has no contracts library, and the facade the run writes is declared there (TD-0002).`,
      );
    }
    tasks.push(
      await jsLibraryGenerator(tree, {
        name: layerName(options, 'contracts'),
        directory: contractsRoot,
        addPlugin: true,
        unitTestRunner: 'none',
        bundler: options.bundler,
        linter: options.linter,
        tags: `${LibraryScope.Domain},${domainTag},${LibraryType.Contracts}`,
      }),
    );

    const type = resolveLibraryModuleFormat(tree, contractsRoot);

    tree.delete(`${contractsRoot}/src/lib/${options.name}-contracts.ts`);
    tree.write(`${contractsRoot}/src/index.ts`, '');
    generateFiles(
      tree,
      resolve(__dirname, 'files/contracts'),
      contractsRoot,
      {
        name: options.name,
        interfaceName: facadeDomainInterfaceVariants.className,
        // The context that owns the facade token prefixes its key (TD-0017).
        tokenOwner: options.name,
        esm: type === ModuleFormat.EsModule,
      },
      { overwriteStrategy: OverwriteStrategy.Overwrite },
    );

    // The facade type is declared through `Facade` from the runtime kernel, so
    // the contracts library depends on it — a type-only import, but
    // `@nx/dependency-checks` counts it all the same. The same holds for the
    // `ServiceToken` cast on the token (TD-0017), from the same kernel, so
    // nothing here imports the container. At the version the workspace
    // already uses, when it has one.
    declareDependencies(tree, contractsRoot, {
      [CORE_PACKAGE]: coreVersion(tree),
    });
    // Type-only or not, the import has to resolve: the classic `node`
    // resolution an integrated workspace inherits cannot find the container's
    // `exports`-only manifest (TS2307).
    applyExportsAwareResolution(tree, contractsRoot);
    // TD-0021: `contracts` is imported on every platform and carries no
    // platform tag, so it never reaches for a Node.js built-in.
    applyNodeBuiltinsBlockOrWarn(tree, contractsRoot, options.linter);
    addLintKeys(contractsRoot, 'contracts');
  }

  // The context's ports library (TD-0024), built like `contracts`: asked for
  // by name, or brought along by the `infrastructure-<platform>` library this
  // run writes, which has no other place to take its ports from (ADR-0007).
  if (
    !libraryExists(tree, portsRoot) &&
    (options.layers.includes('ports') || writesInfrastructure)
  ) {
    tasks.push(
      await jsLibraryGenerator(tree, {
        name: portsPackage,
        directory: portsRoot,
        addPlugin: true,
        // No class, no function, so nothing to test (TD-0024).
        unitTestRunner: 'none',
        bundler: options.bundler,
        linter: options.linter,
        // Never a `platform:*` tag, whatever `--platform` says: both sides of
        // a port, on every platform, import this one library.
        tags: `${LibraryScope.Domain},${domainTag},${LibraryType.Ports}`,
      }),
    );

    // No template port: a port no adapter implements is not one. The barrel
    // stays empty until the first `<x>.port.ts` is written by hand.
    tree.delete(`${portsRoot}/src/lib/${options.name}-ports.ts`);
    tree.write(`${portsRoot}/src/index.ts`, '');

    // Nothing is declared in its `package.json`: an empty barrel imports
    // nothing, and `@nx/dependency-checks` reports a declared package no
    // source file imports (ADR-0007). The first port casts its token to the
    // kernel's `ServiceToken` (TD-0017) and the port generator declares
    // `@tactical-ddd/core` with it. That type-only import still has to
    // resolve, as for contracts.
    applyExportsAwareResolution(tree, portsRoot);
    // TD-0021: `ports` is imported on every platform, so it never reaches for
    // a Node.js built-in.
    applyNodeBuiltinsBlockOrWarn(tree, portsRoot, options.linter);
    addLintKeys(portsRoot, 'ports');

    createdPorts = true;
  }

  if (!libraryExists(tree, coreRoot) && options.layers.includes('core')) {
    tasks.push(
      await jsLibraryGenerator(tree, {
        name: layerName(options, 'core'),
        directory: coreRoot,
        addPlugin: true,
        unitTestRunner: options.unitTestRunner,
        // Named, not left to the default: the schema's `node` applies on the
        // command line only, and a programmatic call without it makes the
        // Vitest configuration fall back to `jsdom`. The rules of a domain
        // run without a DOM.
        testEnvironment: 'node',
        bundler: options.bundler,
        linter: options.linter,
        tags: `${LibraryScope.Domain},${domainTag},${LibraryType.Core}`,
      }),
    );

    // The jest config `@nx/jest` writes is compiled against the library's
    // `tsconfig.json`, which names no types — TypeScript 6 (Nx 24) then finds no
    // `module` in it and the test target fails before a spec runs.
    applyJestConfigNodeTypes(tree, coreRoot);

    const type = resolveLibraryModuleFormat(tree, coreRoot);
    // The sample spec goes below; `files/core` brings the module's spec in its
    // place, so the library needs no `passWithNoTests` (ADR-0018).
    const runnerImport = moduleSpecRunnerImport(tree, coreRoot);

    tree.delete(`${coreRoot}/src/lib/${options.name}-core.ts`);
    tree.delete(`${coreRoot}/src/lib/${options.name}-core.spec.ts`);
    tree.write(`${coreRoot}/src/index.ts`, '');

    // Scaffold the default Clean Architecture layer folders (domain,
    // application, infrastructure — each kept in git via a `.gitkeep`) and lock
    // down imports between them: domain ⊀ application/infrastructure, and
    // application ⊀ infrastructure (the implementation is wired via DI at the
    // composition root, not imported across layers). The container module and
    // the start hook (TD-0017) sit next to the layer folders, outside both
    // overrides: it is the one file allowed to name a port and its adapter.
    generateFiles(
      tree,
      resolve(__dirname, 'files/core'),
      coreRoot,
      {
        name: options.name,
        className: domainNames.className,
        propertyName: domainNames.propertyName,
        interfaceName: facadeDomainInterfaceVariants.className,
        // Full package name of this domain's contracts library, so the facade's
        // import resolves with or without an organization prefix.
        contractsPackage,
        esm: type === ModuleFormat.EsModule,
        runnerImport: runnerImport ?? '',
      },
      { overwriteStrategy: OverwriteStrategy.Overwrite },
    );
    // A library without a test runner has no spec tsconfig and no test
    // target: the spec would be linted and built as a source file.
    if (runnerImport === undefined) {
      tree.delete(`${coreRoot}/src/lib/${options.name}-core.module.spec.ts`);
    }

    // The generated facade imports the domain's contracts package, so declare it
    // as a dependency — otherwise `@nx/dependency-checks` flags the core library
    // for using a package missing from its `package.json`. A sibling library is
    // linked, not published, so it is declared through the workspace protocol.
    // The facade implementation types its methods with `Command`, so the core
    // library declares the kernel too; the module and the `@injectable()`
    // facade import the container. The context's ports library is not
    // declared: no generated file of core imports it, so the first use case
    // that injects a port gets the declaration from `nx lint --fix` (TD-0024,
    // ADR-0007).
    declareDependencies(tree, coreRoot, {
      [contractsPackage]: workspacePackageRange(tree),
      [CORE_PACKAGE]: coreVersion(tree),
      [INVERSIFY_PACKAGE]: inversifyVersion(tree),
    });
    applyDecoratorCompilerOptions(tree, coreRoot);
    // An entity, a resolver or an `instanceof HttpError` loads the kernel as a
    // value, and the kernel ships ESM only like the container, so a spec of
    // such a class needs both compiled (ADR-0008).
    const installTransform = applyContainerJestTransform(tree, coreRoot, {
      kernel: true,
    });
    if (installTransform) {
      tasks.push(installTransform);
    }

    applyCleanArchitectureBoundaries(tree, coreRoot);
    // TD-0021: `core` runs on every platform the context has, so it never
    // reaches for a Node.js built-in. After the layering overrides, which set
    // `no-restricted-imports` themselves and get `node:*` joined to their own
    // patterns (TD-0004 stays, the built-ins are added).
    applyNodeBuiltinsBlockOrWarn(tree, coreRoot, options.linter);
    addLintKeys(coreRoot, 'core');
  }

  if (
    shouldCreatePlatformLayer(
      tree,
      options,
      'ui',
      { root: uiRoot, name: layerName(options, 'ui', options.platform) },
      platform,
    )
  ) {
    tasks.push(
      await generateLayerLibrary(tree, options, {
        root: uiRoot,
        name: layerName(options, 'ui', options.platform),
        tags: `${LibraryScope.Domain},${domainTag},${LibraryType.Ui}${platformTagSuffix}`,
        platform,
      }),
    );
    applyJestConfigNodeTypes(tree, uiRoot);
    if (applyPlatformLintRules(tree, options, uiRoot, platform)) {
      wrotePlatformProject = true;
    }
    addLintKeys(uiRoot, 'ui');
  }

  if (
    shouldCreatePlatformLayer(
      tree,
      options,
      'features',
      {
        root: featuresRoot,
        name: layerName(options, 'features', options.platform),
      },
      platform,
    )
  ) {
    tasks.push(
      await generateLayerLibrary(tree, options, {
        root: featuresRoot,
        name: layerName(options, 'features', options.platform),
        tags: `${LibraryScope.Domain},${domainTag},${LibraryType.Features}${platformTagSuffix}`,
        platform,
      }),
    );
    applyJestConfigNodeTypes(tree, featuresRoot);
    if (applyPlatformLintRules(tree, options, featuresRoot, platform)) {
      wrotePlatformProject = true;
    }
    addLintKeys(featuresRoot, 'features');

    const installTransform = scaffoldFeatures(tree, options, {
      root: featuresRoot,
      baseName: layerBaseName(options, 'features', options.platform),
      contractsPackage,
      contractsRoot,
      interfaceName: facadeDomainInterfaceVariants.className,
      className: domainNames.className,
      propertyName: domainNames.propertyName,
    });
    if (installTransform) {
      tasks.push(installTransform);
    }
  }

  // `writesInfrastructure` already holds both; named again so the compiler
  // narrows them inside the step.
  if (writesInfrastructure && platform && infrastructurePlatform) {
    tasks.push(
      await jsLibraryGenerator(tree, {
        name: infrastructureName,
        directory: infrastructureRoot,
        addPlugin: true,
        unitTestRunner: options.unitTestRunner,
        // As for core: the schema's `node` applies on the command line only.
        testEnvironment: 'node',
        bundler: options.bundler,
        linter: options.linter,
        tags: `${LibraryScope.Domain},${domainTag},${LibraryType.Infrastructure},${platform}`,
      }),
    );
    applyJestConfigNodeTypes(tree, infrastructureRoot);

    const type = resolveLibraryModuleFormat(tree, infrastructureRoot);
    // A module, its spec and the barrel (TD-0020, ADR-0018).
    const runnerImport = moduleSpecRunnerImport(tree, infrastructureRoot);
    const sample = layerBaseName(
      options,
      'infrastructure',
      infrastructurePlatform,
    );

    tree.delete(`${infrastructureRoot}/src/lib/${sample}.ts`);
    tree.delete(`${infrastructureRoot}/src/lib/${sample}.spec.ts`);
    tree.write(`${infrastructureRoot}/src/index.ts`, '');

    // One `ContainerModule` and a barrel that exports it (TD-0020, TD-0023).
    // The module binds nothing yet and imports neither `core` (TD-0018) nor the
    // ports library: the adapters that will implement its ports bring that
    // import with them (TD-0024).
    generateFiles(
      tree,
      resolve(__dirname, 'files/infrastructure'),
      infrastructureRoot,
      {
        name: options.name,
        propertyName: domainNames.propertyName,
        platform: infrastructurePlatform,
        platformClassName: names(infrastructurePlatform).className,
        portsPackage,
        corePackage: layerName(options, 'core'),
        esm: type === ModuleFormat.EsModule,
        runnerImport: runnerImport ?? '',
      },
      { overwriteStrategy: OverwriteStrategy.Overwrite },
    );
    if (runnerImport === undefined) {
      tree.delete(
        `${infrastructureRoot}/src/lib/${options.name}-infrastructure-${infrastructurePlatform}.module.spec.ts`,
      );
    }

    // The module imports the container (TD-0017) and nothing else, so the
    // container is all the library declares. The ports library — the sibling
    // every adapter here implements a port of, created by this run when the
    // context had none — is declared by `nx lint --fix` with the first
    // adapter that imports it (TD-0024, ADR-0007), as `contracts` is.
    declareDependencies(tree, infrastructureRoot, {
      [INVERSIFY_PACKAGE]: inversifyVersion(tree),
    });
    applyDecoratorCompilerOptions(tree, infrastructureRoot);
    // An adapter may load the kernel as a value (`HttpError`, a `Loadable`
    // constructor), so its spec needs the kernel compiled too (ADR-0008).
    const installTransform = applyContainerJestTransform(
      tree,
      infrastructureRoot,
      { kernel: true },
    );
    if (installTransform) {
      tasks.push(installTransform);
    }

    if (applyPlatformLintRules(tree, options, infrastructureRoot, platform)) {
      wrotePlatformProject = true;
    }
    addLintKeys(infrastructureRoot, 'infrastructure');

    // Checked after the contracts step, so a contracts library this run
    // created counts.
    if (!libraryExists(tree, contractsRoot)) {
      warning(
        `No contracts library at ${contractsRoot}: the ports ${infrastructureName} implements are declared in ${portsPackage} as ports/src/lib/<x>.port.ts and carry only types from the contracts (TD-0024, TD-0025). Run domain with --layers=contracts.`,
      );
    }
  }

  // A framework layer (ui/features) needs its runtime present. For the React
  // presets we add it centrally — every half at one specifier, and only when the
  // workspace manages none yet — mirroring the `init` generator; the delegated
  // library generator was told to skip it above so it can't introduce a skewed
  // runtime. React web pulls in `react`/`react-dom`; React Native pulls in
  // `react`/`react-native` (no `react-dom` — it renders to native views, not the
  // DOM).
  //
  // The `vue` preset is absent on purpose: `@nx/vue:library` runs without
  // `skipPackageJson` (see `generateLayerLibrary`) and declares `vue` itself,
  // keeping an existing version, so adding it here would be redundant.
  //
  // The `lit` preset has no framework generator to do that: its layers come
  // from `@nx/js`, which knows nothing about Lit, so `lit` and `@lit/context`
  // are added here, on the same only-when-absent terms.
  // The facade templates are written against the runtime kernel (`Facade`,
  // `Command`), so the workspace needs it installed. Added on the same terms as
  // the framework runtimes: only when the workspace manages no version yet, so a
  // pin already in place is never bumped.
  if (options.layers.includes('contracts') || options.layers.includes('core')) {
    const kernel = coreRuntimeDependencies(tree);

    if (Object.keys(kernel).length > 0) {
      tasks.push(addDependenciesToPackageJson(tree, kernel, {}));
    }
  }

  // The token cast (contracts, and the first port a `ports` library will
  // hold), the `@injectable()` facade, the core, features and infrastructure
  // modules are all written against the container (TD-0017); `infrastructure`
  // covers the ports library it brings along. The workspace gets the package
  // even for a ports-only run, whose library declares nothing yet, so that
  // first port's import resolves. Same terms as the kernel: added only when
  // the workspace manages no version yet,
  // so a pinned range is never bumped (a range below the supported major is
  // reported, not rewritten).
  if (
    options.layers.includes('contracts') ||
    options.layers.includes('core') ||
    options.layers.includes('ports') ||
    options.layers.includes('infrastructure') ||
    (options.layers.includes('features') && featuresTemplateGroup(options))
  ) {
    const container = inversifyRuntimeDependencies(tree);

    if (Object.keys(container).length > 0) {
      tasks.push(addDependenciesToPackageJson(tree, container, {}));
    }
  }

  // The generated `use<Name>Facade` hook/composable is built on the bindings
  // package of the preset, so the workspace needs it — at the plugin's own
  // version (the packages release in lockstep) and only when absent, so a pin
  // `init` or the user already wrote is never bumped.
  if (options.layers.includes('features')) {
    const bindings = bindingsRuntimeDependencies(tree, options.preset);

    if (Object.keys(bindings).length > 0) {
      tasks.push(addDependenciesToPackageJson(tree, bindings, {}));
    }
  }

  if (options.layers.includes('ui') || options.layers.includes('features')) {
    const runtime =
      options.preset === 'react'
        ? reactRuntimeDependencies(tree)
        : options.preset === 'react-native'
          ? reactNativeRuntimeDependencies(tree)
          : options.preset === 'lit'
            ? litRuntimeDependencies(tree)
            : {};

    if (Object.keys(runtime).length > 0) {
      tasks.push(addDependenciesToPackageJson(tree, runtime, {}));
    }

    // A `.tsx` the React generators write type-checks only with React's types,
    // which `skipPackageJson` keeps them from declaring.
    if (options.preset === 'react' || options.preset === 'react-native') {
      const types = reactTypesDependencies(tree);

      if (Object.keys(types).length > 0) {
        tasks.push(addDependenciesToPackageJson(tree, {}, types));
      }
    }

    // The React library's jest config runs in jsdom, and `skipPackageJson`
    // keeps `@nx/jest` from declaring the environment.
    if (options.preset === 'react' && options.unitTestRunner === 'jest') {
      const environment = jestEnvironmentDependencies(tree, 'jsdom');

      if (Object.keys(environment).length > 0) {
        tasks.push(addDependenciesToPackageJson(tree, {}, environment));
      }
    }

    const lintPlugins = reactLintDependencies(tree, options);

    if (Object.keys(lintPlugins).length > 0) {
      // `keepExistingVersions`: a plugin the workspace already manages stays at
      // its version.
      tasks.push(
        addDependenciesToPackageJson(tree, {}, lintPlugins, undefined, true),
      );
    }
  }

  // TD-0028: a config that holds the keys needs the plugin declared at the
  // root and registered in the root config. Only adds: a declared range is
  // kept (ADR-0013), a registered plugin is left as written.
  const lintPluginTask = ensureLintPlugin(tree, lintEdits);
  if (lintPluginTask) {
    tasks.push(lintPluginTask);
  }

  // Silo this domain: per-domain constraints are what actually prevent
  // cross-domain imports (a static `domain:*` rule cannot — Nx glob-matches the
  // target tags, so it would let `domain:auth` import `domain:payments`).
  //
  // A `domain:<name>` library may depend on its own domain, the shared kernel,
  // and the *public contracts* of any other domain (`type:contracts`) — the
  // published-language pattern: a domain depends on another domain's
  // abstraction, never its implementation (`core`/`ui`/`features`/
  // `infrastructure`), which stays hidden behind DI wired up in the composition
  // root. TD-0021: a run that wrote a `platform:*` project also makes sure the
  // three platform constraints exist. Only adds (ADR-0012): tags and keys the
  // workspace put on these entries survive; a root config without the rule
  // gets the full baseline table. No-op (with a warning) when there is no
  // ESLint config.
  const boundariesApplied = extendBoundaryRule(tree, [
    domainDepConstraint(options.name),
    ...(wrotePlatformProject ? PLATFORM_DEP_CONSTRAINTS : []),
  ]);

  // TD-0024: a run that created the ports library makes sure the root config
  // lets `type:core`, `type:infrastructure`, `type:testing` and `type:app`
  // reach `type:ports`, through the append-only edit the 0.6.0 migration uses
  // (ADR-0007) — a workspace initialised before `type:ports` existed lints
  // green, and its own extensions of those entries survive. After the merge
  // above, which creates the rule when it is missing; skipped when that merge
  // found no ESLint config, which it has already reported.
  if (createdPorts && boundariesApplied) {
    applyPortsDepConstraints(tree);
  }

  // ADR-0033, TD-0007: each library this run created gets its layer's guide,
  // in a workspace whose root guide holds the generated section; the helper
  // writes nothing otherwise and keeps a guide's team text.
  writeCreatedLibraryGuides(tree, existingProjects);

  await formatFiles(tree);

  return runTasksInSerial(...tasks);
}

/**
 * Writes the library guides of the projects added since `existingProjects`
 * was taken (ADR-0033). Always an explicit list: an omitted one would refresh
 * the guides of libraries this run did not create.
 */
function writeCreatedLibraryGuides(
  tree: Tree,
  existingProjects: ReadonlySet<string>,
): void {
  const createdProjects = [...getProjects(tree).keys()].filter(
    (name) => !existingProjects.has(name),
  );

  if (createdProjects.length > 0) {
    writeLibraryGuides(tree, createdProjects);
  }
}

/**
 * `--platform=preset` means the same as an omitted `--platform`: the preset's
 * platform and the unsuffixed ui/features libraries (TD-0020). The value
 * exists so an interactive run, which Nx always prompts, can choose it.
 */
/**
 * A context name in kebab-case: it becomes the `domain:<name>` tag, library
 * paths and the owner prefix of every token key (TD-0017), written inside a
 * string literal of the generated code, so no quote, backslash, dot, slash or
 * space gets through.
 */
const DOMAIN_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/** Rejects a `name` that is not a kebab-case context name, before any write. */
function assertDomainName(name: string): void {
  if (!DOMAIN_NAME.test(name)) {
    throw new Error(
      `"${name}" is not a valid domain name: use lowercase letters and ` +
        `digits in kebab-case, e.g. orders or order-fulfilment.`,
    );
  }
}

function normalizeOptions(
  schema: DomainGeneratorSchema,
): NormalizedDomainOptions {
  // No bundler by default, like the shared kernel `init` creates (ADR-0037):
  // a context's libraries are internal and built by the application. Applied
  // here too, since a programmatic call skips the schema default and
  // `@nx/js:library` would otherwise fall back to tsc.
  const { platform, bundler = 'none', ...rest } = schema;
  return platform === 'preset'
    ? { ...rest, bundler }
    : { ...rest, bundler, platform };
}

/**
 * The effective platform of this run (TD-0020): `--platform`, else the
 * preset's. Throws, naming TD-0020, when `--platform` contradicts the preset
 * in a run that writes `ui` or `features` (`react`, `vue`, `lit` build for
 * web; `react-native` for native) or when the
 * `infrastructure` layer is asked for with no effective platform.
 */
function resolvePlatform(
  options: NormalizedDomainOptions,
): LibraryPlatform | undefined {
  const presetPlatform = platformFromPreset(options.preset);
  const explicit = options.platform
    ? libraryPlatformFromOption(options.platform)
    : undefined;

  // The preset decides only the framework of `ui` and `features`: a run that
  // writes neither (`--layers=infrastructure --platform=node` in a
  // react-native workspace) cannot contradict it.
  const writesPresetLayers = options.layers.some(
    (layer) => layer === 'ui' || layer === 'features',
  );

  if (
    explicit &&
    presetPlatform &&
    explicit !== presetPlatform &&
    writesPresetLayers
  ) {
    throw new Error(
      `--platform=${options.platform} contradicts --preset=${options.preset}, which builds for ${presetPlatform} (TD-0020).`,
    );
  }

  const effective = explicit ?? presetPlatform;

  if (options.layers.includes('infrastructure') && !effective) {
    throw new Error(
      'The infrastructure layer needs a platform: pass --platform=node|web|native (TD-0020).',
    );
  }

  return effective;
}

/**
 * Whether this run creates its `ui`, `features` or `infrastructure-<platform>`
 * library at `library.root` (TD-0020):
 * not when the layer was not asked for, nor when the library already exists
 * there (a re-run only adds what is missing). Not either when another project
 * of the context already is that layer's library for the effective platform —
 * a context has at most one library per layer and platform — which is skipped
 * with a warning naming TD-0020 instead of writing a second one.
 */
function shouldCreatePlatformLayer(
  tree: Tree,
  options: NormalizedDomainOptions,
  layer: PlatformLayer,
  library: { root: string; name: string },
  platform: LibraryPlatform | undefined,
): boolean {
  if (!options.layers.includes(layer) || libraryExists(tree, library.root)) {
    return false;
  }

  const existing = platform
    ? findPlatformLibrary(tree, options.name, layer, platform)
    : undefined;

  if (existing) {
    warning(
      `Skipped ${library.name}: ${existing.project} (${existing.root}) is already the ${platform} ${layer} library of ${options.name}; a context has at most one library per layer and platform (TD-0020).`,
    );
    return false;
  }

  return true;
}

/**
 * The project already tagged as the `<layer>` library of context `name` for
 * `platform` (`domain:<name>`, `type:<layer>`, `platform:<p>`), read from the
 * project configurations so a hand-made library counts as well as a generated
 * one, wherever it lives. It enforces "at most one library per context, layer
 * and platform" (TD-0020) and decides only whether to skip a layer; it never
 * chooses the suffix, which follows `--platform` alone for ui and features
 * (ADR-0005) and the effective platform for infrastructure.
 */
function findPlatformLibrary(
  tree: Tree,
  name: string,
  layer: PlatformLayer,
  platform: LibraryPlatform,
): { project: string; root: string } | undefined {
  const typeTag = LIBRARY_TYPE_BY_PLATFORM_LAYER[layer];

  for (const [project, config] of getProjects(tree)) {
    const tags = config.tags ?? [];

    if (
      tags.includes(`domain:${name}`) &&
      tags.includes(typeTag) &&
      tags.includes(platform)
    ) {
      return { project, root: config.root };
    }
  }

  return undefined;
}

/**
 * Applies the TD-0021 lint rules a freshly created `platform:*` library needs:
 * the `node:*` block in its own ESLint config for `platform:web` and
 * `platform:native`. Returns whether the library carries a platform tag, so
 * the caller adds the platform constraints once.
 */
function applyPlatformLintRules(
  tree: Tree,
  options: NormalizedDomainOptions,
  root: string,
  platform: LibraryPlatform | undefined,
): boolean {
  if (!platform) {
    return false;
  }

  if (platform === LibraryPlatform.Web || platform === LibraryPlatform.Native) {
    applyNodeBuiltinsBlockOrWarn(tree, root, options.linter);
  }

  return true;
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
  linter: 'eslint' | 'none',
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

/** The ESLint plugin set `@nx/react` declares for a React library. */
interface ReactLintPlugins {
  devDependencies: Record<string, string>;
}

/**
 * `@nx/react` from Nx 24.1 on: the plugin set depends on the ESLint major the
 * workspace runs, so it is resolved against the tree.
 */
interface EslintAwareReactPlugin {
  getExtraEslintDependencies(tree: Tree): ReactLintPlugins;
}

function resolvesLintPluginsForEslint(
  plugin: object,
): plugin is EslintAwareReactPlugin {
  return (
    'getExtraEslintDependencies' in plugin &&
    typeof plugin.getExtraEslintDependencies === 'function'
  );
}

/**
 * The ESLint plugins the lint config of a React or React Native library loads.
 *
 * `@nx/react` and `@nx/react-native` extend the library's config with
 * `flat/react`, which requires its plugins (`eslint-plugin-import`,
 * `-jsx-a11y`, `-react`, `-react-hooks`) the moment ESLint reads the file. The
 * framework generators declare those plugins behind the same `skipPackageJson`
 * that keeps a skewed React runtime out (see {@link generateLayerLibrary}), so
 * a workspace that has none yet ends up with a library whose lint target
 * cannot even load its config ("Cannot find module 'eslint-plugin-import'").
 * They are declared here instead, at the versions `@nx/react` pins for the
 * workspace's Nx — `@nx/react-native` depends on `@nx/react`, so the list is
 * there under both presets.
 *
 * Which plugins that is depends on ESLint: v10 has no release of
 * `eslint-plugin-import`, so Nx 24.1 (the first to install ESLint 10) swaps it
 * for `eslint-plugin-import-x` and resolves the set against the tree. The
 * static list is all an earlier Nx has, and all it needs — it never installs
 * ESLint 10. Asking the newer Nx for the static list instead would declare
 * plugins the workspace's ESLint cannot satisfy (ERESOLVE on install).
 *
 * Empty for the other presets and when the workspace does not lint with
 * ESLint.
 */
function reactLintDependencies(
  tree: Tree,
  options: NormalizedDomainOptions,
): Record<string, string> {
  const isReactPreset =
    options.preset === 'react' || options.preset === 'react-native';

  if (!isReactPreset || options.linter !== 'eslint') {
    return {};
  }

  const reactPlugin = ensurePackage<typeof import('@nx/react')>(
    '@nx/react',
    NX_VERSION,
  );

  return resolvesLintPluginsForEslint(reactPlugin)
    ? reactPlugin.getExtraEslintDependencies(tree).devDependencies
    : reactPlugin.extraEslintDependencies.devDependencies;
}

/**
 * The template group the `features` layer of a preset is scaffolded from: the
 * React hooks serve the web and React Native alike, Vue gets composables, Lit
 * gets a reactive controller (ADR-0002), and the framework-agnostic preset gets
 * no features scaffolding at all — there is no bindings package to build a
 * `use<Name>Facade` on.
 */
function featuresTemplateGroup(
  options: NormalizedDomainOptions,
): 'react' | 'vue' | 'lit' | undefined {
  switch (options.preset) {
    case 'react':
    case 'react-native':
      return 'react';
    case 'vue':
      return 'vue';
    case 'lit':
      return 'lit';
    default:
      return undefined;
  }
}

/**
 * Writes the features module and the `use<Name>Facade` hook/composable — the
 * `<Name>FacadeController` under the `lit` preset —
 * (TD-0017) over the library the framework generator produced, replacing its
 * sample component and barrel, and declares what the templates import. Under
 * the framework-agnostic preset it only removes the `@nx/js` sample and
 * empties the barrel, leaving no role-less file (TD-0023). Returns
 * the install callback of the jest transform's own dependency, when it added
 * one.
 */
function scaffoldFeatures(
  tree: Tree,
  options: NormalizedDomainOptions,
  layer: {
    root: string;
    /** The library's name without the prefix: `<name>-features[-<platform>]`. */
    baseName: string;
    contractsPackage: string;
    contractsRoot: string;
    interfaceName: string;
    className: string;
    propertyName: string;
  },
): GeneratorCallback | undefined {
  const group = featuresTemplateGroup(options);

  // The framework generators write a sample component (and its spec) named
  // after the project and export it from the barrel. The barrel is replaced
  // below, so the sample would be dead code — and its spec would still import
  // it — hence both go. `@nx/js` (the `lit` and `none` presets) writes a plain
  // `.ts` sample, which the feature module's own `.module.ts` name does not
  // collide with; under `none` it carries no TD-0023 role, so it goes too and
  // the barrel is left empty. The templates keep their names in a suffixed
  // library.
  const sample = names(layer.baseName).fileName;
  for (const extension of [
    '.tsx',
    '.spec.tsx',
    '.module.css',
    '.vue',
    '.ts',
    '.spec.ts',
  ]) {
    tree.delete(`${layer.root}/src/lib/${sample}${extension}`);
  }

  if (group === undefined) {
    tree.write(`${layer.root}/src/index.ts`, '');
    // No template group, so no module and no spec: the test target passes
    // until the library's first spec (ADR-0018).
    applyPassWithNoTests(tree, layer.root);
    return undefined;
  }

  const type = resolveLibraryModuleFormat(tree, layer.root);
  // The templates bring the module's spec in place of the deleted sample one,
  // so the library needs no `passWithNoTests` (ADR-0018).
  const runnerImport = moduleSpecRunnerImport(tree, layer.root);
  const substitutions = {
    name: options.name,
    className: layer.className,
    propertyName: layer.propertyName,
    interfaceName: layer.interfaceName,
    contractsPackage: layer.contractsPackage,
    esm: type === ModuleFormat.EsModule,
    runnerImport: runnerImport ?? '',
  };

  generateFiles(
    tree,
    resolve(__dirname, 'files/features', group),
    layer.root,
    substitutions,
    { overwriteStrategy: OverwriteStrategy.Overwrite },
  );
  // A library without a test runner has no spec tsconfig and no test
  // target: the spec would be linted and built as a source file.
  if (runnerImport === undefined) {
    tree.delete(
      `${layer.root}/src/lib/${options.name}-features.module.spec.ts`,
    );
  }

  // The module imports the container, the hook imports the bindings package
  // and the contracts package — `@nx/dependency-checks` wants all three
  // declared: the external ones at the version the workspace already uses,
  // the sibling library through the workspace protocol.
  const bindings = bindingsPackage(options.preset);

  declareDependencies(tree, layer.root, {
    [layer.contractsPackage]: workspacePackageRange(tree),
    [INVERSIFY_PACKAGE]: inversifyVersion(tree),
    ...(bindings ? { [bindings]: bindingsVersion(tree, bindings) } : {}),
  });
  applyDecoratorCompilerOptions(tree, layer.root);
  // The hook calls the bindings package as a value, and the bindings load the
  // kernel: both ship ESM only, like the container (ADR-0008).
  return applyContainerJestTransform(
    tree,
    layer.root,
    bindings ? { bindings } : {},
  );
}

/**
 * A layer library's name without the prefix: `<name>-<layer>`, or
 * `<name>-<layer>-<platform>` for a suffixed library (TD-0020).
 */
function layerBaseName(
  options: NormalizedDomainOptions,
  layer: string,
  platform?: PlatformOption,
): string {
  return `${options.name}-${layer}${layerSuffix(platform)}`;
}

/** The `-<platform>` suffix of a platform-bound library, or none (TD-0020). */
function layerSuffix(platform: PlatformOption | undefined): string {
  return platform ? `-${platform}` : '';
}

/** Composes a layer library name, applying the optional organization prefix. */
function layerName(
  options: NormalizedDomainOptions,
  layer: string,
  platform?: PlatformOption,
): string {
  const base = layerBaseName(options, layer, platform);
  return options.prefix ? `${options.prefix}/${base}` : base;
}

/**
 * Where a platform-bound library lives: `<directory>/<layer>`, or
 * `<directory>/<layer>-<platform>` when a platform is passed (TD-0020): ui and
 * features pass `--platform`, infrastructure the effective platform.
 */
function layerRoot(
  options: NormalizedDomainOptions,
  layer: PlatformLayer,
  platform: PlatformOption | undefined,
): string {
  return `${options.directory}/${layer}${layerSuffix(platform)}`;
}

/**
 * Moves the sample component `@nx/react-native:library` writes out of the
 * scope folder. It names the files after the full project name, so a prefixed
 * `@org/orders-ui` lands in `src/lib/@org/orders-ui.tsx` (and its spec); the
 * other framework generators write `src/lib/orders-ui.tsx`. The files move
 * there and the barrel's export follows, so every preset leaves the sample —
 * and anything that removes it — at the same path.
 */
function unscopeSampleComponent(
  tree: Tree,
  root: string,
  projectName: string,
): void {
  const slash = projectName.lastIndexOf('/');
  if (!projectName.startsWith('@') || slash < 0) {
    return;
  }
  const scope = projectName.slice(0, slash);
  const fileName = projectName.slice(slash + 1);

  for (const extension of ['.tsx', '.spec.tsx']) {
    const from = `${root}/src/lib/${scope}/${fileName}${extension}`;
    const content = tree.read(from);
    if (content === null) {
      continue;
    }
    tree.write(`${root}/src/lib/${fileName}${extension}`, content);
    tree.delete(from);
  }

  const barrel = `${root}/src/index.ts`;
  const source = tree.read(barrel, 'utf-8');
  if (source !== null) {
    tree.write(
      barrel,
      source.split(`./lib/${scope}/${fileName}`).join(`./lib/${fileName}`),
    );
  }
}

/**
 * Generates a presentational/feature layer library and returns its install
 * callback. All framework generators are loaded lazily via `ensurePackage` so
 * the domain generator never hard-depends on a framework plugin in a workspace
 * that doesn't use it.
 *
 * - `react`: `@nx/react`'s generator (web — renders to the DOM).
 * - `react-native`: `@nx/react-native`'s generator (native views, no DOM).
 * - `vue`: `@nx/vue`'s generator (web — SFCs, Vitest).
 * - `lit`: `@nx/js` plus the DOM lib in the lib and spec `tsconfig`s (web
 *   components, Vitest in jsdom) — Nx ships no Lit plugin to delegate to.
 * - `none`: `@nx/js`; with `--platform=web` also the DOM lib in the library
 *   `tsconfig` so browser globals type-check. Under `node`, `native` or no
 *   platform the library compiles without the DOM lib, so a browser global
 *   there is a compile error, as in `shared-kernel`'s non-web libraries.
 *
 * Every path passes `addPlugin: true` so the library gets inferred tasks
 * (Project Crystal) rather than the deprecated executor targets the generators'
 * public wrappers default to.
 */
async function generateLayerLibrary(
  tree: Tree,
  options: NormalizedDomainOptions,
  layer: {
    root: string;
    name: string;
    tags: string;
    platform: LibraryPlatform | undefined;
  },
): Promise<GeneratorCallback> {
  if (options.preset === 'react') {
    const { libraryGenerator: reactLibraryGenerator } = ensurePackage<
      typeof import('@nx/react')
    >('@nx/react', NX_VERSION);

    // `skipPackageJson` stops `@nx/react` from adding `react`/`react-dom` to the
    // workspace itself: it would add `react-dom` at a floating range that can
    // resolve to a patch the workspace's already-pinned `react` no longer
    // satisfies (an `ERESOLVE` on install). The React runtime is instead added
    // centrally and skew-free via `reactRuntimeDependencies` in the main
    // generator, only when the workspace manages none yet.
    return await reactLibraryGenerator(tree, {
      name: layer.name,
      directory: layer.root,
      addPlugin: true,
      unitTestRunner: options.unitTestRunner,
      bundler: options.bundler,
      linter: options.linter,
      style: 'none',
      tags: layer.tags,
      skipPackageJson: true,
    });
  }

  if (options.preset === 'react-native') {
    const { reactNativeLibraryGenerator } = ensurePackage<
      typeof import('@nx/react-native')
    >('@nx/react-native', NX_VERSION);

    // `skipPackageJson` for the same reason as the React web path: the runtime
    // (`react`/`react-native`) is added centrally and skew-free via
    // `reactNativeRuntimeDependencies`, never at a floating range here.
    //
    // `@nx/react-native:library` supports only `jest`/`none` (not `vitest`), so
    // anything that isn't `jest` falls back to `none` rather than being passed
    // through and rejected. Unlike the React web generator it has no `bundler`
    // (Metro is fixed) or `style` option. `skipFormat` is left to the shared
    // `formatFiles` at the end of the generator.
    const task = await reactNativeLibraryGenerator(tree, {
      name: layer.name,
      directory: layer.root,
      addPlugin: true,
      unitTestRunner: options.unitTestRunner === 'jest' ? 'jest' : 'none',
      linter: options.linter,
      tags: layer.tags,
      skipTsConfig: false,
      skipFormat: false,
      skipPackageJson: true,
    });
    unscopeSampleComponent(tree, layer.root, layer.name);
    return task;
  }

  if (options.preset === 'vue') {
    const { libraryGenerator: vueLibraryGenerator } = ensurePackage<
      typeof import('@nx/vue')
    >('@nx/vue', NX_VERSION);

    // No `skipPackageJson` here, unlike the React paths. There it stops a
    // skewed `react`/`react-dom` pair from being added at a floating range; Vue
    // ships compiler and runtime in the one package, and `@nx/vue` declares it
    // with `keepExistingVersions`, so there is no skew to guard against. The
    // flag would instead skip the Vue tooling the generated library needs to
    // build and test at all (`@vitejs/plugin-vue`, `vue-tsc`,
    // `@vue/test-utils`), which `@nx/vue` gates behind the same option.
    //
    // `@nx/vue:library` accepts only `vitest`/`none` as a test runner and
    // `vite`/`none` as a bundler, so anything else is coerced rather than
    // passed through and rejected.
    return await vueLibraryGenerator(tree, {
      name: layer.name,
      directory: layer.root,
      addPlugin: true,
      unitTestRunner: options.unitTestRunner === 'vitest' ? 'vitest' : 'none',
      bundler: options.bundler === 'vite' ? 'vite' : 'none',
      linter: options.linter,
      tags: layer.tags,
    });
  }

  if (options.preset === 'lit') {
    // Nx ships no Lit plugin, and a Lit element is plain TypeScript over the
    // DOM, so the library is an `@nx/js` one (ADR-0003).
    //
    // `lit` and `@lit/context` publish ES modules only, which jest's CommonJS
    // runtime does not load without a transform entry per library; Vitest
    // does, so — like the Vue path — anything that isn't `vitest` falls back
    // to `none` rather than producing a library whose first spec cannot
    // import an element. `jsdom` because a spec creates elements.
    const task = await jsLibraryGenerator(tree, {
      name: layer.name,
      directory: layer.root,
      addPlugin: true,
      unitTestRunner: options.unitTestRunner === 'vitest' ? 'vitest' : 'none',
      testEnvironment: 'jsdom',
      bundler: options.bundler,
      linter: options.linter,
      tags: layer.tags,
    });
    // The spec config too: a spec defines elements and reads the DOM, and the
    // spec tsconfig does not inherit the lib one.
    addDomLibToTsConfig(tree, layer.root, [
      'tsconfig.lib.json',
      'tsconfig.spec.json',
    ]);
    return task;
  }

  const task = await jsLibraryGenerator(tree, {
    name: layer.name,
    directory: layer.root,
    addPlugin: true,
    unitTestRunner: options.unitTestRunner,
    bundler: options.bundler,
    linter: options.linter,
    tags: layer.tags,
  });
  if (layer.platform === LibraryPlatform.Web) {
    addDomLibToTsConfig(tree, layer.root);
  }
  return task;
}

export default domainGenerator;
