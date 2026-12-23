/**
 * The tooling names the landing shows: the four start commands, the lint
 * plugin, one command line per element generator and `check`, the `agents-context-sync` runs,
 * and the agent skills that ship
 * with `@tactical-ddd/nx`.
 *
 * Every name here is checked by `landing.spec.ts` against its source on disk:
 * generator names against `packages/nx/generators.json`, each option against
 * that generator's `schema.json`, the plugin name against
 * `packages/eslint-plugin/package.json` and the skills against
 * `packages/nx/skills/tactical-ddd-*`. Data only: no `astro:env`, no
 * `import.meta.glob`, so the spec and the components can both import it.
 */

export const LINT_PLUGIN = '@tactical-ddd/eslint-plugin';

export const GENERATOR_COMMANDS = {
  'use-case': 'nx g @tactical-ddd/nx:use-case place-order --domain=orders',
  port: 'nx g @tactical-ddd/nx:port payment-gateway --domain=orders --placement=ports',
  adapter:
    'nx g @tactical-ddd/nx:adapter stripe-gateway --domain=orders --port=payment-gateway --platform=web',
  resolver: 'nx g @tactical-ddd/nx:resolver get-order --domain=orders',
  interceptor: 'nx g @tactical-ddd/nx:interceptor auth-header',
  event:
    'nx g @tactical-ddd/nx:event order-placed --domain=orders --subscriber=billing',
  check: 'nx g @tactical-ddd/nx:check',
} as const;

export type ToolingGenerator = keyof typeof GENERATOR_COMMANDS;

/**
 * The four start steps, in the order a workspace runs them. A required option
 * the generator asks for through its `x-prompt` may be left out: Nx prompts
 * for it (ADR-0036).
 */
export const START_COMMANDS = {
  init: 'nx g @tactical-ddd/nx:init',
  'shared-kernel': 'nx g @tactical-ddd/nx:shared-kernel',
  domain: 'nx g @tactical-ddd/nx:domain payments',
  'composition-root': 'nx g @tactical-ddd/nx:composition-root --project=web',
} as const;

export type StartGenerator = keyof typeof START_COMMANDS;

/** The `domain` run the layer stack shows: every layer of one context. */
export const LAYERS_COMMAND =
  'nx g @tactical-ddd/nx:domain payments --layers=contracts,core,ui,features,infrastructure --preset=react';

/**
 * The `agents-context-sync` runs the FAQ names: the plain run that writes the
 * guides, the run that also copies the skills, and the check run.
 */
export const AGENT_COMMANDS = {
  sync: 'nx g @tactical-ddd/nx:agents-context-sync',
  skills:
    'nx g @tactical-ddd/nx:agents-context-sync --skillsDirectory=.claude/skills',
  check: 'nx g @tactical-ddd/nx:agents-context-sync --check=true',
} as const;

export const AGENT_GENERATOR = 'agents-context-sync';

export const ELEMENT_GENERATORS = [
  'use-case',
  'port',
  'adapter',
  'resolver',
  'interceptor',
  'event',
] as const satisfies readonly ToolingGenerator[];

export type ElementGenerator = (typeof ELEMENT_GENERATORS)[number];

export const SKILLS = [
  'tactical-ddd-place',
  'tactical-ddd-new-context',
  'tactical-ddd-add-domain-object',
  'tactical-ddd-add-port-and-adapter',
  'tactical-ddd-add-remote-call',
  'tactical-ddd-connect-contexts',
  'tactical-ddd-fix-lint-finding',
] as const;

export type Skill = (typeof SKILLS)[number];
