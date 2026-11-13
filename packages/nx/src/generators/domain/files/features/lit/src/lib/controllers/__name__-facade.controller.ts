import { InjectionController, type InjectionHost } from '@tactical-ddd/lit';

import { <%= interfaceName %> } from '<%= contractsPackage %>';

/**
 * The <%= name %> facade from the application's container (TD-0017). An element
 * keeps it as a field — `new <%= className %>FacadeController(this)` — and hands
 * what `value` publishes to a `WatchController`; the facade is the only way
 * into the domain (TD-0002).
 */
export class <%= className %>FacadeController extends InjectionController<<%= interfaceName %>> {
  constructor(host: InjectionHost) {
    super(host, <%= interfaceName %>.$);
  }
}
