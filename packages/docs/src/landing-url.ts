/**
 * The landing page, which lives on its own host (ADR-0010), in the language
 * of the docs page that links to it. Kept apart from `astro:env` so the spec
 * can call it with any host.
 */
export function landingHref(landingSite: string, lang: string): string {
  return new URL(lang === 'ru' ? '/ru/' : '/', landingSite).href;
}
