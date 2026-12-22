/**
 * `@tactical-ddd/interceptors-bound-by-the-module`: an HTTP interceptor is
 * bound by a domain's core module or by the application's composition root.
 *
 * It enforces one Signals bullet:
 *
 * - TD-0027 #3 — `bind(HttpInterceptor.$)` outside
 *   `libs/<context>/core/src/lib/<context>-core.module.ts`, an application's composition
 *   root, a spec and a testing library. A domain interceptor is bound in
 *   `<context>-core.module.ts` (`nx g @tactical-ddd/nx:interceptor --domain`
 *   appends the binding); a business-agnostic one is bound by
 *   `apps/<app>/src/composition-root.ts`. A spec or a `*.testing.*` file may
 *   bind `HttpInterceptor.$` doubles on a fresh container, as TD-0017 #1 and
 *   TD-0022 #1 already allow for their own constructs.
 *
 * The allowed module is a file directly in `src/lib/` of a `core` library
 * (a `core-<platform>` directory included) whose name ends in
 * `-core.module.ts`. The rule reads the path through `utils/file-path.ts`; an
 * `eslint.config.*` and a file outside a project's `src/` are skipped. A `type:testing` library is a tag, which a
 * rule cannot read (TD-0028), so such a library gets no block for this key;
 * `RULE_LAYERS` has no `testing` layer.
 *
 * The reported construct is a call of `bind` or `<x>.bind` whose first
 * argument is `HttpInterceptor.$`, or `<Alias>.$` where `<Alias>` was
 * imported as `HttpInterceptor`. A token reached under another local name
 * without an import is not resolved (TD-0028: syntax only).
 */
import { createRule } from '../utils/create-rule.js';
import { filePathOf, type FilePath } from '../utils/file-path.js';
import { boundTokenOwner, importedNames } from '../utils/module-syntax.js';

type MessageId = 'interceptorBoundOutsideModule';

const HTTP_INTERCEPTOR = 'HttpInterceptor';
const CORE_MODULE = /-core\.module\.ts$/;

/** The core module of a context or the application's composition root. */
function isAllowedFile(file: FilePath): boolean {
  if (file.kind === 'application') return file.isCompositionRoot;
  if (file.kind !== 'library') return false;
  const basename = file.path.slice(file.path.lastIndexOf('/') + 1);
  return (
    file.layer === 'core' &&
    file.isSource &&
    file.path === `${file.root}/src/lib/${basename}` &&
    file.libSubpath.length === 0 &&
    CORE_MODULE.test(basename)
  );
}

export const interceptorsBoundByTheModule = createRule<[], MessageId>({
  name: 'interceptors-bound-by-the-module',
  meta: {
    type: 'problem',
    docs: {
      description:
        "Disallow binding HttpInterceptor.$ outside a domain's core module, the application's composition root, a spec or a *.testing.ts file.",
      record: 'TD-0027',
    },
    schema: [],
    messages: {
      interceptorBoundOutsideModule: {
        record: 'TD-0027',
        reason:
          '`bind(HttpInterceptor.$)` outside the core module and the composition root',
        destination:
          'bind a domain interceptor in libs/<context>/core/src/lib/<context>-core.module.ts (nx g @tactical-ddd/nx:interceptor --domain), a shared one in apps/<app>/src/composition-root.ts',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (
      file.isSpec ||
      file.isTesting ||
      file.isEslintConfig ||
      file.kind === 'none' ||
      !file.isSource ||
      isAllowedFile(file)
    ) {
      return {};
    }
    let imports: ReadonlyMap<string, string> = new Map();
    return {
      Program(program) {
        imports = importedNames(program);
      },
      CallExpression(node) {
        const owner = boundTokenOwner(node);
        if (owner === undefined) return;
        if ((imports.get(owner) ?? owner) !== HTTP_INTERCEPTOR) return;
        context.report({ node, messageId: 'interceptorBoundOutsideModule' });
      },
    };
  },
});
