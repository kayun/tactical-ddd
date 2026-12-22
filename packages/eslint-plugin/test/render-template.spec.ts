import { parse } from '@typescript-eslint/parser';
import { classifyFilePath } from '../src/utils/file-path.js';
import {
  TEMPLATE_DIRECTORIES,
  isTypeScriptTemplate,
  listTemplateFiles,
  renderGroup,
  type RenderOptions,
  type RenderedTemplate,
  type TemplateGroup,
} from './render-template.js';

interface Case {
  readonly title: string;
  readonly group: TemplateGroup;
  readonly options: RenderOptions;
  readonly filenames: readonly string[];
  readonly layer: 'contracts' | 'ports' | 'core' | 'infrastructure';
  readonly scope: 'context' | 'shared';
  readonly context: string | undefined;
  readonly libFolder?: string;
}

const CASES: readonly Case[] = [
  {
    title: 'domain contracts',
    group: 'domain-contracts',
    options: {},
    filenames: [
      'libs/orders/contracts/src/index.ts',
      'libs/orders/contracts/src/lib/interfaces/orders-facade.interface.ts',
    ],
    layer: 'contracts',
    scope: 'context',
    context: 'orders',
  },
  {
    title: 'shared contracts',
    group: 'shared-contracts',
    options: {},
    filenames: [
      'libs/shared/contracts/src/index.ts',
      'libs/shared/contracts/src/lib/interfaces/event-bus.interface.ts',
      'libs/shared/contracts/src/lib/interfaces/http-transport.interface.ts',
    ],
    layer: 'contracts',
    scope: 'shared',
    context: undefined,
  },
  {
    title: 'port, placement ports',
    group: 'port',
    options: { placement: 'ports' },
    filenames: ['libs/orders/ports/src/lib/payment-gateway.port.ts'],
    layer: 'ports',
    scope: 'context',
    context: 'orders',
  },
  {
    title: 'port, placement core',
    group: 'port',
    options: { placement: 'core' },
    filenames: [
      'libs/orders/core/src/lib/application/ports/payment-gateway.port.ts',
    ],
    layer: 'core',
    scope: 'context',
    context: 'orders',
    libFolder: 'application',
  },
  {
    title: 'config port',
    group: 'config-port',
    options: {},
    filenames: ['libs/orders/ports/src/lib/payment-config.port.ts'],
    layer: 'ports',
    scope: 'context',
    context: 'orders',
  },
  {
    title: 'resolver port',
    group: 'resolver-port',
    options: {},
    filenames: ['libs/orders/core/src/lib/application/ports/sign-in.port.ts'],
    layer: 'core',
    scope: 'context',
    context: 'orders',
    libFolder: 'application',
  },
  {
    title: 'shared infrastructure',
    group: 'shared-infrastructure',
    options: {},
    filenames: [
      'libs/shared/infrastructure/src/index.ts',
      'libs/shared/infrastructure/src/lib/fetch-http-transport-config.port.ts',
      'libs/shared/infrastructure/src/lib/fetch-http-transport.adapter.spec.ts',
      'libs/shared/infrastructure/src/lib/fetch-http-transport.adapter.ts',
    ],
    layer: 'infrastructure',
    scope: 'shared',
    context: undefined,
  },
];

function byFilename(
  rendered: readonly RenderedTemplate[],
  filename: string,
): string {
  const found = rendered.find((file) => file.filename === filename);
  if (found === undefined) throw new Error(`${filename} was not rendered`);
  return found.code;
}

describe.each(CASES)('$title templates', (testCase) => {
  describe.each([false, true])('esm: %s', (esm) => {
    const rendered = renderGroup(testCase.group, {
      ...testCase.options,
      esm,
    });

    it('renders every template to the path the generator writes', () => {
      expect(rendered.map((file) => file.filename).sort()).toEqual(
        [...testCase.filenames].sort(),
      );
    });

    it('leaves no ejs tag and parses as TypeScript', () => {
      for (const { code, filename } of rendered) {
        expect(code.trim()).not.toBe('');
        expect(code).not.toContain('<%');
        expect(code).not.toContain('%>');
        expect(() =>
          parse(code, { filePath: filename, sourceType: 'module' }),
        ).not.toThrow();
      }
    });

    it('classifies every filename as the expected library file', () => {
      for (const { filename } of rendered) {
        expect(classifyFilePath(filename, process.cwd())).toMatchObject({
          kind: 'library',
          path: filename,
          isSource: true,
          layer: testCase.layer,
          scope: testCase.scope,
          context: testCase.context,
          ...(testCase.libFolder === undefined
            ? {}
            : { libFolder: testCase.libFolder }),
        });
      }
    });
  });
});

describe('substitutions', () => {
  it('names the facade and scopes its token by the context', () => {
    const code = byFilename(
      renderGroup('domain-contracts'),
      'libs/orders/contracts/src/lib/interfaces/orders-facade.interface.ts',
    );
    expect(code).toContain('export type OrdersFacade');
    expect(code).toContain("Symbol.for('orders/OrdersFacade')");
  });

  it('names the port and scopes its token by the context', () => {
    const code = byFilename(
      renderGroup('port', { placement: 'ports' }),
      'libs/orders/ports/src/lib/payment-gateway.port.ts',
    );
    expect(code).toContain('export type PaymentGatewayPort');
    expect(code).toContain("Symbol.for('orders/PaymentGatewayPort')");
    expect(code).not.toContain('ordersCoreModule');
  });

  it('names the core module in a port placed in core', () => {
    const code = byFilename(
      renderGroup('port', { placement: 'core' }),
      'libs/orders/core/src/lib/application/ports/payment-gateway.port.ts',
    );
    expect(code).toContain('ordersCoreModule');
  });

  it('names the config port and its config type', () => {
    const code = byFilename(
      renderGroup('config-port'),
      'libs/orders/ports/src/lib/payment-config.port.ts',
    );
    expect(code).toContain('export type PaymentConfigPort');
    expect(code).toContain('export type PaymentConfig ');
    expect(code).toContain("Symbol.for('orders/PaymentConfigPort')");
  });

  it('names the resolver port and scopes its token by the context', () => {
    const code = byFilename(
      renderGroup('resolver-port'),
      'libs/orders/core/src/lib/application/ports/sign-in.port.ts',
    );
    expect(code).toContain(
      'export type SignInPort = Resolver<SignInInput, SignInOutput>;',
    );
    expect(code).toContain("Symbol.for('orders/SignInPort')");
    expect(code).toContain('ordersCoreModule');
  });

  it('declares the shared config port beside the adapter', () => {
    const code = byFilename(
      renderGroup('shared-infrastructure'),
      'libs/shared/infrastructure/src/lib/fetch-http-transport-config.port.ts',
    );
    expect(code).toContain('export type FetchHttpTransportConfigPort');
    expect(code).toContain("'shared/FetchHttpTransportConfigPort'");
  });

  it.each([
    ['domain-contracts', 'libs/orders/contracts/src/index.ts'],
    ['shared-contracts', 'libs/shared/contracts/src/index.ts'],
  ] as const)(
    'ends the %s barrel specifiers in .js only for an ES module',
    (group, barrel) => {
      const esm = byFilename(renderGroup(group, { esm: true }), barrel);
      const commonJs = byFilename(renderGroup(group, { esm: false }), barrel);
      expect(esm).toMatch(/\.interface\.js';/);
      expect(commonJs).not.toContain('.js');
    },
  );
});

describe('template directories', () => {
  it('holds only the files the cases above expect', () => {
    const onDisk = Object.values(TEMPLATE_DIRECTORIES).flatMap((directory) =>
      listTemplateFiles(directory)
        .filter(isTypeScriptTemplate)
        .map((file) => `${directory}/${file}`),
    );
    expect(onDisk.sort()).toEqual([
      'domain/files/contracts/src/index.ts',
      'domain/files/contracts/src/lib/interfaces/__name__-facade.interface.ts.template',
      'port/files/config-port/__fileName__.port.ts.template',
      'port/files/port/__fileName__.port.ts.template',
      'resolver/files/port/__fileName__.port.ts.template',
      'shared-kernel/files/contracts/src/index.ts',
      'shared-kernel/files/contracts/src/lib/interfaces/event-bus.interface.ts.template',
      'shared-kernel/files/contracts/src/lib/interfaces/http-transport.interface.ts.template',
      'shared-kernel/files/infrastructure/src/index.ts',
      'shared-kernel/files/infrastructure/src/lib/fetch-http-transport-config.port.ts.template',
      'shared-kernel/files/infrastructure/src/lib/fetch-http-transport.adapter.spec.ts.template',
      'shared-kernel/files/infrastructure/src/lib/fetch-http-transport.adapter.ts.template',
    ]);
  });
});
