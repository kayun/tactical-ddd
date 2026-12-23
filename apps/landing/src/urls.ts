/**
 * Links between the landing page and the documentation, which live on their
 * own hosts (ADR-0010). Kept apart from `i18n.ts`, which reads `astro:env`, so
 * the specs can call them with any host.
 */
export type Lang = 'en' | 'ru';

/**
 * Every page of the documentation the landing page links to, by key. Each
 * entry has an English and a Russian page (ADR-0001); `urls.spec.ts` checks
 * that both `.mdx` files exist under `apps/docs/src/content/docs`.
 */
export const DOCS_PAGES = {
  gettingStarted: 'getting-started/',
  coreConcepts: 'concepts/core-concepts/',
  whyVsFsd: 'concepts/why-tactical-ddd-vs-fsd/',
  platformLayers: 'concepts/platform-layers/',
  agentTooling: 'concepts/agent-tooling/',
  packagesNx: 'packages/nx/',
  eslintPlugin: 'packages/eslint-plugin/',
  adr: 'adr/',
  upgrading060: 'upgrading-to-0-6-0/',
} as const;

/** The slug of a documentation page the landing page links to. */
export type DocsSlug = (typeof DOCS_PAGES)[keyof typeof DOCS_PAGES];

/** A page of the documentation site at `docsSite` in the given language. */
export function docsHref(docsSite: string, lang: Lang, slug = ''): string {
  const base = docsSite.replace(/\/+$/, '');
  const prefix = lang === 'ru' ? '/ru' : '';
  return `${base}${prefix}/${slug}`;
}

/** The landing page in the other language. */
export function otherLang(lang: Lang): {
  lang: Lang;
  href: string;
  label: string;
} {
  return lang === 'ru'
    ? { lang: 'en', href: '/', label: 'EN' }
    : { lang: 'ru', href: '/ru/', label: 'RU' };
}
