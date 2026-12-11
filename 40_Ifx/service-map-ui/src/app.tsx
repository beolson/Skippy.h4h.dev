import {
  Background,
  Controls,
  MarkerType,
  ReactFlow,
  useEdgesState,
  useNodesState,
} from "@xyflow/react";
import type { Service, ServiceMap, Step, Table } from "@h4hkit/service-map/model";
import { type ChangeEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  type ChainLine,
  choices,
  type Graph,
  overview,
  spaced,
  stereotype,
  useCase,
} from "./graph";
import { layout } from "./layout";
import { type BoxNode, type CallEdge, edgeTypes, nodeTypes, type TableNode } from "./nodes";

type View =
  | { readonly tab: "services" }
  | { readonly tab: "use-case"; readonly manager: string; readonly operation: string }
  | { readonly tab: "schema" };

const arrow = (queued: boolean) => ({
  type: MarkerType.ArrowClosed,
  width: 18,
  height: 18,
  color: queued ? "#8a8a8a" : "#111",
});

/** Turns a graph into positioned React Flow nodes and edges. */
const toFlow = (
  graph: Graph,
  selected: string | undefined,
): { nodes: Array<BoxNode>; edges: Array<CallEdge> } => {
  const { positions, sides } = layout(graph);
  const near = new Set<string>();
  if (selected) {
    near.add(selected);
    for (const edge of graph.edges) {
      if (edge.source === selected) near.add(edge.target);
      if (edge.target === selected) near.add(edge.source);
    }
  }
  const dim = (id: string) => selected !== undefined && !near.has(id);
  return {
    nodes: graph.nodes.map((node) => ({
      id: node.id,
      type: "box",
      position: positions.get(node.id) ?? { x: 0, y: 0 },
      data: {
        kind: node.kind,
        title: node.title,
        dimmed: dim(node.id),
        selected: node.id === selected,
      },
    })),
    edges: graph.edges.map((edge) => {
      const side = sides.get(edge.id);
      const dimmed = selected !== undefined && edge.source !== selected && edge.target !== selected;
      return {
        id: edge.id,
        type: "call",
        source: edge.source,
        target: edge.target,
        sourceHandle: `s-${side?.source ?? "bottom"}`,
        targetHandle: `t-${side?.target ?? "top"}`,
        markerEnd: arrow(edge.queued),
        data: { queued: edge.queued, labels: edge.labels, dimmed, around: side?.around ?? false },
      };
    }),
  };
};

const tableFlow = (tables: ReadonlyArray<Table>) => {
  const perRow = 3;
  const nodes: Array<TableNode> = tables.map((table, index) => ({
    id: table.id,
    type: "table",
    position: { x: (index % perRow) * 400, y: Math.floor(index / perRow) * 340 },
    data: { table, dimmed: false },
  }));
  const edges = tables.flatMap((table) =>
    table.columns
      .filter((column) => column.references)
      .map((column) => ({
        id: `${table.id}.${column.name}`,
        type: "key",
        source: table.id,
        target: column.references?.table ?? "",
        sourceHandle: "s-right",
        targetHandle: "t-left",
        label: `${column.name} → ${column.references?.column}`,
        markerEnd: arrow(false),
      })),
  );
  return { nodes, edges };
};

const where = (item: { file: string; line: number }) => `${item.file}:${item.line}`;

const stepText = (map: ServiceMap, step: Step) => {
  switch (step.type) {
    case "call":
      return `${map.services.find((each) => each.id === step.service)?.className ?? step.service}.${step.operation}`;
    case "use":
      return `uses ${step.service.split("/").pop()}`;
    case "enqueue":
      return `enqueue ${step.job}`;
    case "resource":
      return `table ${step.table.split("/").pop()}`;
  }
};

export const App = () => {
  const [map, setMap] = useState<ServiceMap>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<View>({ tab: "services" });
  const [selected, setSelected] = useState<string>();
  const [chosen, setChosen] = useState<ReadonlyMap<string, string>>(new Map());
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  const load = useCallback(async (refresh: boolean) => {
    setLoading(true);
    try {
      const response = await fetch(refresh ? "/api/map?refresh=1" : "/api/map");
      if (!response.ok) throw new Error(await response.text());
      setMap((await response.json()) as ServiceMap);
      setError(undefined);
    } catch (cause) {
      setError(
        `Could not load the map from this server (${cause instanceof Error ? cause.message : String(cause)}). Open a JSON file written by \`service-map json\` instead.`,
      );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load(false);
  }, [load]);

  const openFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      setMap(JSON.parse(await file.text()) as ServiceMap);
      setError(undefined);
      setView({ tab: "services" });
      setSelected(undefined);
    } catch {
      setError(`${file.name} is not a service map.`);
    }
  };

  const chain = useMemo(
    () =>
      map && view.tab === "use-case"
        ? useCase(map, view.manager, view.operation, chosen)
        : undefined,
    [map, view, chosen],
  );
  const flow = useMemo(() => {
    if (!map) return { nodes: [], edges: [] };
    if (view.tab === "schema") return tableFlow(map.schema.tables);
    if (chain) return toFlow(chain.graph, selected);
    return toFlow(overview(map), selected);
  }, [map, view, chain, selected]);

  const [nodes, setNodes, onNodesChange] = useNodesState<BoxNode | TableNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<CallEdge>([]);
  useEffect(() => {
    setNodes(flow.nodes as Array<BoxNode | TableNode>);
    setEdges(flow.edges as Array<CallEdge>);
  }, [flow, setNodes, setEdges]);

  const openUseCase = (manager: string, operation: string) => {
    setView({ tab: "use-case", manager, operation });
    setSelected(undefined);
    setChosen(new Map());
  };

  const manager =
    view.tab === "use-case" ? map?.services.find((each) => each.id === view.manager) : undefined;
  const flowKey = view.tab === "use-case" ? `${view.manager}#${view.operation}` : view.tab;

  return (
    <div className="app">
      <header>
        <h1>Service map</h1>
        <nav>
          <button
            type="button"
            className={view.tab !== "schema" ? "active" : ""}
            onClick={() => {
              setView({ tab: "services" });
              setSelected(undefined);
            }}
          >
            Services
          </button>
          <button
            type="button"
            className={view.tab === "schema" ? "active" : ""}
            onClick={() => setView({ tab: "schema" })}
          >
            Schema
          </button>
        </nav>
        <div className="spacer" />
        {map && (
          <button
            type="button"
            className="link"
            onClick={() => setShowDiagnostics(!showDiagnostics)}
          >
            {map.diagnostics.length} diagnostics
          </button>
        )}
        {map && (
          <span className="muted">Analyzed {new Date(map.generatedAt).toLocaleTimeString()}</span>
        )}
        <button type="button" onClick={() => void load(true)} disabled={loading}>
          {loading ? "Analyzing…" : "Refresh"}
        </button>
        <label className="button">
          Open JSON…
          <input
            type="file"
            accept="application/json,.json"
            onChange={(event) => void openFile(event)}
            hidden
          />
        </label>
      </header>

      {view.tab === "use-case" && manager && (
        <div className="breadcrumb">
          <button
            type="button"
            className="link"
            onClick={() => {
              setView({ tab: "services" });
              setSelected(manager.id);
            }}
          >
            All services
          </button>
          <span>›</span>
          <span>{spaced(manager.className)}</span>
          <span>›</span>
          <strong>{view.operation}</strong>
        </div>
      )}

      <main>
        <section className="canvas">
          {error && <div className="notice">{error}</div>}
          {map && (
            <ReactFlow
              key={flowKey}
              nodes={nodes}
              edges={edges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onNodeClick={(_, node) => setSelected(node.id === selected ? undefined : node.id)}
              onPaneClick={() => setSelected(undefined)}
              nodesConnectable={false}
              fitView
              fitViewOptions={{ padding: 0.15, maxZoom: 1.1 }}
              minZoom={0.2}
              proOptions={{ hideAttribution: true }}
            >
              <Background gap={24} color="#e3e3e3" />
              <Controls showInteractive={false} />
            </ReactFlow>
          )}
        </section>
        <aside>
          {map && showDiagnostics && <Diagnostics map={map} />}
          {map && chain && manager && view.tab === "use-case" && (
            <UseCasePanel
              map={map}
              manager={manager}
              operation={view.operation}
              lines={chain.lines}
              graph={chain.graph}
              chosen={chosen}
              onChoose={(service, implementation) => {
                const next = new Map(chosen);
                if (implementation) next.set(service, implementation);
                else next.delete(service);
                setChosen(next);
              }}
            />
          )}
          {map && selected && view.tab !== "schema" && (
            <Details map={map} id={selected} onUseCase={openUseCase} />
          )}
          {map && !selected && view.tab === "services" && (
            <div className="panel">
              <h2>Use cases</h2>
              <p className="muted">
                Click a manager, or pick one of its operations here, to see its call chain.
              </p>
              {map.services
                .filter((service) => service.kind === "manager")
                .map((service) => (
                  <div key={service.id} className="group">
                    <h3>{spaced(service.className)}</h3>
                    <OperationButtons service={service} onUseCase={openUseCase} />
                  </div>
                ))}
            </div>
          )}
          {map && view.tab === "schema" && (
            <div className="panel">
              <h2>Schema</h2>
              <p className="muted">
                {map.schema.tables.length} tables, from Drizzle table definitions. Each is owned by
                the package that defines it.
              </p>
            </div>
          )}
        </aside>
      </main>
    </div>
  );
};

const OperationButtons = ({
  service,
  onUseCase,
}: {
  service: Service;
  onUseCase: (manager: string, operation: string) => void;
}) => (
  <div className="operations">
    {service.operations.map((operation) => (
      <button
        key={operation.name}
        type="button"
        onClick={() => onUseCase(service.id, operation.name)}
        title={operation.signature}
      >
        {operation.name}
      </button>
    ))}
  </div>
);

const Diagnostics = ({ map }: { map: ServiceMap }) => (
  <div className="panel">
    <h2>Diagnostics</h2>
    {map.diagnostics.length === 0 && <p className="muted">None: everything resolved.</p>}
    <ul className="plain">
      {map.diagnostics.map((each, index) => (
        <li key={index} className={each.level}>
          {each.message}
          {each.file && (
            <div className="where">{where({ file: each.file, line: each.line ?? 1 })}</div>
          )}
        </li>
      ))}
    </ul>
  </div>
);

const UseCasePanel = ({
  map,
  manager,
  operation,
  lines,
  graph,
  chosen,
  onChoose,
}: {
  map: ServiceMap;
  manager: Service;
  operation: string;
  lines: ReadonlyArray<ChainLine>;
  graph: Graph;
  chosen: ReadonlyMap<string, string>;
  onChoose: (service: string, implementation: string | undefined) => void;
}) => {
  const signature = manager.operations.find((each) => each.name === operation)?.signature;
  return (
    <div className="panel">
      <h2>
        {spaced(manager.className)}: {operation}
      </h2>
      {signature && <code className="signature">{signature}</code>}
      {choices(map, graph).map((choice) => (
        <label key={choice.id} className="choice">
          {choice.className}
          <select
            value={chosen.get(choice.id) ?? ""}
            onChange={(event) => onChoose(choice.id, event.target.value || undefined)}
          >
            <option value="">every implementation</option>
            {choice.implementations.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
      ))}
      <h3>Call chain</h3>
      {lines.length === 0 && <p className="muted">This operation calls no other service.</p>}
      <ol className="chain">
        {lines.map((line) => (
          <li key={line.number} style={{ paddingLeft: `${line.depth * 14}px` }}>
            <span className="number">{line.number}</span> {line.text}
            {line.detail && <div className="detail">{line.detail}</div>}
            <div className="where">{where(line)}</div>
          </li>
        ))}
      </ol>
    </div>
  );
};

const Details = ({
  map,
  id,
  onUseCase,
}: {
  map: ServiceMap;
  id: string;
  onUseCase: (manager: string, operation: string) => void;
}) => {
  const service = map.services.find((each) => each.id === id);
  const client = map.clients.find((each) => each.id === id);
  const table = map.schema.tables.find((each) => each.id === id);

  if (service) {
    const users = map.clients.filter((each) =>
      service.implementations.some((implementation) => each.bindings.includes(implementation.name)),
    );
    return (
      <div className="panel">
        <span className={`chip ${service.kind}`}>«{stereotype[service.kind]}»</span>
        <h2>{spaced(service.className)}</h2>
        <div className="where">{service.id}</div>
        <div className="where">{where(service)}</div>
        {service.kind === "manager" && (
          <>
            <h3>Use cases</h3>
            <OperationButtons service={service} onUseCase={onUseCase} />
          </>
        )}
        {service.kind === "utility" && service.name === "queue-utility" && <Jobs map={map} />}
        <h3>Operations</h3>
        <ul className="plain">
          {service.operations.map((operation) => (
            <li key={operation.name}>
              <code>{operation.signature}</code>
            </li>
          ))}
        </ul>
        <h3>Implementations</h3>
        <ul className="plain">
          {service.implementations.map((implementation) => (
            <li key={implementation.name}>
              <strong>{implementation.name}</strong>{" "}
              <span className="muted">({implementation.style})</span>
              <div className="where">{where(implementation)}</div>
            </li>
          ))}
          {service.implementations.length === 0 && <li className="muted">None found.</li>}
        </ul>
        {users.length > 0 && (
          <>
            <h3>Wired by</h3>
            <ul className="plain">
              {users.map((each) => (
                <li key={each.id}>{each.name}</li>
              ))}
            </ul>
          </>
        )}
      </div>
    );
  }
  if (client) {
    return (
      <div className="panel">
        <span className="chip client">«Client»</span>
        <h2>{client.name}</h2>
        <div className="where">{client.dir}</div>
        <h3>Calls</h3>
        <ul className="plain">
          {client.calls.map((step) => (
            <li key={`${step.type}${stepText(map, step)}`}>
              {step.type === "call" ? (
                <button
                  type="button"
                  className="link"
                  onClick={() => onUseCase(step.service, step.operation)}
                >
                  {stepText(map, step)}
                </button>
              ) : (
                stepText(map, step)
              )}
              <div className="where">{where(step)}</div>
            </li>
          ))}
        </ul>
        <h3>Implementations it wires</h3>
        <ul className="plain">
          {client.bindings.map((binding) => (
            <li key={binding}>{binding}</li>
          ))}
        </ul>
      </div>
    );
  }
  if (table) {
    return (
      <div className="panel">
        <span className="chip resource">«Resource»</span>
        <h2>{table.name}</h2>
        <div className="where">{where(table)}</div>
        <ul className="plain">
          {table.columns.map((column) => (
            <li key={column.name}>
              <code>{column.name}</code> {column.type}
              {column.primaryKey ? ", primary key" : column.notNull ? ", not null" : ""}
              {column.enumValues ? `, one of ${column.enumValues.join(", ")}` : ""}
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <div className="panel">
      <span className="chip utility">«Utility»</span>
      <h2>Job queue</h2>
      <Jobs map={map} />
    </div>
  );
};

const Jobs = ({ map }: { map: ServiceMap }) => (
  <>
    <h3>Jobs</h3>
    <ul className="plain">
      {map.jobs.map((job) => (
        <li key={job.id}>
          <strong>{job.id}</strong> →{" "}
          {job.handler
            ? job.handler.steps.map((step) => stepText(map, step)).join(", ")
            : "no worker found"}
          {job.handler && (
            <div className="muted">runs in {job.handler.client.split("/").pop()}</div>
          )}
        </li>
      ))}
    </ul>
  </>
);
