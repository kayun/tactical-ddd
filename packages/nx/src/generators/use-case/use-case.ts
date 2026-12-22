import { formatFiles, joinPathFragments, type Tree } from '@nx/devkit';
import { posix, resolve } from 'path';

import type { UseCaseGeneratorSchema } from './schema';
import { ModuleFormat } from '../../types';
import { elementNames, generateElementFiles } from '../../utils/element-files';
import { info, warning } from '../../utils/logger';
import { addBinding } from '../../utils/module-bindings';
import { resolveInModuleSpec } from '../../utils/module-spec-resolutions';
import { resolveContext } from '../../utils/resolve-context';
import { resolveLibraryModuleFormat } from '../../utils/resolve-module-format';
import { appTestRunner } from '../../utils/app-test-runner';

/** Where a context's use cases live inside its core source root (TD-0023). */
const USE_CASES_DIRECTORY = 'lib/application/use-cases';

/**
 * Adds a use case to a context's `core`: writes
 * `application/use-cases/<name>.use-case.ts` (an `@injectable()` `UseCase`)
 * and its spec beside it, never over an existing file, and binds the class to
 * itself in the core module (TD-0017, TD-0023, ADR-0014). The use case stays
 * inside the library: the barrel is not touched (TD-0002).
 */
export async function useCaseGenerator(
  tree: Tree,
  options: UseCaseGeneratorSchema,
): Promise<void> {
  // Both before the first write, so a bad name or a missing context leaves the
  // tree as it was (ADR-0015).
  const { fileName, className } = elementNames(options.name);
  const { core } = resolveContext(tree, options.domain);

  const esm =
    resolveLibraryModuleFormat(tree, core.root) === ModuleFormat.EsModule;
  const runner = appTestRunner(tree, core.root);
  const directory = joinPathFragments(core.sourceRoot, USE_CASES_DIRECTORY);
  const useCasePath = joinPathFragments(directory, `${fileName}.use-case.ts`);
  const specPath = joinPathFragments(directory, `${fileName}.use-case.spec.ts`);
  const substitutions = {
    fileName,
    className,
    esm,
    runnerImport: runner === undefined || runner.globals ? '' : runner.name,
  };

  generateElementFiles(
    tree,
    resolve(__dirname, 'files/use-case'),
    directory,
    substitutions,
    [useCasePath],
  );
  if (runner === undefined) {
    // No runner would run it, and its `describe`/`it` would be undeclared
    // names: skipped, as the composition root skips its spec.
    info(
      `${core.project} has no jest or vitest configuration: ${specPath} was not written.`,
    );
  } else {
    generateElementFiles(
      tree,
      resolve(__dirname, 'files/spec'),
      directory,
      substitutions,
      [specPath],
    );
  }

  bindUseCase(tree, core.modulePath, core.sourceRoot, {
    directory,
    fileName,
    className,
    esm,
  });

  await formatFiles(tree);
}

/**
 * Binds `<Name>UseCase` to itself in the core module through `addBinding`,
 * the one helper that edits a `*.module.ts` (ADR-0014). When the module is
 * missing or not in a shape the helper edits, the lines to paste are logged.
 */
function bindUseCase(
  tree: Tree,
  modulePath: string | undefined,
  sourceRoot: string,
  useCase: {
    directory: string;
    fileName: string;
    className: string;
    esm: boolean;
  },
): void {
  const token = `${useCase.className}UseCase`;
  const call = `bind(${token}).toSelf().inSingletonScope();`;
  const moduleDirectory =
    modulePath === undefined
      ? joinPathFragments(sourceRoot, 'lib')
      : posix.dirname(modulePath);
  const specifier =
    relativeSpecifier(moduleDirectory, useCase.directory) +
    `/${useCase.fileName}.use-case${useCase.esm ? '.js' : ''}`;
  const lines = `import { ${token} } from '${specifier}';\n  options.${call}`;

  if (modulePath === undefined) {
    warning(
      `No *.module.ts was found in ${moduleDirectory}; bind the use case ` +
        `in the core module by hand:\n  ${lines}`,
    );
    return;
  }

  const result = addBinding(tree, modulePath, {
    imports: [{ name: token, from: specifier }],
    call,
    token,
  });

  if (result === 'added') {
    info(`Bound ${token} to itself in ${modulePath}.`);
  }
  if (result === 'unrecognised') {
    warning(
      `${modulePath} is not in a shape the generator can edit; add these ` +
        `lines to it by hand:\n  ${lines}`,
    );
  } else {
    // Each binding is resolved in the module spec (TD-0017).
    resolveInModuleSpec(tree, modulePath, {
      imports: [{ name: token, from: specifier }],
      token,
      target: token,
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

export default useCaseGenerator;
