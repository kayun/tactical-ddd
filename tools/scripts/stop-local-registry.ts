/**
 * This script stops the local registry for e2e testing purposes.
 * It is meant to be called in jest's globalTeardown.
 */

// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="registry.d.ts" />

import { clearWorkspaceTemplates } from './start-local-registry';

export default () => {
  clearWorkspaceTemplates();

  if (global.stopLocalRegistry) {
    global.stopLocalRegistry();
  }
};
