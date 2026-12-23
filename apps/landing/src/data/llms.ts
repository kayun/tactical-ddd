import { DOCS_SITE } from 'astro:env/server';

import { docsHref } from '../urls';
import { NPM_URL, NX_VERSION, REPO_URL } from './project';

/**
 * /llms.txt (https://llmstxt.org): what the project is and where its docs
 * are, for language models. Page titles and descriptions come from the
 * frontmatter of the English docs at build time, so the file follows them.
 */
const pages = import.meta.glob<string>(
  '../../../docs/src/content/docs/**/*.mdx',
  { eager: true, query: '?raw', import: 'default' },
);

const SECTIONS: { title: string; slugs: string[] }[] = [
  {
    title: 'Docs',
    slugs: [
      'getting-started',
      'concepts/core-concepts',
      'concepts/context-map',
      'concepts/platform-layers',
      'concepts/event-bus',
      'concepts/agent-tooling',
    ],
  },
  {
    title: 'Packages',
    slugs: [
      'packages/nx',
      'packages/eslint-plugin',
      'packages/core',
      'packages/react',
      'packages/vue',
      'packages/lit',
    ],
  },
  {
    title: 'Decisions',
    slugs: ['adr/index'],
  },
  {
    title: 'Optional',
    slugs: ['concepts/why-tactical-ddd-vs-fsd', 'upgrading-to-0-6-0'],
  },
];

function frontmatter(slug: string): { title: string; description: string } {
  const source = Object.entries(pages).find(([file]) =>
    file.endsWith(`/content/docs/${slug}.mdx`),
  )?.[1];
  if (!source) throw new Error(`llms.txt: no docs page ${slug}.mdx`);
  const field = (name: string): string => {
    const value = new RegExp(`^${name}:\\s*(.+)$`, 'm').exec(source)?.[1];
    if (!value) throw new Error(`llms.txt: ${slug}.mdx has no ${name}`);
    return value.trim().replace(/^'(.*)'$/, '$1');
  };
  return { title: field('title'), description: field('description') };
}

function link(slug: string): string {
  const { title, description } = frontmatter(slug);
  const path = slug.replace(/(^|\/)index$/, '');
  return `- [${title}](${docsHref(DOCS_SITE, 'en', path ? `${path}/` : '')}): ${description}`;
}

export function llmsTxt(): string {
  return `# @tactical-ddd

> Nx generators and small runtime libraries for building TypeScript applications by tactical Domain-Driven Design. Code is split by bounded context (libs/<context>/), each context into layers, and the generators write the @nx/enforce-module-boundaries rules that keep the layers apart, so a forbidden import fails \`nx lint\`.

Current release: ${NX_VERSION}. Install with \`npm i -D @tactical-ddd/nx\` in an Nx 22, 23 or 24 workspace.

Key facts:

- \`@tactical-ddd/nx\` (devDependency): generators \`init\`, \`shared-kernel\`, \`domain\`, \`composition-root\` and migrations. \`@tactical-ddd/core\`: framework-free runtime (Entity, AggregateRoot, ValueObject, UseCase, event bus, HTTP resolvers). \`@tactical-ddd/react\`, \`@tactical-ddd/vue\`, \`@tactical-ddd/lit\`: bindings over the inversify container.
- Layers of a context: \`contracts\` (types, events, the \`<Name>Facade\` interface), \`ports\`, \`core\` (business logic and its inversify module), \`ui\`, \`features\` (framework bindings), \`infrastructure-<platform>\` (adapters). Every library is tagged \`scope:*\`, \`type:*\`, \`domain:<name>\` and, when platform-bound, \`platform:web|native|node\`.
- \`features\` never imports \`core\` or infrastructure: it gets the domain through \`<Name>Facade.$\`. Another context is reached only through its \`contracts\`. Only the application's \`src/composition-root.ts\` depends on \`core\` and infrastructure.
- Every rule is a decision record TD-NNNN, shipped in \`packages/nx/adr\` of the repository.

${SECTIONS.map((section) => `## ${section.title}\n\n${section.slugs.map(link).join('\n')}`).join('\n\n')}

## Full text

- [Complete documentation](${docsHref(DOCS_SITE, 'en', 'llms-full.txt')}): every English docs page in one Markdown file
- [Abridged documentation](${docsHref(DOCS_SITE, 'en', 'llms-small.txt')}): the same with notes, tips and details left out

## Source

- [GitHub repository](${REPO_URL}): source, issues and the decision records in packages/nx/adr
- [npm package](${NPM_URL}): @tactical-ddd/nx
`;
}
