import { injectable } from 'inversify';

import type { Command, Query, Watch } from '@tactical-ddd/core';

import { <%= interfaceName %> } from '<%= contractsPackage %>';

/**
 * The domain's one public surface (TD-0002), bound to `<%= interfaceName %>.$` in
 * `<%= propertyName %>CoreModule`. Constructor parameters are injected by token:
 * `constructor(@inject(SomePort.$) private readonly port: SomePort) {}`.
 */
@injectable()
export class Core<%= interfaceName %> implements <%= interfaceName %> {
  query(): Query<unknown> {
    throw new Error('Method not implemented.');
  }

  // Build the stream once and return the same source on every read (TD-0008).
  get state$(): Watch<unknown> {
    throw new Error('Watch not implemented.');
  }

  command(): Command {
    throw new Error('Method not implemented.');
  }
}
