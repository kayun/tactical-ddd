export interface CheckGeneratorSchema {
  /** `text` (default) prints one line per finding; `json` prints one JSON document. */
  format?: 'text' | 'json';
  /** Finding ids not reported, set in `nx.json` generator defaults (TD-0029). */
  skip?: string[];
}
