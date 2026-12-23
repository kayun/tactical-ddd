import {
  readProjectConfiguration,
  type Tree,
  visitNotIgnoredFiles,
} from '@nx/devkit';
import { posix } from 'path';

import { moduleBoundTokens } from '../../../utils/module-bindings';
import {
  moduleSpecPath,
  readModuleSpec,
} from '../../../utils/module-spec-resolutions';
import {
  setsPassWithNoTests,
  testConfigFile,
} from '../../../utils/pass-with-no-tests';
import type { ProjectContext } from '../context';
import type { Finding, FindingFunction } from '../finding';

/**
 * The check-column ids of the TD-0028 signal inventory this module reports,
 * one per `id` it emits; registered with `moduleSpecs` in `./index.ts`.
 */
export const ids = [
  'module-spec-present',
  'module-spec-resolves-bindings',
  'module-library-without-pass-with-no-tests',
] as const;

/** A finding this module emits: its `id` is one of {@link ids}. */
type Emitted = Finding<(typeof ids)[number]>;

const RECORD = 'TD-0017';

const MODULE_SUFFIX = '.module.ts';
const MODULE_SPEC_SUFFIX = '.module.spec.ts';

/** A library project: by its type, or by a root under `libs/`. */
function isLibrary(project: ProjectContext): boolean {
  return (
    project.projectType === 'library' ||
    (project.projectType === undefined && project.root.startsWith('libs/'))
  );
}

/**
 * The `*.module.ts` files of the project at `root`, without those of a
 * project nested deeper inside it.
 */
function moduleFiles(
  tree: Tree,
  root: string,
  nestedRoots: readonly string[],
): string[] {
  const modules: string[] = [];

  visitNotIgnoredFiles(tree, root, (path) => {
    if (
      path.endsWith(MODULE_SUFFIX) &&
      !path.endsWith(MODULE_SPEC_SUFFIX) &&
      !nestedRoots.some((nested) => path.startsWith(`${nested}/`))
    ) {
      modules.push(path);
    }
  });

  return modules.sort();
}

/**
 * The library has a `test` target: a test config the inferred `@nx/jest` /
 * `@nx/vitest` plugins derive it from, or one its `project.json` declares.
 */
function hasTestTarget(
  tree: Tree,
  project: ProjectContext,
  config: string | undefined,
): boolean {
  return (
    config !== undefined ||
    readProjectConfiguration(tree, project.name).targets?.test !== undefined
  );
}

/** The findings of one module and the spec beside it. */
function moduleFindings(
  tree: Tree,
  project: ProjectContext,
  modulePath: string,
  testTarget: boolean,
): Emitted[] {
  const specPath = moduleSpecPath(modulePath);
  const reading = readModuleSpec(tree, specPath);
  const moduleFile = posix.basename(modulePath);
  const specFile = posix.basename(specPath);

  if (reading === undefined) {
    return testTarget
      ? [
          {
            id: 'module-spec-present',
            record: RECORD,
            project: project.name,
            file: modulePath,
            message: `${RECORD}: ${moduleFile} has no sibling spec — add ${specFile} beside it that loads the module into a container and resolves each binding`,
          },
        ]
      : [];
  }

  if (!reading.loads || !reading.expects) {
    const missing = [
      ...(reading.loads ? [] : ['loads no module into a container']),
      ...(reading.expects ? [] : ['asserts nothing']),
    ].join(' and ');

    return [
      {
        id: 'module-spec-present',
        record: RECORD,
        project: project.name,
        file: specPath,
        message: `${RECORD}: ${specFile} ${missing} — load ${moduleFile} with container.load(…) and expect each binding to resolve`,
      },
    ];
  }

  const tokens = moduleBoundTokens(tree, modulePath);

  if (tokens === undefined) {
    return [
      {
        id: 'module-spec-resolves-bindings',
        record: RECORD,
        project: project.name,
        file: modulePath,
        message: `${RECORD}: the bindings of ${moduleFile} cannot be read — the check reads one new ContainerModule(…) whose callback is an inline function with a block body; rewrite it in that shape so each binding can be matched against ${specFile}`,
      },
    ];
  }

  return tokens
    .filter((token) => !reading.resolved.has(token))
    .map((token) => ({
      id: 'module-spec-resolves-bindings',
      record: RECORD,
      project: project.name,
      file: specPath,
      message: `${RECORD}: ${token} bound in ${moduleFile} is never resolved — add container.get(${token}) (or getAll for a multi-bound token) to the test in ${specFile} that loads it`,
    }));
}

/**
 * The three TD-0017 module-spec rows of the TD-0028 signal inventory, which
 * pair two files and so are findings, not lint rules: per `*.module.ts` of a
 * library, `module-spec-present` (no sibling spec in a library with a test
 * target, or a spec that loads nothing or asserts nothing) and
 * `module-spec-resolves-bindings` (one per bound token its spec never gets
 * from a loaded container, or one on the module when its bindings cannot be
 * read); per library with a module,
 * `module-library-without-pass-with-no-tests` (its test config sets
 * `passWithNoTests`, ADR-0018). The element generators keep specs in step;
 * these catch hand edits and older workspaces. No `fix`: no generator writes
 * the missing line for an existing binding. Reads only.
 */
export const moduleSpecs: FindingFunction = (tree, context) => {
  const projects = [...context.projects.values()];

  return projects.filter(isLibrary).flatMap((project) => {
    const nestedRoots = projects
      .map((other) => other.root)
      .filter((root) => root.startsWith(`${project.root}/`));
    const modules = moduleFiles(tree, project.root, nestedRoots);

    if (modules.length === 0) {
      return [];
    }

    const config = testConfigFile(tree, project.root);
    const testTarget = hasTestTarget(tree, project, config);
    const findings = modules.flatMap((modulePath) =>
      moduleFindings(tree, project, modulePath, testTarget),
    );

    if (config !== undefined && setsPassWithNoTests(tree, config)) {
      findings.push({
        id: 'module-library-without-pass-with-no-tests',
        record: RECORD,
        project: project.name,
        file: config,
        message: `${RECORD}: ${posix.basename(config)} sets passWithNoTests in a library with a module — remove it; the module spec keeps the test target honest (ADR-0018)`,
      });
    }

    return findings;
  });
};
