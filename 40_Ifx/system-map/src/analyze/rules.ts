import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type * as M from "../model";
import { is, type Node, type Workspace } from "./ts";

/** What a service package's entry may export. */
export const exportsRule = "service-package-exports";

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
      (known.contracts.has(key) || known.implementations.has(key) || known.jobs.has(key))
    ) {
      return undefined;
    }
    if (is.isClassDeclaration(declaration)) {
      const heritage = declaration.heritageClauses?.flatMap((clause) => [...clause.types]) ?? [];
      if (heritage.some((type) => fromSchema(type.expression))) return undefined;
      return "a class that is neither a contract nor a Schema class";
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
