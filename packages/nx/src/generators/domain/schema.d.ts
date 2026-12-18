import type { Bundler } from '@nx/devkit';

export interface DomainGeneratorSchema {
  directory: string;
  name: string;
  /**
   * Layers to generate: `contracts`, `core`, `ui`, `features`,
   * `infrastructure`, `ports`. `infrastructure` needs an effective platform
   * (TD-0020). `ports` holds the types and tokens of the ports adapters outside
   * `core` implement (TD-0024); a run that writes `infrastructure` creates it
   * when the context has none (ADR-0007).
   */
  layers: string[];
  prefix: string;
  preset?: 'none' | 'react' | 'react-native' | 'vue' | 'lit';
  /**
   * Run-time platform of this run's `ui`, `features` and `infrastructure`
   * libraries (TD-0020). Omitted or `preset`: the preset's platform and the
   * unsuffixed ui/features libraries. `node`, `web`, `native`: suffixed
   * `<layer>-<platform>` ui/features libraries, tagged with that platform.
   * `infrastructure` is always written as `infrastructure-<platform>` with the
   * effective platform, never unsuffixed. A value that contradicts the preset is
   * rejected.
   */
  platform?: 'preset' | 'node' | 'web' | 'native';
  linter: 'eslint' | 'none';
  unitTestRunner?: 'jest' | 'vitest' | 'none';
  bundler?: Bundler;
}
