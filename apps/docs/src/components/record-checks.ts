/** Who catches a violation of a decision record, as the record pages name it. */
export type Check = 'compiler' | 'lint' | 'check' | 'review';

/** The text of a check's tag, the same in every language. */
export const checkLabel: Record<Check, string> = {
  compiler: 'TypeScript',
  lint: 'ESLint',
  check: 'Workspace',
  review: 'Code Review',
};

/**
 * What a check is, in one or two short sentences: the tooltip of its tag.
 * A command keeps its words on one line (no-break spaces).
 */
export const checkTip: Record<Check, [en: string, ru: string]> = {
  compiler: [
    'The TypeScript compiler. Code that breaks the rule does not compile.',
    'Компилятор TypeScript. Код с нарушением не компилируется.',
  ],
  lint: [
    'ESLint, run by nx\u00a0lint. It decides from one file and its path.',
    'ESLint, запускается командой nx\u00a0lint. Решает по одному файлу и его пути.',
  ],
  check: [
    'The workspace check, nx\u00a0g\u00a0@tactical-ddd/nx:check. It reads the project graph, tags and manifests.',
    'Проверка рабочего пространства, nx\u00a0g\u00a0@tactical-ddd/nx:check. Читает граф проектов, теги и манифесты.',
  ],
  review: [
    'Code review. It needs a person’s judgement: no tool reports it.',
    'Ревью кода. Нужно суждение человека: инструмент об этом не сообщит.',
  ],
};
