import { createRequire } from 'node:module';
import { defineConfig, envField } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// Astro's prerenderer imports named exports of `cookie`; the workspace hoists
// a CommonJS major of it, so resolve the copy Astro itself depends on (the
// same alias as apps/docs).
const require = createRequire(import.meta.url);
const astroCookieEntry = require.resolve('cookie', {
  paths: [require.resolve('astro/package.json')],
});

// The landing page of @tactical-ddd (ADR-0010). Both public URLs come from the
// build: the image build passes LANDING_SITE and DOCS_SITE, a local build gets
// the placeholders below.
export default defineConfig({
  site: process.env.LANDING_SITE ?? 'https://tactical-ddd.example',
  outDir: '../../dist/apps/landing',
  trailingSlash: 'ignore',
  vite: {
    resolve: {
      alias: {
        cookie: astroCookieEntry,
      },
    },
  },
  // /sitemap-index.xml with both languages of the page as alternates.
  integrations: [
    sitemap({
      i18n: { defaultLocale: 'en', locales: { en: 'en', ru: 'ru' } },
    }),
  ],
  i18n: {
    locales: ['en', 'ru'],
    defaultLocale: 'en',
    routing: { prefixDefaultLocale: false },
  },
  env: {
    schema: {
      DOCS_SITE: envField.string({
        context: 'server',
        access: 'public',
        default: 'https://doc.tactical-ddd.example',
      }),
      // Analytics (ADR-0010): the Umami tracker and this site's id in it. A
      // build without them, such as a local one, loads no tracker.
      ANALYTICS_SCRIPT: envField.string({
        context: 'server',
        access: 'public',
        optional: true,
      }),
      LANDING_ANALYTICS_ID: envField.string({
        context: 'server',
        access: 'public',
        optional: true,
      }),
    },
  },
});
