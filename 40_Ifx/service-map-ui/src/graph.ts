import type { ServiceKind, ServiceMap, Step } from "@h4hkit/service-map/model";

/** What a box in the diagram stands for. */
export type BoxKind = "client" | ServiceKind | "resource";

export interface GraphNode {
  readonly id: string;
  readonly kind: BoxKind;
  readonly title: string;
  /** True for the utility that carries queued calls. */
  readonly queue?: boolean;
}

export interface GraphEdge {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  /** Queued calls are drawn dashed. */
  readonly queued: boolean;
  readonly labels: ReadonlyArray<string>;
}

export interface Graph {
  readonly nodes: ReadonlyArray<GraphNode>;
  readonly edges: ReadonlyArray<GraphEdge>;
}

/** A numbered line of a use case's call chain, for the side panel. */
export interface ChainLine {
  readonly number: string;
  readonly depth: number;
  readonly text: string;
  readonly detail?: string;
  readonly file: string;
  readonly line: number;
}

export const stereotype: Record<BoxKind, string> = {
  client: "Client",
  manager: "Manager",
  engine: "Engine",
  "resource-access": "Resource Access",
  utility: "Utility",
  resource: "Resource",
};

/** `WelcomeManager` → `Welcome Manager`, as IDesign diagrams name boxes. */
export const spaced = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, "$1 $2");

const capitalized = (name: string) =>
  name.replace(/[_-]+/g, " ").replace(/\b[a-z]/g, (letter) => letter.toUpperCase());

const queueNodeId = "queue";

class GraphBuilder {
  private readonly nodes = new Map<string, GraphNode>();
  private readonly edges = new Map<
    string,
    { source: string; target: string; queued: boolean; labels: Array<string> }
  >();

  constructor(private readonly map: ServiceMap) {}

  /** The utility that carries jobs: `queue-utility` when the map has one. */
  queueId(): string {
    const queue = this.map.services.find((service) => service.name === "queue-utility");
    const id = queue?.id ?? queueNodeId;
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

  service(id: string): string {
    if (!this.nodes.has(id)) {
      const service = this.map.services.find((each) => each.id === id);
      if (service?.name === "queue-utility") return this.queueId();
      this.nodes.set(id, {
        id,
        kind: service?.kind ?? "utility",
        title: service ? spaced(service.className) : (id.split("/").pop() ?? id),
      });
    }
    return id;
  }

  table(id: string): string {
    if (!this.nodes.has(id)) {
      const table = this.map.schema.tables.find((each) => each.id === id);
      this.nodes.set(id, {
        id,
        kind: "resource",
        title: capitalized(table?.name ?? id.split("/").pop() ?? id),
      });
    }
    return id;
  }

  client(id: string): string {
    if (!this.nodes.has(id)) {
      const client = this.map.clients.find((each) => each.id === id);
      this.nodes.set(id, { id, kind: "client", title: capitalized(client?.name ?? id) });
    }
    return id;
  }

  edge(source: string, target: string, queued: boolean, label?: string) {
    if (source === target) return;
    const key = `${source}→${target}${queued ? " queued" : ""}`;
    const edge = this.edges.get(key) ?? { source, target, queued, labels: [] };
    if (label && !edge.labels.includes(label)) edge.labels.push(label);
    this.edges.set(key, edge);
  }

  /** The node a step points at, adding it if needed. */
  stepTarget(step: Step): { id: string; queued: boolean } {
    switch (step.type) {
      case "call":
      case "use":
        return { id: this.service(step.service), queued: false };
      case "resource":
        return { id: this.table(step.table), queued: false };
      case "enqueue":
        return { id: this.queueId(), queued: true };
    }
  }

  build(): Graph {
    return {
      nodes: [...this.nodes.values()],
      edges: [...this.edges.entries()].map(([id, edge]) => ({ id, ...edge })),
    };
  }
}

/** Every client, service and table, and an edge for each pair that calls. */
export const overview = (map: ServiceMap): Graph => {
  const graph = new GraphBuilder(map);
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
      for (const dependency of implementation.dependencies)
        graph.edge(id, graph.service(dependency), false);
      for (const operation of implementation.operations) {
        for (const step of operation.steps) {
          const target = graph.stepTarget(step);
          graph.edge(id, target.id, target.queued);
        }
      }
    }
  }
  for (const job of map.jobs) {
    for (const step of job.handler?.steps ?? []) {
      const target = graph.stepTarget(step);
      graph.edge(graph.queueId(), target.id, true, `${job.id}`);
    }
  }
  return graph.build();
};

const describe = (map: ServiceMap, step: Step): { text: string; edge: string } => {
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

/**
 * One use case: a manager's operation, and every call it leads to, numbered in call order. A
 * contract with several implementations is expanded through each one in `implementations`
 * (all of them when the set is empty for that service).
 */
export const useCase = (
  map: ServiceMap,
  managerId: string,
  operation: string,
  chosen: ReadonlyMap<string, string>,
): { graph: Graph; lines: Array<ChainLine> } => {
  const graph = new GraphBuilder(map);
  const lines: Array<ChainLine> = [];
  const root = graph.service(managerId);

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

    // The steps of every implementation in play, merged in order, remembering which ones take each.
    const merged: Array<{ step: Step; implementations: Array<string> }> = [];
    for (const implementation of implementations) {
      const steps =
        implementation.operations.find((each) => each.name === operationName)?.steps ?? [];
      for (const step of steps) {
        const same = merged.find(
          (each) =>
            JSON.stringify({ ...each.step, file: 0, line: 0 }) ===
            JSON.stringify({ ...step, file: 0, line: 0 }),
        );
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
      const target = graph.stepTarget(step);
      graph.edge(serviceId, target.id, target.queued, `${number} ${edge}`);

      if (step.type === "call") expand(step.service, step.operation, number, depth + 1, nextStack);
      if (step.type === "enqueue") {
        const job = map.jobs.find((each) => each.id === step.job);
        (job?.handler?.steps ?? []).forEach((handlerStep, handlerIndex) => {
          const handlerNumber = `${number}.${handlerIndex + 1}`;
          const described = describe(map, handlerStep);
          const handlerTarget = graph.stepTarget(handlerStep);
          lines.push({
            number: handlerNumber,
            depth: depth + 1,
            text: described.text,
            detail: `queued; runs in ${job?.handler?.client.split("/").pop() ?? "a worker"}`,
            file: handlerStep.file,
            line: handlerStep.line,
          });
          graph.edge(target.id, handlerTarget.id, true, `${handlerNumber} ${described.edge}`);
          if (handlerStep.type === "call") {
            expand(handlerStep.service, handlerStep.operation, handlerNumber, depth + 2, nextStack);
          }
        });
      }
    });
  };

  expand(root, operation, "", 0, new Set());
  return { graph: graph.build(), lines };
};

/** The services in a use case that have more than one implementation, to choose between. */
export const choices = (map: ServiceMap, graph: Graph) =>
  graph.nodes
    .map((node) => map.services.find((service) => service.id === node.id))
    .filter((service) => service !== undefined && service.implementations.length > 1)
    .map((service) => ({
      id: service!.id,
      className: service!.className,
      implementations: service!.implementations.map((each) => each.name),
    }));
