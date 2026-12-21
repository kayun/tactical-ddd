import { useInjection } from '@tactical-ddd/react';

import { <%= interfaceName %> } from '<%= contractsPackage %>';

/**
 * The <%= name %> facade from the application's container (TD-0017). Screens hand
 * what it publishes to `useWatch`; the facade is the only way into the domain
 * (TD-0002).
 */
export const use<%= className %>Facade = (): <%= interfaceName %> =>
  useInjection(<%= interfaceName %>.$);
