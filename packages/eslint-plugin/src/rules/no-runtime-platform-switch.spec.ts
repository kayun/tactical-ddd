import { renderGroup } from '../../test/render-template.js';
import { ruleTester } from '../../test/rule-tester.js';
import { recordUrl } from '../utils/create-rule.js';
import { noRuntimePlatformSwitch } from './no-runtime-platform-switch.js';

const FILE = 'libs/orders/features/src/lib/orders.view.ts';
const PRESETS = ['react', 'vue', 'lit'] as const;
const IF_REQUIRE =
  "if (Platform.OS === 'ios') { require('./a.ios'); } else { require('./a.android'); }";

const reported = (probe: string) =>
  ({ messageId: 'runtimePlatformSwitch', data: { probe } }) as const;

describe('no-runtime-platform-switch', () => {
  it('links its record', () => {
    expect(noRuntimePlatformSwitch.meta.docs?.url).toBe(recordUrl('TD-0020'));
  });

  it('cites TD-0020 and no other record', () => {
    const message = noRuntimePlatformSwitch.meta.messages.runtimePlatformSwitch;
    expect(message.startsWith('TD-0020: ')).toBe(true);
    expect(message.match(/TD-\d{4}/g)).toEqual(['TD-0020']);
  });
});

ruleTester.run('no-runtime-platform-switch', noRuntimePlatformSwitch, {
  valid: [
    // The rendered features library of every preset (ADR-0027).
    ...PRESETS.flatMap((preset) => renderGroup('domain-features', { preset })),
    // A guard whose branch loads nothing.
    {
      filename: FILE,
      code: "export function f() { if (typeof window === 'undefined') return; }",
    },
    {
      filename: FILE,
      code: "export const w = typeof window !== 'undefined' ? window : undefined;",
    },
    // A load outside any probed test.
    { filename: FILE, code: "export const m = import('./x');" },
    {
      filename: FILE,
      code: "declare const flag: boolean;\nif (flag) { import('./x'); }",
    },
    { filename: FILE, code: "if (typeof window) {}\nimport('./x');" },
    // A load in the test itself is not in a branch.
    {
      filename: FILE,
      code: "if (typeof window && require('./x')) { console.log(1); }",
    },
    // Not read: Platform['OS'], Platform.select, require under another name.
    {
      filename: FILE,
      code: "if (Platform['OS'] === 'ios') { require('./a.ios'); }",
    },
    {
      filename: FILE,
      code: "declare const load: (s: string) => unknown;\nif (Platform.OS === 'ios') { load('./a.ios'); }",
    },
    // Outside a ui or features library.
    ...[
      'libs/orders/core/src/lib/x.ts',
      'libs/orders/infrastructure-web/src/lib/x.ts',
      'apps/web/src/main.ts',
    ].map((filename) => ({ filename, code: IF_REQUIRE })),
  ],
  invalid: [
    {
      filename: FILE,
      code: IF_REQUIRE,
      errors: [reported('Platform.OS'), reported('Platform.OS')],
    },
    {
      filename: FILE,
      code: "export const m = typeof window !== 'undefined' ? import('./web') : import('./node');",
      errors: [reported('typeof window'), reported('typeof window')],
    },
    {
      filename: FILE,
      code: "export async function f() { switch (Platform.OS) { case 'web': await import('./w'); } }",
      errors: [reported('Platform.OS')],
    },
    {
      filename: FILE,
      code: "export async function f() { if (typeof process === 'object') { const m = await import('./n'); return m; } return undefined; }",
      errors: [reported('typeof process')],
    },
    {
      filename: FILE,
      code: "export function f() { switch (true) { case typeof window !== 'undefined': return require('./w'); default: return undefined; } }",
      errors: [reported('typeof window')],
    },
    {
      filename: FILE,
      code: "if (typeof window !== 'undefined') { const load = () => import('./w'); load(); }",
      errors: [reported('typeof window')],
    },
    // Two probes in one test: the report names the first in source order.
    {
      filename: FILE,
      code: "if (typeof window !== 'undefined' || Platform.OS === 'web') { require('./w'); }",
      errors: [reported('typeof window')],
    },
    {
      filename: FILE,
      code: "if (Platform.OS === 'web' || typeof window !== 'undefined') { require('./w'); }",
      errors: [reported('Platform.OS')],
    },
    {
      filename: 'libs/shared/ui-web/src/lib/x.ts',
      code: "if (typeof window !== 'undefined') { require('./w'); }",
      errors: [reported('typeof window')],
    },
  ],
});
