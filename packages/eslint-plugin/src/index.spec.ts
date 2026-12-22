import manifest from '../package.json' with { type: 'json' };
import plugin from './index.js';

describe('@tactical-ddd/eslint-plugin', () => {
  it('exports only meta and rules', () => {
    expect(Object.keys(plugin).sort()).toEqual(['meta', 'rules']);
    expect(plugin).not.toHaveProperty('configs');
    expect(plugin).not.toHaveProperty('processors');
  });

  it('names itself after the package', () => {
    expect(plugin.meta.name).toBe('@tactical-ddd/eslint-plugin');
  });

  it('carries the version of its own manifest', () => {
    expect(plugin.meta.version).toBe(manifest.version);
  });

  it('ships its rules', () => {
    expect(Object.keys(plugin.rules)).toEqual([
      'bind-own-facade-only',
      'config-port-bound-by-root',
      'container-in-composition-root-only',
      'contracts-types-only',
      'core-barrel-exports-the-module',
      'domain-imports-kernel-only',
      'domain-throws-domain-error',
      'event-bus-reports-errors',
      'event-type-prefixed',
      'facade-is-a-type-alias',
      'facade-role-without-token',
      'http-transport-in-shared-infrastructure',
      'inject-every-constructor-parameter',
      'interceptors-bound-by-the-module',
      'loadable-by-constructors',
      'module-spec-loads-its-sibling',
      'no-boundary-rule-disable',
      'no-bus-in-repository',
      'no-bus-subclass',
      'no-config-port-in-contracts',
      'no-container-in-features',
      'no-dev-time-import',
      'no-explicit-injection-type',
      'no-facade-in-use-case',
      'no-foreign-event-emitter',
      'no-http-error-in-application',
      'no-http-in-start-hook',
      'no-inline-disable',
      'no-lifecycle-on-facade',
      'no-platform-reexport',
      'no-reflect-metadata',
      'no-resolver-port-outside-core',
      'no-runtime-platform-switch',
      'no-testing-import-in-source',
      'no-use-case-in-adapter',
      'one-event-bus',
      'platform-free-layers',
      'ports-types-only',
      'token-key-names-its-owner',
      'token-typed-as-service-token',
      'transport-bound-by-root',
    ]);
  });
});
