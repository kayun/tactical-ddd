import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { Tree, updateJson } from '@nx/devkit';

import {
  LIT_CONTEXT_VERSION,
  LIT_VERSION,
  litRuntimeDependencies,
} from './lit-runtime';

describe('lit-runtime', () => {
  let tree: Tree;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  const seed = (
    dependencies: Record<string, string>,
    devDependencies?: Record<string, string>,
  ) =>
    updateJson(tree, 'package.json', (json) => {
      json.dependencies = { ...json.dependencies, ...dependencies };
      if (devDependencies) {
        json.devDependencies = { ...json.devDependencies, ...devDependencies };
      }
      return json;
    });

  it('adds lit and the context protocol when the workspace manages neither', () => {
    expect(litRuntimeDependencies(tree)).toEqual({
      lit: LIT_VERSION,
      '@lit/context': LIT_CONTEXT_VERSION,
    });
  });

  it('adds only the context protocol to a workspace that already uses lit — an existing pin stands', () => {
    seed({ lit: '3.1.0' });

    expect(litRuntimeDependencies(tree)).toEqual({
      '@lit/context': LIT_CONTEXT_VERSION,
    });
  });

  it('adds only lit when the context protocol is already declared', () => {
    seed({ '@lit/context': '1.1.2' });

    expect(litRuntimeDependencies(tree)).toEqual({ lit: LIT_VERSION });
  });

  it('adds nothing when both are present, as devDependencies too', () => {
    seed({}, { lit: '3.1.0', '@lit/context': '1.1.2' });

    expect(litRuntimeDependencies(tree)).toEqual({});
  });

  it('is not fooled by another package whose name starts with lit', () => {
    seed({ 'lit-html': '^3.3.0', '@lit/task': '^1.0.0' });

    expect(litRuntimeDependencies(tree)).toEqual({
      lit: LIT_VERSION,
      '@lit/context': LIT_CONTEXT_VERSION,
    });
  });
});
