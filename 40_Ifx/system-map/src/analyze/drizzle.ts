import { fingerprint } from "./fingerprint";
import type * as M from "../model";
import { is, type Node, type Workspace } from "./ts";

const dialects: Record<string, M.Table["dialect"]> = {
  pgTable: "pg",
  mysqlTable: "mysql",
  sqliteTable: "sqlite",
};

const schemaDialects: Record<string, M.Table["dialect"]> = {
  pgSchema: "pg",
  mysqlSchema: "mysql",
};

/** The default schema a table is in when it isn't declared in one. */
const defaultSchema: Record<M.Table["dialect"], string> = { pg: "public", mysql: "", sqlite: "" };

const fromDrizzle = (handles: ReadonlyArray<{ readonly path: string }>) =>
  handles.some((handle) => handle.path.includes("/drizzle-orm/"));

/** A `.references(() => other.column)` found while parsing, resolved once every table is known. */
export interface PendingReference {
  readonly table: string;
  readonly column: string;
  readonly targetTableKey: string | undefined;
  readonly targetProperty: string;
}

const unwrap = (node: Node): Node =>
  is.isParenthesizedExpression(node) || is.isAsExpression(node) || is.isSatisfiesExpression(node)
    ? unwrap(node.expression)
    : node;

const text = (node: Node | undefined) =>
  node && (is.isStringLiteral(node) || is.isNoSubstitutionTemplateLiteral(node))
    ? node.text
    : undefined;

/**
 * `calendar.table(…)`, where `const calendar = pgSchema("calendar")` (or `mysqlSchema`), or
 * `pgSchema("calendar").table(…)`, from
 * `drizzle-orm`: the schema's dialect and name.
 */
const schemaOf = (
  workspace: Workspace,
  callee: Node,
): { dialect: M.Table["dialect"]; schema: string } | undefined => {
  if (!is.isPropertyAccessExpression(callee) || callee.name.text !== "table") return undefined;
  // `pgSchema("calendar").table(…)`, or a variable holding the schema.
  let call: Node | undefined = unwrap(callee.expression);
  if (is.isIdentifier(call)) {
    const handle = workspace.resolve(call)?.declarations[0];
    const declaration = handle && workspace.nodeOf(handle);
    call =
      declaration && is.isVariableDeclaration(declaration) && declaration.initializer
        ? unwrap(declaration.initializer)
        : undefined;
  }
  if (!call) return undefined;
  if (!is.isCallExpression(call)) return undefined;
  const target = unwrap(call.expression);
  const name = is.isIdentifier(target)
    ? target
    : is.isPropertyAccessExpression(target)
      ? target.name
      : undefined;
  const resolved = workspace.resolve(name);
  const dialect = resolved ? schemaDialects[resolved.name] : undefined;
  const schema = text(call.arguments[0]);
  if (!resolved || !dialect || !schema || !fromDrizzle(resolved.declarations)) return undefined;
  return { dialect, schema };
};

/**
 * `const users = pgTable("users", { … })`, with `pgTable` (or `mysqlTable`, `sqliteTable`)
 * imported from `drizzle-orm`, or `const events = calendar.table("events", { … })` in a schema
 * (see `schemaOf`). The columns argument may be an object or `(t) => ({ … })`.
 */
export const parseTable = (
  workspace: Workspace,
  declaration: Node,
  packageName: string,
): { table: M.Table; references: Array<PendingReference> } | undefined => {
  if (!is.isVariableDeclaration(declaration) || !declaration.initializer) return undefined;
  const call = unwrap(declaration.initializer);
  if (!is.isCallExpression(call)) return undefined;
  const callee = unwrap(call.expression);
  const calleeName = is.isIdentifier(callee)
    ? callee
    : is.isPropertyAccessExpression(callee)
      ? callee.name
      : undefined;
  const inSchema = schemaOf(workspace, callee);
  const resolved = workspace.resolve(calleeName);
  const dialect = inSchema?.dialect ?? (resolved ? dialects[resolved.name] : undefined);
  if (!dialect) return undefined;
  if (!inSchema && !(resolved && fromDrizzle(resolved.declarations))) return undefined;
  const schema = inSchema?.schema ?? defaultSchema[dialect];

  const name = text(call.arguments[0]);
  let columnsNode: Node | undefined = call.arguments[1] && unwrap(call.arguments[1]);
  if (columnsNode && (is.isArrowFunction(columnsNode) || is.isFunctionExpression(columnsNode))) {
    const body = columnsNode.body;
    columnsNode = body && is.isBlock(body) ? undefined : body && unwrap(body);
  }
  if (!name || !columnsNode || !is.isObjectLiteralExpression(columnsNode)) return undefined;

  const id = `${packageName}/${name}`;
  const columns: Array<M.Column> = [];
  const references: Array<PendingReference> = [];
  // `...audit`: columns shared through a constant are the table's own.
  const properties = columnsNode.properties.flatMap((property): Array<Node> => {
    if (!is.isSpreadAssignment(property)) return [property];
    const target = unwrap(property.expression);
    const declaration = is.isIdentifier(target)
      ? workspace.resolve(target)?.declarations[0]
      : undefined;
    const node = declaration && workspace.nodeOf(declaration);
    const shared =
      node && is.isVariableDeclaration(node) && node.initializer && unwrap(node.initializer);
    return shared && is.isObjectLiteralExpression(shared) ? [...shared.properties] : [];
  });
  for (const property of properties) {
    if (!is.isPropertyAssignment(property)) continue;
    const parsed = parseColumn(
      workspace,
      property.name.getText().replace(/^["']|["']$/g, ""),
      property.initializer,
    );
    if (!parsed) continue;
    columns.push(parsed.column);
    if (parsed.reference)
      references.push({ table: id, column: parsed.column.name, ...parsed.reference });
  }

  return {
    table: {
      id,
      name,
      variable: declaration.name.getText(),
      dialect,
      schema,
      package: packageName,
      ...workspace.locate(declaration.name),
      columns,
      fingerprint: fingerprint(declaration.getText()),
    },
    references,
  };
};

/**
 * `text("stored_at", { enum: [...] }).notNull().default(…)`: the base builder gives the type, and
 * each chained call an attribute.
 */
export const parseColumn = (
  workspace: Workspace,
  property: string,
  initializer: Node,
):
  | {
      column: M.Column;
      reference?: { targetTableKey: string | undefined; targetProperty: string };
    }
  | undefined => {
  const modifiers: Array<{ name: string; arguments: ReadonlyArray<Node> }> = [];
  let current = unwrap(initializer);
  while (is.isCallExpression(current)) {
    const callee = unwrap(current.expression);
    if (is.isPropertyAccessExpression(callee) && is.isCallExpression(unwrap(callee.expression))) {
      modifiers.push({ name: callee.name.text, arguments: current.arguments });
      current = unwrap(callee.expression);
      continue;
    }
    break;
  }
  if (!is.isCallExpression(current)) return undefined;
  const base = unwrap(current.expression);
  const type = is.isIdentifier(base)
    ? base.text
    : is.isPropertyAccessExpression(base)
      ? base.name.text
      : undefined;
  if (!type) return undefined;

  let name = property;
  let enumValues: Array<string> | undefined;
  for (const argument of current.arguments) {
    const value = text(argument);
    if (value !== undefined) name = value;
    if (is.isObjectLiteralExpression(argument)) {
      for (const option of argument.properties) {
        if (
          is.isPropertyAssignment(option) &&
          option.name.getText() === "enum" &&
          is.isArrayLiteralExpression(unwrap(option.initializer))
        ) {
          const list = unwrap(option.initializer);
          if (is.isArrayLiteralExpression(list)) {
            enumValues = list.elements
              .map((element) => text(element))
              .filter((each) => each !== undefined);
          }
        }
      }
    }
  }

  const has = (modifier: string) => modifiers.some((each) => each.name === modifier);
  let reference: { targetTableKey: string | undefined; targetProperty: string } | undefined;
  const references = modifiers.find((each) => each.name === "references");
  const target = references?.arguments[0] && unwrap(references.arguments[0]);
  if (target && (is.isArrowFunction(target) || is.isFunctionExpression(target)) && target.body) {
    const body = unwrap(target.body);
    if (is.isPropertyAccessExpression(body)) {
      reference = {
        targetTableKey: workspace.resolve(unwrap(body.expression))?.keys[0],
        targetProperty: body.name.text,
      };
    }
  }

  const column: M.Column = {
    name,
    property,
    type,
    notNull: has("notNull") || has("primaryKey"),
    primaryKey: has("primaryKey"),
    unique: has("unique"),
    hasDefault: modifiers.some((each) => /^(\$?default|\$onUpdate|generated)/i.test(each.name)),
    ...(modifiers.some((each) => /^generated\w*Identity$/.test(each.name))
      ? { identity: true as const }
      : {}),
    ...(enumValues ? { enumValues } : {}),
    fingerprint: fingerprint(property, initializer.getText()),
  };
  return reference ? { column, reference } : { column };
};
