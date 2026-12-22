import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

const docsRoot = path.resolve(import.meta.dirname, '..');
const workspaceRoot = path.resolve(docsRoot, '../..');
const contentDocsRoot = path.join(docsRoot, 'src/content/docs');

function collectMdxFiles(dir: string, baseDir = dir): string[] {
  const entries = readdirSync(dir);
  const results: string[] = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry);
    const relativePath = path.relative(baseDir, fullPath).replace(/\\/g, '/');
    if (statSync(fullPath).isDirectory()) {
      results.push(...collectMdxFiles(fullPath, baseDir));
    } else if (entry.endsWith('.md') || entry.endsWith('.mdx')) {
      results.push(relativePath);
    }
  }

  return results.sort();
}

describe('@tactical-ddd/docs workspace boundaries and structure', () => {
  it('marks @tactical-ddd/docs as private and excludes it from nx release', () => {
    const docsPkg = JSON.parse(
      readFileSync(path.join(docsRoot, 'package.json'), 'utf-8'),
    ) as { name: string; private?: boolean };
    expect(docsPkg.name).toBe('@tactical-ddd/docs');
    expect(docsPkg.private).toBe(true);

    const nxJson = JSON.parse(
      readFileSync(path.join(workspaceRoot, 'nx.json'), 'utf-8'),
    ) as { release?: { projects?: string[] } };
    expect(nxJson.release?.projects).toContain('!@tactical-ddd/docs');
  });

  it('declares astro and @astrojs/starlight in apps/docs/package.json at the root versions so `astro build` resolves its virtual modules', () => {
    // Without these entries Astro treats the package as one that does not use
    // Astro, and the static build of /404 fails with
    // "Received protocol 'astro:'" (ERR_UNSUPPORTED_ESM_URL_SCHEME).
    const docsPkg = JSON.parse(
      readFileSync(path.join(docsRoot, 'package.json'), 'utf-8'),
    ) as { devDependencies?: Record<string, string> };
    const rootPkg = JSON.parse(
      readFileSync(path.join(workspaceRoot, 'package.json'), 'utf-8'),
    ) as { devDependencies?: Record<string, string> };

    for (const dep of ['astro', '@astrojs/starlight']) {
      expect(docsPkg.devDependencies?.[dep]).toBeDefined();
      expect(docsPkg.devDependencies?.[dep]).toBe(
        rootPkg.devDependencies?.[dep],
      );
    }
  });

  it('keeps Astro and Starlight out of runtime packages (TD-0007)', () => {
    for (const runtimePkg of ['core', 'react', 'vue']) {
      const pkgJson = JSON.parse(
        readFileSync(
          path.join(workspaceRoot, 'packages', runtimePkg, 'package.json'),
          'utf-8',
        ),
      ) as {
        dependencies?: Record<string, string>;
        peerDependencies?: Record<string, string>;
      };
      const deps = {
        ...pkgJson.dependencies,
        ...pkgJson.peerDependencies,
      };
      expect(deps['astro']).toBeUndefined();
      expect(deps['@astrojs/starlight']).toBeUndefined();
      expect(deps['sharp']).toBeUndefined();
    }
  });

  it('maintains 1:1 bilingual parity between root (English) and /ru/ (Russian) pages with valid frontmatter', () => {
    const allFiles = collectMdxFiles(contentDocsRoot);
    const enFiles = allFiles.filter((file) => !file.startsWith('ru/'));
    const ruFiles = allFiles
      .filter((file) => file.startsWith('ru/'))
      .map((file) => file.slice('ru/'.length));

    expect(enFiles.length).toBeGreaterThanOrEqual(9);
    expect(ruFiles).toEqual(enFiles);

    for (const file of allFiles) {
      const content = readFileSync(path.join(contentDocsRoot, file), 'utf-8');
      expect(content.startsWith('---\n')).toBe(true);
      expect(content).toMatch(/^title:\s*.+/m);
      expect(content).toMatch(/^description:\s*.+/m);
    }
  });

  it('includes Starlight <FileTree> and architectural diagrams in Why Tactical DDD vs FSD for both locales', () => {
    for (const relPath of [
      'concepts/why-tactical-ddd-vs-fsd.mdx',
      'ru/concepts/why-tactical-ddd-vs-fsd.mdx',
    ]) {
      const content = readFileSync(
        path.join(contentDocsRoot, relPath),
        'utf-8',
      );
      expect(content).toContain('<FileTree>');
      expect(content).toContain('</FileTree>');
      expect(content).toContain('domain:orders');
      expect(content).toContain('entities/order');
    }
  });

  it('references every TD-NNNN record from packages/nx/adr in both English and Russian ADR pages', () => {
    const adrDir = path.join(workspaceRoot, 'packages/nx/adr');
    const tdIds = readdirSync(adrDir)
      .map((file) => /^TD-\d{4}/.exec(file)?.[0])
      .filter((id): id is string => Boolean(id))
      .sort();

    expect(tdIds.length).toBeGreaterThanOrEqual(17);

    const enAdr = readFileSync(
      path.join(contentDocsRoot, 'adr/index.mdx'),
      'utf-8',
    );
    const ruAdr = readFileSync(
      path.join(contentDocsRoot, 'ru/adr/index.mdx'),
      'utf-8',
    );

    for (const id of tdIds) {
      expect(enAdr).toContain(id);
      expect(ruAdr).toContain(id);
    }
  });

  it('documents canonical @tactical-ddd/core primitive contracts in both locales (TD-0009..TD-0017)', () => {
    for (const relPath of ['packages/core.mdx', 'ru/packages/core.mdx']) {
      const content = readFileSync(
        path.join(contentDocsRoot, relPath),
        'utf-8',
      );
      expect(content).toContain('Entity<TId>');
      expect(content).toContain('AggregateRoot<TId, TEvent>');
      expect(content).toContain('this.recordEvent(');
      expect(content).toContain("super('InvalidAmountError', message)");
      expect(content).toContain('static create(');
      expect(content).toContain('implements UseCase<');
      expect(content).toContain('@injectable()');
      expect(content).toContain('@inject(OrderRepositoryPort.$)');
      expect(content).toContain('@inject(EventBus.$)');
      expect(content).toContain('this.bus.publishAll(order.pullEvents());');
      expect(content).not.toContain('await this.bus.publishAll');
      expect(content).toContain('resolve(input)');
      expect(content).toContain('remove(id)');
      expect(content).toContain('KeyValueStore<TValue, TKey>');
    }
  });

  it('is served from the site image, not GitHub Pages (ADR-0010)', () => {
    expect(
      existsSync(path.join(workspaceRoot, '.github/workflows/docs.yml')),
    ).toBe(false);

    const config = readFileSync(
      path.join(docsRoot, 'astro.config.mjs'),
      'utf-8',
    );
    expect(config).not.toContain('GITHUB_PAGES');
    expect(config).toContain('process.env.DOCS_SITE');

    // The workflow only starts the pipeline of the private deploy repository:
    // no token of the repository, no checkout, the lab's URL in a secret.
    const workflow = readFileSync(
      path.join(workspaceRoot, '.github/workflows/site.yml'),
      'utf-8',
    );
    expect(workflow).toContain('permissions: {}');
    expect(workflow).not.toContain('actions/checkout');
    expect(workflow).toContain('secrets.SITE_TRIGGER_URL');
    expect(workflow).toContain('secrets.SITE_TRIGGER_TOKEN');

    // Deployed by a library release (the tag of nx release), never by a push
    // to main.
    const tagPattern = (
      JSON.parse(
        readFileSync(path.join(workspaceRoot, 'nx.json'), 'utf-8'),
      ) as {
        release?: { releaseTag?: { pattern?: string } };
      }
    ).release?.releaseTag?.pattern;
    expect(tagPattern).toBe('release/v{version}');
    expect(workflow).toContain("tags: ['release/v*']");
    expect(workflow).not.toMatch(/branches:\s*\[main\]/);
  });

  it('builds the site image from both static sites with an unprivileged nginx', () => {
    const dockerfile = readFileSync(
      path.join(workspaceRoot, 'deploy/site/Dockerfile'),
      'utf-8',
    );
    expect(dockerfile).toContain('@tactical-ddd/docs');
    expect(dockerfile).toContain('@tactical-ddd/landing');
    expect(dockerfile).toMatch(
      /FROM nginxinc\/nginx-unprivileged:\S+ AS runtime/,
    );

    // Analytics only from the build: no tracker origin in the repository, and
    // the policy gets the one the build passes.
    const nginx = readFileSync(
      path.join(workspaceRoot, 'deploy/site/nginx.conf'),
      'utf-8',
    );
    expect(nginx).toMatch(/script-src [^;]*__ANALYTICS_ORIGIN__;/);
    expect(nginx).toMatch(/connect-src [^;]*__ANALYTICS_ORIGIN__;/);
    expect(dockerfile).toContain('ARG ANALYTICS_SCRIPT=');
    expect(dockerfile).toContain('COPY --from=build /tmp/nginx.conf');
  });

  it('lists every record file a component reads with ?raw among the build inputs (ADR-0028)', () => {
    // The build cache does not see a file outside the project root unless
    // the target names it.
    const sources = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
          ? sources(path.join(dir, entry.name))
          : /\.(astro|ts|mdx)$/.test(entry.name) &&
              !entry.name.endsWith('.spec.ts')
            ? [path.join(dir, entry.name)]
            : [],
      );
    const imported = sources(path.join(docsRoot, 'src'))
      .flatMap((file) => [
        ...readFileSync(file, 'utf-8').matchAll(
          /packages\/nx\/adr\/(TD-[^'"?]+\.md)\?raw/g,
        ),
      ])
      .map((match) => match[1])
      .sort();
    expect(imported.length).toBeGreaterThan(0);

    const manifest = JSON.parse(
      readFileSync(path.join(docsRoot, 'package.json'), 'utf-8'),
    ) as { nx?: { targets?: { build?: { inputs?: unknown[] } } } };
    const inputs = (manifest.nx?.targets?.build?.inputs ?? [])
      .filter((input): input is string => typeof input === 'string')
      .flatMap(
        (input) =>
          /^\{workspaceRoot\}\/packages\/nx\/adr\/(.+)$/.exec(input)?.[1] ?? [],
      )
      .sort();
    expect(inputs).toEqual([...new Set(imported)]);
  });

  it('serves the same favicon as the landing page', () => {
    expect(
      readFileSync(path.join(docsRoot, 'public/favicon.svg'), 'utf-8'),
    ).toBe(
      readFileSync(
        path.join(workspaceRoot, 'apps/landing/public/favicon.svg'),
        'utf-8',
      ),
    );
  });
});
