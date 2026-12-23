import type { Bundler } from '@nx/devkit';

export interface InitGeneratorSchema {
  sharedDirectory: string;
  prefix: string;
  /** Agent skills directory, forwarded to `agents-context-sync`; blank or omitted skips the skills. */
  skillsDirectory?: string;
  linter?: 'eslint' | 'none';
  unitTestRunner?: 'jest' | 'vitest' | 'none';
  bundler?: Bundler;
  preset?: 'none' | 'react' | 'react-native' | 'vue' | 'lit';
}
