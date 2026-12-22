/**
 * `@tactical-ddd/no-lifecycle-on-facade`: a facade carries no lifecycle.
 *
 * It enforces one Signals bullet, with one message citing one record:
 *
 * - TD-0017 #12 (`lifecycleOnFacade`), its lint half: "`initialize`, `start`,
 *   `stop`, `shutdown` or `dispose` declared on a `<Name>Facade` type". A
 *   member (method or property signature, identifier or string key) with one
 *   of the five names is reported on its key when it is declared on a
 *   `<Name>Facade` type of the file, or on a role that `<Name>Facade`'s alias
 *   intersects and that the same file declares. The members read are those of
 *   the declaration itself (a type literal, an interface body, or a type
 *   literal of its top-level intersection) and those of the `queries`,
 *   `watches` and `commands` groups of an inline `Facade<{…}>`. Nothing deeper
 *   is read, so a DTO field named `dispose` stays legal; a role imported from
 *   another file and a named spec (`Facade<OrdersSpec>`) are not followed.
 *
 * The bullet's other half, a facade token injected with a concrete class
 * type, is review. The rule runs in the `contracts` layer (any platform
 * suffix, `libs/shared/contracts` included); specs, `*.testing.*` files and
 * ESLint configs are not checked. It reads only the AST and the path
 * (`filePathOf`), and reports no more than that bullet (TD-0028).
 *
 * The facade and role reader (`facadesOf`) and the file gate
 * (`checksFacades`) are exported for the other facade rules of the plugin.
 */
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from '../utils/create-rule.js';
import { filePathOf, type FilePath } from '../utils/file-path.js';

type MessageId = 'lifecycleOnFacade';

/** A top-level type declaration a facade or a role is written with. */
export type TypeDeclaration =
  | TSESTree.TSTypeAliasDeclaration
  | TSESTree.TSInterfaceDeclaration;

/** A `<Name>Facade` type of the file and the same-file roles it intersects. */
export interface FacadeShape {
  readonly name: string;
  readonly declaration: TypeDeclaration;
  readonly roles: readonly RoleShape[];
}

export interface RoleShape {
  readonly name: string;
  readonly declaration: TypeDeclaration;
}

const FACADE_NAME = /^.+Facade$/;

const LIFECYCLE_NAMES: ReadonlySet<string> = new Set([
  'initialize',
  'start',
  'stop',
  'shutdown',
  'dispose',
]);

const FACADE_GROUPS: ReadonlySet<string> = new Set([
  'queries',
  'watches',
  'commands',
]);

/** `<Name>Facade`: a name ending in `Facade`, bare `Facade` excepted. */
export function isFacadeName(name: string): boolean {
  return FACADE_NAME.test(name);
}

/**
 * Whether a file is checked by the facade rules: a library source of the
 * `contracts` layer (any platform suffix, `libs/shared/contracts` included),
 * neither a spec, a testing file nor an ESLint config.
 */
export function checksFacades(file: FilePath): boolean {
  return (
    file.kind === 'library' &&
    file.layer === 'contracts' &&
    !file.isSpec &&
    !file.isTesting &&
    !file.isEslintConfig
  );
}

function typeDeclarationOf(
  statement: TSESTree.ProgramStatement,
): TypeDeclaration | undefined {
  const node =
    statement.type === AST_NODE_TYPES.ExportNamedDeclaration ||
    statement.type === AST_NODE_TYPES.ExportDefaultDeclaration
      ? statement.declaration
      : statement;
  if (
    node?.type === AST_NODE_TYPES.TSTypeAliasDeclaration ||
    node?.type === AST_NODE_TYPES.TSInterfaceDeclaration
  ) {
    return node;
  }
  return undefined;
}

/** The top-level type aliases and interfaces of the file, by name. */
function typeDeclarationsOf(
  program: TSESTree.Program,
): Map<string, TypeDeclaration> {
  const declarations = new Map<string, TypeDeclaration>();
  for (const statement of program.body) {
    const declaration = typeDeclarationOf(statement);
    if (declaration !== undefined && !declarations.has(declaration.id.name)) {
      declarations.set(declaration.id.name, declaration);
    }
  }
  return declarations;
}

/** The types a declaration is made of: its intersection's members, or itself. */
function partsOf(
  declaration: TSESTree.TSTypeAliasDeclaration,
): TSESTree.TypeNode[] {
  const type = declaration.typeAnnotation;
  return type.type === AST_NODE_TYPES.TSIntersectionType ? type.types : [type];
}

function roleNamesOf(declaration: TypeDeclaration): string[] {
  if (declaration.type !== AST_NODE_TYPES.TSTypeAliasDeclaration) return [];
  const type = declaration.typeAnnotation;
  if (type.type !== AST_NODE_TYPES.TSIntersectionType) return [];
  const names: string[] = [];
  for (const part of type.types) {
    if (
      part.type === AST_NODE_TYPES.TSTypeReference &&
      part.typeName.type === AST_NODE_TYPES.Identifier
    ) {
      names.push(part.typeName.name);
    }
  }
  return names;
}

/**
 * Every `<Name>Facade` type alias or interface declared at the top of the
 * file, with the roles its alias intersects that the same file declares.
 * Roles in other files, qualified names and `interface … extends` heritage
 * are not followed.
 */
export function facadesOf(program: TSESTree.Program): FacadeShape[] {
  const declarations = typeDeclarationsOf(program);
  const facades: FacadeShape[] = [];
  for (const [name, declaration] of declarations) {
    if (!isFacadeName(name)) continue;
    const roles: RoleShape[] = [];
    for (const roleName of roleNamesOf(declaration)) {
      const role = declarations.get(roleName);
      if (
        role !== undefined &&
        roleName !== name &&
        !roles.some((known) => known.name === roleName)
      ) {
        roles.push({ name: roleName, declaration: role });
      }
    }
    facades.push({ name, declaration, roles });
  }
  return facades;
}

function keyName(member: TSESTree.TypeElement):
  | {
      key: TSESTree.Node;
      name: string;
    }
  | undefined {
  if (
    member.type !== AST_NODE_TYPES.TSMethodSignature &&
    member.type !== AST_NODE_TYPES.TSPropertySignature
  ) {
    return undefined;
  }
  if (member.computed) return undefined;
  const key = member.key;
  if (key.type === AST_NODE_TYPES.Identifier) return { key, name: key.name };
  if (key.type === AST_NODE_TYPES.Literal && typeof key.value === 'string') {
    return { key, name: key.value };
  }
  return undefined;
}

/** The members of the `queries`/`watches`/`commands` literals of `Facade<{…}>`. */
function groupMembersOf(
  reference: TSESTree.TSTypeReference,
): TSESTree.TypeElement[] {
  if (
    reference.typeName.type !== AST_NODE_TYPES.Identifier ||
    reference.typeName.name !== 'Facade'
  ) {
    return [];
  }
  const spec = reference.typeArguments?.params[0];
  if (spec?.type !== AST_NODE_TYPES.TSTypeLiteral) return [];
  const members: TSESTree.TypeElement[] = [];
  for (const group of spec.members) {
    const named = keyName(group);
    if (
      named === undefined ||
      !FACADE_GROUPS.has(named.name) ||
      group.type !== AST_NODE_TYPES.TSPropertySignature
    ) {
      continue;
    }
    const literal = group.typeAnnotation?.typeAnnotation;
    if (literal?.type === AST_NODE_TYPES.TSTypeLiteral) {
      members.push(...literal.members);
    }
  }
  return members;
}

/** The members a declaration declares on itself, as the bullet reads them. */
function ownMembersOf(declaration: TypeDeclaration): TSESTree.TypeElement[] {
  if (declaration.type === AST_NODE_TYPES.TSInterfaceDeclaration) {
    return declaration.body.body;
  }
  const members: TSESTree.TypeElement[] = [];
  for (const part of partsOf(declaration)) {
    if (part.type === AST_NODE_TYPES.TSTypeLiteral) {
      members.push(...part.members);
    } else if (part.type === AST_NODE_TYPES.TSTypeReference) {
      members.push(...groupMembersOf(part));
    }
  }
  return members;
}

export const noLifecycleOnFacade = createRule<[], MessageId>({
  name: 'no-lifecycle-on-facade',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow initialize, start, stop, shutdown and dispose on a facade type or its same-file roles.',
      record: 'TD-0017',
    },
    schema: [],
    messages: {
      lifecycleOnFacade: {
        record: 'TD-0017',
        reason:
          '{{owner}} declares {{name}}, so every consumer of the facade could start or stop the domain',
        destination:
          'start and stop the domain in start<Name> and the disposer it returns, which only composition-root.ts calls; a domain command that sounds like one is a facade command named for what it does',
      },
    },
  },
  defaultOptions: [],
  create(context) {
    if (!checksFacades(filePathOf(context))) return {};
    return {
      Program(program) {
        const reported = new Set<TSESTree.Node>();
        const check = (declaration: TypeDeclaration, owner: string): void => {
          for (const member of ownMembersOf(declaration)) {
            const named = keyName(member);
            if (
              named === undefined ||
              !LIFECYCLE_NAMES.has(named.name) ||
              reported.has(named.key)
            ) {
              continue;
            }
            reported.add(named.key);
            context.report({
              node: named.key,
              messageId: 'lifecycleOnFacade',
              data: { owner, name: named.name },
            });
          }
        };
        for (const facade of facadesOf(program)) {
          check(facade.declaration, facade.name);
          for (const role of facade.roles) {
            check(role.declaration, `the role ${role.name} of ${facade.name}`);
          }
        }
      },
    };
  },
});
