import { describe, expect, it } from 'vitest';

import { landingHref } from './landing-url';

describe('landingHref', () => {
  it('links the English landing page from an English docs page', () => {
    expect(landingHref('https://example.com', 'en')).toBe(
      'https://example.com/',
    );
  });

  it('links the Russian landing page from a Russian docs page', () => {
    expect(landingHref('https://example.com', 'ru')).toBe(
      'https://example.com/ru/',
    );
  });

  it('ignores a trailing slash or a path on the landing host', () => {
    expect(landingHref('https://example.com/', 'ru')).toBe(
      'https://example.com/ru/',
    );
    expect(landingHref('https://example.com/some/page', 'en')).toBe(
      'https://example.com/',
    );
  });
});
