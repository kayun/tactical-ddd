import { DOCS_SITE } from 'astro:env/server';

export type Lang = 'en' | 'ru';

/** A page of the documentation site in the language of the landing page. */
export function docsUrl(lang: Lang, slug = ''): string {
  const base = DOCS_SITE.replace(/\/+$/, '');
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

interface Layer {
  name: string;
  role: string;
  tag: string;
  color: string;
}

interface Step {
  cmd: string;
  text: string;
}

interface PackageCard {
  name: string;
  text: string;
}

export interface Strings {
  title: string;
  description: string;
  nav: { label: string; slug: string }[];
  navLabel: string;
  skip: string;
  themeToDark: string;
  themeToLight: string;
  langLabel: string;
  github: string;
  hero: {
    title: string;
    lead: string;
    leadCode: string;
    leadTail: string;
    start: string;
    why: string;
    copy: string;
    copied: string;
  };
  matrix: {
    title: string;
    note: [string, string, string, string, string];
    allowed: string;
    forbidden: string;
    key: string;
    cellAllowed: string;
    cellForbidden: string;
    rowHeader: string;
  };
  layers: {
    title: string;
    lead: [string, string, string, string, string];
    caption: string;
    after: string;
    more: string;
    items: Layer[];
  };
  steps: { title: string; lead: string; step: string; items: Step[] };
  packages: { title: string; items: PackageCard[] };
  footer: { license: string; source: string };
}

const steps = (texts: [string, string, string, string]): Step[] => [
  { cmd: 'nx g @tactical-ddd/nx:init', text: texts[0] },
  { cmd: 'nx g @tactical-ddd/nx:shared-kernel', text: texts[1] },
  { cmd: 'nx g @tactical-ddd/nx:domain payments', text: texts[2] },
  {
    cmd: 'nx g @tactical-ddd/nx:composition-root --project=web',
    text: texts[3],
  },
];

const layer = (
  name: string,
  color: string,
  tag: string,
  role: string,
): Layer => ({ name, color, tag, role });

export const STRINGS: Record<Lang, Strings> = {
  en: {
    title: '@tactical-ddd — architecture your linter enforces',
    description:
      'Nx generators that split every bounded context into layers and write the module boundary rules for them.',
    navLabel: 'Sections',
    nav: [
      { label: 'Quick start', slug: 'getting-started/' },
      { label: 'Concepts', slug: 'concepts/core-concepts/' },
      { label: 'Packages', slug: 'packages/nx/' },
      { label: 'Decisions (ADR)', slug: 'adr/' },
    ],
    skip: 'Skip to content',
    themeToDark: 'Switch to the dark theme',
    themeToLight: 'Switch to the light theme',
    langLabel: 'Русская версия',
    github: 'Repository on GitHub',
    hero: {
      title: 'Architecture your linter enforces',
      lead: 'Nx generators split every bounded context into layers and write the module boundary rules themselves. A stray import fails',
      leadCode: 'nx lint',
      leadTail: ' instead of waiting for a review.',
      start: 'Start in five minutes',
      why: 'Why not FSD',
      copy: 'Copy the command',
      copied: 'Copied',
    },
    matrix: {
      title: 'Who may import whom',
      note: [
        'A row imports a column. ',
        'init',
        ' writes these rules into ',
        'eslint.config.mjs',
        '.',
      ],
      allowed: 'allowed, in the colour of the row’s layer',
      forbidden: 'forbidden',
      key: 'the domain only through its facade (TD-0018)',
      cellAllowed: 'allowed',
      cellForbidden: 'forbidden',
      rowHeader: 'Importing layer',
    },
    layers: {
      title: 'Layers of a context that never mix',
      lead: [
        'The ',
        'domain',
        ' generator creates one library per layer under ',
        'libs/payments/',
        ' and tags each of them. A layer keeps one colour across the site: in the matrix, in this diagram, in the menu and in code samples.',
      ],
      caption:
        'The payments context in a React application. Every library also gets domain:payments.',
      after:
        'Features reach the domain only through the facade in contracts. Core knows nothing of adapters: it sees ports.',
      more: 'How the layers work',
      items: [
        layer(
          'features',
          'features',
          'type:features platform:web',
          'Screen flows and the facade hook',
        ),
        layer('ui', 'ui', 'type:ui platform:web', 'Presentational components'),
        layer(
          'contracts',
          'contracts',
          'type:contracts',
          'Types, events, the facade interface',
        ),
        layer(
          'core',
          'core',
          'type:core',
          'Entities, use cases, the inversify module',
        ),
        layer('ports', 'ports', 'type:ports', 'Ports the adapters implement'),
        layer(
          'infrastructure-web',
          'infrastructure',
          'type:infrastructure platform:web',
          'Adapters over the browser SDK',
        ),
      ],
    },
    steps: {
      title: 'Four commands to an application',
      lead: 'Each command builds on what the previous one created. Running one again adds only what is missing.',
      step: 'Step',
      items: steps([
        'Writes the module boundary rules into eslint.config.mjs.',
        'Creates libs/shared: contracts, utils, HttpTransport and EventBus.',
        'Creates the context with the layers from --layers and the domain:payments tag.',
        'Builds the application container and loads the modules of the contexts.',
      ]),
    },
    packages: {
      title: 'Generators apart from the runtime',
      items: [
        {
          name: '@tactical-ddd/nx',
          text: 'Generators and migrations. A devDependency that never reaches the bundle.',
        },
        {
          name: '@tactical-ddd/core',
          text: 'Entity, AggregateRoot, the event bus and HTTP resolvers. No framework.',
        },
        {
          name: 'react, vue, lit',
          text: 'useInjection and controllers over inversify: a component gets the facade, not core.',
        },
      ],
    },
    footer: { license: 'MIT licence', source: 'Source code on GitHub' },
  },
  ru: {
    title: '@tactical-ddd — архитектура, которую проверяет линтер',
    description:
      'Генераторы Nx раскладывают каждый ограниченный контекст на слои и сами пишут правила границ модулей.',
    navLabel: 'Разделы',
    nav: [
      { label: 'Быстрый старт', slug: 'getting-started/' },
      { label: 'Концепции', slug: 'concepts/core-concepts/' },
      { label: 'Пакеты', slug: 'packages/nx/' },
      { label: 'Решения (ADR)', slug: 'adr/' },
    ],
    skip: 'Перейти к содержанию',
    themeToDark: 'Включить тёмную тему',
    themeToLight: 'Включить светлую тему',
    langLabel: 'English version',
    github: 'Репозиторий на GitHub',
    hero: {
      title: 'Архитектура, которую проверяет линтер',
      lead: 'Генераторы Nx раскладывают каждый ограниченный контекст на слои и сами пишут правила границ модулей. Лишний импорт ломает',
      leadCode: 'nx lint',
      leadTail: ', а не ждёт ревью.',
      start: 'Начать за пять минут',
      why: 'Почему не FSD',
      copy: 'Скопировать команду',
      copied: 'Скопировано',
    },
    matrix: {
      title: 'Кто кого может импортировать',
      note: [
        'Строка импортирует столбец. Эти правила ',
        'init',
        ' пишет в ',
        'eslint.config.mjs',
        '.',
      ],
      allowed: 'разрешено, цвет слоя строки',
      forbidden: 'запрещено',
      key: 'к домену только через фасад (TD-0018)',
      cellAllowed: 'разрешено',
      cellForbidden: 'запрещено',
      rowHeader: 'Импортирующий слой',
    },
    layers: {
      title: 'Слои контекста, которые не перемешаются',
      lead: [
        'Генератор ',
        'domain',
        ' создаёт под ',
        'libs/payments/',
        ' по библиотеке на слой и ставит каждой теги. У слоя один цвет на всём сайте: в матрице, на схеме, в меню и в примерах кода.',
      ],
      caption:
        'Контекст payments в React-приложении. Все библиотеки получают тег domain:payments.',
      after:
        'Features видит домен только через фасад из contracts. Core не знает об адаптерах, он видит только порты.',
      more: 'Как устроены слои',
      items: [
        layer(
          'features',
          'features',
          'type:features platform:web',
          'Экранные сценарии и хук фасада',
        ),
        layer('ui', 'ui', 'type:ui platform:web', 'Презентационные компоненты'),
        layer(
          'contracts',
          'contracts',
          'type:contracts',
          'Типы, события, интерфейс фасада',
        ),
        layer(
          'core',
          'core',
          'type:core',
          'Сущности, сценарии, модуль inversify',
        ),
        layer(
          'ports',
          'ports',
          'type:ports',
          'Порты, которые реализуют адаптеры',
        ),
        layer(
          'infrastructure-web',
          'infrastructure',
          'type:infrastructure platform:web',
          'Адаптеры над SDK браузера',
        ),
      ],
    },
    steps: {
      title: 'Четыре команды до приложения',
      lead: 'Каждая следующая команда опирается на то, что создала предыдущая. Повторный запуск добавляет только недостающее.',
      step: 'Шаг',
      items: steps([
        'Пишет правила границ модулей в eslint.config.mjs.',
        'Создаёт libs/shared: контракты, утилиты, HttpTransport и EventBus.',
        'Создаёт контекст со слоями из --layers и тегом domain:payments.',
        'Собирает контейнер приложения и подключает модули контекстов.',
      ]),
    },
    packages: {
      title: 'Генераторы отдельно от рантайма',
      items: [
        {
          name: '@tactical-ddd/nx',
          text: 'Генераторы и миграции. Ставится в devDependencies и в бандл не попадает.',
        },
        {
          name: '@tactical-ddd/core',
          text: 'Entity, AggregateRoot, шина событий и HTTP-ресолверы. Не зависит от фреймворка.',
        },
        {
          name: 'react, vue, lit',
          text: 'useInjection и контроллеры поверх inversify: компонент получает фасад, а не core.',
        },
      ],
    },
    footer: { license: 'Лицензия MIT', source: 'Исходный код на GitHub' },
  },
};
