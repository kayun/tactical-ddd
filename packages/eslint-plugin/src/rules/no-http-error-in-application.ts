/**
 * `@tactical-ddd/no-http-error-in-application`: HTTP stays under
 * `infrastructure/`; the application and the domain of a `core` library see
 * neither an `HttpError`, nor a status code, nor an HTTP client.
 *
 * It enforces two Signals bullets, with one message per bullet, each citing
 * one record:
 *
 * - TD-0027 #5 (`httpErrorInApplication`): "`HttpError`, `.status ===`,
 *   `status >=` or a numeric status literal (`401`, `404`, `503`) under
 *   `libs/<context>/core/src/lib/application/**`".
 * - TD-0016 #4 (`httpOutsideInfrastructure`), its lint clause: "a status code
 *   or an HTTP client's name outside `infrastructure`". The bullet is "review +
 *   lint" (TD-0028 appendix): its url clause needs a reader and is not
 *   reported here.
 *
 * Precedence: under `application/` a status check matches both bullets;
 * TD-0027 #5 is the specific one for that folder, so the node is reported
 * once, with `httpErrorInApplication`. Under `domain/` a status check is
 * reported with `httpOutsideInfrastructure`. An HTTP client import or a
 * global `fetch` call is reported with `httpOutsideInfrastructure` in both
 * folders.
 *
 * It runs on the source files (`src/**`) of a library whose directory is
 * `core[-<platform>]`, and only on those under `src/lib/application/` and
 * `src/lib/domain/`; `infrastructure/` and every other folder, specs,
 * `*.testing.*` files and the ESLint config are not checked. It decides from
 * the AST and the path alone, with scope analysis for `fetch` (TD-0028).
 *
 * What counts:
 *
 * - `HttpError` (application only): the imported name of an import
 *   specifier, and every other `HttpError` identifier or type reference.
 *   TD-0016 #4 names no error class, so `HttpError` in `domain/` is left alone.
 * - A status check under `application/` (TD-0027 #5): `===`, `!==`, `==` or
 *   `!=` with a `.status` member on either side; `>=`, `<=`, `>` or `<` with
 *   `.status` or the identifier `status` on either side; an equality with an
 *   integer literal from 100 to 599 on either side; a `switch` over `.status`
 *   or `status`, or one with such a literal as a `case` label (reported once,
 *   on its discriminant). A relational comparison with a literal and no
 *   `status` operand (`items.length > 100`) is not a status check.
 * - A status check under `domain/` (TD-0016 #4 names "a status code", not an
 *   entity's own `status` field): a `.status` or `status` operand compared,
 *   with any equality or relational operator, to an integer literal from 100
 *   to 599, or a `switch` over `.status`/`status` with such a literal as a
 *   `case` label. `this.status === 'shipped'` and `lines.length === 100` are
 *   not status checks there.
 * - An HTTP client: an import (type-only included), `export … from`,
 *   `export * from` or string-literal `import()` of one of
 *   `HTTP_CLIENT_PACKAGES` or a subpath of it. The list is fixed in the rule;
 *   a new client is a change of the rule, not of a record.
 * - A call of `fetch` that resolves to no local binding, or of
 *   `globalThis.fetch`.
 */
import {
  AST_NODE_TYPES,
  type TSESLint,
  type TSESTree,
} from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf } from '../utils/file-path.js';
import { isPackage } from '../utils/module-syntax.js';

type MessageId = 'httpErrorInApplication' | 'httpOutsideInfrastructure';

/** The HTTP client packages whose name TD-0016 #4 keeps in `infrastructure/`. */
export const HTTP_CLIENT_PACKAGES = [
  'axios',
  'ky',
  'got',
  'node-fetch',
  'undici',
  'superagent',
  'cross-fetch',
  'ofetch',
  '@angular/common/http',
] as const;

const HTTP_ERROR = 'HttpError';
const STATUS = 'status';
const FETCH = 'fetch';
const STATUS_CHECK = 'a status-code check';
const EQUALITY = new Set(['===', '!==', '==', '!=']);
const RELATIONAL = new Set(['>=', '<=', '>', '<']);

/** `node` without a wrapping optional chain (`e?.status`). */
function unchained(node: TSESTree.Node): TSESTree.Node {
  return node.type === AST_NODE_TYPES.ChainExpression ? node.expression : node;
}

/** `x.status`, `x?.status`. */
function isStatusMember(node: TSESTree.Node): boolean {
  const target = unchained(node);
  return (
    target.type === AST_NODE_TYPES.MemberExpression &&
    !target.computed &&
    target.property.type === AST_NODE_TYPES.Identifier &&
    target.property.name === STATUS
  );
}

/** `x.status` or the identifier `status`. */
function isStatusOperand(node: TSESTree.Node): boolean {
  return (
    isStatusMember(node) ||
    (node.type === AST_NODE_TYPES.Identifier && node.name === STATUS)
  );
}

/** An integer literal from 100 to 599. */
function isHttpStatusLiteral(node: TSESTree.Node | null): boolean {
  return (
    node !== null &&
    node.type === AST_NODE_TYPES.Literal &&
    typeof node.value === 'number' &&
    Number.isInteger(node.value) &&
    node.value >= 100 &&
    node.value <= 599
  );
}

function isStatusCheck(node: TSESTree.BinaryExpression): boolean {
  const { left, right, operator } = node;
  if (EQUALITY.has(operator)) {
    return (
      isStatusMember(left) ||
      isStatusMember(right) ||
      isHttpStatusLiteral(left) ||
      isHttpStatusLiteral(right)
    );
  }
  if (RELATIONAL.has(operator)) {
    return isStatusOperand(left) || isStatusOperand(right);
  }
  return false;
}

function isStatusSwitch(node: TSESTree.SwitchStatement): boolean {
  return (
    isStatusOperand(node.discriminant) ||
    node.cases.some((switchCase) => isHttpStatusLiteral(switchCase.test))
  );
}

/** Under `domain/`: a `status` operand compared with an HTTP status literal. */
function isDomainStatusCheck(node: TSESTree.BinaryExpression): boolean {
  const { left, right, operator } = node;
  if (!EQUALITY.has(operator) && !RELATIONAL.has(operator)) return false;
  return (
    (isStatusOperand(left) && isHttpStatusLiteral(right)) ||
    (isHttpStatusLiteral(left) && isStatusOperand(right))
  );
}

/** Under `domain/`: a `switch` over `status` with an HTTP status `case`. */
function isDomainStatusSwitch(node: TSESTree.SwitchStatement): boolean {
  return (
    isStatusOperand(node.discriminant) &&
    node.cases.some((switchCase) => isHttpStatusLiteral(switchCase.test))
  );
}

function isHttpClient(source: string): boolean {
  return HTTP_CLIENT_PACKAGES.some((name) => isPackage(source, name));
}

export const noHttpErrorInApplication = createRule<[], MessageId>({
  name: 'no-http-error-in-application',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow HttpError, status-code checks and HTTP clients in the application/ and domain/ folders of a core library.',
      record: 'TD-0027',
    },
    schema: [],
    messages: {
      httpErrorInApplication: {
        record: 'TD-0027',
        reason: 'application/ handles {{what}}, an HTTP detail',
        destination:
          'map the HttpError to a failure the port declares in the resolver under infrastructure/, or handle it in an HttpInterceptor under infrastructure/interceptors/',
      },
      httpOutsideInfrastructure: {
        record: 'TD-0016',
        reason: '{{what}} in {{folder}}/, outside infrastructure',
        destination:
          'keep the HTTP call and its status codes in an HttpResolver under infrastructure/resolvers/; the domain throws a DomainError subclass',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    const file = filePathOf(context);
    if (
      file.kind !== 'library' ||
      file.layer !== 'core' ||
      !file.isSource ||
      file.isSpec ||
      file.isTesting ||
      file.isEslintConfig ||
      (file.libFolder !== 'application' && file.libFolder !== 'domain')
    ) {
      return {};
    }
    const folder = file.libFolder;
    const inApplication = folder === 'application';
    const statusCheck = inApplication ? isStatusCheck : isDomainStatusCheck;
    const statusSwitch = inApplication ? isStatusSwitch : isDomainStatusSwitch;

    /** `name` at `node` resolves to no local binding. */
    function isGlobal(node: TSESTree.Node, name: string): boolean {
      let scope: ReturnType<typeof context.sourceCode.getScope> | null =
        context.sourceCode.getScope(node);
      while (scope) {
        const variable = scope.set.get(name);
        if (variable && variable.defs.length > 0) return false;
        scope = scope.upper;
      }
      return true;
    }

    function reportHttp(node: TSESTree.Node, what: string): void {
      context.report({
        node,
        messageId: 'httpOutsideInfrastructure',
        data: { what, folder },
      });
    }

    function reportStatusCheck(node: TSESTree.Node): void {
      if (inApplication) {
        context.report({
          node,
          messageId: 'httpErrorInApplication',
          data: { what: STATUS_CHECK },
        });
        return;
      }
      reportHttp(node, STATUS_CHECK);
    }

    function checkSource(source: TSESTree.Node): void {
      if (
        source.type !== AST_NODE_TYPES.Literal ||
        typeof source.value !== 'string' ||
        !isHttpClient(source.value)
      ) {
        return;
      }
      reportHttp(source, `the HTTP client ${source.value}`);
    }

    function isFetchCallee(node: TSESTree.CallExpression): boolean {
      const callee = unchained(node.callee);
      if (callee.type === AST_NODE_TYPES.Identifier) {
        return callee.name === FETCH && isGlobal(callee, FETCH);
      }
      return (
        callee.type === AST_NODE_TYPES.MemberExpression &&
        !callee.computed &&
        callee.object.type === AST_NODE_TYPES.Identifier &&
        callee.object.name === 'globalThis' &&
        callee.property.type === AST_NODE_TYPES.Identifier &&
        callee.property.name === FETCH &&
        isGlobal(callee.object, 'globalThis')
      );
    }

    const listeners: TSESLint.RuleListener = {
      ImportDeclaration(node) {
        checkSource(node.source);
      },
      ExportNamedDeclaration(node) {
        if (node.source) checkSource(node.source);
      },
      ExportAllDeclaration(node) {
        checkSource(node.source);
      },
      ImportExpression(node) {
        checkSource(node.source);
      },
      CallExpression(node) {
        if (isFetchCallee(node)) reportHttp(node.callee, 'a fetch call');
      },
      BinaryExpression(node) {
        if (statusCheck(node)) reportStatusCheck(node);
      },
      SwitchStatement(node) {
        if (statusSwitch(node)) reportStatusCheck(node.discriminant);
      },
    };
    if (!inApplication) return listeners;

    return {
      ...listeners,
      ImportSpecifier(node) {
        const { imported } = node;
        const name =
          imported.type === AST_NODE_TYPES.Identifier
            ? imported.name
            : imported.value;
        if (name !== HTTP_ERROR) return;
        context.report({
          node: imported,
          messageId: 'httpErrorInApplication',
          data: { what: HTTP_ERROR },
        });
      },
      Identifier(node) {
        if (node.name !== HTTP_ERROR) return;
        const { parent } = node;
        if (
          parent.type === AST_NODE_TYPES.ImportSpecifier ||
          parent.type === AST_NODE_TYPES.ImportDefaultSpecifier ||
          parent.type === AST_NODE_TYPES.ImportNamespaceSpecifier
        ) {
          return;
        }
        // `export { HttpError }` and `{ HttpError }` give two Identifier nodes
        // for one name: report the local/value one only.
        if (
          (parent.type === AST_NODE_TYPES.ExportSpecifier &&
            parent.exported === node &&
            parent.local !== node &&
            parent.local.range[0] === node.range[0]) ||
          (parent.type === AST_NODE_TYPES.Property &&
            parent.shorthand &&
            parent.key === node &&
            parent.value !== node)
        ) {
          return;
        }
        context.report({
          node,
          messageId: 'httpErrorInApplication',
          data: { what: HTTP_ERROR },
        });
      },
    };
  },
});
