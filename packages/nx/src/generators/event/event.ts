import { formatFiles, joinPathFragments, names, type Tree } from '@nx/devkit';
import { posix, resolve } from 'path';

import { appendToUnion } from './event-union';
import type { EventGeneratorSchema } from './schema';
import { ModuleFormat } from '../../types';
import { appTestRunner } from '../../utils/app-test-runner';
import { CORE_PACKAGE, coreVersion } from '../../utils/core-runtime';
import { declarePackage } from '../../utils/declare-dependencies';
import {
  elementNames,
  ensureBarrelExport,
  generateElementFiles,
} from '../../utils/element-files';
import { info, warning } from '../../utils/logger';
import { addBinding } from '../../utils/module-bindings';
import { resolveInModuleSpec } from '../../utils/module-spec-resolutions';
import { addStart } from '../../utils/module-starts';
import {
  type ContextLibrary,
  resolveContext,
  resolveSharedKernel,
  SHARED_KERNEL_COMMAND,
} from '../../utils/resolve-context';
import { resolveLibraryModuleFormat } from '../../utils/resolve-module-format';
import { workspacePackageRange } from '../../utils/workspace-package-range';

/** Where a context's facts live inside its contracts source root (TD-0022). */
const EVENTS_DIRECTORY = 'lib/events';

/**
 * Suffixes a fact may not end with: a state change with no fact in it is a
 * watch (TD-0009), and a request is a facade call, never a fact on the bus
 * (TD-0022).
 */
const REJECTED_SUFFIXES: readonly { suffixes: RegExp; reason: string }[] = [
  {
    suffixes: /(?:Changed|Updated|Invalidated)$/,
    reason:
      'a state change with no business fact in it is a watch, not an event (TD-0009)',
  },
  {
    suffixes: /(?:Request|Command|Query)$/,
    reason:
      'a request is a facade call and never goes on the bus, which carries facts only (TD-0022)',
  },
];

/** The names one fact of one publisher is written with (TD-0022, TD-0023). */
export interface EventNames {
  /** Kebab-case file base name: `<fileName>.event.ts`. */
  fileName: string;
  /** The fact's type alias, e.g. `OrderPlaced`. */
  factName: string;
  /** The `type` tag, `'<context>.<PastTenseFact>'`, e.g. `orders.OrderPlaced`. */
  eventType: string;
  /** The publisher's union, e.g. `OrdersEvent`. */
  unionName: string;
}

/** The file, fact, tag and union names of fact `name` published by `domain`. */
export function eventNames(domain: string, name: string): EventNames {
  const { fileName, className } = elementNames(name);

  return {
    fileName,
    factName: className,
    eventType: `${domain}.${className}`,
    unionName: `${names(domain).className}Event`,
  };
}

/** Where a subscriber's event handlers live inside its core source root (TD-0023). */
const HANDLERS_DIRECTORY = 'lib/application/event-handlers';

/**
 * Declares a fact with its first subscriber (TD-0022, ADR-0023). In the
 * publisher's contracts, `src/lib/events/<name>.event.ts` holds the fact
 * `DomainEvent<'<publisher>.<Fact>', …>` and, in the context's first event
 * file, the union `<Publisher>Event`; a later fact is appended to that union
 * through the AST. The barrel exports the file. In the subscriber's core,
 * `application/event-handlers/<x>.event-handler.ts` holds the `*EventHandler`
 * whose `start()` returns `bus.on('<publisher>.<Fact>', …)`, with its spec;
 * `<subscriber>CoreModule` binds it and `start<Subscriber>` starts it, both
 * through the module helpers (ADR-0014). The manifests declare what the
 * written files import. The line that joins the union to `AppEvent` is
 * logged: no composition root is opened. An existing file is never
 * overwritten and no library is created (TD-0007).
 */
export async function eventGenerator(
  tree: Tree,
  options: EventGeneratorSchema,
): Promise<void> {
  // Every check before the first write, so a bad name, a missing context or a
  // missing library leaves the tree as it was (ADR-0015, ADR-0019).
  const { fileName, factName, eventType, unionName } = eventNames(
    options.domain,
    options.name,
  );
  assertFactName(factName);
  const handler = handlerNames(fileName, options.handler);
  const publisher = resolveContext(tree, options.domain);
  const { contracts } = publisher;
  if (contracts === undefined) {
    throw new Error(
      `Context "${options.domain}" has no contracts library (no project ` +
        `tagged "domain:${options.domain}" and "type:contracts"), where its ` +
        `facts live (TD-0022). Create it with: nx g @tactical-ddd/nx:domain ` +
        `${options.domain} --directory=${publisher.directory} --layers=contracts`,
    );
  }
  const subscriber = resolveContext(tree, options.subscriber);
  const shared = resolveSharedKernel(tree).contracts;
  if (shared === undefined) {
    throw new Error(
      `No shared contracts library (a project tagged "scope:shared" and ` +
        `"type:contracts") declares EventBus, which an event handler takes ` +
        `(TD-0022). Create the shared kernel first: ${SHARED_KERNEL_COMMAND}`,
    );
  }

  const contractsSuffix =
    resolveLibraryModuleFormat(tree, contracts.root) === ModuleFormat.EsModule
      ? '.js'
      : '';
  const eventsDirectory = joinPathFragments(
    contracts.sourceRoot,
    EVENTS_DIRECTORY,
  );
  const eventPath = joinPathFragments(eventsDirectory, `${fileName}.event.ts`);
  const unionFile = fileDeclaring(tree, eventsDirectory, eventPath, unionName);

  // The fact, in the publisher's contracts.
  const [[, result]] = generateElementFiles(
    tree,
    resolve(__dirname, 'files'),
    eventsDirectory,
    {
      fileName,
      factName,
      eventType,
      unionName,
      domain: options.domain,
      declareUnion: unionFile === undefined,
    },
    [eventPath],
  );
  if (result === 'written') {
    info(`Wrote ${eventPath}.`);
  }
  if (
    ensureBarrelExport(
      tree,
      contracts.barrel,
      `./${EVENTS_DIRECTORY}/${fileName}.event`,
    ) === 'added'
  ) {
    info(`Exported ${eventPath} from ${contracts.barrel}.`);
  }

  if (unionFile === undefined) {
    if (result === 'written') {
      info(
        `Add ${unionName} to AppEvent in the composition root (TD-0022):\n` +
          `  import type { ${unionName} } from '${contracts.importPath}';\n` +
          `  export type AppEvent = … | ${unionName};`,
      );
    }
  } else {
    joinUnion(tree, unionFile, unionName, factName, {
      specifier: `./${fileName}.event${contractsSuffix}`,
    });
  }

  // The handler, in the subscriber's core.
  const { core } = subscriber;
  const coreEsm =
    resolveLibraryModuleFormat(tree, core.root) === ModuleFormat.EsModule;
  const handlersDirectory = joinPathFragments(
    core.sourceRoot,
    HANDLERS_DIRECTORY,
  );
  const handlerPath = joinPathFragments(
    handlersDirectory,
    `${handler.fileName}.event-handler.ts`,
  );
  const specPath = joinPathFragments(
    handlersDirectory,
    `${handler.fileName}.event-handler.spec.ts`,
  );
  const runner = appTestRunner(tree, core.root);
  const subscriberClassName = names(subscriber.name).className;
  const substitutions = {
    factName,
    eventType,
    unionName,
    subscriber: subscriber.name,
    subscriberClassName,
    moduleName: `${names(subscriber.name).propertyName}CoreModule`,
    handlerFileName: handler.fileName,
    handlerClassName: handler.className,
    publisherContractsImport: contracts.importPath,
    sharedContractsImport: shared.importPath,
    esm: coreEsm,
    runnerImport: runner === undefined || runner.globals ? '' : runner.name,
  };
  for (const [path, written] of generateElementFiles(
    tree,
    resolve(__dirname, 'handler-files/handler'),
    handlersDirectory,
    substitutions,
    [handlerPath],
  )) {
    if (written === 'written') {
      info(`Wrote ${path}.`);
    }
  }
  // A library whose test target finds no spec fails `nx test`, so the handler
  // brings one; without a runner nothing would run it (as for a resolver).
  if (runner === undefined) {
    info(
      `${core.project} has no jest or vitest configuration: ${specPath} was not written.`,
    );
  } else {
    generateElementFiles(
      tree,
      resolve(__dirname, 'handler-files/spec'),
      handlersDirectory,
      substitutions,
      [specPath],
    );
  }

  wireHandler(tree, core, {
    className: handler.className,
    hook: `start${subscriberClassName}`,
    moduleName: substitutions.moduleName,
    directory: handlersDirectory,
    file: `${handler.fileName}.event-handler${coreEsm ? '.js' : ''}`,
    sharedContractsImport: shared.importPath,
  });

  // What the written files import: the kernel's `DomainEvent` in contracts;
  // the publisher's facts, the shared `EventBus` and `Unsubscribe` in core.
  declare(tree, contracts.root, CORE_PACKAGE, coreVersion(tree));
  const workspaceRange = workspacePackageRange(tree);
  declare(tree, core.root, contracts.importPath, workspaceRange);
  declare(tree, core.root, shared.importPath, workspaceRange);
  declare(tree, core.root, CORE_PACKAGE, coreVersion(tree));

  await formatFiles(tree);
}

/**
 * The handler's file and class names: `<Fact>EventHandler`, or
 * `<Action>On<Fact>EventHandler` when `handler` names the action (TD-0009).
 * An empty `handler` (an empty prompt answer) is the default (ADR-0023).
 */
export function handlerNames(
  factFileName: string,
  handler: string | undefined,
): { fileName: string; className: string } {
  const action = handler?.trim() ?? '';
  const { fileName, className } = elementNames(
    action === '' ? factFileName : `${action}-on-${factFileName}`,
  );

  return { fileName, className: `${className}EventHandler` };
}

/**
 * Appends the fact to the publisher's union through the AST; when the file is
 * not in a shape the helper edits, the lines to add are logged.
 */
function joinUnion(
  tree: Tree,
  unionFile: string,
  unionName: string,
  factName: string,
  { specifier }: { specifier: string },
): void {
  const result = appendToUnion(tree, unionFile, unionName, factName, specifier);
  if (result === 'added') {
    info(`Added ${factName} to ${unionName} in ${unionFile}.`);
  } else if (result === 'unrecognised') {
    warning(
      `${unionFile} is not in a shape the generator can edit; add ` +
        `${factName} to ${unionName} by hand:\n` +
        `  import type { ${factName} } from '${specifier}';\n` +
        `  export type ${unionName} = … | ${factName};`,
    );
  }
}

/**
 * Binds the handler to itself in the subscriber's core module and pushes its
 * start onto the start hook's `stops`, through the module helpers (ADR-0014).
 * When the module is missing or a helper does not recognise its shape, the
 * files stay written and the line to add is logged.
 */
function wireHandler(
  tree: Tree,
  core: ContextLibrary,
  handler: {
    className: string;
    hook: string;
    moduleName: string;
    directory: string;
    file: string;
    sharedContractsImport: string;
  },
): void {
  const { modulePath } = core;
  const moduleDirectory =
    modulePath === undefined
      ? joinPathFragments(core.sourceRoot, 'lib')
      : posix.dirname(modulePath);
  const imports = [
    {
      name: handler.className,
      from: `${relativeSpecifier(moduleDirectory, handler.directory)}/${handler.file}`,
    },
  ];
  const importLine = `import { ${handler.className} } from '${imports[0].from}';`;
  const call = `bind(${handler.className}).toSelf().inSingletonScope();`;
  const bindLines = `${importLine}\n  options.${call}`;
  const startLines = `${importLine}\n  stops.push(container.get(${handler.className}).start());`;

  if (modulePath === undefined) {
    warning(
      `No *.module.ts was found in ${moduleDirectory}; bind the handler in ` +
        `${handler.moduleName} and start it in ${handler.hook} by hand:\n` +
        `  ${bindLines}\n  ${startLines}`,
    );
    return;
  }

  const bound = addBinding(tree, modulePath, {
    imports,
    call,
    token: handler.className,
  });
  if (bound === 'added') {
    info(`Bound ${handler.className} in ${modulePath}.`);
  }
  if (bound === 'unrecognised') {
    warning(
      `${modulePath} is not in a shape the generator can edit; bind the ` +
        `handler in ${handler.moduleName} by hand:\n  ${bindLines}`,
    );
  } else {
    // Each binding is resolved in the module spec; the bus the handler
    // injects is bound by the composition root, so the spec binds a real one
    // that reports a failure with its event type, as the root's does
    // (TD-0017, TD-0022).
    resolveInModuleSpec(tree, modulePath, {
      imports,
      token: handler.className,
      target: handler.className,
      doubles: [
        {
          token: 'EventBus.$',
          value:
            'new DomainEventBus({ onError: (error, event) => { ' +
            'console.error({ eventType: event.type, error }); } })',
          imports: [
            { name: 'EventBus', from: handler.sharedContractsImport },
            { name: 'DomainEventBus', from: CORE_PACKAGE },
          ],
        },
      ],
    });
  }

  const started = addStart(tree, modulePath, {
    hook: handler.hook,
    imports,
    target: handler.className,
  });
  if (started === 'added') {
    info(`Started ${handler.className} in ${handler.hook} of ${modulePath}.`);
  } else if (started === 'unrecognised') {
    warning(
      `${handler.hook} in ${modulePath} is not in a shape the generator can ` +
        `edit; start the handler in it by hand, before it returns:\n  ${startLines}`,
    );
  }
}

/** Declares a package in a manifest unless it is there, and logs a write. */
function declare(
  tree: Tree,
  root: string,
  packageName: string,
  range: string,
): void {
  if (declarePackage(tree, root, packageName, range)) {
    info(
      `Declared ${packageName}@${range} in ${joinPathFragments(root, 'package.json')}.`,
    );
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

/** Rejects a fact named as a state change or a request (TD-0009, TD-0022). */
function assertFactName(factName: string): void {
  const rejected = REJECTED_SUFFIXES.find(({ suffixes }) =>
    suffixes.test(factName),
  );
  if (rejected !== undefined) {
    throw new Error(
      `"${factName}" is not a fact: ${rejected.reason}. Name the business ` +
        `fact in the past tense, e.g. order-placed or address-corrected.`,
    );
  }
}

/**
 * The other `*.event.ts` file of `directory` that already declares
 * `export type <unionName>`, so a second fact does not declare the union again
 * (two barrel `export *` of one name would clash).
 */
function fileDeclaring(
  tree: Tree,
  directory: string,
  except: string,
  unionName: string,
): string | undefined {
  const declaration = new RegExp(`export\\s+type\\s+${unionName}\\b`);

  return tree
    .children(directory)
    .filter((child) => child.endsWith('.event.ts'))
    .map((child) => joinPathFragments(directory, child))
    .filter((path) => path !== except && tree.isFile(path))
    .sort()
    .find((path) => declaration.test(tree.read(path, 'utf-8') ?? ''));
}

export default eventGenerator;
