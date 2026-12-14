import type {
  Change,
  Service,
  ServiceKind,
  SystemMap,
  Step,
  Table,
} from "@h4hkit/system-map/model";

/** What a box in the diagram stands for. */
export type BoxKind = "client" | ServiceKind | "resource";

export interface GraphNode {
  readonly id: string;
  readonly kind: BoxKind;
  readonly title: string;
  /** True for the utility that carries queued calls. */
  readonly queue?: boolean;
  /** A service of a module with several services: drawn inside the module's frame. */
  readonly module?: { readonly id: string; readonly title: string };
  /** A closed module, drawn as one box: its name and the services in it. */
  readonly collapsed?: { readonly module: string; readonly members: ReadonlyArray<string> };
  /** What changed since the base commit, when comparing. */
  readonly change?: Change;
}

export interface GraphEdge {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  /** Queued calls are drawn dashed. */
  readonly queued: boolean;
  readonly labels: ReadonlyArray<string>;
  /** Added or removed since the base commit, when comparing. */
  readonly change?: Change;
}

export interface Graph {
  readonly nodes: ReadonlyArray<GraphNode>;
  readonly edges: ReadonlyArray<GraphEdge>;
}

/** What the diagram leaves out. */
export interface ViewOptions {
  /**
   * Boxes to leave out: clients by id, schemas by `schemaNodeId` (and, in the Schema view, tables
   * by id), and modules by module name (`account-manager`), or services in no module by id, with
   * every service in them and the clients that call only them. A hidden service takes its calls
   * with it; with the queue utility hidden, a queued call between managers is drawn straight from
   * one manager to the other.
   */
  readonly hiddenModules: ReadonlySet<string>;
  /**
   * Modules drawn open, as a frame around their services, by module name. Any other module with
   * several services is drawn closed, as one box that takes all its services' calls.
   */
  readonly expandedModules: ReadonlySet<string>;
}

/** Whether a service is drawn inside its module's box, closed, rather than in a box of its own. */
export const collapsedInto = (
  service: Pick<Service, "kind" | "name" | "module">,
  options: Pick<ViewOptions, "expandedModules">,
): string | undefined => {
  const module = moduleOf(service);
  return module !== undefined && inModule(service) && !options.expandedModules.has(module)
    ? moduleNodeId(module)
    : undefined;
};

/** A module's change, from its services': added or removed when all were, else changed if any. */
export const moduleChange = (changes: ReadonlyArray<Change | undefined>): Change | undefined =>
  changes.every((each) => each === "added")
    ? "added"
    : changes.every((each) => each === "removed")
      ? "removed"
      : changes.some(Boolean)
        ? "changed"
        : undefined;

/** A numbered line of a use case's call chain, for the side panel. */
export interface ChainLine {
  readonly number: string;
  readonly depth: number;
  readonly text: string;
  readonly detail?: string;
  readonly file: string;
  readonly line: number;
}

/** A use case drawn over the diagram: the boxes it involves and the numbered calls on each edge. */
export interface Highlight {
  readonly nodes: ReadonlySet<string>;
  readonly edges: ReadonlyMap<string, ReadonlyArray<string>>;
  /** Edges the chain needs that the diagram does not have yet. */
  readonly extraEdges: ReadonlyArray<GraphEdge>;
  readonly lines: ReadonlyArray<ChainLine>;
  /** What calls the operation, one step up: clients, services and the jobs that run it. */
  readonly callers: ReadonlyArray<Caller>;
}

/** Where a use case's operation is called from. */
export interface Caller {
  readonly text: string;
  readonly file: string;
  readonly line: number;
}

export const stereotype: Record<BoxKind, string> = {
  client: "Client",
  manager: "Manager",
  engine: "Engine",
  "resource-access": "Resource Access",
  utility: "Utility",
  resource: "Schema",
};

/** `WelcomeManager` → `Welcome Manager`, as IDesign diagrams name boxes. */
export const spaced = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, "$1 $2");

/** `account-manager` → `Account Manager`. */
export const capitalized = (name: string) =>
  name.replace(/[_-]+/g, " ").replace(/\b[a-z]/g, (letter) => letter.toUpperCase());

/**
 * The module a service belongs to (`account-manager`, `calendar-access`): a manager always has
 * one, its own name when it is the module's only service; a ResourceAccess has one when its key
 * names it. Undefined for any other service.
 */
export const moduleOf = (service: Pick<Service, "kind" | "name" | "module">) =>
  service.module ?? (service.kind === "manager" ? service.name : undefined);

/**
 * Whether a service is one of several in its module (`account-manager/members`), so it is
 * drawn inside the module's frame. A module with one service is drawn as a plain box.
 */
export const inModule = (service: Pick<Service, "kind" | "name" | "module">) => {
  const module = moduleOf(service);
  return module !== undefined && service.name !== module;
};

/** A module's title: `account-manager` → `Account Manager`. */
export const moduleTitle = (module: string) => capitalized(module);

/**
 * A service's title: a module's service by its own name (`account-manager/members` → `Members`),
 * any other by its class (`WelcomeManager` → `Welcome Manager`).
 */
export const serviceTitle = (service: Pick<Service, "kind" | "name" | "module" | "className">) =>
  inModule(service)
    ? capitalized(service.name.slice(service.name.lastIndexOf("/") + 1))
    : spaced(service.className);

/** The frame for a module with several services. */
export const moduleNodeId = (module: string) => `module:${module}`;

/** The module a `moduleNodeId` names, or undefined for any other id. */
export const moduleOfNode = (id: string) =>
  id.startsWith("module:") ? id.slice("module:".length) : undefined;

/** A module and its services, for lists: a service in no module is a module of one. */
export interface ManagerModule {
  /** The module's name (`account-manager`), or the service's id when it is in no module. */
  readonly module: string;
  readonly title: string;
  /** Its services' kind. */
  readonly kind: ServiceKind;
  /** Drawn as a frame around its services; false for a module of one service. */
  readonly framed: boolean;
  readonly services: ReadonlyArray<Service>;
}

/** What hides a service: its module's name, or its own id when it is in no module. */
export const hideKey = (service: Pick<Service, "id" | "kind" | "name" | "module">) =>
  moduleOf(service) ?? service.id;

/** The modules of the services given, by title, each with its services by title. */
export const managerModules = (services: ReadonlyArray<Service>): Array<ManagerModule> => {
  const groups = new Map<string, Array<Service>>();
  for (const service of services) {
    const module = hideKey(service);
    groups.set(module, [...(groups.get(module) ?? []), service]);
  }
  return [...groups.entries()]
    .map(([module, list]) => {
      const framed = list.some(inModule);
      const first = list[0] as Service;
      return {
        module,
        framed,
        kind: first.kind,
        title: framed ? moduleTitle(module) : serviceTitle(first),
        services: list.sort((a, b) => serviceTitle(a).localeCompare(serviceTitle(b))),
      };
    })
    .sort((a, b) => a.title.localeCompare(b.title));
};

/** A table's schema, as the diagram names it: dialects without schemas have one, unnamed. */
export const schemaName = (table: Pick<Table, "schema"> | undefined) => table?.schema || "default";

/** The box for a database schema: the Services view goes no deeper than this. */
export const schemaNodeId = (schema: string) => `schema:${schema}`;

/** The schema a `schemaNodeId` names, or undefined for any other id. */
export const schemaOfNode = (id: string) =>
  id.startsWith("schema:") ? id.slice("schema:".length) : undefined;

/** The tables in a schema. */
export const tablesIn = (map: SystemMap, schema: string) =>
  map.schema.tables.filter((table) => schemaName(table) === schema);

/** The ResourceAccess services that reach a schema's tables, by class name. */
export const schemaOwners = (map: SystemMap, schema: string): Array<string> => {
  const tables = new Set(tablesIn(map, schema).map((table) => table.id));
  return map.services
    .filter((service) =>
      service.implementations.some((implementation) =>
        implementation.operations.some((operation) =>
          operation.steps.some((step) => step.type === "resource" && tables.has(step.table)),
        ),
      ),
    )
    .map((service) => service.className)
    .sort();
};

/**
 * What changed in each schema, from its tables' changes: added when every table in it was added,
 * removed when every one was removed, otherwise changed when any table or column changed.
 */
export const schemaChanges = (
  tables: ReadonlyArray<Table>,
  changes: Readonly<Record<string, Change>>,
): Record<string, Change> => {
  const bySchema = new Map<string, Array<Table>>();
  for (const table of tables) {
    const list = bySchema.get(schemaName(table)) ?? [];
    if (!list.some((each) => each.id === table.id)) list.push(table);
    bySchema.set(schemaName(table), list);
  }
  const result: Record<string, Change> = {};
  for (const [schema, list] of bySchema) {
    const own = list.map((table) => changes[table.id]);
    const columnChanged = list.some((table) =>
      Object.keys(changes).some((key) => key.startsWith(`${table.id}.`)),
    );
    const change: Change | undefined = own.every((each) => each === "added")
      ? "added"
      : own.every((each) => each === "removed")
        ? "removed"
        : own.some(Boolean) || columnChanged
          ? "changed"
          : undefined;
    if (change) result[schemaNodeId(schema)] = change;
  }
  return result;
};

export const edgeId = (source: string, target: string, queued: boolean) =>
  `${source}→${target}${queued ? " queued" : ""}`;

const queueNodeId = "queue";

/** Builds nodes and edges, leaving out what the view options hide. */
class GraphBuilder {
  private readonly nodes = new Map<string, GraphNode>();
  private readonly edges = new Map<
    string,
    { source: string; target: string; queued: boolean; labels: Array<string> }
  >();

  constructor(
    private readonly map: SystemMap,
    private readonly options: ViewOptions,
  ) {}

  /** The utility that carries jobs, or undefined when it is hidden. */
  queueId(): string | undefined {
    const queue = this.map.services.find((service) => service.name === "queue-utility");
    const id = queue?.id ?? queueNodeId;
    if (this.options.hiddenModules.has(id)) return undefined;
    if (!this.nodes.has(id)) {
      this.nodes.set(id, {
        id,
        kind: "utility",
        title: queue ? spaced(queue.className) : "Job Queue",
        queue: true,
      });
    }
    return id;
  }

  service(id: string): string | undefined {
    const service = this.map.services.find((each) => each.id === id);
    if (service?.name === "queue-utility") return this.queueId();
    const kind = service?.kind ?? "utility";
    const module = service && moduleOf(service);
    if (this.options.hiddenModules.has(service ? hideKey(service) : id)) return undefined;
    // A closed module: one box for all its services, so their calls merge into one arrow each way.
    const into = service && module !== undefined && collapsedInto(service, this.options);
    if (into && module !== undefined) {
      const box = this.nodes.get(into);
      const members = [
        ...(box?.collapsed?.members ?? []),
        ...(box?.collapsed?.members.includes(id) ? [] : [id]),
      ];
      this.nodes.set(into, {
        id: into,
        kind,
        title: moduleTitle(module),
        collapsed: { module, members },
      });
      return into;
    }
    if (!this.nodes.has(id)) {
      this.nodes.set(id, {
        id,
        kind,
        title: service ? serviceTitle(service) : (id.split("/").pop() ?? id),
        ...(service && module !== undefined && inModule(service)
          ? { module: { id: moduleNodeId(module), title: moduleTitle(module) } }
          : {}),
      });
    }
    return id;
  }

  /** The box for the schema a table is in, unless the schema is hidden. */
  schema(tableId: string): string | undefined {
    const schema = schemaName(this.map.schema.tables.find((each) => each.id === tableId));
    const id = schemaNodeId(schema);
    if (this.options.hiddenModules.has(id)) return undefined;
    if (!this.nodes.has(id)) {
      this.nodes.set(id, { id, kind: "resource", title: capitalized(schema) });
    }
    return id;
  }

  /** A client's box, unless it is hidden. */
  client(id: string): string | undefined {
    if (this.options.hiddenModules.has(id)) return undefined;
    if (!this.nodes.has(id)) {
      const client = this.map.clients.find((each) => each.id === id);
      this.nodes.set(id, { id, kind: "client", title: capitalized(client?.name ?? id) });
    }
    return id;
  }

  edge(source: string | undefined, target: string | undefined, queued: boolean, label?: string) {
    if (!source || !target || source === target) return;
    const key = edgeId(source, target, queued);
    const edge = this.edges.get(key) ?? { source, target, queued, labels: [] };
    if (label && !edge.labels.includes(label)) edge.labels.push(label);
    this.edges.set(key, edge);
  }

  /** The box a step points at, if it is shown; an enqueue points at the queue. */
  stepTarget(step: Step): { id: string | undefined; queued: boolean } {
    switch (step.type) {
      case "call":
      case "use":
        return { id: this.service(step.service), queued: false };
      case "resource":
        return { id: this.schema(step.table), queued: false };
      case "enqueue":
        return { id: this.queueId(), queued: true };
    }
  }

  /** The steps a job's worker runs. */
  handlerSteps(job: string): ReadonlyArray<Step> {
    return this.map.jobs.find((each) => each.id === job)?.handler?.steps ?? [];
  }

  build(dropIdleClients: boolean): Graph {
    const edges = [...this.edges.entries()].map(([id, edge]) => ({ id, ...edge }));
    const connected = new Set(edges.flatMap((edge) => [edge.source, edge.target]));
    const nodes = [...this.nodes.values()].filter(
      (node) => !dropIdleClients || node.kind !== "client" || connected.has(node.id),
    );
    return { nodes, edges };
  }
}

/** Every client, service and schema, and an edge for each pair that calls. */
export const overview = (map: SystemMap, options: ViewOptions): Graph => {
  const graph = new GraphBuilder(map, options);
  for (const service of map.services) graph.service(service.id);
  for (const client of map.clients) {
    const id = graph.client(client.id);
    for (const step of client.calls) {
      const target = graph.stepTarget(step);
      graph.edge(id, target.id, target.queued, step.type === "call" ? step.operation : undefined);
    }
  }
  for (const service of map.services) {
    const id = graph.service(service.id);
    for (const implementation of service.implementations) {
      for (const dependency of implementation.dependencies) {
        graph.edge(id, graph.service(dependency), false);
      }
      for (const operation of implementation.operations) {
        for (const step of operation.steps) {
          if (step.type === "enqueue" && !graph.queueId()) {
            // No queue box: the queued call goes straight to the manager that runs the job.
            for (const handled of graph.handlerSteps(step.job)) {
              graph.edge(id, graph.stepTarget(handled).id, true, step.job);
            }
            continue;
          }
          const target = graph.stepTarget(step);
          graph.edge(id, target.id, target.queued);
        }
      }
    }
  }
  for (const job of map.jobs) {
    for (const step of job.handler?.steps ?? []) {
      graph.edge(graph.queueId(), graph.stepTarget(step).id, true, job.id);
    }
  }
  return graph.build(options.hiddenModules.size > 0);
};

const describe = (map: SystemMap, step: Step): { text: string; edge: string } => {
  switch (step.type) {
    case "call": {
      const service = map.services.find((each) => each.id === step.service);
      const name = service ? service.className : step.service;
      return { text: `${name}.${step.operation}`, edge: step.operation };
    }
    case "use":
      return { text: `uses ${step.service.split("/").pop()}`, edge: "uses" };
    case "enqueue":
      return { text: `enqueue ${step.job}`, edge: `enqueue ${step.job}` };
    case "resource": {
      const name = step.table.split("/").pop() ?? step.table;
      return { text: `table ${name}`, edge: name };
    }
  }
};

const sameStep = (a: Step, b: Step) =>
  JSON.stringify({ ...a, file: 0, line: 0 }) === JSON.stringify({ ...b, file: 0, line: 0 });

/**
 * One use case: a manager's operation and every call it leads to, numbered in call order, to draw
 * over the diagram. A contract with several implementations is followed through each one, or only
 * through the one in `chosen`.
 */
export const useCase = (
  map: SystemMap,
  managerId: string,
  operation: string,
  chosen: ReadonlyMap<string, string>,
  options: ViewOptions,
): Highlight => {
  const graph = new GraphBuilder(map, options);
  const lines: Array<ChainLine> = [];
  const nodes = new Set<string>();
  const root = graph.service(managerId);
  if (root) nodes.add(root);

  const draw = (
    source: string | undefined,
    target: string | undefined,
    queued: boolean,
    label: string,
  ) => {
    graph.edge(source, target, queued, label);
    if (source && target) {
      nodes.add(source);
      nodes.add(target);
    }
  };

  const expand = (
    serviceId: string,
    operationName: string,
    prefix: string,
    depth: number,
    stack: ReadonlySet<string>,
  ) => {
    const service = map.services.find((each) => each.id === serviceId);
    if (!service) return;
    const key = `${serviceId}#${operationName}`;
    if (stack.has(key)) return;
    const nextStack = new Set(stack).add(key);
    const choice = chosen.get(serviceId);
    const implementations = service.implementations.filter(
      (each) => !choice || each.name === choice,
    );
    const from = graph.service(serviceId);

    // The steps of every implementation in play, merged in order, remembering which take each.
    const merged: Array<{ step: Step; implementations: Array<string> }> = [];
    for (const implementation of implementations) {
      const steps =
        implementation.operations.find((each) => each.name === operationName)?.steps ?? [];
      for (const step of steps) {
        const same = merged.find((each) => sameStep(each.step, step));
        if (same) same.implementations.push(implementation.name);
        else merged.push({ step, implementations: [implementation.name] });
      }
    }

    merged.forEach(({ step, implementations: takers }, index) => {
      const number = prefix ? `${prefix}.${index + 1}` : `${index + 1}`;
      const { text, edge } = describe(map, step);
      const partial = implementations.length > 1 && takers.length < implementations.length;
      const detail = [
        step.label ? `activity “${step.label}”` : undefined,
        partial ? `only in ${takers.join(", ")}` : undefined,
      ]
        .filter(Boolean)
        .join("; ");
      lines.push({
        number,
        depth,
        text,
        ...(detail ? { detail } : {}),
        file: step.file,
        line: step.line,
      });

      if (step.type !== "enqueue") {
        const target = graph.stepTarget(step);
        draw(from, target.id, target.queued, `${number} ${edge}`);
        if (step.type === "call")
          expand(step.service, step.operation, number, depth + 1, nextStack);
        return;
      }

      const queue = graph.queueId();
      if (queue) draw(from, queue, true, `${number} ${edge}`);
      const job = map.jobs.find((each) => each.id === step.job);
      (job?.handler?.steps ?? []).forEach((handled, handledIndex) => {
        const handledNumber = `${number}.${handledIndex + 1}`;
        const described = describe(map, handled);
        const target = graph.stepTarget(handled).id;
        lines.push({
          number: handledNumber,
          depth: depth + 1,
          text: described.text,
          detail: `queued; runs in ${job?.handler?.client.split("/").pop() ?? "a worker"}`,
          file: handled.file,
          line: handled.line,
        });
        if (queue) draw(queue, target, true, `${handledNumber} ${described.edge}`);
        // No queue box: one dashed arrow from manager to manager carries both numbers.
        else draw(from, target, true, `${number} ${step.job} → ${handledNumber} ${described.edge}`);
        if (handled.type === "call") {
          expand(handled.service, handled.operation, handledNumber, depth + 2, nextStack);
        }
      });
    });
  };

  expand(managerId, operation, "", 0, new Set());

  // One step up: whatever calls the operation, with an arrow to it named after the operation.
  const callers = new Map<string, Caller>();
  const called = (step: Step) =>
    step.type === "call" && step.service === managerId && step.operation === operation;
  const calledFrom = (text: string, step: Step) =>
    callers.set(`${text} ${step.file}:${step.line}`, { text, file: step.file, line: step.line });
  for (const client of map.clients) {
    for (const step of client.calls.filter(called)) {
      draw(graph.client(client.id), root, false, operation);
      calledFrom(capitalized(client.name), step);
    }
  }
  for (const service of map.services) {
    for (const implementation of service.implementations) {
      for (const each of implementation.operations) {
        for (const step of each.steps.filter(called)) {
          draw(graph.service(service.id), root, false, operation);
          calledFrom(`${service.className}.${each.name}`, step);
        }
      }
    }
  }
  for (const job of map.jobs) {
    for (const step of (job.handler?.steps ?? []).filter(called)) {
      const queue = graph.queueId();
      if (queue) draw(queue, root, true, `${job.id} → ${operation}`);
      else {
        // No queue box: from each service that queues the job.
        for (const service of map.services) {
          const queues = service.implementations.some((implementation) =>
            implementation.operations.some((each) =>
              each.steps.some((one) => one.type === "enqueue" && one.job === job.id),
            ),
          );
          if (queues) draw(graph.service(service.id), root, true, `${job.id} → ${operation}`);
        }
      }
      calledFrom(`job ${job.id}`, step);
    }
  }

  const built = graph.build(false);
  return {
    nodes,
    edges: new Map(built.edges.map((edge) => [edge.id, edge.labels])),
    extraEdges: built.edges,
    lines,
    callers: [...callers.values()],
  };
};

/** The services in a use case that have more than one implementation, to choose between. */
export const choices = (map: SystemMap, nodes: ReadonlySet<string>) =>
  map.services
    .filter((service) => nodes.has(service.id) && service.implementations.length > 1)
    .map((service) => ({
      id: service.id,
      className: service.className,
      implementations: service.implementations.map((each) => each.name),
    }));

/**
 * The diagram of the working tree with what changed since a base commit marked: boxes by their
 * entry in `changes`, and calls by whether the base drew them. What was removed is drawn from the
 * base, so it keeps a place in the layout.
 */
export const withChanges = (
  current: Graph,
  base: Graph,
  changes: Readonly<Record<string, Change>>,
): Graph => {
  const currentNodes = new Set(current.nodes.map((node) => node.id));
  const currentEdges = new Set(current.edges.map((edge) => edge.id));
  const baseEdges = new Set(base.edges.map((edge) => edge.id));
  /** A closed module changes as its services did, in either map. */
  const changeOf = (node: GraphNode): Change | undefined => {
    if (!node.collapsed) return changes[node.id];
    const before = base.nodes.find((each) => each.id === node.id)?.collapsed?.members ?? [];
    const members = new Set([...node.collapsed.members, ...before]);
    return moduleChange([...members].map((member) => changes[member]));
  };
  const mark = <T extends object>(item: T, change: Change | undefined): T =>
    change ? { ...item, change } : item;
  return {
    nodes: [
      ...current.nodes.map((node) => mark(node, changeOf(node))),
      ...base.nodes
        .filter((node) => !currentNodes.has(node.id))
        .map((node) => mark(node, "removed")),
    ],
    edges: [
      ...current.edges.map((edge) => mark(edge, baseEdges.has(edge.id) ? undefined : "added")),
      ...base.edges
        .filter((edge) => !currentEdges.has(edge.id))
        .map((edge) => mark(edge, "removed")),
    ],
  };
};
