import { createRequire } from 'node:module';
import { defineConfig, envField } from 'astro/config';

// Astro's prerenderer imports named exports of `cookie`; the workspace hoists
// a CommonJS major of it, so resolve the copy Astro itself depends on (the
// same alias as packages/docs).
const require = createRequire(import.meta.url);
const astroCookieEntry = require.resolve('cookie', {
  paths: [require.resolve('astro/package.json')],
});

// The landing page of @tactical-ddd (ADR-0010). Both public URLs come from the
// build: the image build passes LANDING_SITE and DOCS_SITE, a local build gets
// the placeholders below.
export default defineConfig({
  site: process.env.LANDING_SITE ?? 'https://tactical-ddd.example',
  outDir: '../../dist/packages/landing',
  trailingSlash: 'ignore',
  vite: {
    resolve: {
      alias: {
        cookie: astroCookieEntry,
      },
    },
  },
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
    },
  },
});
