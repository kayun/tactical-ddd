import { addProjectConfiguration, type Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';

import { CONTEXT_MAP_PATH } from '../../utils/context-map';
import { compositionRootGenerator } from '../composition-root/composition-root';
import { domainGenerator } from '../domain/domain';
import { initGenerator } from '../init/init';

/** The application the fixture's composition root is written into. */
export const SCAFFOLDED_APP = 'shop';

/** The fixture's one bounded context. */
export const SCAFFOLDED_DOMAIN = 'orders';

/**
 * The no-findings baseline every check spec starts from: an empty workspace
 * after `init` (which writes the shared kernel), a `orders` context with
 * contracts, core, ports and `infrastructure-node` with its row in
 * `docs/context-map.md`, and the composition root of the `shop` application,
 * tagged `platform:node`. Install callbacks are not run, and console output
 * of the generators is silenced while the tree is built.
 *
 * A spec that imports this stubs `prettier` with `jest.mock` (see
 * init.spec.ts): the delegated `@nx/js` generators load it eagerly.
 */
export async function scaffoldedTree(): Promise<Tree> {
  const tree = createTreeWithEmptyWorkspace();
  const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  const notice = jest
    .spyOn(console, 'info')
    .mockImplementation(() => undefined);

  try {
    await initGenerator(tree, {
      sharedDirectory: 'libs/shared',
      prefix: '@proj',
      linter: 'eslint',
      unitTestRunner: 'jest',
      bundler: 'tsc',
      preset: 'none',
    });
    await domainGenerator(tree, {
      directory: `libs/${SCAFFOLDED_DOMAIN}`,
      name: SCAFFOLDED_DOMAIN,
      layers: ['contracts', 'core', 'ports', 'infrastructure'],
      platform: 'node',
      prefix: '@proj',
      linter: 'eslint',
      unitTestRunner: 'jest',
      bundler: 'tsc',
    });
    addProjectConfiguration(tree, SCAFFOLDED_APP, {
      root: `apps/${SCAFFOLDED_APP}`,
      sourceRoot: `apps/${SCAFFOLDED_APP}/src`,
      projectType: 'application',
      tags: ['type:app', 'platform:node'],
    });
    await compositionRootGenerator(tree, { project: SCAFFOLDED_APP });
    // The team's row for the one context (TD-0019): no generator writes it.
    tree.write(
      CONTEXT_MAP_PATH,
      `${tree.read(CONTEXT_MAP_PATH, 'utf-8') ?? ''}| ${SCAFFOLDED_DOMAIN} | Taking and tracking orders | ${SCAFFOLDED_DOMAIN}-contracts, ${SCAFFOLDED_DOMAIN}-core, ${SCAFFOLDED_DOMAIN}-ports, ${SCAFFOLDED_DOMAIN}-infrastructure-node | ${SCAFFOLDED_APP} |\n`,
    );
  } finally {
    log.mockRestore();
    warn.mockRestore();
    notice.mockRestore();
  }

  return tree;
}

/** A pending change as a comparable string: type and content. */
function snapshot(tree: Tree): Map<string, string> {
  return new Map(
    tree
      .listChanges()
      .map((change) => [
        change.path,
        `${change.type}:${change.content?.toString('base64') ?? ''}`,
      ]),
  );
}

/**
 * The paths whose pending change differs after `run`. A fixture tree always
 * carries its own setup changes, so "listChanges() is empty after the run"
 * reads as "the run adds, alters or removes no change": every A5 spec asserts
 * `toEqual([])`. A run expected to throw is passed as
 * `() => expect(checkGenerator(tree, options)).rejects.toThrow(…)`, so the
 * rejection is asserted rather than lost.
 */
export async function changesDuring(
  tree: Tree,
  run: () => Promise<unknown>,
): Promise<string[]> {
  const before = snapshot(tree);

  await run();

  const after = snapshot(tree);
  const paths = new Set([...before.keys(), ...after.keys()]);

  return [...paths]
    .filter((path) => before.get(path) !== after.get(path))
    .sort();
}
