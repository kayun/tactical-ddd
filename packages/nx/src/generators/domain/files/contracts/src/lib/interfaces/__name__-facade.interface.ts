import type { ServiceIdentifier } from 'inversify';

import type { Command, Facade, Query, Watch } from '@tactical-ddd/core';

export type <%= interfaceName %> = Facade<{
  queries: {
    query(): Query<unknown>;
  };
  watches: {
    watch(): Watch<unknown>;
  };
  commands: {
    command(): Command;
  };
}>;

/**
 * DI token of the facade (TD-0001, TD-0017). `Symbol.for` keeps one token per
 * name even when the contracts package is bundled twice; the cast ties the
 * token to the type it resolves to, so `container.get(<%= interfaceName %>.$)` and
 * `useInjection(<%= interfaceName %>.$)` need no type argument.
 */
export const <%= interfaceName %> = {
  $: Symbol.for('<%= interfaceName %>') as ServiceIdentifier<<%= interfaceName %>>,
};
