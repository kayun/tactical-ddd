import {
  applyChangesToString,
  ChangeType,
  formatFiles,
  getProjects,
  normalizePath,
  visitNotIgnoredFiles,
  type StringChange,
  type Tree,
} from '@nx/devkit';

import { info, warning } from '../../utils/logger';
import { loadEnsureTypescript } from '../../utils/module-bindings';

// TypeScript is reached only through `ensureTypescript()` (ADR-0014,
// TD-0007); the node types are derived from what it returns.
type Ts = ReturnType<ReturnType<typeof loadEnsureTypescript>>;
type SourceFile = ReturnType<Ts['createSourceFile']>;
type Node = Parameters<Ts['forEachChild']>[0];
type CallExpression = ReturnType<Ts['factory']['createCallExpression']>;

const TD_0017 = '[TD-0017]';
const SHARED_OWNER = 'shared';
const DOMAIN_TAG = /^domain:(.+)$/;
const SHARED_TAG = 'scope:shared';

/** A key the migration prefixes: a bare name, as the generators wrote it. */
const BARE_KEY = /^[A-Za-z_$][\w$]*$/;

const DECLARATION_EXTENSIONS = /\.(?:ts|tsx|mts|cts)$/;
const USE_EXTENSIONS = /\.(?:[mc]?ts|tsx|[mc]?js|jsx)$/;
const SPEC_FILE = /\.(?:spec|test)\.[^.]+$/;

const inNodeModules = (file: string): boolean =>
  file.split('/').includes('node_modules');

/** One `Symbol.for('<key>')` call: its file, the literal's span and its key. */
interface TokenKey {
  file: string;
  start: number;
  end: number;
  quote: string;
  key: string;
}

/** A token declaration in an owner library, with the key it gets. */
interface Declaration extends TokenKey {
  owner: string;
}

/**
 * The owner of a project's tokens: `<ctx>` for a `domain:<ctx>` project,
 * `shared` for a `scope:shared` one, none otherwise (TD-0017, TD-0019).
 */
function ownerOf(tags: readonly string[]): string | undefined {
  for (const tag of tags) {
    const domain = DOMAIN_TAG.exec(tag);
    if (domain) {
      return domain[1];
    }
  }
  return tags.includes(SHARED_TAG) ? SHARED_OWNER : undefined;
}

function scriptKind(ts: Ts, path: string) {
  if (/\.tsx$/.test(path)) {
    return ts.ScriptKind.TSX;
  }
  if (/\.jsx$/.test(path)) {
    return ts.ScriptKind.JSX;
  }
  if (/\.[mc]?js$/.test(path)) {
    return ts.ScriptKind.JS;
  }
  return ts.ScriptKind.TS;
}

function parse(ts: Ts, path: string, source: string): SourceFile {
  return ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    scriptKind(ts, path),
  );
}

/** The only argument of a `Symbol.for(…)` call, or `undefined` for any other call. */
function symbolForArgument(ts: Ts, node: CallExpression): Node | undefined {
  const callee = node.expression;
  if (
    !ts.isPropertyAccessExpression(callee) ||
    !ts.isIdentifier(callee.expression) ||
    callee.expression.text !== 'Symbol' ||
    callee.name.text !== 'for' ||
    node.arguments.length !== 1
  ) {
    return undefined;
  }
  return node.arguments[0];
}

/** Every `Symbol.for('<key>')` call of a file, with whether it declares a token. */
function tokenKeys(
  ts: Ts,
  file: string,
  sourceFile: SourceFile,
): Array<TokenKey & { declares: boolean }> {
  const found: Array<TokenKey & { declares: boolean }> = [];
  const visit = (node: Node): void => {
    if (ts.isCallExpression(node)) {
      const literal = symbolForArgument(ts, node);
      if (
        literal !== undefined &&
        (ts.isStringLiteral(literal) ||
          ts.isNoSubstitutionTemplateLiteral(literal))
      ) {
        found.push({
          file,
          start: literal.getStart(sourceFile),
          end: literal.getEnd(),
          quote: literal.getText(sourceFile).charAt(0),
          key: literal.text,
          declares: isDeclaration(ts, node),
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

/** The node above `node`, past `as`, `satisfies`, `<T>` and parentheses. */
function unwrapUp(ts: Ts, node: Node): { node: Node; parent: Node } {
  let current = node;
  let parent = node.parent;
  while (
    ts.isAsExpression(parent) ||
    ts.isSatisfiesExpression(parent) ||
    ts.isTypeAssertionExpression(parent) ||
    ts.isParenthesizedExpression(parent)
  ) {
    current = parent;
    parent = parent.parent;
  }
  return { node: current, parent };
}

/**
 * Whether a `Symbol.for(…)` call declares a token: the initializer of a
 * variable (`const Token = Symbol.for(…)`) or of a property of the object
 * literal that initializes one (`const Token = { $: Symbol.for(…) }`).
 */
function isDeclaration(ts: Ts, call: CallExpression): boolean {
  const { node, parent } = unwrapUp(ts, call);
  if (ts.isVariableDeclaration(parent)) {
    return parent.initializer === node;
  }
  if (!ts.isPropertyAssignment(parent) || parent.initializer !== node) {
    return false;
  }
  const object = parent.parent;
  if (!ts.isObjectLiteralExpression(object)) {
    return false;
  }
  const holder = unwrapUp(ts, object);
  return (
    ts.isVariableDeclaration(holder.parent) &&
    holder.parent.initializer === holder.node
  );
}

/** The source files of the owner projects, each with its owner (deepest root wins). */
function ownedFiles(tree: Tree): Map<string, string> {
  const owned = new Map<string, string>();
  const projects = [...getProjects(tree).values()].sort(
    (a, b) => b.root.length - a.root.length,
  );
  for (const project of projects) {
    const owner = ownerOf(project.tags ?? []);
    if (owner === undefined) {
      continue;
    }
    visitNotIgnoredFiles(tree, project.root, (path) => {
      const file = normalizePath(path);
      if (!owned.has(file) && !inNodeModules(file)) {
        owned.set(file, owner);
      }
    });
  }
  return owned;
}

function lineOf(source: string, index: number): number {
  return source.slice(0, index).split('\n').length;
}

/**
 * Scopes every bare DI token key by its owner (TD-0017, 0.6.0):
 * `Symbol.for('ClockPort')` declared in a `domain:orders` library becomes
 * `Symbol.for('orders/ClockPort')`, one declared in a `scope:shared` library
 * `Symbol.for('shared/<Name>')`. Every other `Symbol.for(` of that key in the
 * workspace — specs, applications, testing libraries — gets the same new key.
 * A key declared by two owners is prefixed at each declaration; its other
 * uses cannot be attributed and are logged, not rewritten. A prefixed key, a
 * key that is not a bare name and a declaration outside an owner library are
 * left as they are, so a second run changes nothing. Edits go through the
 * TypeScript AST and replace the literal only (ADR-0014).
 */
export default async function contextScopedTokens(tree: Tree): Promise<void> {
  const ts = loadEnsureTypescript()();

  const declarations: Declaration[] = [];
  for (const [file, owner] of ownedFiles(tree)) {
    if (!DECLARATION_EXTENSIONS.test(file) || SPEC_FILE.test(file)) {
      continue;
    }
    const source = tree.read(file, 'utf-8');
    if (source === null || !source.includes('Symbol.for(')) {
      continue;
    }
    for (const token of tokenKeys(ts, file, parse(ts, file, source))) {
      if (token.declares && BARE_KEY.test(token.key)) {
        declarations.push({ ...token, owner });
      }
    }
  }
  if (declarations.length === 0) {
    await formatFiles(tree);
    return;
  }

  const ownersByKey = new Map<string, Set<string>>();
  const declarationAt = new Map<string, Declaration>();
  for (const declaration of declarations) {
    const owners = ownersByKey.get(declaration.key) ?? new Set<string>();
    owners.add(declaration.owner);
    ownersByKey.set(declaration.key, owners);
    declarationAt.set(`${declaration.file}:${declaration.start}`, declaration);
  }

  visitNotIgnoredFiles(tree, '', (path) => {
    const file = normalizePath(path);
    if (!USE_EXTENSIONS.test(file) || inNodeModules(file)) {
      return;
    }
    const source = tree.read(file, 'utf-8');
    if (source === null || !source.includes('Symbol.for(')) {
      return;
    }
    const changes: StringChange[] = [];
    for (const token of tokenKeys(ts, file, parse(ts, file, source))) {
      const owners = ownersByKey.get(token.key);
      if (owners === undefined) {
        continue;
      }
      const declaration = declarationAt.get(`${file}:${token.start}`);
      let owner: string | undefined = declaration?.owner;
      if (owner === undefined && owners.size === 1) {
        [owner] = owners;
      }
      if (owner === undefined) {
        warning(
          `${TD_0017} ${file}:${lineOf(source, token.start)}: ` +
            `Symbol.for('${token.key}') is declared by ${[...owners]
              .sort()
              .map((name) => `'${name}/${token.key}'`)
              .join(
                ' and ',
              )}; left as it is — set the key of the token it means.`,
        );
        continue;
      }
      changes.push(
        {
          type: ChangeType.Delete,
          start: token.start,
          length: token.end - token.start,
        },
        {
          type: ChangeType.Insert,
          index: token.start,
          text: `${token.quote}${owner}/${token.key}${token.quote}`,
        },
      );
    }
    if (changes.length > 0) {
      tree.write(file, applyChangesToString(source, changes));
      info(
        `${TD_0017} ${file}: scoped ${changes.length / 2} token key(s) by their owner.`,
      );
    }
  });

  await formatFiles(tree);
}
