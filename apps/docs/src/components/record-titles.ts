/**
 * The short title of every decision record, as its documentation page is
 * titled: English, then Russian. A table that lists all the records reads the
 * title here, because a record may not have its page yet.
 */
export const recordTitle: Record<string, [en: string, ru: string]> = {
  'TD-0001': ['Contracts contain types only', 'Контракты содержат только типы'],
  'TD-0002': [
    'The facade is the only public surface',
    'Фасад — единственная публичная поверхность',
  ],
  'TD-0003': [
    'Cross-domain through contracts',
    'Между доменами — через contracts',
  ],
  'TD-0004': [
    'Inward dependencies inside core',
    'Зависимости внутри core направлены внутрь',
  ],
  'TD-0005': [
    'The shared kernel stays business-agnostic',
    'Shared Kernel не знает о бизнесе',
  ],
  'TD-0006': [
    'Boundaries are enforced by tags',
    'Границы проверяет линтер по тегам',
  ],
  'TD-0007': ['Generators own scaffolding', 'Каркас пишут генераторы'],
  'TD-0008': [
    'Value and freshness are one state',
    'Значение и свежесть — единое состояние',
  ],
  'TD-0009': ['Notifications go to the bus', 'Уведомления идут в шину событий'],
  'TD-0010': ['Commands return no data', 'Команды не возвращают данных'],
  'TD-0011': [
    'One kernel primitive per concept',
    'Одному понятию — один примитив ядра',
  ],
  'TD-0012': [
    'A repository is identity, not storage',
    'Репозиторий — идентичность, а не хранилище',
  ],
  'TD-0013': [
    'An aggregate is the unit of change',
    'Агрегат — единица изменения',
  ],
  'TD-0014': ['The bus carries facts only', 'Шина переносит только факты'],
  'TD-0015': [
    'Announcing is not part of the write',
    'Оповещение не входит в запись',
  ],
  'TD-0016': ['One resolver per endpoint', 'Один резолвер на эндпоинт'],
  'TD-0017': ['inversify is the container', 'inversify — контейнер'],
  'TD-0018': [
    'Only the composition root depends on core and infrastructure',
    'От core и инфраструктуры зависит только Composition Root',
  ],
  'TD-0019': [
    'Libraries are organised by bounded context',
    'Библиотеки организованы по ограниченным контекстам',
  ],
  'TD-0020': [
    'Platform layers are separate libraries',
    'Платформенный слой — отдельная библиотека',
  ],
  'TD-0021': [
    'Platform boundaries are tag rules',
    'Границы платформ — правила тегов',
  ],
  'TD-0022': [
    'One event bus per composition root',
    'Одна шина событий на Composition Root',
  ],
  'TD-0023': ["A file's role is in its name", 'Роль файла видна по имени'],
  'TD-0024': [
    "A context's ports live in its ports library",
    'Порты контекста лежат в его библиотеке ports',
  ],
  'TD-0025': [
    'One placement table for a port and its adapter',
    'Одна таблица размещения порта и адаптера',
  ],
  'TD-0026': [
    'The shared kernel scaffolds a fetch HTTP transport',
    'Shared Kernel генерирует HTTP-транспорт на fetch',
  ],
  'TD-0027': [
    'The HTTP boundary: interceptors and one HttpError',
    'HTTP-граница: интерсепторы и одна HttpError',
  ],
  'TD-0028': [
    'A signal one file decides is a lint rule',
    'Признак, который решает один файл, — правило линтера',
  ],
  'TD-0029': [
    'The workspace check reports what one file cannot decide',
    'Проверка рабочего пространства ловит то, что не решает один файл',
  ],
};
