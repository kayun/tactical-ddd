import { renderHook } from '@testing-library/react';
import { Container, type ServiceIdentifier } from 'inversify';
import type { ReactNode } from 'react';

import { DIProvider, useContainer, useInjection } from './di-provider.js';

interface Greeter {
  greet(): string;
}

const Greeter = {
  $: Symbol.for('Greeter') as ServiceIdentifier<Greeter>,
};

describe('DIProvider / useInjection', () => {
  const makeContainer = () => {
    const container = new Container();
    let created = 0;

    container
      .bind(Greeter.$)
      .toDynamicValue(() => {
        created += 1;
        return { greet: () => `hello #${created}` };
      })
      .inSingletonScope();

    return { container, created: () => created };
  };

  const wrapperFor =
    (container: Container) =>
    ({ children }: { children: ReactNode }) => (
      <DIProvider container={container}>{children}</DIProvider>
    );

  it('resolves a token from the container, typed by the token', () => {
    const { container } = makeContainer();
    const { result } = renderHook(() => useInjection(Greeter.$), {
      wrapper: wrapperFor(container),
    });

    expect(result.current.greet()).toBe('hello #1');
  });

  it('hands out the same instance across re-renders', () => {
    const { container, created } = makeContainer();
    const { result, rerender } = renderHook(() => useInjection(Greeter.$), {
      wrapper: wrapperFor(container),
    });
    const first = result.current;

    rerender();
    rerender();

    expect(result.current).toBe(first);
    expect(created()).toBe(1);
  });

  it('throws a contextual error outside the provider', () => {
    expect(() => renderHook(() => useInjection(Greeter.$))).toThrow(
      'useInjection must be used within a DIProvider',
    );
  });
});

describe('useContainer', () => {
  const makeContainer = () => {
    const container = new Container();

    container.bind(Greeter.$).toConstantValue({ greet: () => 'hello' });

    return container;
  };

  const wrapperFor =
    (container: Container) =>
    ({ children }: { children: ReactNode }) => (
      <DIProvider container={container}>{children}</DIProvider>
    );

  it("hands out the provider's container", () => {
    const container = makeContainer();
    const { result } = renderHook(() => useContainer(), {
      wrapper: wrapperFor(container),
    });

    expect(result.current).toBe(container);
  });

  it('returns what the selector makes of the container', () => {
    const container = makeContainer();
    const { result } = renderHook(
      () => useContainer((c) => c.get(Greeter.$).greet()),
      { wrapper: wrapperFor(container) },
    );

    expect(result.current).toBe('hello');
  });

  it('runs the selector once per mount, not once per render', () => {
    const container = makeContainer();
    let built = 0;
    const { result, rerender } = renderHook(
      () =>
        useContainer(() => {
          built += 1;

          return { id: built };
        }),
      { wrapper: wrapperFor(container) },
    );
    const first = result.current;

    rerender();
    rerender();

    expect(result.current).toBe(first);
    expect(built).toBe(1);
  });

  it('throws a contextual error outside the provider', () => {
    expect(() => renderHook(() => useContainer())).toThrow(
      'useContainer must be used within a DIProvider',
    );
  });
});
