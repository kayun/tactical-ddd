import type { ElementGeneratorSchema } from '../../utils/element-files';

/**
 * `domain` publishes the fact `name`; `subscriber` reacts to it with an
 * `*EventHandler` named after `handler` (an empty answer or none means
 * `<Fact>EventHandler`). The fact's payload is edited in the file.
 */
export interface EventGeneratorSchema extends ElementGeneratorSchema {
  subscriber: string;
  handler?: string;
}
