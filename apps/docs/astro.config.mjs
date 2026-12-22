import { createRequire } from 'node:module';
import { defineConfig, envField } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightLlmsTxt from 'starlight-llms-txt';

const require = createRequire(import.meta.url);
const astroCookieEntry = require.resolve('cookie', {
  paths: [require.resolve('astro/package.json')],
});

// The docs live at the root of their own host, the landing page on another
// (ADR-0010). The image build passes both URLs; a local build gets the
// placeholders.
// Analytics (ADR-0010): the image build passes the Umami tracker and the id of
// this site in it; a build without them loads no tracker.
const analytics =
  process.env.ANALYTICS_SCRIPT && process.env.DOCS_ANALYTICS_ID
    ? [
        {
          tag: 'script',
          attrs: {
            defer: true,
            src: process.env.ANALYTICS_SCRIPT,
            'data-website-id': process.env.DOCS_ANALYTICS_ID,
          },
        },
      ]
    : [];

// The social card lives on the landing page's host: one image for both sites.
const socialImage = new URL(
  '/og.png',
  process.env.LANDING_SITE ?? 'https://tactical-ddd.example',
).href;
const social = [
  { tag: 'meta', attrs: { property: 'og:image', content: socialImage } },
  { tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
  { tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
  { tag: 'meta', attrs: { name: 'twitter:image', content: socialImage } },
];

export default defineConfig({
  site: process.env.DOCS_SITE ?? 'https://doc.tactical-ddd.example',
  outDir: '../../dist/apps/docs',
  env: {
    schema: {
      LANDING_SITE: envField.string({
        context: 'server',
        access: 'public',
        default: 'https://tactical-ddd.example',
      }),
    },
  },
  vite: {
    resolve: {
      alias: {
        cookie: astroCookieEntry,
      },
    },
  },
  integrations: [
    starlight({
      title: {
        en: '@tactical-ddd',
        ru: '@tactical-ddd',
      },
      head: [...social, ...analytics],
      description:
        'Tactical Domain-Driven Design and Clean Architecture for TypeScript and JavaScript in Nx monorepos: bounded contexts, layers, ports and adapters, dependency injection and ESLint module boundaries for React, Vue, Lit and React Native.',
      logo: {
        light: './src/assets/logo-light.svg',
        dark: './src/assets/logo-dark.svg',
        alt: '',
      },
      customCss: [
        '@tactical-ddd/site-theme/fonts.css',
        '@tactical-ddd/site-theme/tokens.css',
        './src/styles/starlight.css',
      ],
      // /llms.txt, /llms-full.txt and /llms-small.txt for language models
      // (https://llmstxt.org), built from the English pages. The landing page
      // has its own /llms.txt that links here.
      plugins: [
        starlightLlmsTxt({
          projectName: '@tactical-ddd',
          description:
            'Nx generators and small runtime libraries for building TypeScript applications by tactical Domain-Driven Design. Code is split by bounded context, each context into layers, and the generators write the module boundary rules that keep the layers apart, so a forbidden import fails nx lint.',
          demote: ['upgrading-*', 'concepts/why-tactical-ddd-vs-fsd'],
          optionalLinks: [
            {
              label: 'GitHub repository',
              url: 'https://github.com/kayun/tactical-ddd',
              description: 'Source and the decision records in packages/nx/adr',
            },
          ],
        }),
      ],
      components: {
        SocialIcons: './src/components/SocialIcons.astro',
      },
      defaultLocale: 'root',
      locales: {
        root: {
          label: 'English',
          lang: 'en',
        },
        ru: {
          label: 'Русский',
          lang: 'ru',
        },
      },
      social: [
        {
          icon: 'github',
          label: 'GitHub',
          href: 'https://github.com/kayun/tactical-ddd',
        },
      ],
      sidebar: [
        {
          label: 'Getting Started',
          translations: { ru: 'Быстрый старт' },
          items: [
            {
              label: 'Quick Start',
              translations: { ru: 'Введение и установка' },
              slug: 'getting-started',
            },
            {
              label: 'Upgrading to 0.6.0',
              translations: { ru: 'Переход на 0.6.0' },
              slug: 'upgrading-to-0-6-0',
            },
          ],
        },
        {
          label: 'Concepts',
          translations: { ru: 'Концепции' },
          items: [
            {
              label: 'Core Concepts',
              translations: { ru: 'Ключевые концепции' },
              slug: 'concepts/core-concepts',
            },
            {
              label: 'Why Tactical DDD vs FSD',
              translations: { ru: 'Почему Tactical DDD вместо FSD' },
              slug: 'concepts/why-tactical-ddd-vs-fsd',
            },
            {
              label: 'Platform Layers',
              translations: { ru: 'Платформенные слои' },
              slug: 'concepts/platform-layers',
            },
            {
              label: 'Context Map and File Roles',
              translations: { ru: 'Карта контекстов и роли файлов' },
              slug: 'concepts/context-map',
            },
            {
              label: 'Event Bus',
              translations: { ru: 'Шина событий' },
              slug: 'concepts/event-bus',
            },
          ],
        },
        {
          label: 'Packages',
          translations: { ru: 'Пакеты' },
          items: [
            {
              label: '@tactical-ddd/nx',
              slug: 'packages/nx',
            },
            {
              label: '@tactical-ddd/core',
              slug: 'packages/core',
            },
            {
              label: '@tactical-ddd/react',
              slug: 'packages/react',
            },
            {
              label: '@tactical-ddd/vue',
              slug: 'packages/vue',
            },
            {
              label: '@tactical-ddd/lit',
              slug: 'packages/lit',
            },
          ],
        },
        {
          label: 'Architecture Decisions',
          translations: { ru: 'Архитектурные решения (ADR)' },
          items: [
            {
              label: 'ADR Reference (TD-0001..TD-0027)',
              translations: { ru: 'Справочник ADR (TD-0001..TD-0027)' },
              slug: 'adr',
            },
          ],
        },
      ],
    }),
  ],
});
