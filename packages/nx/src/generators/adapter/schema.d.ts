import type { PlatformOption } from '../../types';
import type { ElementGeneratorSchema } from '../../utils/element-files';

export interface AdapterGeneratorSchema extends ElementGeneratorSchema {
  /** The kebab name of an existing port, e.g. `payment-gateway`. */
  port: string;
  /**
   * `core` or omitted: a core adapter of a core port (TD-0025 row 1). A
   * platform: an `infrastructure-<platform>` adapter of a `ports` port (row 2).
   */
  platform?: 'core' | PlatformOption;
}
