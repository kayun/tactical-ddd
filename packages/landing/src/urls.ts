/**
 * Links between the landing page and the documentation, which live on their
 * own hosts (ADR-0010). Kept apart from `i18n.ts`, which reads `astro:env`, so
 * the specs can call them with any host.
 */
export type Lang = 'en' | 'ru';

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
