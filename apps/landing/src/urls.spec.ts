import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

import { DOCS_PAGES, docsHref, otherLang, type Lang } from './urls';

describe('docsHref', () => {
  it('links an English page without a locale prefix', () => {
    expect(docsHref('https://docs.example.com', 'en', 'getting-started/')).toBe(
      'https://docs.example.com/getting-started/',
    );
  });

  it('prefixes a Russian page with /ru', () => {
    expect(docsHref('https://docs.example.com', 'ru', 'getting-started/')).toBe(
      'https://docs.example.com/ru/getting-started/',
    );
  });

  it('strips the trailing slashes of the docs host', () => {
    expect(docsHref('https://docs.example.com//', 'en', 'adr/')).toBe(
      'https://docs.example.com/adr/',
    );
    expect(docsHref('https://docs.example.com/', 'ru', 'adr/')).toBe(
      'https://docs.example.com/ru/adr/',
    );
  });

  it('links the home page of the docs when no slug is given', () => {
    expect(docsHref('https://docs.example.com', 'en')).toBe(
      'https://docs.example.com/',
    );
    expect(docsHref('https://docs.example.com/', 'ru')).toBe(
      'https://docs.example.com/ru/',
    );
  });
});

describe('otherLang', () => {
  it('switches the English page to the Russian one', () => {
    expect(otherLang('en')).toEqual({ lang: 'ru', href: '/ru/', label: 'RU' });
  });

  it('switches the Russian page to the English one', () => {
    expect(otherLang('ru')).toEqual({ lang: 'en', href: '/', label: 'EN' });
  });
});

describe('DOCS_PAGES', () => {
  const landingRoot = path.resolve(import.meta.dirname, '..');
  const docsRoot = path.resolve(landingRoot, '../docs/src/content/docs');
  const prefixes: Record<Lang, string> = { en: '', ru: 'ru/' };
  const cases = (Object.keys(prefixes) as Lang[]).flatMap((lang) =>
    Object.entries(DOCS_PAGES).map(([key, slug]) => ({ lang, key, slug })),
  );

  it.each(cases)(
    'has a $lang page for $key ($slug) (ADR-0001)',
    ({ lang, slug }) => {
      const page = path.join(docsRoot, prefixes[lang], slug.replace(/\/$/, ''));
      expect(
        existsSync(`${page}.mdx`) || existsSync(path.join(page, 'index.mdx')),
      ).toBe(true);
    },
  );

  it('holds relative slugs with a trailing slash and no host (ADR-0010)', () => {
    for (const slug of Object.values(DOCS_PAGES)) {
      expect(slug).toMatch(/^[a-z0-9-]+(\/[a-z0-9-]+)*\/$/);
    }
  });

  it('holds each slug once', () => {
    const slugs = Object.values(DOCS_PAGES);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it('reruns the landing tests when a docs page changes', () => {
    const pkg = JSON.parse(
      readFileSync(path.join(landingRoot, 'package.json'), 'utf-8'),
    ) as { nx?: { targets?: { test?: { inputs?: unknown[] } } } };
    expect(pkg.nx?.targets?.test?.inputs).toContain(
      '{workspaceRoot}/apps/docs/src/content/docs/**/*.mdx',
    );
  });
});
