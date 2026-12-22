/**
 * Parses a snippet into its nodes, for the specs of AST predicates under
 * `src/utils/`. Test-only: it lives under `test/`, outside `src/**`
 * (ADR-0013) and outside the lib build, beside `rule-tester.ts`, and it uses
 * the root devDependency `@typescript-eslint/parser`.
 */
import { parseForESLint } from '@typescript-eslint/parser';
import type { TSESTree } from '@typescript-eslint/utils';

function isNode(value: unknown): value is TSESTree.Node {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    typeof value.type === 'string'
  );
}

/** Every node of `code` in source order, with `parent` set as ESLint sets it while traversing. */
export function parseNodes(code: string): TSESTree.Node[] {
  const { ast, visitorKeys } = parseForESLint(code, {
    ecmaVersion: 2022,
    sourceType: 'module',
  });
  const nodes: TSESTree.Node[] = [];
  const visit = (node: TSESTree.Node): void => {
    nodes.push(node);
    for (const key of visitorKeys[node.type] ?? []) {
      const value: unknown = Reflect.get(node, key);
      const children: unknown[] = Array.isArray(value) ? value : [value];
      for (const child of children) {
        if (isNode(child)) {
          Object.assign(child, { parent: node });
          visit(child);
        }
      }
    }
  };
  visit(ast);
  return nodes;
}

/** Every comment of `code` in source order, as `sourceCode.getAllComments()` gives them. */
export function parseComments(code: string): TSESTree.Comment[] {
  const { ast } = parseForESLint(code, {
    ecmaVersion: 2022,
    sourceType: 'module',
    comment: true,
  });
  return ast.comments ?? [];
}
