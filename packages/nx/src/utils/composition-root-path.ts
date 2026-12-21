import { joinPathFragments, type ProjectConfiguration } from '@nx/devkit';

/**
 * Where an application's composition root lives: `composition-root.ts` in its
 * source root (`sourceRoot`, or `<root>/src` when the project declares none).
 * The `composition-root` generator writes it there and the migrations look for
 * it there, so both agree on which applications own a root.
 */
export const compositionRootPath = (
  project: Pick<ProjectConfiguration, 'root' | 'sourceRoot'>,
): string =>
  joinPathFragments(
    project.sourceRoot ?? joinPathFragments(project.root, 'src'),
    'composition-root.ts',
  );
