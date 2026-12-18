import { createRequire } from 'node:module';
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

const require = createRequire(import.meta.url);
const astroCookieEntry = require.resolve('cookie', {
  paths: [require.resolve('astro/package.json')],
});

export default defineConfig({
  site: process.env.GITHUB_PAGES_SITE ?? 'https://kayun.github.io',
  base: process.env.GITHUB_PAGES_BASE ?? undefined,
  outDir: '../../dist/packages/docs',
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
              label: 'ADR Reference (TD-0001..TD-0023)',
              translations: { ru: 'Справочник ADR (TD-0001..TD-0023)' },
              slug: 'adr',
            },
          ],
        },
      ],
    }),
  ],
});
