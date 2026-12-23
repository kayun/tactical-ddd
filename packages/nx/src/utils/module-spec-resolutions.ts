import {
  applyChangesToString,
  ChangeType,
  type StringChange,
  type Tree,
} from '@nx/devkit';
import { posix } from 'path';

import { info, warning } from './logger';
import {
  type BindingResult,
  importedNames,
  importInsertion,
  lineIndent,
  lineStart,
  loadEnsureTypescript,
  moduleBinds,
  plannedValueImports,
  type SourceFile,
  type Ts,
} from './module-bindings';

type Node = Parameters<Ts['forEachChild']>[0];
type CallExpression = ReturnType<Ts['factory']['createCallExpression']>;
type Block = ReturnType<Ts['factory']['createBlock']>;

export interface SpecImport {
  name: string;
  /** Relative to the module, which is relative to its spec beside it. */
  from: string;
}

/**
 * A `toConstantValue` double for a token the bound class injects and the
 * module does not bind (TD-0017).
 */
export interface SpecDouble {
  /** e.g. `HttpTransport.$`. */
  token: string;
  /** The expression the token is bound to, e.g. `new DomainEventBus({ onError })`. */
  value: string;
  /** Every identifier `token` and `value` name. */
  imports: ReadonlyArray<SpecImport>;
}

export interface SpecResolution {
  /** Every identifier `token` and `target` name. */
  imports: ReadonlyArray<SpecImport>;
  /** The token the module binds, e.g. `OrdersPort.$` or `PlaceOrderUseCase`. */
  token: string;
  /** The class bound to it. */
  target: string;
  /**
   * The token is multi-bound (`HttpInterceptor.$`, TD-0027): the line asserts
   * that `getAll(<token>)` holds an instance of `target`, and presence is
   * keyed on the class, not on the token alone.
   */
  multi?: boolean;
  doubles?: ReadonlyArray<SpecDouble>;
}

const DEFAULT_CONTAINER = 'container';

/** `<module-file>.spec.ts` beside `modulePath` (TD-0017, TD-0023). */
export function moduleSpecPath(modulePath: string): string {
  return posix.join(
    posix.dirname(modulePath),
    `${posix.basename(modulePath, '.ts')}.spec.ts`,
  );
}

/** The assertion that resolves the binding, for `container`. */
function assertion(resolution: SpecResolution, container: string): string {
  return resolution.multi === true
    ? `expect(${container}.getAll(${resolution.token})).toContainEqual(expect.any(${resolution.target}));`
    : `expect(${container}.get(${resolution.token})).toBeInstanceOf(${resolution.target});`;
}

function double(item: SpecDouble, container: string): string {
  return `${container}.bind(${item.token}).toConstantValue(${item.value});`;
}

/**
 * The lines to paste into the module spec by hand, for the warning logged
 * when {@link addResolution} reports `unrecognised`: the imports, the doubles
 * (before the module is loaded) and the assertion.
 */
export function resolutionLines(
  resolution: SpecResolution,
  container: string = DEFAULT_CONTAINER,
): string {
  const doubles = resolution.doubles ?? [];
  const imports = new Map<string, string>();
  for (const { name, from } of [
    ...resolution.imports,
    ...doubles.flatMap((item) => item.imports),
  ]) {
    if (!imports.has(name)) {
      imports.set(name, `import { ${name} } from '${from}';`);
    }
  }
  return [
    ...imports.values(),
    ...doubles.map((item) => `${double(item, container)} // before the load`),
    assertion(resolution, container),
  ].join('\n  ');
}

/**
 * Resolves a binding the generator has just added to `modulePath` (or found
 * there) in the module's spec, `<module-file>.spec.ts` (TD-0017): in the
 * first `it`/`test` whose callback loads a module into a container
 * (`<container>.load(…)`), it appends the assertion after the last statement
 * that loads or is an `expect(…)` chain, inserts a `toConstantValue` double
 * before the load for each injected token neither the spec nor the module
 * binds, and imports what they name. Through the TypeScript AST and with
 * insertions only, all in one `tree.write` or nothing (ADR-0014); never
 * throws and never formats the file.
 *
 * `present` — the spec already resolves the token (for a multi-bound token:
 * already asserts an instance of `target`); `unrecognised` — the spec is
 * missing (a library without a test runner, ADR-0018), has no such `it`, or
 * an import would conflict; the caller logs {@link resolutionLines}.
 */
export function addResolution(
  tree: Tree,
  modulePath: string,
  resolution: SpecResolution,
): BindingResult {
  const specPath = moduleSpecPath(modulePath);
  const source = tree.read(specPath, 'utf-8');
  if (source === null) {
    return 'unrecognised';
  }

  const ts = loadEnsureTypescript()();
  const sourceFile = ts.createSourceFile(
    specPath,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );

  const loading = findLoadingTest(ts, sourceFile);
  if (loading === undefined) {
    return 'unrecognised';
  }
  const { body, container } = loading;

  if (isResolved(ts, sourceFile, body, container, resolution)) {
    return 'present';
  }

  const loadStatement = body.statements.find(
    (statement) => findLoad(ts, statement, container) !== undefined,
  );
  const anchor = body.statements
    .filter(
      (statement) =>
        findLoad(ts, statement, container) !== undefined ||
        isExpectChain(ts, statement),
    )
    .at(-1);
  if (loadStatement === undefined || anchor === undefined) {
    return 'unrecognised';
  }

  const doubles = (resolution.doubles ?? []).filter(
    (item) =>
      !bindsInBody(ts, sourceFile, body, container, item.token) &&
      !moduleBinds(tree, modulePath, item.token),
  );

  const valueImports = plannedValueImports(importedNames(ts, sourceFile), [
    ...resolution.imports,
    ...doubles.flatMap((item) => item.imports),
  ]);
  if (valueImports === undefined) {
    return 'unrecognised';
  }

  const changes: StringChange[] = [];
  const importChange = importInsertion(ts, sourceFile, valueImports);
  if (importChange !== undefined) {
    changes.push(importChange);
  }

  const text = sourceFile.text;
  if (doubles.length > 0) {
    const start = lineStart(sourceFile, loadStatement.getStart(sourceFile));
    const indent = lineIndent(text, start);
    // The load must open its line, or a line inserted before it would land
    // before whatever shares the line with it.
    if (start + indent.length !== loadStatement.getStart(sourceFile)) {
      return 'unrecognised';
    }
    changes.push({
      type: ChangeType.Insert,
      index: start,
      text: doubles
        .map((item) => `${indent}${double(item, container)}\n`)
        .join(''),
    });
  }

  const indent = lineIndent(
    text,
    lineStart(sourceFile, anchor.getStart(sourceFile)),
  );
  const closeBrace = body.getEnd() - 1;
  const lineEnd = sourceFile.getLineEndOfPosition(anchor.getEnd());
  // A trailing comment on the anchor's line stays with it, unless the body
  // closes on that line too.
  const index = lineEnd <= closeBrace ? lineEnd : anchor.getEnd();
  changes.push({
    type: ChangeType.Insert,
    index,
    text: `\n${indent}${assertion(resolution, container)}`,
  });

  tree.write(specPath, applyChangesToString(source, changes));
  return 'added';
}

/**
 * {@link addResolution}, logged: what was added, or the lines to paste when
 * the spec is missing or not in a shape the helper edits. The generator
 * still succeeds (TD-0017, ADR-0014).
 */
export function resolveInModuleSpec(
  tree: Tree,
  modulePath: string,
  resolution: SpecResolution,
): BindingResult {
  const specPath = moduleSpecPath(modulePath);
  const result = addResolution(tree, modulePath, resolution);
  if (result === 'added') {
    info(`Resolved ${resolution.token} in ${specPath}.`);
  } else if (result === 'unrecognised') {
    warning(
      `${specPath} is missing or not in a shape the generator can edit; ` +
        `resolve the binding in the test that loads the module by hand ` +
        `(TD-0017):\n  ${resolutionLines(resolution)}`,
    );
  }
  return result;
}

/** What a module spec does, as the workspace check reads it (TD-0017). */
export interface ModuleSpecReading {
  /** Some call `<container>.load(…)`. */
  loads: boolean;
  /** Some call `expect(…)`. */
  expects: boolean;
  /**
   * The first argument, as written, of every `<container>.get(…)` and
   * `<container>.getAll(…)` whose receiver is a container the spec loads a
   * module into.
   */
  resolved: ReadonlySet<string>;
}

/**
 * Reads the spec at `specPath` through the TypeScript AST: whether it loads a
 * module into a container and asserts anything, and which tokens it resolves
 * from a loaded container; comments are trivia, so the commented example of
 * the templates resolves nothing. `undefined` when the file is missing.
 * Reads only and logs nothing.
 */
export function readModuleSpec(
  tree: Tree,
  specPath: string,
): ModuleSpecReading | undefined {
  const source = tree.read(specPath, 'utf-8');
  if (source === null) {
    return undefined;
  }

  const ts = loadEnsureTypescript()();
  const sourceFile = ts.createSourceFile(
    specPath,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );

  const calls: CallExpression[] = [];
  const visit = (node: Node): void => {
    if (ts.isCallExpression(node)) {
      calls.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);

  /** `<receiver>.<method>(…)`, the receiver an identifier. */
  const receiverOf = (
    call: CallExpression,
    methods: readonly string[],
  ): string | undefined => {
    const callee = call.expression;
    return ts.isPropertyAccessExpression(callee) &&
      methods.includes(callee.name.text) &&
      ts.isIdentifier(callee.expression)
      ? callee.expression.text
      : undefined;
  };

  const containers = new Set(
    calls
      .map((call) => receiverOf(call, ['load']))
      .filter((receiver): receiver is string => receiver !== undefined),
  );
  const resolved = new Set<string>();
  for (const call of calls) {
    const receiver = receiverOf(call, ['get', 'getAll']);
    const [first] = call.arguments;
    if (
      receiver !== undefined &&
      containers.has(receiver) &&
      first !== undefined
    ) {
      resolved.add(first.getText(sourceFile));
    }
  }

  return {
    loads: containers.size > 0,
    expects: calls.some(
      (call) =>
        ts.isIdentifier(call.expression) && call.expression.text === 'expect',
    ),
    resolved,
  };
}

/**
 * The block body of the first `it(…)`/`test(…)` whose callback loads a
 * module (`<container>.load(…)`), with the container's name; `undefined`
 * when there is none or its callback has an expression body.
 */
function findLoadingTest(
  ts: Ts,
  sourceFile: SourceFile,
): { body: Block; container: string } | undefined {
  const tests: CallExpression[] = [];
  const visit = (node: Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      (node.expression.text === 'it' || node.expression.text === 'test')
    ) {
      tests.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);

  for (const test of tests) {
    const callback = test.arguments[1];
    if (
      callback === undefined ||
      !(ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))
    ) {
      continue;
    }
    const load = findLoad(ts, callback, undefined);
    if (load === undefined) {
      continue;
    }
    if (
      !ts.isBlock(callback.body) ||
      !ts.isPropertyAccessExpression(load.expression) ||
      !ts.isIdentifier(load.expression.expression)
    ) {
      return undefined;
    }
    return { body: callback.body, container: load.expression.expression.text };
  }
  return undefined;
}

/**
 * The first call `<container>.load(…)` under `root`, the receiver being any
 * identifier when `container` is undefined.
 */
function findLoad(
  ts: Ts,
  root: Node,
  container: string | undefined,
): CallExpression | undefined {
  return findCall(ts, root, (call) => {
    const callee = call.expression;
    return (
      ts.isPropertyAccessExpression(callee) &&
      callee.name.text === 'load' &&
      ts.isIdentifier(callee.expression) &&
      (container === undefined || callee.expression.text === container)
    );
  });
}

/** The first call under `root`, in source order, that `matches`. */
function findCall(
  ts: Ts,
  root: Node,
  matches: (call: CallExpression) => boolean,
): CallExpression | undefined {
  let found: CallExpression | undefined;
  const visit = (node: Node): void => {
    if (found !== undefined) {
      return;
    }
    if (ts.isCallExpression(node) && matches(node)) {
      found = node;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(root);
  return found;
}

/**
 * A call `<container>.<method>(<token>…)`; comments are trivia, so the
 * commented example of the templates never matches.
 */
function isContainerCall(
  ts: Ts,
  sourceFile: SourceFile,
  call: CallExpression,
  container: string,
  method: string,
  token: string,
): boolean {
  const callee = call.expression;
  const [first] = call.arguments;
  return (
    ts.isPropertyAccessExpression(callee) &&
    callee.name.text === method &&
    ts.isIdentifier(callee.expression) &&
    callee.expression.text === container &&
    first !== undefined &&
    first.getText(sourceFile) === token
  );
}

function bindsInBody(
  ts: Ts,
  sourceFile: SourceFile,
  body: Block,
  container: string,
  token: string,
): boolean {
  return (
    findCall(ts, body, (call) =>
      isContainerCall(ts, sourceFile, call, container, 'bind', token),
    ) !== undefined
  );
}

/**
 * Whether the body already resolves the binding: a `<container>.get(<token>)`
 * call; for a multi-bound token, one statement holding both
 * `<container>.getAll(<token>)` and `expect.any(<target>)`.
 */
function isResolved(
  ts: Ts,
  sourceFile: SourceFile,
  body: Block,
  container: string,
  resolution: SpecResolution,
): boolean {
  if (resolution.multi !== true) {
    return (
      findCall(ts, body, (call) =>
        isContainerCall(
          ts,
          sourceFile,
          call,
          container,
          'get',
          resolution.token,
        ),
      ) !== undefined
    );
  }
  return body.statements.some(
    (statement) =>
      findCall(ts, statement, (call) =>
        isContainerCall(
          ts,
          sourceFile,
          call,
          container,
          'getAll',
          resolution.token,
        ),
      ) !== undefined &&
      findCall(ts, statement, (call) => {
        const callee = call.expression;
        const [first] = call.arguments;
        return (
          ts.isPropertyAccessExpression(callee) &&
          callee.name.text === 'any' &&
          ts.isIdentifier(callee.expression) &&
          callee.expression.text === 'expect' &&
          first !== undefined &&
          first.getText(sourceFile) === resolution.target
        );
      }) !== undefined,
  );
}

/** An expression statement whose call chain starts at `expect(…)`. */
function isExpectChain(ts: Ts, statement: Node): boolean {
  if (!ts.isExpressionStatement(statement)) {
    return false;
  }
  let current: Node = statement.expression;
  for (;;) {
    if (ts.isAwaitExpression(current)) {
      current = current.expression;
    } else if (ts.isCallExpression(current)) {
      if (
        ts.isIdentifier(current.expression) &&
        current.expression.text === 'expect'
      ) {
        return true;
      }
      current = current.expression;
    } else if (ts.isPropertyAccessExpression(current)) {
      current = current.expression;
    } else {
      return false;
    }
  }
}
