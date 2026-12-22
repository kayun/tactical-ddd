import type { ElementGeneratorSchema } from '../../utils/element-files';

/** Where a port is declared: the TD-0025 rows 1, 2 and 4. */
export type PortPlacement = 'core' | 'ports' | 'config';

export interface PortGeneratorSchema extends ElementGeneratorSchema {
  /** Defaults to `core`. */
  placement?: PortPlacement;
}
