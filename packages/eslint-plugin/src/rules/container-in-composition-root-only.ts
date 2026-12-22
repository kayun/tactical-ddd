/**
 * `@tactical-ddd/container-in-composition-root-only`: the one inversify
 * `Container` is created in the application's composition root.
 *
 * It enforces one Signals bullet:
 *
 * - TD-0017 #1 — `new Container(` outside `composition-root.ts`, a spec or a
 *   `type:testing` library. The application's `src/composition-root.ts` (the
 *   `composition-root` generator writes it) creates the container and loads
 *   every module; a spec, or a `*.testing.ts` file, may build a fresh one and
 *   bind constants (TD-0017, Consequences).
 *
 * The rule reads the path through `utils/file-path.ts`: a spec, a
 * `*.testing.*` file, an `eslint.config.*` and the application's
 * `src/composition-root.ts` are skipped. A `type:testing` library is a tag,
 * which a rule cannot read (TD-0028: a tag that only says where a rule applies
 * does not make a signal a check), so such a library gets no block for this
 * key; `RULE_LAYERS` has no `testing` layer.
 *
 * The reported construct is a `new` expression whose callee is a name bound by
 * `import { Container [as X] } from 'inversify'`, or `ns.Container` where `ns`
 * is the namespace or default import of `inversify`. A `Container` imported
 * from anywhere else, or declared locally, is left alone (TD-0028: the cited
 * bullet is the rule's specification).
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';
import { isPackage } from '../utils/module-syntax.js';

type MessageId = 'containerOutsideRoot';

const INVERSIFY = 'inversify';
const CONTAINER = 'Container';

/** The local names `program` binds to inversify's `Container` and namespace. */
function inversifyBindings(program: TSESTree.Program): {
  readonly containers: ReadonlySet<string>;
  readonly namespaces: ReadonlySet<string>;
} {
  const containers = new Set<string>();
  const namespaces = new Set<string>();
  for (const statement of program.body) {
    if (
      statement.type !== AST_NODE_TYPES.ImportDeclaration ||
      statement.importKind === 'type' ||
      !isPackage(statement.source.value, INVERSIFY)
    ) {
      continue;
    }
    for (const specifier of statement.specifiers) {
      switch (specifier.type) {
        case AST_NODE_TYPES.ImportSpecifier:
          if (
            specifier.importKind !== 'type' &&
            specifier.imported.type === AST_NODE_TYPES.Identifier &&
            specifier.imported.name === CONTAINER
          ) {
            containers.add(specifier.local.name);
          }
          break;
        case AST_NODE_TYPES.ImportNamespaceSpecifier:
        case AST_NODE_TYPES.ImportDefaultSpecifier:
          namespaces.add(specifier.local.name);
          break;
      }
    }
  }
  return { containers, namespaces };
}

export const containerInCompositionRootOnly = createRule<[], MessageId>({
  name: 'container-in-composition-root-only',
  meta: {
    type: 'problem',
    docs: {
      description:
        "Disallow creating an inversify Container outside the application's composition root, a spec or a *.testing.ts file.",
      record: 'TD-0017',
    },
    schema: [],
    messages: {
      containerOutsideRoot: {
        record: 'TD-0017',
        reason: "`new Container()` outside the application's composition root",
        destination:
          'create the one container in apps/<app>/src/composition-root.ts (composition-root generator); a spec or a *.testing.ts file may build its own',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (file.isSpec || file.isTesting || file.isEslintConfig) {
      return {};
    }
    if (file.kind === 'application' && file.isCompositionRoot) {
      return {};
    }
    let containers: ReadonlySet<string> = new Set();
    let namespaces: ReadonlySet<string> = new Set();
    return {
      Program(program) {
        ({ containers, namespaces } = inversifyBindings(program));
      },
      NewExpression(node) {
        const { callee } = node;
        const isContainer =
          (callee.type === AST_NODE_TYPES.Identifier &&
            containers.has(callee.name)) ||
          (callee.type === AST_NODE_TYPES.MemberExpression &&
            !callee.computed &&
            callee.object.type === AST_NODE_TYPES.Identifier &&
            namespaces.has(callee.object.name) &&
            callee.property.type === AST_NODE_TYPES.Identifier &&
            callee.property.name === CONTAINER);
        if (isContainer) {
          context.report({ node, messageId: 'containerOutsideRoot' });
        }
      },
    };
  },
});
