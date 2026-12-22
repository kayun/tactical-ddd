import { STRINGS, type Lang } from '../i18n';
import { NX_VERSION, REPO_URL } from './project';

/**
 * schema.org data of the main page: the site, the project as source code and
 * the questions of the FAQ block, which is on the page as well.
 */
export function homeStructuredData(lang: Lang, url: string): object {
  const t = STRINGS[lang];
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${url}#website`,
        url,
        name: '@tactical-ddd',
        description: t.description,
        inLanguage: lang,
      },
      {
        '@type': 'SoftwareSourceCode',
        '@id': `${url}#project`,
        name: '@tactical-ddd',
        description: t.description,
        url,
        codeRepository: REPO_URL,
        programmingLanguage: 'TypeScript',
        runtimePlatform: 'Node.js',
        license: 'https://opensource.org/licenses/MIT',
        version: NX_VERSION,
      },
      {
        '@type': 'FAQPage',
        '@id': `${url}#faq`,
        inLanguage: lang,
        mainEntity: t.faq.items.map((item) => ({
          '@type': 'Question',
          name: item.q,
          acceptedAnswer: { '@type': 'Answer', text: item.a },
        })),
      },
    ],
  };
}
