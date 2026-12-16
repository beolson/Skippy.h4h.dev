import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type * as M from "../model";
import { is, type Node, type Workspace } from "./ts";

/** What a service package's entry may export. */
export const exportsRule = "service-package-exports";

/** Each ResourceAccess keeps its tables in one schema of its own. */
export const schemaRule = "resource-access-schema";

/** A contract package declares one service, or the services of one module. */
export const moduleRule = "service-module";

/** A table's own key is an auto-numbered integer. */
export const keyRule = "table-key";

/** A table with an auto-numbered key has the audit columns. */
export const auditRule = "table-audit";

/** A column that refers to another row has a foreign key. */
export const foreignKeyRule = "table-foreign-key";

/** The database conventions' rules. */
export const tableRules: ReadonlySet<string> = new Set([keyRule, auditRule, foreignKeyRule]);

export interface ServicePackage {
  readonly name: string;
  readonly dir: string;
  readonly hasContract: boolean;
  readonly hasImplementation: boolean;
}

export interface Known {
  /** Declaration keys of contract classes, implementations and jobs. */
  readonly contracts: ReadonlySet<string>;
  readonly implementations: ReadonlySet<string>;
  readonly jobs: ReadonlySet<string>;
  /** Base classes, declared with `<Kind>.Base(contract)`. */
  readonly bases: ReadonlySet<string>;
}

const unwrap = (node: Node): Node =>
  is.isParenthesizedExpression(node) || is.isAsExpression(node) || is.isSatisfiesExpression(node)
    ? unwrap(node.expression)
    : node;

/**
 * A service package exports only what its consumers need: contracts and their types (interfaces,
 * type aliases, `Schema` classes and values, jobs), and implementations. Anything else, such as a
 * helper function or a constant, is logic that belongs in a service of its own. A contract
 * package may also export a conformance suite at `./testing`, for its implementations' tests.
 */
export const checkServicePackages = (
  workspace: Workspace,
  packages: ReadonlyArray<ServicePackage>,
  known: Known,
): Array<M.Diagnostic> => {
  const diagnostics: Array<M.Diagnostic> = [];
  const report = (message: string, node?: Node, file?: string) =>
    diagnostics.push({
      level: "error",
      rule: exportsRule,
      message,
      ...(node ? workspace.locate(node) : file ? { file: workspace.relative(file), line: 1 } : {}),
    });

  /** Whether `expression`, after its calls and member reads, starts from effect's `Schema`. */
  const fromSchema = (expression: Node): boolean => {
    let current = unwrap(expression);
    for (;;) {
      if (is.isCallExpression(current)) current = unwrap(current.expression);
      else if (is.isPropertyAccessExpression(current)) {
        const root = unwrap(current.expression);
        if (is.isIdentifier(root)) {
          const resolved = workspace.resolve(root);
          return (
            resolved?.declarations.some((handle) =>
              /[\\/]effect[\\/].*[\\/]Schema\.d\.[mc]?ts$/.test(handle.path),
            ) ?? false
          );
        }
        current = root;
      } else return false;
    }
  };

  /** Why a declaration may not be exported, or undefined when it may. */
  const problem = (declaration: Node, key: string | undefined): string | undefined => {
    if (is.isInterfaceDeclaration(declaration) || is.isTypeAliasDeclaration(declaration))
      return undefined;
    if (
      key &&
      (known.contracts.has(key) ||
        known.implementations.has(key) ||
        known.jobs.has(key) ||
        known.bases.has(key))
    ) {
      return undefined;
    }
    if (is.isClassDeclaration(declaration)) {
      const heritage = declaration.heritageClauses?.flatMap((clause) => [...clause.types]) ?? [];
      if (heritage.some((type) => fromSchema(type.expression))) return undefined;
      return "a class that is neither a contract, a base class (`<Kind>.Base`) nor a Schema class";
    }
    if (is.isVariableDeclaration(declaration)) {
      if (declaration.initializer && fromSchema(declaration.initializer)) return undefined;
      return "a value that is neither an implementation, a job nor a Schema";
    }
    if (is.isFunctionDeclaration(declaration)) return "a function";
    return "neither a contract, a type nor an implementation";
  };

  for (const servicePackage of packages) {
    const manifestPath = join(servicePackage.dir, "package.json");
    if (!existsSync(manifestPath)) continue;
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { exports?: unknown };
    const entries =
      typeof manifest.exports === "string"
        ? { ".": manifest.exports }
        : ((manifest.exports ?? {}) as Record<string, unknown>);

    for (const subpath of Object.keys(entries)) {
      if (subpath === "." || subpath === "./package.json") continue;
      if (subpath === "./testing" && !servicePackage.hasImplementation) continue;
      report(
        `${servicePackage.name} exports "${subpath}": a service package exports only its entry ("."), and a contract package may add "./testing"`,
        undefined,
        manifestPath,
      );
    }

    const entry = entries["."];
    const target =
      typeof entry === "string"
        ? entry
        : entry && typeof entry === "object"
          ? ((entry as Record<string, unknown>).import ??
            (entry as Record<string, unknown>).default)
          : undefined;
    if (typeof target !== "string") continue;
    const entryPath = join(servicePackage.dir, target);
    if (!existsSync(entryPath)) continue;
    const realEntry = realpathSync(entryPath);
    const file = workspace.files.find((each) => each.fileName === realEntry);
    if (!file) continue;

    const checkName = (name: Node, exported: string) => {
      const resolved = workspace.resolve(name);
      if (!resolved) {
        report(`${servicePackage.name} exports ${exported}, which could not be resolved`, name);
        return;
      }
      for (const handle of resolved.declarations) {
        const declaration = workspace.nodeOf(handle);
        if (!declaration) continue;
        const why = problem(declaration, resolved.keys[0]);
        if (why) {
          report(
            `${servicePackage.name} exports ${exported}, ${why}. A service package exports only contracts, their types and implementations; move shared logic into a service.`,
            name,
          );
          return;
        }
      }
    };

    for (const statement of file.statements) {
      if (is.isExportDeclaration(statement)) {
        if (statement.isTypeOnly) continue;
        const clause = statement.exportClause;
        if (!clause || !is.isNamedExports(clause)) {
          report(
            `${servicePackage.name}: \`export *\` hides what the package exports; name each export`,
            statement,
          );
          continue;
        }
        for (const element of clause.elements) {
          if (element.isTypeOnly) continue;
          checkName(element.name, element.name.getText());
        }
      } else if (is.isExportAssignment(statement)) {
        report(
          `${servicePackage.name}: a default export is not a contract, type or implementation`,
          statement,
        );
      } else if (
        (is.isVariableStatement(statement) ||
          is.isClassDeclaration(statement) ||
          is.isFunctionDeclaration(statement)) &&
        statement.modifiers?.some((modifier) => modifier.getText() === "export")
      ) {
        const names = is.isVariableStatement(statement)
          ? statement.declarationList.declarations.map((declaration) => declaration.name)
          : statement.name
            ? [statement.name]
            : [];
        for (const name of names) checkName(name, name.getText());
      }
    }
  }
  return diagnostics;
};

/** Reads the analyzed packages for `checkServicePackages`. */
export const servicePackageOf = (
  packages: Map<string, ServicePackage>,
  workspace: Workspace,
  fileName: string,
  role: "contract" | "implementation",
) => {
  const info = workspace.packageOf(fileName);
  if (!info) return;
  const current = packages.get(info.name) ?? {
    name: info.name,
    dir: info.dir,
    hasContract: false,
    hasImplementation: false,
  };
  packages.set(info.name, {
    ...current,
    ...(role === "contract" ? { hasContract: true } : { hasImplementation: true }),
  });
};

/** A ResourceAccess, as the schema rule needs it. */
export interface SchemaOwner {
  readonly className: string;
  /** The service's module, or its name when it has none, such as `calendar-access`. */
  readonly name: string;
}

/**
 * A Postgres table belongs to the ResourceAccess its package implements, and is in that access's
 * own schema, named after its prefix: `CalendarAccess` keeps its tables in `calendar`.
 */
export const checkTableSchemas = (
  tables: ReadonlyArray<M.Table>,
  owners: ReadonlyMap<string, ReadonlyArray<SchemaOwner>>,
): Array<M.Diagnostic> => {
  const diagnostics: Array<M.Diagnostic> = [];
  for (const table of tables) {
    if (table.dialect !== "pg") continue;
    const report = (message: string) =>
      diagnostics.push({
        level: "error",
        rule: schemaRule,
        message,
        file: table.file,
        line: table.line,
      });
    const owned = owners.get(table.package) ?? [];
    const [owner] = owned;
    if (!owner) {
      report(
        `${table.package}: table ${table.name} is not in a ResourceAccess package. A table belongs to the ResourceAccess that owns it.`,
      );
      continue;
    }
    const expected = owned.map((each) => each.name.replace(/-access$/, ""));
    if (expected.includes(table.schema)) continue;
    const name = expected[0] ?? "";
    report(
      table.schema === "public"
        ? `${table.package}: table ${table.name} is in the public schema. ${owner.className} keeps its tables in its own schema: pgSchema("${name}").table(…)`
        : `${table.package}: table ${table.name} is in schema "${table.schema}", but ${owner.className} keeps its tables in "${name}"`,
    );
  }
  return diagnostics;
};

/**
 * A contract package declares one service, except a module's: a manager, or a ResourceAccess, may
 * be a module of services, declared together in the module's contract package. A module of several
 * services names each one (`account-manager/members`), and a package holds the services of one
 * module only.
 */
export const checkServiceModules = (
  services: ReadonlyArray<Omit<M.Service, "implementations">>,
): Array<M.Diagnostic> => {
  const diagnostics: Array<M.Diagnostic> = [];
  const byPackage = new Map<string, Array<Omit<M.Service, "implementations">>>();
  for (const service of services) {
    byPackage.set(service.package, [...(byPackage.get(service.package) ?? []), service]);
  }
  for (const [packageName, declared] of byPackage) {
    if (declared.length < 2) continue;
    const report = (message: string, at: M.Location) =>
      diagnostics.push({ level: "error", rule: moduleRule, message, file: at.file, line: at.line });
    const others = declared.filter((service) => service.module === undefined);
    for (const service of others) {
      report(
        `${packageName} declares ${declared.map((each) => each.className).join(", ")}: a contract package declares one service, unless they are the services of one module`,
        service,
      );
    }
    if (others.length > 0) continue;
    const modules = [...new Set(declared.map((service) => service.module))];
    if (modules.length > 1) {
      report(
        `${packageName} declares services of the modules ${modules.join(", ")}: a contract package holds one module`,
        declared[0]!,
      );
      continue;
    }
    for (const service of declared.filter((each) => each.name === each.module)) {
      report(
        `${service.className} is named after its module, ${service.module}, which has other services: name each service of a module, as in "${service.module}/members"`,
        service,
      );
    }
  }
  return diagnostics;
};

const integerTypes = new Set([
  "bigint",
  "integer",
  "int",
  "smallint",
  "serial",
  "bigserial",
  "smallserial",
]);

/** The audit columns every table with an auto-numbered key has. */
export const auditColumns = ["created_at", "created_by", "updated_at", "updated_by"] as const;

/** A column that refers to another row, by its name: `member_id`, `created_by`, `updated_by`. */
const refersToRow = (column: M.Column) =>
  integerTypes.has(column.type) &&
  (column.name.endsWith("_id") || column.name === "created_by" || column.name === "updated_by");

/**
 * The database conventions (`10_Docs/System_Design_Guidelines/data.md`), for Postgres tables:
 * - a primary key column that isn't a foreign key is an auto-numbered integer (an identity
 *   column). A lookup table, one with a unique `code` column, numbers its rows itself;
 * - a table with an auto-numbered key has the audit columns `created_at`, `created_by`,
 *   `updated_at` and `updated_by`. Link tables, keyed by their foreign keys, and lookups don't;
 * - an integer column named `…_id`, `created_by` or `updated_by` has a foreign key.
 *
 * A composite key (`primaryKey({ columns })`) isn't a column's, so only its columns' foreign keys
 * are checked.
 */
export const checkTableConventions = (tables: ReadonlyArray<M.Table>): Array<M.Diagnostic> => {
  const diagnostics: Array<M.Diagnostic> = [];
  for (const table of tables) {
    if (table.dialect !== "pg") continue;
    const name = `${table.schema}.${table.name}`;
    const report = (rule: string, message: string) =>
      diagnostics.push({ level: "error", rule, message, file: table.file, line: table.line });
    const lookup = table.columns.some((column) => column.name === "code" && column.unique);

    for (const column of table.columns) {
      if (!column.primaryKey || column.references) continue;
      if (!integerTypes.has(column.type)) {
        report(
          keyRule,
          `${name}.${column.name}: a primary key is an auto-numbered integer, bigint().primaryKey().generatedAlwaysAsIdentity(), not ${column.type}. Keep an outside id in a column of its own.`,
        );
      } else if (!column.identity && !lookup) {
        report(
          keyRule,
          `${name}.${column.name}: a primary key is numbered by the database: add .generatedAlwaysAsIdentity(). Only a lookup table (one with a unique code column) numbers its own rows.`,
        );
      }
    }

    if (table.columns.some((column) => column.primaryKey && column.identity)) {
      const missing = auditColumns.filter(
        (audit) => !table.columns.some((column) => column.name === audit),
      );
      if (missing.length > 0) {
        report(
          auditRule,
          `${name}: a table with an auto-numbered key has the audit columns; add ${missing.join(", ")}`,
        );
      }
    }

    for (const column of table.columns) {
      if (refersToRow(column) && !column.references) {
        report(
          foreignKeyRule,
          `${name}.${column.name}: refers to another row, so it needs a foreign key: .references(() => …)`,
        );
      }
    }
  }
  return diagnostics;
};
