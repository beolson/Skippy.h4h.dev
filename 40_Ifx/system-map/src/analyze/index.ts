import { basename } from "node:path";
import type * as M from "../model";
import { schemaVersion } from "../model";
import { type PendingReference, parseTable } from "./drizzle";
import { checkServicePackages, type ServicePackage, servicePackageOf } from "./rules";
import { is, type Node, Workspace } from "./ts";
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
        },
      ),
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
    if (is.isClassDeclaration(node)) this.contract(node);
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
          name: id.split("/").pop() ?? id,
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
  private resolveForeignKeys(): Array<M.Table> {
    const byId = new Map([...this.tables.values()].map((table) => [table.id, table]));
    for (const reference of this.pendingReferences) {
      const source = byId.get(reference.table);
      const target = reference.targetTableKey
        ? this.tables.get(reference.targetTableKey)
        : undefined;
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
      const targetColumn = target.columns.find(
        (column) => column.property === reference.targetProperty,
      );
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
    const operationNames = service.operations.map((operation) => operation.name);

    let scopes = new Map<string, Array<Node>>();
    let style: M.Implementation["style"] = member.name === "workflow" ? "workflow" : "layer";
    if (member.name === "succeed") {
      style = "succeed";
      scopes = this.operationScopes(definition, operationNames);
    } else if (member.name === "layer") {
      scopes = this.operationScopes(definition, operationNames);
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
        for (const operation of operationNames)
          scopes.set(operation, [...(scopes.get(operation) ?? []), body]);
      }
    }

    const operations = operationNames.map((operation) => {
      const code: Array<string> = [];
      const steps = this.steps(scopes.get(operation) ?? [], packageName, code);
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
    for (const step of this.steps([definition], packageName)) {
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
      else if (is.isShorthandPropertyAssignment(property)) scopes.set(name, [property.name]);
    }
    return scopes;
  }

  // --------------------------------------------------------------------------- call steps

  /**
   * What the code in `scopes` does, in source order: operations it calls, jobs it queues and
   * tables it touches. Follows helpers declared in the same package. When `code` is given, the
   * text of each scope and helper followed is added to it, for a fingerprint.
   */
  private steps(
    scopes: ReadonlyArray<Node>,
    packageName: string,
    code?: Array<string>,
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
      if (is.isIdentifier(node))
        this.identifierStep(node, current, packageName, push, visited, follow);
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

  private identifierStep(
    node: Node,
    label: string | undefined,
    packageName: string,
    push: (step: M.Step) => void,
    visited: Set<string>,
    visit: (node: Node, label: string | undefined) => undefined,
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
    if (this.workspace.packageOf(declaration.path)?.name !== packageName) return;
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
    }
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
      const calls = this.steps(files, name).filter(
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
    if (handler) entry.handler = { client, steps: this.steps([handler], client) };
    return { kind: "job-worker", job: entry.job.id, ...this.workspace.locate(node) };
  }
}
