import { names, type Tree } from '@nx/devkit';
import { posix } from 'path';

import { importedNames } from '../../../utils/module-bindings';
import type { CheckContext, ProjectContext } from '../context';
import type { Finding, FindingFunction } from '../finding';
import {
  barrelExports,
  barrelOf,
  classesOf,
  forEachNode,
  isLibrary,
  isUnder,
  parseSource,
  projectOfSpecifier,
  projectSources,
  type SourceNode,
  ts,
} from '../sources';

/**
 * The check-column ids of the TD-0028 signal inventory this module reports,
 * one per `id` it emits; registered with `contexts` in `./index.ts`.
 */
export const ids = [
  'one-facade-token-per-context',
  'one-facade-class-per-context',
  'no-facade-cycle',
  'facade-interface-in-contracts',
  'port-exported-from-contracts',
  'config-port-exported',
  'port-implemented-outside-core',
  'event-has-handler',
] as const;

/** A finding this module emits: its `id` is one of {@link ids}. */
type Emitted = Finding<(typeof ids)[number]>;

/** The libraries of one bounded context (its `domain:` tag), by layer. */
interface ContextLibraries {
  name: string;
  libraries: ProjectContext[];
  contracts?: ProjectContext;
  core?: ProjectContext;
  features: ProjectContext[];
  ports: ProjectContext[];
}

/** A facade token declared in a contracts library: `<X>Facade = { $: … }`. */
interface FacadeToken {
  name: string;
  file: string;
}

/** A `Core<Name>Facade` class declared in a `*.facade.ts` file. */
interface FacadeClass {
  name: string;
  file: string;
}

/** Every reading of the workspace the context findings share, made once. */
interface Reading {
  contexts: ContextLibraries[];
  tokens: ReadonlyMap<string, FacadeToken[]>;
  facadeClasses: ReadonlyMap<string, FacadeClass[]>;
}

/** The libraries grouped by their `domain:` tag, sorted by context name. */
function contextLibraries(context: CheckContext): ContextLibraries[] {
  const groups = new Map<string, ContextLibraries>();

  for (const project of context.projects.values()) {
    if (project.domain === undefined || !isLibrary(project)) {
      continue;
    }
    const group = groups.get(project.domain) ?? {
      name: project.domain,
      libraries: [],
      features: [],
      ports: [],
    };
    group.libraries.push(project);
    if (project.type === 'contracts') {
      group.contracts ??= project;
    } else if (project.type === 'core') {
      group.core ??= project;
    } else if (project.type === 'features') {
      group.features.push(project);
    } else if (project.type === 'ports') {
      group.ports.push(project);
    }
    groups.set(project.domain, group);
  }

  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The folder that holds a context's libraries: the parent of one of them
 * (`libs/sales/billing` for `libs/sales/billing/core`), so fixes and messages
 * name the context's real directory, not `libs/<domain>`.
 */
function contextDirectoryOf(library: ProjectContext): string {
  return posix.dirname(library.root);
}

/** Whether `node` is `Symbol.for('…Facade')`. */
function isFacadeSymbol(node: SourceNode): boolean {
  if (!ts().isCallExpression(node)) {
    return false;
  }
  const [key] = node.arguments;

  return (
    ts().isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === 'for' &&
    ts().isIdentifier(node.expression.expression) &&
    node.expression.expression.text === 'Symbol' &&
    key !== undefined &&
    ts().isStringLiteral(key) &&
    key.text.endsWith('Facade')
  );
}

/**
 * The facade tokens of one file: a variable whose initializer is an object
 * literal with a `$` property, named `…Facade` or keyed by
 * `Symbol.for('…Facade')`. Each declaration counts once.
 */
function facadeTokensOf(tree: Tree, file: string): FacadeToken[] {
  const sourceFile = parseSource(tree, file);
  if (sourceFile === undefined) {
    return [];
  }

  const tokens: FacadeToken[] = [];
  forEachNode(sourceFile, (node) => {
    if (
      !ts().isVariableDeclaration(node) ||
      !ts().isIdentifier(node.name) ||
      node.initializer === undefined ||
      !ts().isObjectLiteralExpression(node.initializer)
    ) {
      return;
    }
    const dollar = node.initializer.properties.find(
      (property) =>
        property.name !== undefined &&
        ts().isIdentifier(property.name) &&
        property.name.text === '$',
    );
    if (dollar === undefined) {
      return;
    }
    let keyedByFacade = false;
    const visit = (child: SourceNode): void => {
      if (isFacadeSymbol(child)) {
        keyedByFacade = true;
      }
      ts().forEachChild(child, visit);
    };
    visit(dollar);

    if (node.name.text.endsWith('Facade') || keyedByFacade) {
      tokens.push({ name: node.name.text, file });
    }
  });

  return tokens;
}

const CORE_FACADE = /^Core(\w+)Facade$/;

/** The `Core<Name>Facade` classes of the `*.facade.ts` files of a library. */
function facadeClassesOf(
  tree: Tree,
  project: ProjectContext,
  context: CheckContext,
): FacadeClass[] {
  return projectSources(tree, project, context)
    .filter((file) => file.endsWith('.facade.ts'))
    .flatMap((file) => {
      const sourceFile = parseSource(tree, file);

      return sourceFile === undefined
        ? []
        : classesOf(sourceFile)
            .filter((declaration) => CORE_FACADE.test(declaration.name))
            .map((declaration) => ({ name: declaration.name, file }));
    });
}

function read(tree: Tree, context: CheckContext): Reading {
  const contexts = contextLibraries(context);
  const tokens = new Map<string, FacadeToken[]>();
  const facadeClasses = new Map<string, FacadeClass[]>();

  for (const group of contexts) {
    const contracts = group.contracts;
    tokens.set(
      group.name,
      contracts === undefined
        ? []
        : projectSources(tree, contracts, context).flatMap((file) =>
            facadeTokensOf(tree, file),
          ),
    );
    facadeClasses.set(
      group.name,
      group.libraries.flatMap((library) =>
        facadeClassesOf(tree, library, context),
      ),
    );
  }

  return { contexts, tokens, facadeClasses };
}

/**
 * The declaration a context keeps and the first other one: the kept one is
 * the one `isPrimary` picks (named after the context), else the first.
 */
function primaryAndSecond<T>(
  declarations: readonly T[],
  isPrimary: (declaration: T) => boolean,
): { primary: T; second: T } | undefined {
  const primary = declarations.find(isPrimary) ?? declarations[0];
  const second = declarations.find((declaration) => declaration !== primary);

  return primary === undefined || second === undefined
    ? undefined
    : { primary, second };
}

/** TD-0002 #6: a second facade token in a context's contracts. */
function oneFacadeTokenPerContext(reading: Reading): Emitted[] {
  return reading.contexts.flatMap((group) => {
    const tokens = reading.tokens.get(group.name) ?? [];
    const pair = primaryAndSecond(
      tokens,
      (token) => token.name === `${names(group.name).className}Facade`,
    );
    if (group.contracts === undefined || pair === undefined) {
      return [];
    }
    const { primary, second } = pair;

    return [
      {
        id: 'one-facade-token-per-context',
        record: 'TD-0002',
        project: group.contracts.name,
        file: second.file,
        message: `TD-0002: context ${group.name} declares ${tokens.length} facade tokens (${tokens.map((token) => token.name).join(', ')}) — a context has one facade; fold ${second.name} into ${primary.name}, or give it a role interface without a token`,
      },
    ];
  });
}

/** TD-0002 #6: a second `Core*Facade` class in a context. */
function oneFacadeClassPerContext(reading: Reading): Emitted[] {
  return reading.contexts.flatMap((group) => {
    const classes = reading.facadeClasses.get(group.name) ?? [];
    const pair = primaryAndSecond(
      classes,
      (declaration) =>
        declaration.name === `Core${names(group.name).className}Facade` &&
        posix.basename(declaration.file) === `${group.name}.facade.ts`,
    );
    const owner = group.core ?? group.libraries[0];
    if (pair === undefined || owner === undefined) {
      return [];
    }
    const { primary, second } = pair;

    return [
      {
        id: 'one-facade-class-per-context',
        record: 'TD-0002',
        project: owner.name,
        file: second.file,
        message: `TD-0002: context ${group.name} has ${classes.length} facade classes (${classes.map((declaration) => declaration.name).join(', ')}) — a context has one Core<Name>Facade; move the methods of ${second.name} (${second.file}) into ${primary.name} (${primary.file})`,
      },
    ];
  });
}

/** `@inject(<X>.$)` decorators of a file, as `X`. */
function injectedTokens(tree: Tree, file: string): string[] {
  const sourceFile = parseSource(tree, file);
  if (sourceFile === undefined) {
    return [];
  }

  const names: string[] = [];
  forEachNode(sourceFile, (node) => {
    if (
      !ts().isDecorator(node) ||
      !ts().isCallExpression(node.expression) ||
      !ts().isIdentifier(node.expression.expression) ||
      node.expression.expression.text !== 'inject'
    ) {
      return;
    }
    const [token] = node.expression.arguments;
    if (
      token !== undefined &&
      ts().isPropertyAccessExpression(token) &&
      token.name.text === '$' &&
      ts().isIdentifier(token.expression)
    ) {
      names.push(token.expression.text);
    }
  });

  return names;
}

/** TD-0002 #7 / TD-0003 #4: two contexts' cores inject each other's facade. */
function noFacadeCycle(
  tree: Tree,
  context: CheckContext,
  reading: Reading,
): Emitted[] {
  const owners = new Map<string, string>();
  for (const [name, tokens] of reading.tokens) {
    for (const token of tokens) {
      owners.set(token.name, name);
    }
  }

  // context → injected context → the first file that injects it
  const edges = new Map<string, Map<string, string>>();
  for (const group of reading.contexts) {
    if (group.core === undefined) {
      continue;
    }
    const targets = new Map<string, string>();
    for (const file of projectSources(tree, group.core, context)) {
      for (const token of injectedTokens(tree, file)) {
        const owner = owners.get(token);
        if (
          owner !== undefined &&
          owner !== group.name &&
          !targets.has(owner)
        ) {
          targets.set(owner, file);
        }
      }
    }
    edges.set(group.name, targets);
  }

  const findings: Emitted[] = [];
  for (const group of reading.contexts) {
    for (const [other, file] of edges.get(group.name) ?? []) {
      const back = edges.get(other)?.get(group.name);
      if (back === undefined || other.localeCompare(group.name) < 0) {
        continue;
      }
      findings.push({
        id: 'no-facade-cycle',
        record: 'TD-0003',
        project: group.core?.name ?? group.name,
        file,
        message: `TD-0003: the cores of ${group.name} and ${other} inject each other's facade (${file} and ${back}) — break the cycle: one side reacts to an event of the other (nx g @tactical-ddd/nx:event) or the shared piece moves to a third context`,
      });
    }
  }

  return findings;
}

/** TD-0007 #3: a facade implementation without its contracts interface, or the reverse. */
function facadeInterfaceInContracts(tree: Tree, reading: Reading): Emitted[] {
  return reading.contexts.flatMap((group): Emitted[] => {
    const classes = (reading.facadeClasses.get(group.name) ?? []).filter(
      (declaration) =>
        group.core !== undefined && isUnder(declaration.file, group.core.root),
    );

    if (group.contracts === undefined) {
      const owner = group.core ?? group.features[0];
      if (owner === undefined) {
        return [];
      }
      const what =
        classes.length > 0
          ? `${classes[0].name} has no ${classes[0].name.replace(CORE_FACADE, '$1')}Facade interface to implement`
          : `its features have no facade to talk to`;
      const directory = contextDirectoryOf(owner);

      return [
        {
          id: 'facade-interface-in-contracts',
          record: 'TD-0007',
          project: owner.name,
          ...(classes.length > 0 ? { file: classes[0].file } : {}),
          message: `TD-0007: context ${group.name} has no contracts library, so ${what} — the domain generator writes ${directory}/contracts with the facade interface and its token`,
          fix: `nx g @tactical-ddd/nx:domain --layers=contracts --name=${group.name} --directory=${directory}`,
        },
      ];
    }

    const contracts = group.contracts;
    const exported = barrelExports(tree, barrelOf(contracts)).names;
    const missing = classes
      .map((declaration) => ({
        ...declaration,
        facade: declaration.name.replace(CORE_FACADE, '$1Facade'),
      }))
      .filter((declaration) => !exported.has(declaration.facade))
      .map(
        (declaration): Emitted => ({
          id: 'facade-interface-in-contracts',
          record: 'TD-0007',
          project: contracts.name,
          file: declaration.file,
          message: `TD-0007: ${declaration.name} implements no ${declaration.facade} exported by ${barrelOf(contracts)} — declare the ${declaration.facade} type and its token in ${contracts.root} and export them from its barrel`,
        }),
      );

    const core = group.core;
    const implemented = new Set(
      classes.map((declaration) =>
        declaration.name.replace(CORE_FACADE, '$1Facade'),
      ),
    );
    const orphans =
      core === undefined
        ? []
        : (reading.tokens.get(group.name) ?? [])
            .filter(
              (token) =>
                exported.has(token.name) && !implemented.has(token.name),
            )
            .map(
              (token): Emitted => ({
                id: 'facade-interface-in-contracts',
                record: 'TD-0007',
                project: core.name,
                file: token.file,
                message: `TD-0007: ${contracts.name} exports ${token.name} but ${core.root} has no Core${token.name} — implement it in a *.facade.ts of the core and bind it to ${token.name}.$ in the core module`,
              }),
            );

    return [...missing, ...orphans];
  });
}

const EXPORTED_PORT = /(?:ConfigPort|StoragePort)$/;

/** TD-0002 #2 / TD-0024 #4: a config or storage port public from a contracts barrel. */
function portExportedFromContracts(
  tree: Tree,
  context: CheckContext,
): Emitted[] {
  return [...context.projects.values()]
    .filter((project) => project.type === 'contracts' && isLibrary(project))
    .flatMap((project): Emitted[] => {
      const barrel = barrelOf(project);
      const ports = [...barrelExports(tree, barrel).names]
        .filter((name) => EXPORTED_PORT.test(name))
        .sort();
      if (ports.length === 0) {
        return [];
      }
      const record = project.scope === 'shared' ? 'TD-0002' : 'TD-0024';
      const home =
        project.domain === undefined
          ? 'the adapter that reads it, in shared infrastructure'
          : `${contextDirectoryOf(project)}/ports`;

      return [
        {
          id: 'port-exported-from-contracts',
          record,
          project: project.name,
          file: barrel,
          message: `${record}: ${barrel} exports ${ports.join(', ')} — a config or storage port is not a contract between contexts; move it to ${home}`,
        },
      ];
    });
}

const CONFIG_PORT_FILE = '-config.port.ts';

/**
 * TD-0005 #5 / TD-0025 #7: a `*-config.port.ts` its library's barrel does not
 * reach. A core library is left out: its barrel exports only the module
 * (TD-0017). A contracts library is left out too: a config port is not a
 * contract (TD-0002, TD-0024), so `port-exported-from-contracts` reports it
 * once its barrel exports it, and asking for that export here would make the
 * two findings ask for opposite fixes.
 */
function configPortExported(tree: Tree, context: CheckContext): Emitted[] {
  return [...context.projects.values()]
    .filter(
      (project) =>
        isLibrary(project) &&
        project.type !== 'core' &&
        project.type !== 'contracts',
    )
    .flatMap((project) => {
      const ports = projectSources(tree, project, context).filter((file) =>
        file.endsWith(CONFIG_PORT_FILE),
      );
      if (ports.length === 0) {
        return [];
      }
      const barrel = barrelOf(project);
      const reached = barrelExports(tree, barrel).files;
      const record =
        project.scope === 'shared' && project.type === 'infrastructure'
          ? 'TD-0025'
          : 'TD-0005';

      return ports
        .filter((file) => !reached.has(file))
        .map(
          (file): Emitted => ({
            id: 'config-port-exported',
            record,
            project: project.name,
            file,
            message: `${record}: ${posix.basename(file)} is not exported by ${barrel} — the composition root binds the config port, so export it: export * from './${posix.relative(posix.dirname(barrel), file).replace(/\.ts$/, '')}'`,
          }),
        );
    });
}

/** The type and interface names a `*.port.ts` file declares. */
function declaredPorts(tree: Tree, file: string): string[] {
  const sourceFile = parseSource(tree, file);
  if (sourceFile === undefined) {
    return [];
  }

  return sourceFile.statements.flatMap((statement) =>
    ts().isTypeAliasDeclaration(statement) ||
    ts().isInterfaceDeclaration(statement)
      ? [statement.name.text]
      : [],
  );
}

/** TD-0025 #5: a ports-library port implemented only in its own context's core. */
function portImplementedOutsideCore(
  tree: Tree,
  context: CheckContext,
  reading: Reading,
): Emitted[] {
  const sources = new Map<string, string[]>();
  for (const project of context.projects.values()) {
    sources.set(project.name, projectSources(tree, project, context));
  }

  // port library → port name → files of the classes that implement it
  const implementations = new Map<string, Map<string, Set<string>>>();
  for (const files of sources.values()) {
    for (const file of files) {
      const sourceFile = parseSource(tree, file);
      if (sourceFile === undefined) {
        continue;
      }
      const imports = importedNames(ts(), sourceFile);
      for (const declaration of classesOf(sourceFile)) {
        for (const port of declaration.implements) {
          for (const specifier of imports.get(port)?.keys() ?? []) {
            const library = projectOfSpecifier(file, specifier, context);
            if (library?.type !== 'ports') {
              continue;
            }
            const byPort =
              implementations.get(library.name) ??
              new Map<string, Set<string>>();
            const implementors = byPort.get(port) ?? new Set<string>();
            implementors.add(file);
            byPort.set(port, implementors);
            implementations.set(library.name, byPort);
          }
        }
      }
    }
  }

  return reading.contexts.flatMap((group) =>
    group.ports.flatMap((library) =>
      (sources.get(library.name) ?? [])
        .filter((file) => file.endsWith('.port.ts'))
        .flatMap((file): Emitted[] => {
          const implementors = declaredPorts(tree, file).flatMap((port) => [
            ...(implementations.get(library.name)?.get(port) ?? []),
          ]);
          const core = group.core;
          if (
            core === undefined ||
            implementors.length === 0 ||
            !implementors.every((implementor) =>
              isUnder(implementor, core.root),
            )
          ) {
            return [];
          }

          return [
            {
              id: 'port-implemented-outside-core',
              record: 'TD-0025',
              project: library.name,
              file,
              message: `TD-0025: ${posix.basename(file)} is implemented only in ${core.root} — a ports-library port is implemented by a platform adapter in ${contextDirectoryOf(library)}/infrastructure-<platform>; move the class there, or move the port into the core's application/ports`,
            },
          ];
        }),
    ),
  );
}

/** The fact name and `DomainEvent<'<type>', …>` types an `*.event.ts` declares. */
function declaredEvents(
  tree: Tree,
  file: string,
): Array<{ fact: string; type: string }> {
  const sourceFile = parseSource(tree, file);
  if (sourceFile === undefined) {
    return [];
  }

  return sourceFile.statements.flatMap((statement) => {
    if (
      !ts().isTypeAliasDeclaration(statement) ||
      !ts().isTypeReferenceNode(statement.type) ||
      statement.type.typeName.getText(sourceFile) !== 'DomainEvent'
    ) {
      return [];
    }
    const [first] = statement.type.typeArguments ?? [];

    return first !== undefined &&
      ts().isLiteralTypeNode(first) &&
      ts().isStringLiteral(first.literal)
      ? [{ fact: statement.name.text, type: first.literal.text }]
      : [];
  });
}

/** The string-literal first arguments of the `.on('<type>', …)` calls of a file. */
function subscribedTypes(tree: Tree, file: string): string[] {
  const sourceFile = parseSource(tree, file);
  if (sourceFile === undefined) {
    return [];
  }

  const types: string[] = [];
  forEachNode(sourceFile, (node) => {
    if (
      ts().isCallExpression(node) &&
      ts().isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'on'
    ) {
      const [type] = node.arguments;
      if (type !== undefined && ts().isStringLiteral(type)) {
        types.push(type.text);
      }
    }
  });

  return types;
}

/**
 * TD-0022 #6: an event type that appears in no `.on('<type>'` call in the
 * workspace. Every project's sources count, applications included: TD-0022
 * allows a subscription in a handler of any context or in `initAppContainer`.
 */
function eventHasHandler(
  tree: Tree,
  context: CheckContext,
  reading: Reading,
): Emitted[] {
  const subscribed = new Set<string>();
  for (const project of context.projects.values()) {
    for (const file of projectSources(tree, project, context)) {
      for (const type of subscribedTypes(tree, file)) {
        subscribed.add(type);
      }
    }
  }

  return reading.contexts.flatMap((group) => {
    const contracts = group.contracts;
    if (contracts === undefined) {
      return [];
    }

    return projectSources(tree, contracts, context)
      .filter((file) => file.endsWith('.event.ts'))
      .flatMap((file): Emitted[] => {
        const unhandled = declaredEvents(tree, file).filter(
          (event) => !subscribed.has(event.type),
        );
        if (unhandled.length === 0) {
          return [];
        }
        const fact = posix.basename(file, '.event.ts');

        return [
          {
            id: 'event-has-handler',
            record: 'TD-0022',
            project: contracts.name,
            file,
            message: `TD-0022: ${unhandled.map((event) => `'${event.type}'`).join(', ')} appears in no .on(' call in the workspace — a fact is declared with its first subscriber; choose the context that reacts to it and run the event generator with that --subscriber, or remove the event`,
            fix: `nx g @tactical-ddd/nx:event --domain=${group.name} --name=${fact} --subscriber=<context>`,
          },
        ];
      });
  });
}

/**
 * The facade, port and event rows of the TD-0028 signal inventory that pair
 * files across a context's libraries, so they are findings, not lint rules:
 * `one-facade-token-per-context` and `one-facade-class-per-context`
 * (TD-0002), `no-facade-cycle` (TD-0003), `facade-interface-in-contracts`
 * (TD-0007; also a context whose core or features have no contracts),
 * `port-exported-from-contracts` (TD-0024, TD-0002 for shared contracts),
 * `config-port-exported` (TD-0025 in shared infrastructure, TD-0005
 * elsewhere), `port-implemented-outside-core` (TD-0025) and
 * `event-has-handler` (TD-0022). Every file is read through the TypeScript
 * AST. Reads only.
 */
export const contexts: FindingFunction = (tree, context) => {
  const reading = read(tree, context);

  return [
    ...oneFacadeTokenPerContext(reading),
    ...oneFacadeClassPerContext(reading),
    ...noFacadeCycle(tree, context, reading),
    ...facadeInterfaceInContracts(tree, reading),
    ...portExportedFromContracts(tree, context),
    ...configPortExported(tree, context),
    ...portImplementedOutsideCore(tree, context, reading),
    ...eventHasHandler(tree, context, reading),
  ];
};
