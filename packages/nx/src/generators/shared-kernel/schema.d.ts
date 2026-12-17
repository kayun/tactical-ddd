import { type Bundler } from '@nx/devkit';

import type { PlatformOption } from '../../types';

export interface SharedKernelGeneratorSchema {
  directory: string;
  prefix: string;
  linter?: 'eslint' | 'none';
  unitTestRunner?: 'jest' | 'vitest' | 'none';
  bundler?: Bundler;
  /**
   * Run-time platforms that get `libs/shared/infrastructure-<platform>` and,
   * for `web` and `native`, `libs/shared/ui-<platform>`, each tagged
   * `platform:<platform>` (TD-0020, TD-0021). Defaults to none.
   */
  platforms?: PlatformOption[];
}
