import { describe, expect, it } from 'vitest';

import { docsHref, otherLang } from './urls';

describe('docsHref', () => {
  it('links an English page without a locale prefix', () => {
    expect(docsHref('https://docs.example.com', 'en', 'getting-started/')).toBe(
      'https://docs.example.com/getting-started/',
    );
  });

  it('prefixes a Russian page with /ru', () => {
    expect(docsHref('https://docs.example.com', 'ru', 'getting-started/')).toBe(
      'https://docs.example.com/ru/getting-started/',
    );
  });

  it('strips the trailing slashes of the docs host', () => {
    expect(docsHref('https://docs.example.com//', 'en', 'adr/')).toBe(
      'https://docs.example.com/adr/',
    );
    expect(docsHref('https://docs.example.com/', 'ru', 'adr/')).toBe(
      'https://docs.example.com/ru/adr/',
    );
  });

  it('links the home page of the docs when no slug is given', () => {
    expect(docsHref('https://docs.example.com', 'en')).toBe(
      'https://docs.example.com/',
    );
    expect(docsHref('https://docs.example.com/', 'ru')).toBe(
      'https://docs.example.com/ru/',
    );
  });
});

describe('otherLang', () => {
  it('switches the English page to the Russian one', () => {
    expect(otherLang('en')).toEqual({ lang: 'ru', href: '/ru/', label: 'RU' });
  });

  it('switches the Russian page to the English one', () => {
    expect(otherLang('ru')).toEqual({ lang: 'en', href: '/', label: 'EN' });
  });
});
