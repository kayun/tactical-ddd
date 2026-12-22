/**
 * Renders the generator templates the contracts, ports, core, features,
 * infrastructure and application rules must accept (A4.2: "the generated
 * `contracts`, `ports` and `shared/contracts` templates, rendered with `ejs`
 * in the spec, are valid cases"; A4.3: the `core` templates, module, facade
 * and barrel, as valid cases; A4.4: the composition root and its spec, the
 * `features` library of every preset and the `infrastructure-<platform>`
 * libraries, as valid cases; A4.5: the generated root with the event bus live
 * and commented out, `event-bus.interface.ts` of the shared contracts and the
 * fact, handler and handler spec the `event` generator writes, as valid
 * cases). Test-only: it lives under
 * `test/`, outside `src/**` and outside the lib build (ADR-0013), and imports
 * nothing from `@nx/*` or `@tactical-ddd/*`; the templates are read from disk
 * as text, the way `rule-harness.spec.ts` reads `packages/nx/adr`.
 *
 * It does what devkit's `generateFiles` does: every file of the template
 * directory is rendered with `ejs`, written under the target directory with a
 * trailing `.template` dropped and every `__<key>__` replaced by its
 * substitution. The substitutions are copied by hand from the generators, which
 * may not be imported here:
 *
 * - `domain-contracts` — `domain/domain.ts`, the `generateFiles` call of the
 *   contracts library (`name`, `interfaceName`, `tokenOwner`, `esm`);
 * - `shared-contracts` — `shared-kernel/shared-kernel.ts`, the `generateFiles`
 *   call of `shared/contracts` (`esm`, `prefix`);
 * - `port` and `config-port` — `port/port.ts`, `portNames` and the
 *   `substitutions` of the generator (`fileName`, `typeName`, `configName`,
 *   `placement`, `tokenOwner`, `coreModuleName`);
 * - `resolver-port` — `resolver/resolver.ts`, `resolverNames` and the
 *   `substitutions` of the generator (`fileName`, `typeName`, `className`,
 *   `tokenOwner`, `esm`, `moduleName`, `contractsImport`, `runnerImport`);
 * - `shared-infrastructure` — `shared-kernel/shared-kernel.ts`, the
 *   `generateFiles` call of `shared/infrastructure` (`esm`, `prefix`,
 *   `contractsPackage`), which writes the config port of `FetchHttpTransport`;
 * - `domain-core` — `domain/domain.ts`, the `generateFiles` call of
 *   `files/core` (`name`, `className`, `propertyName`, `interfaceName`,
 *   `contractsPackage`, `esm`, `runnerImport`), rendered for a jest core with
 *   globals (`runnerImport: ''`);
 * - `use-case` — `use-case/use-case.ts`, the `files/use-case` call
 *   (`fileName`, `className`, `esm`, `runnerImport`), sample `place-order`;
 * - `resolver` — `resolver/resolver.ts`, the `files/resolver` call, with the
 *   same `substitutions` object as `resolver-port`, so the two render as the
 *   pair the generator writes;
 * - `domain-interceptor` — `interceptor/interceptor.ts`, the `files/domain`
 *   call of `writeDomainInterceptor` (`fileName`, `className`, `esm`,
 *   `moduleName`, `contractsImport`, `runnerImport`), sample `auth`;
 * - `composition-root` — `composition-root/composition-root.ts`, the
 *   `files/src` call (`domains`, `modules`, `startHooks`,
 *   `sharedContractsPackage`, `sharedInfrastructurePackage`), rendered for an
 *   application `web` loading the `orders` core and features (A4.4) and the
 *   shared libraries `sharedLibraries` names: both (the default; the bus and
 *   the HTTP transport bound live), the shared contracts alone (the bus live,
 *   no transport, as `discoverFetchHttpTransport` is not asked) or none (the
 *   bus commented out, CLAUDE §7.3), each missing package passed as `''`;
 * - `composition-root-spec` — `composition-root/composition-root.ts`, the
 *   `files/spec` call of the root's spec (`facades` as `facadesToResolve`
 *   returns them, `runnerImport`, `esm`);
 * - `domain-features` — `domain/domain.ts`, the `files/features/<preset>`
 *   call of `scaffoldFeatures` (`name`, `className`, `propertyName`,
 *   `interfaceName`, `contractsPackage`, `esm`, `runnerImport`), one preset
 *   (`react`, `vue`, `lit`) per render;
 * - `domain-infrastructure` — `domain/domain.ts`, the `files/infrastructure`
 *   call (`name`, `propertyName`, `platform`, `platformClassName`,
 *   `portsPackage`, `corePackage`, `esm`, `runnerImport`), one platform per
 *   render;
 * - `shared-infrastructure-platform` — `shared-kernel/shared-kernel.ts`, the
 *   `files/infrastructure-platform` call (`platform`, `platformClassName`,
 *   `contractsPackage`, `prefix`, `esm`, `runnerImport`), one platform per
 *   render;
 * - `event` — `event/event.ts`, the `files` call of the fact (`fileName`,
 *   `factName`, `eventType`, `unionName`, `domain`, `declareUnion`), written
 *   into the publisher's contracts under `lib/events` (`EVENTS_DIRECTORY`),
 *   sample fact `order-placed` of `orders`, with and without the union;
 * - `event-handler` and `event-handler-spec` — `event/event.ts`, the
 *   `handler-files/handler` and `handler-files/spec` calls, with the one
 *   `substitutions` object the generator hands to both (`factName`,
 *   `eventType`, `unionName`, `subscriber`, `subscriberClassName`,
 *   `moduleName`, `handlerFileName`, `handlerClassName`,
 *   `publisherContractsImport`, `sharedContractsImport`, `esm`,
 *   `runnerImport`), written into the subscriber's core under
 *   `lib/application/event-handlers` (`HANDLERS_DIRECTORY`), sample subscriber
 *   `billing` of the `orders` fact.
 *
 * Keeping them in step is the job of `render-template.spec.ts`: a template
 * that reads a substitution missing here fails to render (`x is not defined`).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { render } from 'ejs';

/** The generator directory of `packages/nx`, read from disk. */
export const TEMPLATES_ROOT = join(__dirname, '../../nx/src/generators');

export type TemplateGroup =
  | 'domain-contracts'
  | 'shared-contracts'
  | 'port'
  | 'config-port'
  | 'resolver-port'
  | 'shared-infrastructure'
  | 'domain-core'
  | 'use-case'
  | 'resolver'
  | 'domain-interceptor'
  | 'composition-root'
  | 'composition-root-spec'
  | 'domain-features'
  | 'domain-infrastructure'
  | 'shared-infrastructure-platform'
  | 'event'
  | 'event-handler'
  | 'event-handler-spec';

/** The UI presets with a `features` template directory. */
export type FeaturesPreset = 'react' | 'vue' | 'lit';

/**
 * The shared libraries a workspace has when its composition root is written:
 * `libs/shared/contracts` and `libs/shared/infrastructure` (with the fetch
 * transport), the contracts alone, or neither.
 */
export type SharedLibraries =
  | 'contracts-and-infrastructure'
  | 'contracts'
  | 'none';

/** The platforms an `infrastructure-<platform>` library is written for. */
export type InfrastructurePlatform = 'node' | 'web' | 'native';

/**
 * The template directory of each group, relative to `TEMPLATES_ROOT`. For
 * `domain-features` it is the parent of the preset directories; the preset's
 * own directory is chosen per render (`templateDirectoryOf`).
 */
export const TEMPLATE_DIRECTORIES: Readonly<Record<TemplateGroup, string>> = {
  'domain-contracts': 'domain/files/contracts',
  'shared-contracts': 'shared-kernel/files/contracts',
  port: 'port/files/port',
  'config-port': 'port/files/config-port',
  'resolver-port': 'resolver/files/port',
  'shared-infrastructure': 'shared-kernel/files/infrastructure',
  'domain-core': 'domain/files/core',
  'use-case': 'use-case/files/use-case',
  resolver: 'resolver/files/resolver',
  'domain-interceptor': 'interceptor/files/domain',
  'composition-root': 'composition-root/files/src',
  'composition-root-spec': 'composition-root/files/spec',
  'domain-features': 'domain/files/features',
  'domain-infrastructure': 'domain/files/infrastructure',
  'shared-infrastructure-platform':
    'shared-kernel/files/infrastructure-platform',
  event: 'event/files',
  'event-handler': 'event/handler-files/handler',
  'event-handler-spec': 'event/handler-files/spec',
};

export interface RenderedTemplate {
  /** The rendered source. */
  readonly code: string;
  /** The workspace-relative POSIX path the generator writes the file to. */
  readonly filename: string;
}

export interface RenderOptions {
  /** The context (`domain`) name, kebab-case. Default `orders`. */
  readonly context?: string;
  /**
   * The port name, kebab-case. Default `payment-gateway` for `port`,
   * `payment` for `config-port` and `sign-in` for `resolver-port` and
   * `resolver`, which share one set of substitutions.
   */
  readonly port?: string;
  /** Where a `port` goes (TD-0025). Default `ports`; ignored by other groups. */
  readonly placement?: 'core' | 'ports';
  /** The library is an ES module (barrel specifiers end in `.js`). Default `false`. */
  readonly esm?: boolean;
  /** The UI preset of `domain-features`. Default `react`; ignored by other groups. */
  readonly preset?: FeaturesPreset;
  /**
   * The platform of `domain-infrastructure` and
   * `shared-infrastructure-platform`. Default `node`; ignored by other groups.
   */
  readonly platform?: InfrastructurePlatform;
  /**
   * The shared libraries of `composition-root`. Default
   * `contracts-and-infrastructure`; ignored by other groups.
   */
  readonly sharedLibraries?: SharedLibraries;
  /**
   * The fact of `event`, `event-handler` and `event-handler-spec`, kebab-case.
   * Default `order-placed`. `context` is its publisher.
   */
  readonly fact?: string;
  /**
   * The subscriber context of `event-handler` and `event-handler-spec`,
   * kebab-case. Default `billing`; ignored by other groups.
   */
  readonly subscriber?: string;
  /**
   * `event` declares the publisher's union (its first fact). Default `true`;
   * ignored by other groups.
   */
  readonly declareUnion?: boolean;
}

/** `payment-gateway` → `PaymentGateway`. */
function toClassName(kebab: string): string {
  return kebab
    .split(/[-_\s]+/)
    .filter((part) => part !== '')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

/** `payment-gateway` → `paymentGateway`. */
function toPropertyName(kebab: string): string {
  const className = toClassName(kebab);
  return className.charAt(0).toLowerCase() + className.slice(1);
}

/** `value` without `suffix`, unless that would leave nothing (as `port.ts`). */
function stripSuffix(value: string, suffix: string): string {
  return value.endsWith(suffix) && value.length > suffix.length
    ? value.slice(0, -suffix.length)
    : value;
}

function toPosix(path: string): string {
  return path.split(sep).join('/');
}

/** Every file under `directory`, as POSIX paths relative to it, sorted. */
export function listTemplateFiles(directory: string): string[] {
  const absolute = join(TEMPLATES_ROOT, directory);
  return readdirSync(absolute, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      toPosix(relative(absolute, join(entry.parentPath, entry.name))),
    )
    .sort();
}

/** A TypeScript template: `*.ts` or `*.ts.template` (not the README). */
export function isTypeScriptTemplate(file: string): boolean {
  return /\.ts(?:\.template)?$/.test(file);
}

/**
 * Renders one template the way `generateFiles` does.
 *
 * @param template path relative to `TEMPLATES_ROOT`
 * @param templateDirectory the directory `generateFiles` is given, relative to
 *   `TEMPLATES_ROOT`; the file's path inside it is kept under `targetDirectory`
 * @param targetDirectory the workspace-relative directory the generator writes to
 */
export function renderTemplate(
  template: string,
  templateDirectory: string,
  targetDirectory: string,
  substitutions: Readonly<Record<string, unknown>>,
): RenderedTemplate {
  const absolute = join(TEMPLATES_ROOT, template);
  const code = render(readFileSync(absolute, 'utf-8'), substitutions, {
    filename: absolute,
  });
  let filename = `${targetDirectory}/${toPosix(
    relative(join(TEMPLATES_ROOT, templateDirectory), absolute),
  )}`;
  if (filename.endsWith('.template')) {
    filename = filename.slice(0, -'.template'.length);
  }
  for (const [key, value] of Object.entries(substitutions)) {
    filename = filename.split(`__${key}__`).join(String(value));
  }
  return { code, filename };
}

interface GroupTarget {
  readonly targetDirectory: string;
  readonly substitutions: Readonly<Record<string, unknown>>;
}

/**
 * The one `substitutions` object `resolver.ts` hands to both its `files/port`
 * and `files/resolver` calls, so the port and the resolver render as a pair.
 */
function resolverSubstitutions(
  context: string,
  esm: boolean,
  port: string | undefined,
): Readonly<Record<string, unknown>> {
  const kebab = stripSuffix(port ?? 'sign-in', '-resolver');
  const fileName = stripSuffix(kebab, '-port');
  const className = toClassName(fileName);
  return {
    fileName,
    typeName: `${className}Port`,
    className,
    tokenOwner: context,
    esm,
    moduleName: `${toPropertyName(context)}CoreModule`,
    contractsImport: 'shared-contracts',
    runnerImport: '',
  };
}

/**
 * The one `substitutions` object `event.ts` hands to both its
 * `handler-files/handler` and `handler-files/spec` calls, for the default
 * handler name (`handlerNames` with no action), packages without an
 * organization prefix and a jest core with globals.
 */
function eventHandlerSubstitutions(
  context: string,
  subscriber: string,
  fact: string,
  esm: boolean,
): Readonly<Record<string, unknown>> {
  const factName = toClassName(fact);
  return {
    factName,
    eventType: `${context}.${factName}`,
    unionName: `${toClassName(context)}Event`,
    subscriber,
    subscriberClassName: toClassName(subscriber),
    moduleName: `${toPropertyName(subscriber)}CoreModule`,
    handlerFileName: fact,
    handlerClassName: `${factName}EventHandler`,
    publisherContractsImport: `${context}-contracts`,
    sharedContractsImport: 'shared-contracts',
    esm,
    runnerImport: '',
  };
}

/**
 * The directory `generateFiles` is given for a group, relative to
 * `TEMPLATES_ROOT`: `TEMPLATE_DIRECTORIES[group]`, plus the preset directory
 * for `domain-features` (as `resolve(__dirname, 'files/features', group)`).
 */
export function templateDirectoryOf(
  group: TemplateGroup,
  options: RenderOptions = {},
): string {
  const directory = TEMPLATE_DIRECTORIES[group];
  return group === 'domain-features'
    ? `${directory}/${options.preset ?? 'react'}`
    : directory;
}

function targetOf(group: TemplateGroup, options: RenderOptions): GroupTarget {
  const context = options.context ?? 'orders';
  const esm = options.esm ?? false;
  const coreModuleName = `${toPropertyName(context)}CoreModule`;
  const platform = options.platform ?? 'node';
  const fact = options.fact ?? 'order-placed';
  const subscriber = options.subscriber ?? 'billing';
  switch (group) {
    case 'domain-contracts':
      return {
        targetDirectory: `libs/${context}/contracts`,
        substitutions: {
          name: context,
          interfaceName: `${toClassName(context)}Facade`,
          tokenOwner: context,
          esm,
        },
      };
    case 'shared-contracts':
      return {
        targetDirectory: 'libs/shared/contracts',
        substitutions: { esm, prefix: '' },
      };
    case 'port': {
      const placement = options.placement ?? 'ports';
      const fileName = stripSuffix(options.port ?? 'payment-gateway', '-port');
      return {
        targetDirectory:
          placement === 'core'
            ? `libs/${context}/core/src/lib/application/ports`
            : `libs/${context}/ports/src/lib`,
        substitutions: {
          fileName,
          typeName: `${toClassName(fileName)}Port`,
          configName: '',
          placement,
          tokenOwner: context,
          coreModuleName,
        },
      };
    }
    case 'config-port': {
      const base = stripSuffix(
        stripSuffix(options.port ?? 'payment', '-port'),
        '-config',
      );
      return {
        targetDirectory: `libs/${context}/ports/src/lib`,
        substitutions: {
          fileName: `${base}-config`,
          typeName: `${toClassName(base)}ConfigPort`,
          configName: `${toClassName(base)}Config`,
          placement: 'config',
          tokenOwner: context,
          coreModuleName,
        },
      };
    }
    case 'resolver-port':
      return {
        targetDirectory: `libs/${context}/core/src/lib/application/ports`,
        substitutions: resolverSubstitutions(context, esm, options.port),
      };
    case 'resolver':
      return {
        targetDirectory: `libs/${context}/core/src/lib/infrastructure/resolvers`,
        substitutions: resolverSubstitutions(context, esm, options.port),
      };
    case 'shared-infrastructure':
      return {
        targetDirectory: 'libs/shared/infrastructure',
        substitutions: {
          esm,
          prefix: '',
          contractsPackage: 'shared-contracts',
        },
      };
    case 'domain-core':
      return {
        targetDirectory: `libs/${context}/core`,
        substitutions: {
          name: context,
          className: toClassName(context),
          propertyName: toPropertyName(context),
          interfaceName: `${toClassName(context)}Facade`,
          // `layerName(options, 'contracts')` with no organization prefix.
          contractsPackage: `${context}-contracts`,
          esm,
          // `moduleSpecRunnerImport` of a jest core with globals.
          runnerImport: '',
        },
      };
    case 'use-case':
      return {
        targetDirectory: `libs/${context}/core/src/lib/application/use-cases`,
        substitutions: {
          fileName: 'place-order',
          className: 'PlaceOrder',
          esm,
          runnerImport: '',
        },
      };
    case 'domain-interceptor':
      return {
        targetDirectory: `libs/${context}/core/src/lib/infrastructure/interceptors`,
        substitutions: {
          fileName: 'auth',
          className: 'Auth',
          esm,
          moduleName: coreModuleName,
          contractsImport: 'shared-contracts',
          runnerImport: '',
        },
      };
    case 'composition-root': {
      // One `DomainModules` entry, as `composition-root.ts` collects it for a
      // context whose core, features and contracts barrels all export their
      // subject; packages without an organization prefix.
      const className = toClassName(context);
      const propertyName = toPropertyName(context);
      const domain = {
        name: context,
        corePackage: `${context}-core`,
        coreModule: coreModuleName,
        startHook: `start${className}`,
        featuresPackage: `${context}-features`,
        featuresModule: `${propertyName}FeaturesModule`,
        contractsPackage: `${context}-contracts`,
        facade: `${className}Facade`,
      };
      // The transport package is looked for only when the shared contracts
      // exist; a missing package is passed as `''` (`?? ''`).
      const sharedLibraries =
        options.sharedLibraries ?? 'contracts-and-infrastructure';
      return {
        targetDirectory: 'apps/web/src',
        substitutions: {
          domains: [domain],
          modules: [domain.coreModule, domain.featuresModule],
          startHooks: [domain.startHook],
          sharedContractsPackage:
            sharedLibraries === 'none' ? '' : 'shared-contracts',
          sharedInfrastructurePackage:
            sharedLibraries === 'contracts-and-infrastructure'
              ? 'shared-infrastructure'
              : '',
        },
      };
    }
    case 'composition-root-spec':
      return {
        targetDirectory: 'apps/web/src',
        substitutions: {
          // `facadesToResolve` of the one domain above.
          facades: [
            {
              facade: `${toClassName(context)}Facade`,
              contractsPackage: `${context}-contracts`,
            },
          ],
          runnerImport: '',
          esm,
        },
      };
    case 'domain-features':
      return {
        targetDirectory: `libs/${context}/features`,
        substitutions: {
          name: context,
          className: toClassName(context),
          propertyName: toPropertyName(context),
          interfaceName: `${toClassName(context)}Facade`,
          contractsPackage: `${context}-contracts`,
          esm,
          runnerImport: '',
        },
      };
    case 'domain-infrastructure':
      return {
        targetDirectory: `libs/${context}/infrastructure-${platform}`,
        substitutions: {
          name: context,
          propertyName: toPropertyName(context),
          platform,
          platformClassName: toClassName(platform),
          portsPackage: `${context}-ports`,
          corePackage: `${context}-core`,
          esm,
          runnerImport: '',
        },
      };
    case 'shared-infrastructure-platform':
      return {
        targetDirectory: `libs/shared/infrastructure-${platform}`,
        substitutions: {
          platform,
          platformClassName: toClassName(platform),
          contractsPackage: 'shared-contracts',
          prefix: '',
          esm,
          runnerImport: '',
        },
      };
    case 'event': {
      const factName = toClassName(fact);
      return {
        // `contracts.sourceRoot` + `EVENTS_DIRECTORY`.
        targetDirectory: `libs/${context}/contracts/src/lib/events`,
        substitutions: {
          fileName: fact,
          factName,
          eventType: `${context}.${factName}`,
          unionName: `${toClassName(context)}Event`,
          domain: context,
          declareUnion: options.declareUnion ?? true,
        },
      };
    }
    case 'event-handler':
    case 'event-handler-spec':
      return {
        // `core.sourceRoot` + `HANDLERS_DIRECTORY`.
        targetDirectory: `libs/${subscriber}/core/src/lib/application/event-handlers`,
        substitutions: eventHandlerSubstitutions(
          context,
          subscriber,
          fact,
          esm,
        ),
      };
  }
}

/** Renders every TypeScript template of a group, in path order. */
export function renderGroup(
  group: TemplateGroup,
  options: RenderOptions = {},
): RenderedTemplate[] {
  const directory = templateDirectoryOf(group, options);
  const { targetDirectory, substitutions } = targetOf(group, options);
  return listTemplateFiles(directory)
    .filter(isTypeScriptTemplate)
    .map((file) =>
      renderTemplate(
        `${directory}/${file}`,
        directory,
        targetDirectory,
        substitutions,
      ),
    );
}

const PRESETS: readonly FeaturesPreset[] = ['react', 'vue', 'lit'];
const PLATFORMS: readonly InfrastructurePlatform[] = ['node', 'web', 'native'];
const SHARED_LIBRARIES: readonly SharedLibraries[] = [
  'contracts-and-infrastructure',
  'contracts',
  'none',
];

/**
 * Every template group rendered with the option variants of
 * `test/templates.spec.ts`: the two `port` placements, every preset, every
 * platform, every set of shared libraries and the `event` union declared or
 * not; every other group with its defaults. The valid cases a rule that runs
 * in every layer takes from the templates (ADR-0027).
 */
export function renderAllGroups(): RenderedTemplate[] {
  return (Object.keys(TEMPLATE_DIRECTORIES) as TemplateGroup[]).flatMap(
    (group): RenderedTemplate[] => {
      switch (group) {
        case 'port':
          return [
            ...renderGroup(group, { placement: 'ports' }),
            ...renderGroup(group, { placement: 'core' }),
          ];
        case 'domain-features':
          return PRESETS.flatMap((preset) => renderGroup(group, { preset }));
        case 'domain-infrastructure':
        case 'shared-infrastructure-platform':
          return PLATFORMS.flatMap((platform) =>
            renderGroup(group, { platform }),
          );
        case 'composition-root':
          return SHARED_LIBRARIES.flatMap((sharedLibraries) =>
            renderGroup(group, { sharedLibraries }),
          );
        case 'event':
          return [true, false].flatMap((declareUnion) =>
            renderGroup(group, { declareUnion }),
          );
        default:
          return renderGroup(group);
      }
    },
  );
}
