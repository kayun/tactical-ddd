import {
  addDependenciesToPackageJson,
  formatFiles,
  generateFiles,
  OverwriteStrategy,
  runTasksInSerial,
  type GeneratorCallback,
  type Tree,
} from '@nx/devkit';
import { libraryGenerator } from '@nx/js';
import { resolve } from 'path';

import type { SharedKernelGeneratorSchema } from './schema';
import { LibraryScope, LibraryType, ModuleFormat } from '../../types';
import { resolveLibraryModuleFormat } from '../../utils/resolve-module-format';
import { libraryExists } from '../../utils/library-exist';
import { info } from '../../utils/logger';
import { declareDependencies } from '../../utils/declare-dependencies';
import { applyExportsAwareResolution } from '../../utils/decorator-compiler-options';
import { applyJestConfigNodeTypes } from '../../utils/jest-config-types';
import {
  INVERSIFY_PACKAGE,
  inversifyRuntimeDependencies,
  inversifyVersion,
} from '../../utils/inversify-runtime';

export async function sharedKernelGenerator(
  tree: Tree,
  options: SharedKernelGeneratorSchema,
): Promise<GeneratorCallback> {
  const sharedDirectory = options.directory;
  const contractsRoot = `${sharedDirectory}/contracts`;
  const utilsRoot = `${sharedDirectory}/utils`;
  const infrastructureRoot = `${sharedDirectory}/infrastructure`;

  // Install callbacks returned by the delegated `@nx/js:library` generator.
  // They must be returned to Nx so the packages backing the inferred plugins
  // registered via `addPlugin` — `@nx/eslint`, `@nx/jest` — actually get
  // installed; otherwise nx.json references plugins Nx cannot load on the next
  // command. Every library also passes `addPlugin: true`: the `@nx/js` public
  // wrapper defaults it to `false`, which makes the delegated generators emit
  // deprecated executor targets instead of inferred tasks (Project Crystal).
  const tasks: GeneratorCallback[] = [];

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

    // The port tokens are typed with `ServiceIdentifier` — a type-only import
    // of the container, which `@nx/dependency-checks` counts all the same
    // (TD-0001, TD-0017).
    declareDependencies(tree, contractsRoot, {
      [INVERSIFY_PACKAGE]: inversifyVersion(tree),
    });
    // Type-only or not, the import has to resolve: the classic `node`
    // resolution an integrated workspace inherits cannot find the container's
    // `exports`-only manifest (TS2307).
    applyExportsAwareResolution(tree, contractsRoot);
  } else {
    info(`Contracts library already exists at ${contractsRoot}`);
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

    tree.delete(`${infrastructureRoot}/src/lib/shared-infrastructure.ts`);
    tree.delete(`${infrastructureRoot}/src/lib/shared-infrastructure.spec.ts`);
    tree.write(`${infrastructureRoot}/src/index.ts`, '');
    generateFiles(
      tree,
      resolve(__dirname, 'files/infrastructure'),
      infrastructureRoot,
      { prefix: options.prefix ?? '' },
      { overwriteStrategy: OverwriteStrategy.Overwrite },
    );
  } else {
    info(`Infrastructure library already exists at ${infrastructureRoot}`);
  }

  // The workspace needs the container the tokens are typed for — on the same
  // terms as the domain generator: only when it manages no version yet, so a
  // pinned range is never bumped.
  const container = inversifyRuntimeDependencies(tree);
  if (Object.keys(container).length > 0) {
    tasks.push(addDependenciesToPackageJson(tree, container, {}));
  }

  await formatFiles(tree);

  return runTasksInSerial(...tasks);
}

export default sharedKernelGenerator;
