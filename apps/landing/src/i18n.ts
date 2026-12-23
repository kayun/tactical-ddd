import { DOCS_SITE } from 'astro:env/server';
import {
  AGENT_COMMANDS,
  GENERATOR_COMMANDS,
  LINT_PLUGIN,
  SKILLS,
  type ToolingGenerator,
} from './data/tooling';
import { DOCS_PAGES, docsHref, type DocsSlug, type Lang } from './urls';

export { DOCS_PAGES, otherLang, type DocsSlug, type Lang } from './urls';

/** A page of the documentation site in the language of the landing page. */
export function docsUrl(lang: Lang, slug: DocsSlug | '' = ''): string {
  return docsHref(DOCS_SITE, lang, slug);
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
  link?: { label: string; slug: DocsSlug };
}

export interface Strings {
  title: string;
  description: string;
  socialImageAlt: string;
  nav: { label: string; slug: DocsSlug }[];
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
    copyFailed: string;
    release: string;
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
  steps: {
    title: string;
    lead: string;
    step: string;
    items: Step[];
    then: { title: string; lead: string; items: Step[] };
  };
  about: {
    title: string;
    lead: string;
    detail: string;
    items: PackageCard[];
    records: (count: number) => string;
    more: string;
  };
  compare: {
    title: string;
    lead: string;
    head: [string, string, string];
    rows: [string, string, string][];
    more: string;
  };
  faq: {
    title: string;
    items: { q: string; a: string; link?: { label: string; slug: DocsSlug } }[];
  };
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

/**
 * One row per command of `GENERATOR_COMMANDS`, in its order. The record type
 * makes every language give a text for every command; the command itself
 * comes only from `data/tooling.ts` (ADR-0036).
 */
const thenSteps = (texts: Record<ToolingGenerator, string>): Step[] =>
  (Object.keys(GENERATOR_COMMANDS) as ToolingGenerator[]).map((key) => ({
    cmd: GENERATOR_COMMANDS[key],
    text: texts[key],
  }));

/** Russian plural form for `count`: [one, few, many]. */
function plural(count: number, forms: [string, string, string]): string {
  const tens = count % 100;
  const ones = count % 10;
  if (tens >= 11 && tens <= 14) return forms[2];
  if (ones === 1) return forms[0];
  if (ones >= 2 && ones <= 4) return forms[1];
  return forms[2];
}

const layer = (
  name: string,
  color: string,
  tag: string,
  role: string,
): Layer => ({ name, color, tag, role });

export const STRINGS: Record<Lang, Strings> = {
  en: {
    title:
      '@tactical-ddd — Domain-Driven Design for Nx, enforced by your linter',
    description:
      'Frontend architecture with Domain-Driven Design and Clean Architecture for TypeScript and JavaScript apps in an Nx monorepo. Generators scaffold bounded contexts, layers, ports and adapters, dependency injection and ESLint module boundaries for React, Vue, Lit and React Native.',
    socialImageAlt:
      'The @tactical-ddd mark, the line “Architecture your linter enforces” and the layers of a bounded context',
    navLabel: 'Sections',
    nav: [
      { label: 'Quick start', slug: DOCS_PAGES.gettingStarted },
      { label: 'Concepts', slug: DOCS_PAGES.coreConcepts },
      { label: 'Packages', slug: DOCS_PAGES.packagesNx },
      { label: 'Decisions (ADR)', slug: DOCS_PAGES.adr },
    ],
    skip: 'Skip to content',
    themeToDark: 'Switch to the dark theme',
    themeToLight: 'Switch to the light theme',
    langLabel: 'Русская версия',
    github: 'Repository on GitHub',
    hero: {
      title: 'Architecture your linter enforces',
      lead: 'Domain-Driven Design for TypeScript frontends in an Nx monorepo. Generators split every bounded context into layers and write the ESLint boundary rule and the record rules themselves. A stray import fails',
      leadCode: 'nx lint',
      leadTail: ' instead of waiting for a review.',
      start: 'Start in five minutes',
      why: 'Why not FSD',
      copy: 'Copy the command',
      copied: 'Copied',
      copyFailed: 'Could not copy; select the command by hand',
      release: 'Latest release',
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
      title: 'Layers of a bounded context that never mix',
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
      then: {
        title: 'Then, inside a context',
        lead: 'Each command adds one element to an existing context, in the library its tags point to, and never overwrites a file. check only reads the workspace and runs as a CI step.',
        items: thenSteps({
          'use-case':
            'Adds a use case and its spec to the core of orders and binds it in the core module. The facade stays the only public surface.',
          port: 'Declares a port and its token where --placement says; ports creates the ports library when it is missing.',
          adapter:
            'Implements an existing port in the library its placement names and binds the adapter there.',
          resolver:
            'Adds a port and an HTTP resolver for one endpoint to core, bound in the core module.',
          interceptor:
            'Adds an HTTP interceptor. Without --domain it goes to shared/infrastructure, and the composition root binds it.',
          event:
            'Declares the fact in the contracts of orders and an event handler in the core of billing, started with that context.',
          check:
            'Reports what no single file shows: tags, the context map, lint keys, agent files. It fails a CI step when it finds something.',
        }),
      },
    },
    about: {
      title: 'What it is',
      lead: '@tactical-ddd is a set of Nx generators and small runtime libraries for frontend architecture by Domain-Driven Design and Clean Architecture. In a TypeScript monorepo the code is split by business context, such as orders or payments, and each context into layers with fixed import rules.',
      detail:
        'Inside a context the business logic sits in core and reaches the network, storage and the platform only through ports. Adapters implement the ports, and inversify wires both by dependency injection. A React, Vue, Lit or React Native component sees one facade.',
      items: [
        {
          name: '@tactical-ddd/nx',
          text: 'Generators and migrations. They create the libraries of a context, tag them and write the boundary rules into ESLint. A devDependency that never reaches the bundle.',
        },
        {
          name: LINT_PLUGIN,
          text: 'Lint rules for what one file shows, beyond import boundaries. Each report names the TD- record it enforces. A devDependency next to @tactical-ddd/nx; the generators turn its rules on per layer.',
          link: { label: 'The rules', slug: DOCS_PAGES.eslintPlugin },
        },
        {
          name: '@tactical-ddd/core',
          text: 'The building blocks of the domain: Entity, AggregateRoot, ValueObject, use cases, the event bus and HTTP resolvers. Plain TypeScript, no framework.',
        },
        {
          name: 'react, vue, lit',
          text: 'Bindings over inversify: a component gets the facade of a context, never its core.',
        },
      ],
      records: (count) =>
        `Every rule is explained in one of ${count} decision records: what it is, why it holds and what was rejected.`,
      more: 'Read the decisions',
    },
    compare: {
      title: 'How it differs from Feature-Sliced Design',
      lead: 'FSD splits code by technical layer, so one domain spreads over pages, widgets, features and entities. Here the business context comes first, and the layers live inside it.',
      head: ['', 'Feature-Sliced Design', '@tactical-ddd'],
      rows: [
        [
          'Top-level folders',
          'Technical layers: pages, widgets, features, entities',
          'Business contexts: libs/orders, libs/payments, and libs/shared',
        ],
        [
          'Business rules',
          'Spread over the model segments of entities and features',
          'In one core library per context, free of any UI framework',
        ],
        [
          'Another domain',
          'Any feature may import any entity',
          'Only through its contracts: the facade and its events',
        ],
        [
          'Who keeps the rules',
          'The team, with a separate linter if it adds one',
          `nx lint, with the boundary rule and the ${LINT_PLUGIN} rules the generators wrote`,
        ],
      ],
      more: 'The full comparison',
    },
    faq: {
      title: 'Questions',
      items: [
        {
          q: 'Can I use it without Nx?',
          a: 'The generators and the boundary rules need Nx 22, 23 or 24. The runtime packages, @tactical-ddd/core and the framework bindings, are ordinary npm packages and work in any project.',
        },
        {
          q: 'Can I add it to an existing workspace?',
          a: 'Yes. init adds its entries to the boundary rule you already have and replaces none of yours. Every generator creates only what is missing and never rewrites a file it finds, such as an existing composition root.',
        },
        {
          q: 'Do I have to use inversify?',
          a: 'Yes. Each context binds its classes in an inversify module, the application holds the one container, and a component gets the facade from it (TD-0017).',
        },
        {
          q: 'Which frameworks are supported?',
          a: 'React, React Native, Vue and Lit through --preset. With --preset=none a context gets no framework code, and --platform=node gives it Node adapters.',
        },
        {
          q: 'How is it different from @nx/enforce-module-boundaries alone?',
          a: 'The rule is the one Nx ships. The generators supply what it needs to be useful: they tag every library by scope, layer, context and platform, write the whole table of allowed dependencies and keep Node built-ins out of browser and domain code. You do not design or maintain the constraints by hand.',
        },
        {
          q: 'TypeScript or JavaScript?',
          a: 'The generators write TypeScript with strict mode on. The runtime packages are published as compiled JavaScript with type declarations.',
        },
        {
          q: 'Does it help coding agents?',
          a: `Yes. ${AGENT_COMMANDS.sync} writes a root guide with the context map and, since 0.6.0, a guide at the root of every library with a layer: what belongs there and what it may import. ${AGENT_COMMANDS.skills} also copies the skills ${SKILLS.join(', ')}. The generator, not a person, writes them: it stamps them with the plugin version, rewrites them on every run, leaves every other folder in that directory alone, and ${AGENT_COMMANDS.check} reports a stale one.`,
          link: { label: 'Agent tooling', slug: DOCS_PAGES.agentTooling },
        },
        {
          q: 'How do I upgrade?',
          a: `nx migrate @tactical-ddd/nx. A migration edits the workspace the way the new version expects and only adds to your boundary rule. The 0.6.0 migrations also register ${LINT_PLUGIN} and turn its rules on per layer, then refresh the agent guides and, when a skills directory is recorded, the skills. Then run ${GENERATOR_COMMANDS.check} to see what is left.`,
          link: { label: 'Upgrading to 0.6.0', slug: DOCS_PAGES.upgrading060 },
        },
      ],
    },
    footer: { license: 'MIT licence', source: 'Source code on GitHub' },
  },
  ru: {
    title: '@tactical-ddd — Domain-Driven Design для Nx под контролем линтера',
    description:
      'Архитектура фронтенда по Domain-Driven Design (DDD) и чистой архитектуре для приложений на TypeScript и JavaScript в монорепозитории Nx. Генераторы создают ограниченные контексты, слои, порты и адаптеры, внедрение зависимостей и границы модулей ESLint для React, Vue, Lit и React Native.',
    socialImageAlt:
      'Знак @tactical-ddd, строка «Архитектура, которую проверяет линтер» и слои ограниченного контекста',
    navLabel: 'Разделы',
    nav: [
      { label: 'Быстрый старт', slug: DOCS_PAGES.gettingStarted },
      { label: 'Концепции', slug: DOCS_PAGES.coreConcepts },
      { label: 'Пакеты', slug: DOCS_PAGES.packagesNx },
      { label: 'Решения (ADR)', slug: DOCS_PAGES.adr },
    ],
    skip: 'Перейти к содержанию',
    themeToDark: 'Включить тёмную тему',
    themeToLight: 'Включить светлую тему',
    langLabel: 'English version',
    github: 'Репозиторий на GitHub',
    hero: {
      title: 'Архитектура, которую проверяет линтер',
      lead: 'Domain-Driven Design для фронтенда на TypeScript в монорепозитории Nx. Генераторы раскладывают каждый ограниченный контекст на слои и сами пишут для ESLint правило границ и правила записей решений. Лишний импорт ломает',
      leadCode: 'nx lint',
      leadTail: ', а не ждёт ревью.',
      start: 'Начать за пять минут',
      why: 'Почему не FSD',
      copy: 'Скопировать команду',
      copied: 'Скопировано',
      copyFailed: 'Не удалось скопировать; выделите команду вручную',
      release: 'Последний релиз',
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
      title: 'Слои ограниченного контекста, которые не перемешаются',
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
      then: {
        title: 'Дальше — внутри контекста',
        lead: 'Каждая команда добавляет в существующий контекст один элемент, в ту библиотеку, на которую указывают теги, и не переписывает файлы. check только читает workspace и запускается отдельным шагом CI.',
        items: thenSteps({
          'use-case':
            'Добавляет use case и его спек в core контекста orders и регистрирует его в модуле core. Фасад остаётся единственной публичной поверхностью.',
          port: 'Объявляет порт и его токен там, где указывает --placement; ports создаёт библиотеку ports, если её нет.',
          adapter:
            'Реализует существующий порт в библиотеке, которую называет его размещение, и регистрирует адаптер там же.',
          resolver:
            'Добавляет в core порт и HTTP-ресолвер для одного эндпоинта и регистрирует его в модуле core.',
          interceptor:
            'Добавляет HTTP-интерсептор. Без --domain он попадает в shared/infrastructure, и его регистрирует корень композиции.',
          event:
            'Объявляет факт в contracts контекста orders и обработчик события в core контекста billing, который запускается вместе с ним.',
          check:
            'Сообщает то, чего не видно в одном файле: теги, карту контекстов, ключи линтера, файлы для агентов. Если что-то нашёл, шаг CI падает.',
        }),
      },
    },
    about: {
      title: 'Что это такое',
      lead: '@tactical-ddd — набор генераторов Nx и небольших рантайм-библиотек для архитектуры фронтенда по Domain-Driven Design и чистой архитектуре. В монорепозитории на TypeScript код делится по бизнес-контекстам, например «заказы» и «платежи», а каждый контекст — на слои с жёсткими правилами импорта.',
      detail:
        'Внутри контекста бизнес-логика живёт в core и обращается к сети, хранилищу и платформе только через порты. Адаптеры реализуют порты, а inversify связывает их внедрением зависимостей. Компонент на React, Vue, Lit или React Native видит один фасад.',
      items: [
        {
          name: '@tactical-ddd/nx',
          text: 'Генераторы и миграции. Создают библиотеки контекста, расставляют теги и пишут правила границ в ESLint. Ставится в devDependencies и в бандл не попадает.',
        },
        {
          name: LINT_PLUGIN,
          text: 'Правила линтера для того, что видно в одном файле, сверх границ импорта. Каждое сообщение называет запись TD-, которую оно защищает. Ставится в devDependencies рядом с @tactical-ddd/nx; генераторы включают его правила для каждого слоя.',
          link: { label: 'Правила', slug: DOCS_PAGES.eslintPlugin },
        },
        {
          name: '@tactical-ddd/core',
          text: 'Строительные блоки домена: Entity, AggregateRoot, ValueObject, use case, шина событий и HTTP-ресолверы. Чистый TypeScript без фреймворка.',
        },
        {
          name: 'react, vue, lit',
          text: 'Привязки поверх inversify: компонент получает фасад контекста, а не его core.',
        },
      ],
      records: (count) =>
        `Каждое правило объяснено в одной из ${count} ${plural(count, ['записи', 'записей', 'записей'])} решений: в чём оно состоит, почему действует и что отвергли.`,
      more: 'Читать решения',
    },
    compare: {
      title: 'Чем это отличается от Feature-Sliced Design',
      lead: 'FSD делит код по техническим слоям, и один домен расходится по pages, widgets, features и entities. Здесь сначала идёт бизнес-контекст, а слои живут внутри него.',
      head: ['', 'Feature-Sliced Design', '@tactical-ddd'],
      rows: [
        [
          'Папки верхнего уровня',
          'Технические слои: pages, widgets, features, entities',
          'Бизнес-контексты: libs/orders, libs/payments и libs/shared',
        ],
        [
          'Бизнес-правила',
          'Разбросаны по сегментам model в entities и features',
          'В одной библиотеке core на контекст, без UI-фреймворка',
        ],
        [
          'Другой домен',
          'Любая фича может импортировать любую сущность',
          'Только через его контракты: фасад и события',
        ],
        [
          'Кто следит за правилами',
          'Команда, плюс отдельный линтер, если его подключили',
          `nx lint по правилу границ и правилам ${LINT_PLUGIN}, которые записали генераторы`,
        ],
      ],
      more: 'Полное сравнение',
    },
    faq: {
      title: 'Вопросы',
      items: [
        {
          q: 'Можно без Nx?',
          a: 'Генераторам и правилам границ нужен Nx 22, 23 или 24. Рантайм-пакеты — @tactical-ddd/core и привязки к фреймворкам — обычные npm-пакеты и работают в любом проекте.',
        },
        {
          q: 'Можно подключить к существующему репозиторию?',
          a: 'Да. init дописывает свои записи в уже существующее правило границ и не заменяет ваши. Каждый генератор создаёт только недостающее и не переписывает найденные файлы — например, существующий корень композиции.',
        },
        {
          q: 'Обязательно использовать inversify?',
          a: 'Да. Каждый контекст регистрирует свои классы в модуле inversify, у приложения один контейнер, и компонент получает фасад из него (TD-0017).',
        },
        {
          q: 'Какие фреймворки поддерживаются?',
          a: 'React, React Native, Vue и Lit через --preset. С --preset=none контекст получает код без фреймворка, а --platform=node даёт ему адаптеры для Node.',
        },
        {
          q: 'Чем это отличается от одного @nx/enforce-module-boundaries?',
          a: 'Правило то же, что поставляет Nx. Генераторы дают то, без чего оно бесполезно: размечают каждую библиотеку тегами области, слоя, контекста и платформы, пишут всю таблицу разрешённых зависимостей и не пускают встроенные модули Node в браузерный и доменный код. Проектировать и поддерживать ограничения вручную не нужно.',
        },
        {
          q: 'TypeScript или JavaScript?',
          a: 'Генераторы пишут TypeScript в строгом режиме. Рантайм-пакеты публикуются как скомпилированный JavaScript с декларациями типов.',
        },
        {
          q: 'Это помогает агентам для кода?',
          a: `Да. ${AGENT_COMMANDS.sync} пишет корневой гайд с картой контекстов, а с 0.6.0 — ещё и гайд в корне каждой библиотеки со слоем: что в ней лежит и что ей можно импортировать. ${AGENT_COMMANDS.skills} также копирует скиллы ${SKILLS.join(', ')}. Их пишет генератор, а не человек: он ставит на них версию плагина, переписывает при каждом запуске, не трогает другие папки в этом каталоге, а ${AGENT_COMMANDS.check} сообщает об устаревших.`,
          link: {
            label: 'Инструменты для агентов',
            slug: DOCS_PAGES.agentTooling,
          },
        },
        {
          q: 'Как обновляться?',
          a: `nx migrate @tactical-ddd/nx. Миграция приводит workspace к тому, что ждёт новая версия, и в правило границ только добавляет. Миграции 0.6.0 также подключают ${LINT_PLUGIN} и включают его правила для каждого слоя, а затем обновляют гайды для агентов и, если каталог скиллов записан, сами скиллы. После этого запустите ${GENERATOR_COMMANDS.check}, чтобы увидеть, что осталось.`,
          link: { label: 'Переход на 0.6.0', slug: DOCS_PAGES.upgrading060 },
        },
      ],
    },
    footer: { license: 'Лицензия MIT', source: 'Исходный код на GitHub' },
  },
};
