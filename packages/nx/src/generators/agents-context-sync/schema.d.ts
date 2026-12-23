export interface AgentsContextSyncGeneratorSchema {
  /** Target folder for the library's ADR copies. Owned by the generator. */
  adrDirectory?: string;
  /** An existing guide to point at instead of the default; library guides take its name when it is AGENTS.md or CLAUDE.md, else AGENTS.md. */
  guide?: string;
  /** Organization prefix for the examples in the guide's generated section; omitted, the recorded one is reused. */
  prefix?: string;
  /** Where the agent skills are copied to; nothing is written without it. Only its tactical-ddd-* folders are the generator's. */
  skillsDirectory?: string;
  /** Report drift instead of fixing it. */
  check?: boolean;
}
