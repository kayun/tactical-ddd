import { joinPathFragments, type Tree } from '@nx/devkit';
import { posix } from 'path';

import { appTestRunner } from '../../../utils/app-test-runner';
import { compositionRootPath } from '../../../utils/composition-root-path';
import { importedNames, type SourceFile } from '../../../utils/module-bindings';
import type { CheckContext, ProjectContext } from '../context';
import type { Finding, FindingFunction } from '../finding';
import {
  classesOf,
  forEachNode,
  isLibrary,
  parseSource,
  projectOfSpecifier,
  projectSources,
  ts,
} from '../sources';

/**
 * The check-column ids of the TD-0028 signal inventory this module reports,
 * one per `id` it emits; registered with `compositionRoot` in `./index.ts`.
 */
export const ids = [
  'app-has-composition-root',
  'composition-root-spec-exists',
  'http-transport-bound',
  'one-http-transport',
] as const;

/** A finding this module emits: its `id` is one of {@link ids}. */
type Emitted = Finding<(typeof ids)[number]>;

const HTTP_TRANSPORT = 'HttpTransport';

/** The `type:app` projects, sorted by name. */
function apps(context: CheckContext): ProjectContext[] {
  return [...context.projects.values()]
    .filter((project) => project.type === 'app')
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** TD-0018 #2: `type:app` on a library, or an application with no root. */
function appHasCompositionRoot(tree: Tree, context: CheckContext): Emitted[] {
  return apps(context).flatMap((project): Emitted[] => {
    if (isLibrary(project)) {
      return [
        {
          id: 'app-has-composition-root',
          record: 'TD-0018',
          project: project.name,
          message: `TD-0018: library ${project.root} is tagged type:app — only an application owns a composition root; give the library its layer's type tag`,
        },
      ];
    }

    const root = compositionRootPath(project);

    return tree.exists(root)
      ? []
      : [
          {
            id: 'app-has-composition-root',
            record: 'TD-0018',
            project: project.name,
            message: `TD-0018: application ${project.name} has no ${root} — the composition-root generator writes the one place that creates the container and loads every module`,
            fix: `nx g @tactical-ddd/nx:composition-root --project=${project.name}`,
          },
        ];
  });
}

/** TD-0003 #5: an application with a root and a test runner but no root spec. */
function compositionRootSpecExists(
  tree: Tree,
  context: CheckContext,
): Emitted[] {
  return apps(context)
    .filter((project) => !isLibrary(project))
    .flatMap((project): Emitted[] => {
      const root = compositionRootPath(project);
      const spec = joinPathFragments(
        posix.dirname(root),
        'composition-root.spec.ts',
      );

      if (
        !tree.exists(root) ||
        tree.exists(spec) ||
        appTestRunner(tree, project.root) === undefined
      ) {
        return [];
      }

      return [
        {
          id: 'composition-root-spec-exists',
          record: 'TD-0003',
          project: project.name,
          file: root,
          message: `TD-0003: ${project.name} has a test runner but no ${spec} — add the spec that builds the container with initAppContainer() and resolves every facade, so a missing cross-context binding fails a test`,
        },
      ];
    });
}

/** The identifiers passed to every `<x>.load(…)` call of the root. */
function loadedIdentifiers(sourceFile: SourceFile): string[] {
  const names: string[] = [];

  forEachNode(sourceFile, (node) => {
    if (
      ts().isCallExpression(node) &&
      ts().isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'load'
    ) {
      for (const argument of node.arguments) {
        if (ts().isIdentifier(argument)) {
          names.push(argument.text);
        }
      }
    }
  });

  return names;
}

/** Whether the root calls `bind(HttpTransport.$)`, as `bind` or `<x>.bind`. */
function bindsHttpTransport(sourceFile: SourceFile): boolean {
  let found = false;

  forEachNode(sourceFile, (node) => {
    if (!ts().isCallExpression(node)) {
      return;
    }
    const callee = node.expression;
    const isBind =
      (ts().isIdentifier(callee) && callee.text === 'bind') ||
      (ts().isPropertyAccessExpression(callee) && callee.name.text === 'bind');
    const [token] = node.arguments;

    if (
      isBind &&
      token !== undefined &&
      ts().isPropertyAccessExpression(token) &&
      token.name.text === '$' &&
      ts().isIdentifier(token.expression) &&
      token.expression.text === HTTP_TRANSPORT
    ) {
      found = true;
    }
  });

  return found;
}

/** TD-0026 #7: the root loads a core module with a resolver but binds no transport. */
function httpTransportBound(tree: Tree, context: CheckContext): Emitted[] {
  return apps(context)
    .filter((project) => !isLibrary(project))
    .flatMap((project): Emitted[] => {
      const root = compositionRootPath(project);
      const sourceFile = parseSource(tree, root);
      if (sourceFile === undefined || bindsHttpTransport(sourceFile)) {
        return [];
      }

      const imports = importedNames(ts(), sourceFile);
      const withResolvers = [
        ...new Set(
          loadedIdentifiers(sourceFile).flatMap((name) =>
            [...(imports.get(name)?.keys() ?? [])].flatMap((specifier) => {
              const library = projectOfSpecifier(root, specifier, context);
              return library?.type === 'core' &&
                projectSources(tree, library, context).some((file) =>
                  file.endsWith('.resolver.ts'),
                )
                ? [library.name]
                : [];
            }),
          ),
        ),
      ].sort();

      if (withResolvers.length === 0) {
        return [];
      }

      return [
        {
          id: 'http-transport-bound',
          record: 'TD-0026',
          project: project.name,
          file: root,
          message: `TD-0026: ${root} loads the resolvers of ${withResolvers.join(', ')} but binds no HttpTransport.$ — bind the shared transport before the modules load: container.bind(HttpTransport.$).to(FetchHttpTransport).inSingletonScope()`,
        },
      ];
    });
}

const PREFERRED_TRANSPORT = 'fetch-http-transport.adapter.ts';

/** TD-0026 #1 (check clause): a second `HttpTransport` in shared infrastructure. */
function oneHttpTransport(tree: Tree, context: CheckContext): Emitted[] {
  const transports = [...context.projects.values()]
    .filter(
      (project) =>
        project.scope === 'shared' &&
        project.type === 'infrastructure' &&
        isLibrary(project),
    )
    .flatMap((project) =>
      projectSources(tree, project, context).flatMap((file) => {
        const sourceFile = parseSource(tree, file);
        return sourceFile !== undefined &&
          classesOf(sourceFile).some((declaration) =>
            declaration.implements.includes(HTTP_TRANSPORT),
          )
          ? [{ project, file }]
          : [];
      }),
    )
    .sort((a, b) => a.file.localeCompare(b.file));

  if (transports.length < 2) {
    return [];
  }

  const kept =
    transports.find(
      (transport) => posix.basename(transport.file) === PREFERRED_TRANSPORT,
    ) ?? transports[0];

  return transports
    .filter((transport) => transport !== kept)
    .map(
      ({ project, file }): Emitted => ({
        id: 'one-http-transport',
        record: 'TD-0026',
        project: project.name,
        file,
        message: `TD-0026: ${file} is a second HttpTransport next to ${kept.file} — the workspace has one transport; turn this policy into an HttpInterceptor (TD-0027) or remove it`,
      }),
    );
}

/**
 * The composition-root rows of the TD-0028 signal inventory, which pair the
 * root with project configuration or other libraries, so they are findings,
 * not lint rules: `app-has-composition-root` (TD-0018),
 * `composition-root-spec-exists` (TD-0003), `http-transport-bound` and
 * `one-http-transport` (TD-0026, the check clause only). The root is found
 * with {@link compositionRootPath}, as the generator writes it, and read
 * through the TypeScript AST. Reads only.
 */
export const compositionRoot: FindingFunction = (tree, context) => [
  ...appHasCompositionRoot(tree, context),
  ...compositionRootSpecExists(tree, context),
  ...httpTransportBound(tree, context),
  ...oneHttpTransport(tree, context),
];
