import type { ServiceToken } from './service-token.js';

/** What the bridges do with a token: resolve it and hand back its type. */
declare function resolve<T>(token: ServiceToken<T>): T;

interface Greeter {
  greet(): string;
}

abstract class Port {
  abstract run(): number;
}

class Adapter {
  hello(): string {
    return 'hello';
  }
}

const Greeter = {
  $: Symbol.for('Greeter') as ServiceToken<Greeter>,
};

// The spec is that this compiles; it is never called, since `resolve` has no
// body to run.
export const checks = () => {
  const typed: string[] = [
    resolve(Greeter.$).greet(),
    resolve(Adapter).hello(),
    resolve<Greeter>(Greeter.$).greet(),
  ];
  const abstractTyped: number = resolve(Port).run();

  // @ts-expect-error — a token keeps the type it was cast to
  const wrongToken: number = resolve(Greeter.$);
  // @ts-expect-error — a class resolves to its instance
  const wrongClass: number = resolve(Adapter);
  // @ts-expect-error — so does an abstract one
  const wrongAbstract: string = resolve(Port);
  // @ts-expect-error — a number is not a token
  resolve(42);

  return { typed, abstractTyped, wrongToken, wrongClass, wrongAbstract };
};

describe('ServiceToken', () => {
  it('is a type only: a token is a plain value', () => {
    expect(typeof Greeter.$).toBe('symbol');
  });
});
