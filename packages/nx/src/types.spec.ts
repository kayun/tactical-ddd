import {
  LibraryPlatform,
  libraryPlatformFromOption,
  platformOptionFromLibrary,
} from './types';

describe('libraryPlatformFromOption', () => {
  it.each([
    ['node', LibraryPlatform.Node],
    ['web', LibraryPlatform.Web],
    ['native', LibraryPlatform.Native],
  ] as const)('maps the %s option to %s', (option, platform) => {
    expect(libraryPlatformFromOption(option)).toBe(platform);
  });
});

describe('platformOptionFromLibrary', () => {
  it.each([
    [LibraryPlatform.Node, 'node'],
    [LibraryPlatform.Web, 'web'],
    [LibraryPlatform.Native, 'native'],
  ] as const)('maps %s to the %s option', (platform, option) => {
    expect(platformOptionFromLibrary(platform)).toBe(option);
  });
});
