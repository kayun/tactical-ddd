import { LibraryPlatform, libraryPlatformFromOption } from './types';

describe('libraryPlatformFromOption', () => {
  it.each([
    ['node', LibraryPlatform.Node],
    ['web', LibraryPlatform.Web],
    ['native', LibraryPlatform.Native],
  ] as const)('maps the %s option to %s', (option, platform) => {
    expect(libraryPlatformFromOption(option)).toBe(platform);
  });
});
