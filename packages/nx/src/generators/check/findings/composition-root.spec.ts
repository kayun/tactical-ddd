import type { Tree } from '@nx/devkit';

import { changesDuring, scaffoldedTree } from '../check.testing';
import { buildCheckContext } from '../context';
import type { Finding } from '../finding';
import { compositionRoot } from './composition-root';

// See init.spec.ts: prettier's ESM shim does not load under jest's VM, and the
// delegated `@nx/js` generators load it eagerly.
jest.mock('prettier', () => ({
  __esModule: true,
  resolveConfig: async () => ({}),
  getFileInfo: async () => ({ ignored: false, inferredParser: 'typescript' }),
  format: async (content: string) => content,
}));

jest.setTimeout(60_000);

const ROOT = 'apps/shop/src/composition-root.ts';
const TRANSPORT_BINDING =
  'container.bind(HttpTransport.$).to(FetchHttpTransport).inSingletonScope();';

describe('composition-root findings', () => {
  let tree: Tree;
  let findings: Finding[];

  const run = (): Finding[] => compositionRoot(tree, buildCheckContext(tree));

  const ids = (): string[] =>
    [...new Set(findings.map((finding) => finding.id))].sort();

  const read = (path: string): string => tree.read(path, 'utf-8') ?? '';

  beforeEach(async () => {
    tree = await scaffoldedTree();
  });

  afterEach(async () => {
    expect(
      await changesDuring(tree, async () => {
        findings = run();
      }),
    ).toEqual([]);
  });

  it('reports nothing on the scaffolded baseline', () => {
    findings = run();

    expect(findings).toEqual([]);
  });

  it('reports app-has-composition-root without a fix for a library tagged type:app', () => {
    const projectJson = 'libs/orders/core/project.json';
    tree.write(
      projectJson,
      read(projectJson).replace('"type:core"', '"type:app"'),
    );
    expect(read(projectJson)).toContain('"type:app"');

    findings = run();

    expect(findings).toEqual([
      expect.objectContaining({
        id: 'app-has-composition-root',
        record: 'TD-0018',
        project: '@proj/orders-core',
        message: expect.stringMatching(
          /^TD-0018: library libs\/orders\/core is tagged type:app — /,
        ),
      }),
    ]);
    expect(findings[0].fix).toBeUndefined();
  });

  it('reports app-has-composition-root with the generator fix when the root is deleted', () => {
    tree.delete(ROOT);

    findings = run();

    expect(ids()).toEqual(['app-has-composition-root']);
    expect(findings).toEqual([
      expect.objectContaining({
        record: 'TD-0018',
        project: 'shop',
        message: expect.stringMatching(/^TD-0018: application shop .+ — /),
        fix: 'nx g @tactical-ddd/nx:composition-root --project=shop',
      }),
    ]);
  });

  it('reports composition-root-spec-exists when the app gains a test runner', () => {
    tree.write('apps/shop/jest.config.ts', 'export default {};\n');

    findings = run();

    expect(ids()).toEqual(['composition-root-spec-exists']);
    expect(findings).toEqual([
      expect.objectContaining({
        record: 'TD-0003',
        project: 'shop',
        file: ROOT,
        message: expect.stringContaining('composition-root.spec.ts'),
      }),
    ]);
    expect(findings[0].fix).toBeUndefined();
  });

  it('reports http-transport-bound when a loaded core has a resolver and the root binds no transport', () => {
    tree.write(
      'libs/orders/core/src/lib/infrastructure/resolvers/orders.resolver.ts',
      "import { HttpResolver } from '@tactical-ddd/core';\n\nexport abstract class OrdersResolver extends HttpResolver<void, void> {}\n",
    );
    expect(read(ROOT)).toContain(TRANSPORT_BINDING);
    tree.write(ROOT, read(ROOT).replace(TRANSPORT_BINDING, ''));

    findings = run();

    expect(ids()).toEqual(['http-transport-bound']);
    expect(findings).toEqual([
      expect.objectContaining({
        record: 'TD-0026',
        project: 'shop',
        file: ROOT,
        message: expect.stringContaining('@proj/orders-core'),
      }),
    ]);
  });

  it('reports one-http-transport for a second transport in shared infrastructure', () => {
    const file =
      'libs/shared/infrastructure/src/lib/axios-http-transport.adapter.ts';
    tree.write(
      file,
      "import type { HttpRequest, HttpTransport } from '@proj/shared-contracts';\n\nexport class AxiosHttpTransport implements HttpTransport {\n  send<TResponse>(request: HttpRequest): Promise<TResponse> {\n    return Promise.reject(new Error(request.url));\n  }\n}\n",
    );

    findings = run();

    expect(ids()).toEqual(['one-http-transport']);
    expect(findings).toEqual([
      expect.objectContaining({
        record: 'TD-0026',
        project: '@proj/shared-infrastructure',
        file,
        message: expect.stringContaining('fetch-http-transport.adapter.ts'),
      }),
    ]);
  });
});
