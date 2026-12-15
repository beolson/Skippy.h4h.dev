import { basename } from "node:path";
import type * as M from "../model";
import { schemaVersion } from "../model";
import { serviceNaming } from "../naming";
import { type PendingReference, parseTable } from "./drizzle";
import {
  checkServiceModules,
  checkServicePackages,
  checkTableConventions,
  checkTableSchemas,
  type SchemaOwner,
  type ServicePackage,
  servicePackageOf,
} from "./rules";
import { is, type Node, SyntaxKind, Workspace } from "./ts";
import { fingerprint } from "./fingerprint";
import { TypeSources } from "./types";

export interface AnalyzeOptions {
  /** The folder to analyze: a workspace root or a single package. */
  readonly root: string;
  /** The package that defines the service framework. */
  readonly ifx?: string;
}

export const defaultIfx = "@h4hkit/service-ifx";

/** Reads the workspace under `root` and maps its services, call chains and database tables. */
export const analyze = (options: AnalyzeOptions): M.SystemMap => {
  const workspace = new Workspace(options.root);
  try {
    return new Analyzer(workspace, options.ifx ?? defaultIfx).run();
  } finally {
    workspace.close();
  }
};

const serviceKinds: Record<string, M.ServiceKind> = {
  manager: "manager",
  engine: "engine",
  "resource-access": "resource-access",
  utility: "utility",
};
const kindOrder: Record<M.ServiceKind, number> = {
  manager: 0,
  engine: 1,
  "resource-access": 2,
  utility: 3,
};

interface ServiceBuilder {
  readonly service: Omit<M.Service, "implementations">;
  readonly implementations: Array<M.Implementation>;
}

/**
 * A class-based implementation: the layer builds `new <chain[0]>(…)`, whose class extends the rest
 * of `chain`, up to a `<Kind>.Base(contract)` class. `this.x` in any of them means the most derived
 * `x`, and a constructor parameter property means the argument passed for it.
 */
interface ClassContext {
  readonly chain: ReadonlyArray<Node>;
  readonly construction: Node;
}

interface OperationRef {
  readonly service: string;
  readonly operation: string;
}

const stepKey = (step: M.Step) => {
  switch (step.type) {
    case "call":
      return `call ${step.service} ${step.operation}`;
    case "use":
      return `use ${step.service}`;
    case "enqueue":
      return `enqueue ${step.job}`;
    case "resource":
      return `resource ${step.table}`;
  }
};

const stringValue = (node: Node | undefined): string | undefined =>
  node && (is.isStringLiteral(node) || is.isNoSubstitutionTemplateLiteral(node))
    ? node.text
    : undefined;

/** `a`, `(a)`, `a as T`, `a!` and `a satisfies T` all mean `a` here. */
const unwrap = (node: Node): Node => {
  let current = node;
  for (;;) {
    if (
      is.isParenthesizedExpression(current) ||
      is.isAsExpression(current) ||
      is.isNonNullExpression(current) ||
      is.isSatisfiesExpression(current)
    ) {
      current = current.expression;
    } else {
      return current;
    }
  }
};

const isDeclarationName = (node: Node) => {
  const parent = node.parent as Node & { readonly name?: Node };
  return (
    ((is.isVariableDeclaration(parent) ||
      is.isParameterDeclaration(parent) ||
      is.isFunctionDeclaration(parent) ||
      is.isClassDeclaration(parent) ||
      is.isPropertyAssignment(parent) ||
      is.isPropertyDeclaration(parent) ||
      is.isMethodDeclaration(parent) ||
      is.isPropertySignatureDeclaration(parent) ||
      is.isMethodSignatureDeclaration(parent) ||
      is.isImportSpecifier(parent) ||
      is.isImportClause(parent) ||
      is.isNamespaceImport(parent)) &&
      parent.name === node) ||
    (is.isBindingElement(parent) && parent.name === node)
  );
};

/**
 * The initializer of the `const` or `let` named `name` that `node` sees: in the nearest enclosing
 * block, function body or file that declares it.
 */
const localInitializer = (node: Node, name: string): Node | undefined => {
  for (let scope: Node | undefined = node.parent; scope; scope = scope.parent) {
    if (!is.isBlock(scope) && !is.isSourceFile(scope)) continue;
    for (const statement of scope.statements) {
      if (!is.isVariableStatement(statement)) continue;
      for (const declaration of statement.declarationList.declarations) {
        if (is.isIdentifier(declaration.name) && declaration.name.text === name) {
          return declaration.initializer;
        }
      }
    }
  }
  return undefined;
};

class Analyzer {
  private readonly services = new Map<string, ServiceBuilder>();
  /** A contract class's declaration key → its service. */
  private readonly contracts = new Map<string, ServiceBuilder>();
  /** A contract operation's declaration key → the operation. */
  private readonly operations = new Map<string, OperationRef>();
  /** A job variable's declaration key → the job. */
  private readonly jobs = new Map<string, { job: M.Job; handler?: M.Job["handler"] }>();
  /** A table variable's declaration key → the table. */
  private readonly tables = new Map<string, M.Table>();
  /** An implementation variable's declaration key → its name. */
  private readonly implementations = new Map<string, string>();
  /** A base class's declaration key (`extends <Kind>.Base(contract)`) → its contract's key. */
  private readonly bases = new Map<string, string>();
  /** A package → the contracts (declaration keys) it implements, directly or by a base class. */
  private readonly implementedIn = new Map<string, Set<string>>();
  private readonly diagnostics: Array<M.Diagnostic> = [];
  private readonly typeSources: TypeSources;
  /** Packages that declare a contract or an implementation, outside the framework itself. */
  private readonly servicePackages = new Map<string, ServicePackage>();

  constructor(
    private readonly workspace: Workspace,
    private readonly ifx: string,
  ) {
    this.typeSources = new TypeSources(workspace, ifx);
  }

  run(): M.SystemMap {
    for (const file of this.workspace.files) this.walk(file, (node) => this.declarations(node));
    const tableResult = this.resolveForeignKeys();
    for (const file of this.workspace.files) this.walk(file, (node) => this.implementation(node));
    const clients = this.clients();
    this.diagnostics.push(
      ...checkServicePackages(
        this.workspace,
        [...this.servicePackages.values()].filter((each) => each.name !== this.ifx),
        {
          contracts: new Set(this.contracts.keys()),
          implementations: new Set(this.implementations.keys()),
          jobs: new Set(this.jobs.keys()),
          bases: new Set(this.bases.keys()),
        },
      ),
      ...checkServiceModules([...this.services.values()].map(({ service }) => service)),
      ...checkTableSchemas(tableResult, this.schemaOwners()),
      ...checkTableConventions(tableResult),
    );

    const services = [...this.services.values()]
      .map(({ service, implementations }) => ({
        ...service,
        implementations: implementations.sort((a, b) => a.name.localeCompare(b.name)),
      }))
      .sort(
        (a, b) => kindOrder[a.kind] - kindOrder[b.kind] || a.className.localeCompare(b.className),
      );
    const jobs = [...this.jobs.values()]
      .map(({ job, handler }) => (handler ? { ...job, handler } : job))
      .sort((a, b) => a.id.localeCompare(b.id));

    return {
      schemaVersion,
      generatedAt: new Date().toISOString(),
      root: this.workspace.root,
      clients,
      services,
      jobs,
      schema: { tables: tableResult },
      types: this.typeSources.all(),
      diagnostics: this.diagnostics,
    };
  }

  /** Each package → the ResourceAccess contracts it implements, for the schema rule. */
  private schemaOwners(): Map<string, Array<SchemaOwner>> {
    const owners = new Map<string, Array<SchemaOwner>>();
    for (const [packageName, keys] of this.implementedIn) {
      const services = [...keys]
        .map((key) => this.contracts.get(key)?.service)
        .filter((service) => service?.kind === "resource-access")
        // A module's services share its schema: `calendar-access/events` keeps its tables in `calendar`.
        .map((service) => ({
          className: service?.className ?? "",
          name: service?.module ?? service?.name ?? "",
        }));
      if (services.length > 0) owners.set(packageName, services);
    }
    return owners;
  }

  private implements(packageName: string, contractKey: string) {
    const keys = this.implementedIn.get(packageName) ?? new Set<string>();
    keys.add(contractKey);
    this.implementedIn.set(packageName, keys);
  }

  private walk(node: Node, visit: (node: Node) => void) {
    const go = (child: Node): undefined => {
      visit(child);
      child.forEachChild(go);
      return undefined;
    };
    node.forEachChild(go);
  }

  private diagnose(level: M.Diagnostic["level"], message: string, node?: Node) {
    this.diagnostics.push(
      node ? { level, message, ...this.workspace.locate(node) } : { level, message },
    );
  }

  /** A framework export, such as `Manager.layer` or `Job.make`, named by `name`. */
  private ifxMember(name: Node | undefined): { module: string; name: string } | undefined {
    const resolved = this.workspace.resolve(name);
    const declaration = resolved?.declarations[0];
    if (!resolved || !declaration) return undefined;
    if (this.workspace.packageOf(declaration.path)?.name !== this.ifx) return undefined;
    return { module: basename(declaration.path).replace(/\.[mc]?tsx?$/, ""), name: resolved.name };
  }

  /** The framework function a call calls, if any. */
  private ifxCall(call: Node): { module: string; name: string } | undefined {
    if (!is.isCallExpression(call)) return undefined;
    const callee = unwrap(call.expression);
    if (is.isPropertyAccessExpression(callee)) return this.ifxMember(callee.name);
    if (is.isIdentifier(callee)) return this.ifxMember(callee);
    return undefined;
  }

  private packageName(node: Node) {
    return this.workspace.packageOf(node.getSourceFile().fileName)?.name ?? "";
  }

  // ---------------------------------------------------------------- contracts, jobs and tables

  private declarations(node: Node) {
    if (is.isClassDeclaration(node)) {
      this.contract(node);
      this.base(node);
    }
    if (is.isVariableDeclaration(node) && node.initializer) {
      const initializer = unwrap(node.initializer);
      const member = this.ifxCall(initializer);
      if (member?.module === "job" && member.name === "make" && is.isCallExpression(initializer)) {
        this.job(node, initializer);
      }
      const table = parseTable(this.workspace, node, this.packageName(node));
      if (table) {
        const key = this.workspace.keyOf(node.name);
        if (key) this.tables.set(key, table.table);
        this.pendingReferences.push(...table.references);
      }
    }
  }

  private contract(node: Node) {
    if (!is.isClassDeclaration(node) || !node.name) return;
    for (const clause of node.heritageClauses ?? []) {
      for (const heritage of clause.types) {
        const outer = unwrap(heritage.expression);
        if (!is.isCallExpression(outer)) continue;
        const inner = unwrap(outer.expression);
        if (!is.isCallExpression(inner)) continue;
        const member = this.ifxCall(inner);
        const kind = member && member.name === "Contract" ? serviceKinds[member.module] : undefined;
        if (!kind) continue;
        const id = stringValue(outer.arguments[0]);
        if (!id) {
          this.diagnose(
            "warning",
            `${node.name.text}: the contract's key is not a string literal`,
            node,
          );
          continue;
        }
        const service: Omit<M.Service, "implementations"> = {
          id,
          ...serviceNaming(id, kind),
          className: node.name.text,
          ...this.contractType(node.name),
          kind,
          package: this.packageName(node),
          ...this.workspace.locate(node.name),
          operations: this.contractOperations(id, inner.typeArguments?.[1]),
          fingerprint: fingerprint(node.getText()),
        };
        const builder: ServiceBuilder = { service, implementations: [] };
        this.services.set(id, builder);
        servicePackageOf(
          this.servicePackages,
          this.workspace,
          node.getSourceFile().fileName,
          "contract",
        );
        const key = this.workspace.keyOf(node.name);
        if (key) this.contracts.set(key, builder);
      }
    }
  }

  /** `abstract class XBase extends <Kind>.Base(contract)`: shared code for implementations. */
  private base(node: Node) {
    if (!is.isClassDeclaration(node) || !node.name) return;
    const call = this.baseCall(node);
    if (!call || !is.isCallExpression(call)) return;
    const argument = call.arguments[0];
    const contractKey = argument && this.workspace.resolve(unwrap(argument))?.keys[0];
    const key = this.workspace.keyOf(node.name);
    if (!contractKey || !key) return;
    this.bases.set(key, contractKey);
    this.implements(this.packageName(node), contractKey);
    servicePackageOf(
      this.servicePackages,
      this.workspace,
      node.getSourceFile().fileName,
      "implementation",
    );
  }

  /** The `<Kind>.Base(contract)` call a class extends, if it does. */
  private baseCall(node: Node): Node | undefined {
    const parent = this.extendsExpression(node);
    if (!parent || !is.isCallExpression(parent)) return undefined;
    const member = this.ifxCall(parent);
    return member?.name === "Base" && serviceKinds[member.module] ? parent : undefined;
  }

  /** What a class declaration extends, unwrapped. */
  private extendsExpression(node: Node): Node | undefined {
    if (!is.isClassDeclaration(node)) return undefined;
    for (const clause of node.heritageClauses ?? []) {
      if (clause.token !== SyntaxKind.ExtendsKeyword) continue;
      const type = clause.types[0];
      return type ? unwrap(type.expression) : undefined;
    }
    return undefined;
  }

  private contractType(name: Node): { type?: string } {
    const type = this.typeSources.register(name);
    if (type) this.typeSources.mark(type, "contract");
    return type ? { type } : {};
  }

  /** The source of the variable or static property holding an implementation, to open it. */
  private implementationType(node: Node): { type?: string } {
    const holder = this.implementationHolder(node);
    if (!holder || !(is.isVariableDeclaration(holder) || is.isPropertyDeclaration(holder)))
      return {};
    const type = this.typeSources.register(holder.name);
    if (type) this.typeSources.mark(type, "implementation");
    return type ? { type } : {};
  }

  /** The members of a contract's shape: a type literal, or an interface or type it names. */
  private contractOperations(service: string, shape: Node | undefined): Array<M.Operation> {
    if (!shape) return [];
    let members: ReadonlyArray<Node> = [];
    if (is.isTypeLiteralNode(shape)) {
      members = shape.members;
    } else if (is.isTypeReferenceNode(shape)) {
      const declaration = this.workspace.resolve(shape.typeName)?.declarations[0];
      const target = declaration && this.workspace.nodeOf(declaration);
      if (target && is.isInterfaceDeclaration(target)) members = target.members;
      if (target && is.isTypeAliasDeclaration(target) && is.isTypeLiteralNode(target.type)) {
        members = target.type.members;
      }
    }
    const operations: Array<M.Operation> = [];
    for (const member of members) {
      if (!(is.isMethodSignatureDeclaration(member) || is.isPropertySignatureDeclaration(member)))
        continue;
      if (!is.isIdentifier(member.name) && !is.isStringLiteral(member.name)) continue;
      const name = member.name.text;
      const key = this.workspace.keyOf(member.name);
      if (key) this.operations.set(key, { service, operation: name });
      operations.push({
        name,
        signature: member.getText().replace(/\s+/g, " ").replace(/;$/, ""),
        references: this.typeSources.referencesIn(member),
        fingerprint: fingerprint(member.getText()),
        ...this.workspace.locate(member),
      });
    }
    return operations;
  }

  private job(node: Node, call: Node) {
    if (!is.isVariableDeclaration(node) || !is.isCallExpression(call)) return;
    const id = stringValue(call.arguments[0]);
    const key = this.workspace.keyOf(node.name);
    if (!id || !key) return;
    this.jobs.set(key, {
      job: {
        id,
        name: node.name.getText(),
        package: this.packageName(node),
        ...this.workspace.locate(node.name),
        fingerprint: fingerprint(node.getText()),
      },
    });
  }

  private readonly pendingReferences: Array<PendingReference> = [];

  /** Turns each `.references(() => other.column)` into the other table's id and SQL column name. */
  /**
   * Another access's table, declared only so foreign keys can refer to it: in that access's schema,
   * with nothing but its primary key. Its package doesn't own it, so it isn't a table of the map;
   * a foreign key to it is one to the real table, which another package declares in full.
   */
  private referenceTables(): Map<string, M.Table> {
    const all = [...this.tables.values()];
    const stubs = new Map<string, M.Table>();
    for (const table of all) {
      if (table.schema === "" || table.schema === "public") continue;
      if (table.columns.length !== 1 || !table.columns[0]?.primaryKey) continue;
      const real = all.find(
        (other) =>
          other.package !== table.package &&
          other.dialect === table.dialect &&
          other.schema === table.schema &&
          other.name === table.name &&
          other.columns.length > 1,
      );
      if (real) stubs.set(table.id, real);
    }
    return stubs;
  }

  private resolveForeignKeys(): Array<M.Table> {
    const stubs = this.referenceTables();
    const byId = new Map(
      [...this.tables.values()]
        .filter((table) => !stubs.has(table.id))
        .map((table) => [table.id, table]),
    );
    for (const reference of this.pendingReferences) {
      const source = byId.get(reference.table);
      const declared = reference.targetTableKey
        ? this.tables.get(reference.targetTableKey)
        : undefined;
      const target = declared ? (stubs.get(declared.id) ?? declared) : undefined;
      if (!source) continue;
      if (!target) {
        this.diagnostics.push({
          level: "warning",
          message: `${source.name}.${reference.column}: could not resolve the table it references`,
          file: source.file,
          line: source.line,
        });
        continue;
      }
      // Through a reference table, match the column by its SQL name: the property may differ.
      const declaredColumn = declared?.columns.find(
        (column) => column.property === reference.targetProperty,
      );
      const targetColumn =
        target === declared
          ? declaredColumn
          : target.columns.find((column) => column.name === declaredColumn?.name);
      const columns = source.columns.map((column) =>
        column.name === reference.column
          ? {
              ...column,
              references: {
                table: target.id,
                column: targetColumn?.name ?? reference.targetProperty,
              },
            }
          : column,
      );
      byId.set(source.id, { ...source, columns });
    }
    return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  // ------------------------------------------------------------------------- implementations

  private implementation(node: Node) {
    if (!is.isCallExpression(node)) return;
    const member = this.ifxCall(node);
    if (!member || !serviceKinds[member.module]) return;
    if (member.name !== "layer" && member.name !== "succeed" && member.name !== "workflow") return;
    const [contractArgument, definition] = node.arguments;
    if (!contractArgument || !definition) return;
    const contractKey = this.workspace.resolve(unwrap(contractArgument))?.keys[0];
    const builder = contractKey ? this.contracts.get(contractKey) : undefined;
    const name = this.implementationName(node);
    if (!builder) {
      this.diagnose("warning", `${name}: could not resolve the contract it implements`, node);
      return;
    }
    const { service } = builder;
    const packageName = this.packageName(node);
    if (contractKey) this.implements(packageName, contractKey);
    const operationNames = service.operations.map((operation) => operation.name);

    let scopes = new Map<string, Array<Node>>();
    let context: ClassContext | undefined;
    let style: M.Implementation["style"] = member.name === "workflow" ? "workflow" : "layer";
    if (member.name === "succeed" || member.name === "layer") {
      if (member.name === "succeed") style = "succeed";
      scopes = this.operationScopes(definition, operationNames);
      // A class instance, such as a subclass of a base class, when it covers more operations.
      const fromClass = this.classScopes(definition, operationNames);
      if (fromClass && fromClass.scopes.size >= scopes.size) ({ scopes, context } = fromClass);
    } else {
      const options = unwrap(definition);
      const make = is.isObjectLiteralExpression(options)
        ? this.property(options, "make")
        : undefined;
      const body = is.isObjectLiteralExpression(options)
        ? this.property(options, "body")
        : undefined;
      scopes = make ? this.operationScopes(make, operationNames) : new Map();
      if (body) {
        // The body is part of the operations that run the workflow, through `make`'s handle. When
        // none can be told apart, of every operation.
        const handle = make && this.firstParameterName(unwrap(make));
        const runs = (operation: string) =>
          handle !== undefined &&
          (scopes.get(operation) ?? []).some((scope) =>
            new RegExp(`\\b${handle}\\s*\\.`).test(scope.getText()),
          );
        const running = operationNames.filter(runs);
        for (const operation of running.length > 0 ? running : operationNames)
          scopes.set(operation, [...(scopes.get(operation) ?? []), body]);
      }
    }

    // Code in the classes an implementation extends is part of it, like a same-package helper.
    const packages = new Set([
      packageName,
      ...(context?.chain ?? []).map((each) => this.packageName(each)),
    ]);
    const operations = operationNames.map((operation) => {
      const code: Array<string> = [];
      const steps = this.steps(scopes.get(operation) ?? [], packages, code, context);
      return { name: operation, steps, fingerprint: fingerprint(...code) };
    });
    if (scopes.size === 0 && operationNames.length > 0) {
      this.diagnose(
        "warning",
        `${name}: could not find where it implements ${service.className}'s operations`,
        node,
      );
    }
    const dependencies = new Set<string>();
    for (const step of this.steps([definition], new Set([packageName]))) {
      if ((step.type === "call" || step.type === "use") && step.service !== service.id) {
        dependencies.add(step.service);
      }
    }

    servicePackageOf(
      this.servicePackages,
      this.workspace,
      node.getSourceFile().fileName,
      "implementation",
    );
    const implementationKey = this.implementationKey(node);
    if (implementationKey) this.implementations.set(implementationKey, name);
    builder.implementations.push({
      name,
      package: packageName,
      ...this.workspace.locate(node),
      style,
      dependencies: [...dependencies].sort(),
      operations,
      fingerprint: fingerprint(node.getText()),
      ...this.implementationType(node),
    });
  }

  /** The variable (or static property) that holds an implementation. */
  private implementationHolder(node: Node): Node | undefined {
    for (let current: Node | undefined = node.parent; current; current = current.parent) {
      if (is.isVariableDeclaration(current) || is.isPropertyDeclaration(current)) return current;
      if (is.isBlock(current) || is.isSourceFile(current)) return undefined;
    }
    return undefined;
  }

  private implementationName(node: Node): string {
    const holder = this.implementationHolder(node);
    if (holder && is.isVariableDeclaration(holder)) return holder.name.getText();
    if (holder && is.isPropertyDeclaration(holder)) {
      const owner = holder.parent;
      const className = is.isClassDeclaration(owner) && owner.name ? owner.name.text : "(class)";
      return `${className}.${holder.name.getText()}`;
    }
    return "(anonymous)";
  }

  private implementationKey(node: Node) {
    const holder = this.implementationHolder(node);
    return holder && (is.isVariableDeclaration(holder) || is.isPropertyDeclaration(holder))
      ? this.workspace.keyOf(holder.name)
      : undefined;
  }

  /** The name of a function's first parameter, when it is a plain identifier. */
  private firstParameterName(node: Node): string | undefined {
    if (!is.isArrowFunction(node) && !is.isFunctionExpression(node)) return undefined;
    const parameter = node.parameters[0];
    return parameter && is.isIdentifier(parameter.name) ? parameter.name.text : undefined;
  }

  private property(object: Node, name: string): Node | undefined {
    if (!is.isObjectLiteralExpression(object)) return undefined;
    for (const property of object.properties) {
      if (is.isPropertyAssignment(property) && property.name.getText() === name)
        return property.initializer;
      if (is.isMethodDeclaration(property) && property.name.getText() === name) return property;
    }
    return undefined;
  }

  /**
   * Where each operation is implemented: the properties of the object literal, inside
   * `definition`, whose keys best match the contract's operations.
   */
  private operationScopes(
    definition: Node,
    operations: ReadonlyArray<string>,
  ): Map<string, Array<Node>> {
    const candidates: Array<Node> = [];
    const search = (node: Node, depth: number) => {
      const target = unwrap(node);
      if (is.isIdentifier(target) && depth < 3) {
        const declaration = this.workspace.resolve(target)?.declarations[0];
        const resolved = declaration && this.workspace.nodeOf(declaration);
        if (resolved) search(resolved, depth + 1);
        return;
      }
      if (is.isObjectLiteralExpression(target)) candidates.push(target);
      this.walk(target, (child) => {
        if (is.isObjectLiteralExpression(child)) candidates.push(child);
        // `make(db, options)`: a factory in the workspace that builds the service.
        if (is.isCallExpression(child) && depth < 2) {
          const callee = unwrap(child.expression);
          const declaration = is.isIdentifier(callee)
            ? this.workspace.resolve(callee)?.declarations[0]
            : undefined;
          if (declaration && this.workspace.isWorkspaceFile(declaration.path)) {
            search(callee, depth + 1);
          }
        }
      });
    };
    search(definition, 0);

    let best: Node | undefined;
    let bestScore = 0;
    for (const candidate of candidates) {
      if (!is.isObjectLiteralExpression(candidate)) continue;
      const score = candidate.properties.filter(
        (property) =>
          !is.isSpreadAssignment(property) && operations.includes(property.name.getText()),
      ).length;
      if (score >= bestScore && score > 0) {
        best = candidate;
        bestScore = score;
      }
    }
    const scopes = new Map<string, Array<Node>>();
    if (!best || !is.isObjectLiteralExpression(best)) return scopes;
    for (const property of best.properties) {
      if (is.isSpreadAssignment(property)) continue;
      const name = property.name.getText();
      if (!name || !operations.includes(name)) continue;
      if (is.isPropertyAssignment(property)) scopes.set(name, [property.initializer]);
      else if (is.isMethodDeclaration(property)) scopes.set(name, [property]);
      else if (is.isShorthandPropertyAssignment(property)) {
        // `{ start }`: the operation is the local `const start = …` it names.
        const local = localInitializer(property, name);
        scopes.set(name, [local ?? property.name]);
      }
    }
    return scopes;
  }

  /**
   * Where each operation is implemented when the layer builds a class instance: the members of the
   * class constructed in `definition`, or of a class it extends, that match the contract's
   * operations. The most derived member wins, as it does at run time.
   */
  private classScopes(
    definition: Node,
    operations: ReadonlyArray<string>,
  ): { scopes: Map<string, Array<Node>>; context: ClassContext } | undefined {
    const constructions: Array<Node> = [];
    const search = (node: Node, depth: number) => {
      const target = unwrap(node);
      if (is.isIdentifier(target) && depth < 3) {
        const declaration = this.workspace.resolve(target)?.declarations[0];
        const resolved = declaration && this.workspace.nodeOf(declaration);
        if (resolved && !is.isClassDeclaration(resolved)) search(resolved, depth + 1);
        return;
      }
      if (is.isNewExpression(target)) constructions.push(target);
      this.walk(target, (child) => {
        if (is.isNewExpression(child)) constructions.push(child);
      });
    };
    search(definition, 0);

    let best: { scopes: Map<string, Array<Node>>; context: ClassContext } | undefined;
    for (const construction of constructions) {
      if (!is.isNewExpression(construction)) continue;
      const chain = this.classChain(construction.expression);
      if (chain.length === 0) continue;
      const context: ClassContext = { chain, construction };
      const scopes = new Map<string, Array<Node>>();
      for (const operation of operations) {
        const found = this.classMember(context, 0, operation);
        if (found?.code) scopes.set(operation, [found.code]);
      }
      if (scopes.size > 0 && scopes.size >= (best?.scopes.size ?? 0)) best = { scopes, context };
    }
    return best;
  }

  /** The class `expression` names, then each class it extends, while they are workspace classes. */
  private classChain(expression: Node): Array<Node> {
    const chain: Array<Node> = [];
    let current: Node | undefined = unwrap(expression);
    while (current && is.isIdentifier(current) && chain.length < 10) {
      const declaration = this.workspace.resolve(current)?.declarations[0];
      const target = declaration && this.workspace.nodeOf(declaration);
      if (!target || !is.isClassDeclaration(target) || chain.includes(target)) break;
      chain.push(target);
      current = this.extendsExpression(target);
    }
    return chain;
  }

  /**
   * The member `name` of the context's classes, looking from `chain[from]` up: its code (a method's
   * body, a property's initializer or a getter), or, for a constructor parameter property, the
   * argument that sets it.
   */
  private classMember(
    context: ClassContext,
    from: number,
    name: string,
  ): { code?: Node; argument?: Node } | undefined {
    for (const owner of context.chain.slice(from)) {
      if (!is.isClassDeclaration(owner)) continue;
      for (const member of owner.members) {
        if (is.isConstructorDeclaration(member)) {
          for (const parameter of member.parameters) {
            if (parameter.name.getText() !== name || !parameter.modifiers?.length) continue;
            const argument = this.constructorArgument(context, parameter);
            return argument ? { argument } : {};
          }
          continue;
        }
        if (
          !(
            is.isMethodDeclaration(member) ||
            is.isPropertyDeclaration(member) ||
            is.isGetAccessorDeclaration(member)
          ) ||
          member.name.getText() !== name
        ) {
          continue;
        }
        const code = is.isPropertyDeclaration(member) ? member.initializer : member.body;
        if (code) return { code };
        // Abstract, or declared without a value here: look further up.
      }
    }
    return undefined;
  }

  /**
   * The expression a constructor parameter receives: an argument of the `new` expression, passed
   * up through each `super(…)` call between the constructed class and the one declaring it.
   */
  private constructorArgument(context: ClassContext, parameter: Node): Node | undefined {
    if (!is.isNewExpression(context.construction)) return undefined;
    let args: ReadonlyArray<Node> = context.construction.arguments ?? [];
    for (const owner of context.chain) {
      if (!is.isClassDeclaration(owner)) continue;
      const constructor = owner.members.find(
        (member) => is.isConstructorDeclaration(member) && member.body,
      );
      if (!constructor || !is.isConstructorDeclaration(constructor) || !constructor.body) continue;
      const parameters = [...constructor.parameters];
      const index = parameters.indexOf(parameter as (typeof parameters)[number]);
      if (index >= 0) return args[index];
      let superCall: Node | undefined;
      this.walk(constructor.body, (node) => {
        if (!superCall && is.isCallExpression(node) && is.isSuperExpression(node.expression)) {
          superCall = node;
        }
      });
      if (!superCall || !is.isCallExpression(superCall)) return undefined;
      const keys = parameters.map((each) => this.workspace.keyOf(each.name));
      const outer = args;
      args = superCall.arguments.map((argument) => {
        const value = unwrap(argument);
        const key = is.isIdentifier(value) ? this.workspace.resolve(value)?.keys[0] : undefined;
        const at = key ? keys.indexOf(key) : -1;
        return at >= 0 ? (outer[at] ?? argument) : argument;
      });
    }
    return undefined;
  }

  // --------------------------------------------------------------------------- call steps

  /**
   * What the code in `scopes` does, in source order: operations it calls, jobs it queues and
   * tables it touches. Follows helpers declared in `packages`. When `code` is given, the text of
   * each scope and helper followed is added to it, for a fingerprint. With a class `context`,
   * `this.x` and `super.x` follow the member they mean.
   */
  private steps(
    scopes: ReadonlyArray<Node>,
    packages: ReadonlySet<string>,
    code?: Array<string>,
    context?: ClassContext,
  ): Array<M.Step> {
    const steps: Array<M.Step> = [];
    const seen = new Set<string>();
    const visited = new Set<string>();

    const push = (step: M.Step) => {
      const key = stepKey(step);
      if (seen.has(key)) return;
      seen.add(key);
      steps.push(step);
    };

    const visit = (node: Node, label: string | undefined): undefined => {
      let current = label;
      if (is.isCallExpression(node)) {
        const callee = unwrap(node.expression);
        if (
          is.isPropertyAccessExpression(callee) &&
          callee.name.text === "make" &&
          callee.expression.getText() === "Activity"
        ) {
          const options = node.arguments[0];
          const name = options && stringValue(this.property(unwrap(options), "name"));
          if (name) current = name;
        }
      }
      if (context && is.isPropertyAccessExpression(node)) {
        this.memberStep(node, context, current, visited, follow);
      }
      if (is.isIdentifier(node))
        this.identifierStep(node, current, packages, push, visited, follow, context);
      node.forEachChild((child) => visit(child, current));
      return undefined;
    };
    // A helper's code is part of what the operation does.
    const follow = (node: Node, label: string | undefined): undefined => {
      code?.push(node.getText());
      return visit(node, label);
    };
    for (const scope of scopes) follow(scope, undefined);

    // `use` only matters when nothing more specific was found for that service.
    const called = new Set(
      steps.filter((step) => step.type === "call").map((step) => step.service),
    );
    return steps.filter((step) => step.type !== "use" || !called.has(step.service));
  }

  /** `this.x` or `super.x` in a class-based implementation: follows the member it means. */
  private memberStep(
    node: Node,
    context: ClassContext,
    label: string | undefined,
    visited: Set<string>,
    visit: (node: Node, label: string | undefined) => undefined,
  ) {
    if (!is.isPropertyAccessExpression(node)) return;
    const target = unwrap(node.expression);
    const isThis = is.isThisExpression(target);
    if (!isThis && !is.isSuperExpression(target)) return;
    let from = 0;
    if (!isThis) {
      // `super.x`: the class above the one this code is in.
      let owner: Node | undefined = node.parent;
      while (owner && !is.isClassDeclaration(owner)) owner = owner.parent;
      from = owner ? context.chain.indexOf(owner) + 1 : 0;
      if (from === 0) return;
    }
    const name = node.name.getText();
    const key = `member ${from} ${name}`;
    if (visited.has(key)) return;
    visited.add(key);
    const found = this.classMember(context, from, name);
    const next = found?.code ?? found?.argument;
    if (next) visit(next, label);
  }

  private identifierStep(
    node: Node,
    label: string | undefined,
    packages: ReadonlySet<string>,
    push: (step: M.Step) => void,
    visited: Set<string>,
    visit: (node: Node, label: string | undefined) => undefined,
    context?: ClassContext,
  ) {
    if (!is.isIdentifier(node)) return;
    const parent = node.parent;
    const where = { ...this.workspace.locate(node), ...(label ? { label } : {}) };
    // `{ drizzle: db }`: the property name is a reference to a member.
    const isBindingProperty = is.isBindingElement(parent) && parent.propertyName === node;
    if (!isBindingProperty && isDeclarationName(node)) return;

    const resolved = this.workspace.resolve(node);
    if (!resolved) return;

    for (const key of resolved.keys) {
      const operation = this.operations.get(key);
      if (operation) {
        push({
          type: "call",
          service: operation.service,
          operation: operation.operation,
          ...where,
        });
        return;
      }
      const table = this.tables.get(key);
      if (table) {
        push({ type: "resource", table: table.id, ...where });
        return;
      }
      const contract = this.contracts.get(key);
      if (contract) {
        push({ type: "use", service: contract.service.id, ...where });
        return;
      }
    }
    if (isBindingProperty) return;

    const declaration = resolved.declarations[0];
    if (!declaration || !this.workspace.isWorkspaceFile(declaration.path)) return;
    if (!packages.has(this.workspace.packageOf(declaration.path)?.name ?? "")) return;
    const key = resolved.keys[0];
    if (!key || visited.has(key)) return;
    visited.add(key);
    const target = this.workspace.nodeOf(declaration);
    if (!target) return;

    if (is.isVariableDeclaration(target) && target.initializer) {
      // `const deliveries = yield* DeliveryJob.Client`: queues that job.
      const job = this.jobClientOf(target.initializer);
      if (job) {
        push({ type: "enqueue", job, ...where });
        return;
      }
      visit(target.initializer, label);
    } else if (is.isBindingElement(target)) {
      // `const { drizzle: db } = yield* DatabaseUtility`: `db` is that member.
      const member = target.propertyName ?? target.name;
      if (member) visit(member, label);
    } else if (is.isFunctionDeclaration(target) && target.body) {
      visit(target.body, label);
    } else if (is.isMethodDeclaration(target) && target.body && !this.isOwnMember(node, context)) {
      // `this.store.latest(…)`: a method of a same-package object the implementation holds, such
      // as a store several services share, and `this.x` inside that object's own methods.
      // (`this.x` and `super.x` in the implementation's classes are `memberStep`'s.)
      visit(target.body, label);
    }
  }

  /**
   * `this.x` or `super.x` written in one of the implementation's own classes, which `memberStep`
   * follows. In any other class, such as a store the implementation holds, `this` is that object.
   */
  private isOwnMember(node: Node, context: ClassContext | undefined): boolean {
    if (!context) return false;
    const parent = node.parent;
    if (!parent || !is.isPropertyAccessExpression(parent) || parent.name !== node) return false;
    const target = unwrap(parent.expression);
    if (!is.isThisExpression(target) && !is.isSuperExpression(target)) return false;
    let owner: Node | undefined = parent.parent;
    while (owner && !is.isClassDeclaration(owner)) owner = owner.parent;
    return owner !== undefined && context.chain.includes(owner);
  }

  /** The job, if `initializer` is `yield* SomeJob.Client`. */
  private jobClientOf(initializer: Node): string | undefined {
    const value = unwrap(initializer);
    if (!is.isYieldExpression(value) || !value.expression) return undefined;
    const target = unwrap(value.expression);
    if (!is.isPropertyAccessExpression(target) || target.name.text !== "Client") return undefined;
    const key = this.workspace.resolve(target.expression)?.keys[0];
    return key ? this.jobs.get(key)?.job.id : undefined;
  }

  // --------------------------------------------------------------------------------- clients

  /** Packages that call `Client.runtime`, `Client.call` or `Job.worker`. */
  private clients(): Array<M.Client> {
    const byPackage = new Map<
      string,
      { dir: string; entries: Array<M.ClientEntry>; files: Array<Node> }
    >();
    for (const file of this.workspace.files) {
      const info = this.workspace.packageOf(file.fileName);
      if (!info || info.name === this.ifx) continue;
      this.walk(file, (node) => {
        const member = this.ifxCall(node);
        if (!member || !is.isCallExpression(node)) return;
        let entry: M.ClientEntry | undefined;
        if (member.module === "client" && (member.name === "runtime" || member.name === "call")) {
          entry = { kind: member.name, ...this.workspace.locate(node) };
        }
        if (member.module === "job" && member.name === "worker") {
          entry = this.worker(node, info.name);
        }
        if (!entry) return;
        const client = byPackage.get(info.name) ?? { dir: info.dir, entries: [], files: [] };
        client.entries.push(entry);
        if (!client.files.includes(file)) client.files.push(file);
        byPackage.set(info.name, client);
      });
    }

    const clients: Array<M.Client> = [];
    for (const [name, { dir, entries, files: entryFiles }] of byPackage) {
      const files = this.workspace.files.filter(
        (file) => this.workspace.packageOf(file.fileName)?.name === name,
      );
      const calls = this.steps(files, new Set([name])).filter(
        (step) => step.type === "call" || step.type === "enqueue",
      );
      const bindings = new Set<string>();
      for (const file of files) {
        this.walk(file, (node) => {
          if (!is.isIdentifier(node)) return;
          for (const key of this.workspace.resolve(node)?.keys ?? []) {
            const implementation = this.implementations.get(key);
            if (implementation) bindings.add(implementation);
          }
        });
      }
      clients.push({
        id: name,
        name: basename(dir),
        package: name,
        dir: this.workspace.relative(dir),
        entries,
        calls,
        bindings: [...bindings].sort(),
        // Only the entry files: the rest of an app may be generated, and missing from a commit.
        fingerprint: fingerprint(...entryFiles.map((file) => file.getText())),
      });
    }
    return clients.sort((a, b) => a.name.localeCompare(b.name));
  }

  /** `Job.worker(job, handler)`: the client runs the job, and the handler's calls are its chain. */
  private worker(node: Node, client: string): M.ClientEntry | undefined {
    if (!is.isCallExpression(node)) return undefined;
    const [jobArgument, handler] = node.arguments;
    const key = jobArgument ? this.workspace.resolve(unwrap(jobArgument))?.keys[0] : undefined;
    const entry = key ? this.jobs.get(key) : undefined;
    if (!entry) {
      this.diagnose("warning", "Job.worker: could not resolve the job it runs", node);
      return { kind: "job-worker", ...this.workspace.locate(node) };
    }
    if (handler) entry.handler = { client, steps: this.steps([handler], new Set([client])) };
    return { kind: "job-worker", job: entry.job.id, ...this.workspace.locate(node) };
  }
}
