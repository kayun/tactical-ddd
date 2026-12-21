import { createRequire } from 'node:module';
import { defineConfig, envField } from 'astro/config';
import starlight from '@astrojs/starlight';

const require = createRequire(import.meta.url);
const astroCookieEntry = require.resolve('cookie', {
  paths: [require.resolve('astro/package.json')],
});

// The docs live at the root of their own host, the landing page on another
// (ADR-0010). The image build passes both URLs; a local build gets the
// placeholders.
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
      description:
        'Tactical Domain-Driven Design & Clean Architecture for TypeScript, React, and Vue in Nx monorepos.',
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
