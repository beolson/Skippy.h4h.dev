import {
  Background,
  Controls,
  MarkerType,
  ReactFlow,
  useEdgesState,
  useNodesState,
} from "@xyflow/react";
import type { Service, SystemMap, Step, Table } from "@h4hkit/system-map/model";
import { type ChangeEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  type ChainLine,
  choices,
  type Graph,
  type Highlight,
  overview,
  spaced,
  stereotype,
  useCase,
  type ViewOptions,
} from "./graph";
import { layout } from "./layout";
import { Linked, SourceModal } from "./source-modal";
import { type BoxNode, type CallEdge, edgeTypes, nodeTypes, type TableNode } from "./nodes";

type Tab = "services" | "schema";
interface UseCase {
  readonly manager: string;
  readonly operation: string;
}

const arrow = (queued: boolean) => ({
  type: MarkerType.ArrowClosed,
  width: 18,
  height: 18,
  color: queued ? "#8a8a8a" : "#111",
});

/**
 * Positions the diagram's boxes and edges. A use case only changes emphasis and labels, never
 * positions, so the diagram stays put while you move between use cases.
 */
const toFlow = (
  graph: Graph,
  highlight: Highlight | undefined,
  selected: string | undefined,
): { nodes: Array<BoxNode>; edges: Array<CallEdge> } => {
  const { positions, sides } = layout(graph);
  const shownIds = new Set(graph.nodes.map((node) => node.id));
  const edges = [
    ...graph.edges,
    // A chain can use an edge the overview merges differently; draw it anyway.
    ...(highlight?.extraEdges.filter(
      (edge) =>
        !graph.edges.some((each) => each.id === edge.id) &&
        shownIds.has(edge.source) &&
        shownIds.has(edge.target),
    ) ?? []),
  ];

  // Without a use case, a selected box lights up with its neighbors.
  const near = new Set<string>();
  if (!highlight && selected) {
    near.add(selected);
    for (const edge of edges) {
      if (edge.source === selected) near.add(edge.target);
      if (edge.target === selected) near.add(edge.source);
    }
  }
  const nodeDimmed = (id: string) =>
    highlight ? !highlight.nodes.has(id) : selected !== undefined && !near.has(id);

  return {
    nodes: graph.nodes.map((node) => ({
      id: node.id,
      type: "box",
      position: positions.get(node.id) ?? { x: 0, y: 0 },
      data: {
        kind: node.kind,
        title: node.title,
        dimmed: nodeDimmed(node.id),
        selected: node.id === selected,
      },
    })),
    edges: edges.map((edge) => {
      const side = sides.get(edge.id);
      const chainLabels = highlight?.edges.get(edge.id);
      const dimmed = highlight
        ? chainLabels === undefined
        : selected !== undefined && edge.source !== selected && edge.target !== selected;
      return {
        id: edge.id,
        type: "call",
        source: edge.source,
        target: edge.target,
        sourceHandle: `s-${side?.source ?? "bottom"}`,
        targetHandle: `t-${side?.target ?? "top"}`,
        markerEnd: arrow(edge.queued),
        zIndex: chainLabels ? 1 : 0,
        data: {
          queued: edge.queued,
          // In a use case, its numbered calls replace the overview's labels.
          labels: highlight ? (chainLabels ?? []) : edge.labels,
          dimmed,
          around: side?.around ?? false,
        },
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

const stepText = (map: SystemMap, step: Step) => {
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
  const [map, setMap] = useState<SystemMap>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<Tab>("services");
  const [selected, setSelected] = useState<string>();
  const [current, setCurrent] = useState<UseCase>();
  const [chosen, setChosen] = useState<ReadonlyMap<string, string>>(new Map());
  const [showUtilities, setShowUtilities] = useState(true);
  const [hiddenManagers, setHiddenManagers] = useState<ReadonlySet<string>>(new Set());
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  /** The types opened in the source window, the last one shown; empty when it is closed. */
  const [trail, setTrail] = useState<ReadonlyArray<string>>([]);
  const openType = useCallback((type: string) => setTrail([type]), []);
  const closeSource = useCallback(() => setTrail([]), []);

  const load = useCallback(async (refresh: boolean) => {
    setLoading(true);
    try {
      const response = await fetch(refresh ? "/api/map?refresh=1" : "/api/map");
      if (!response.ok) throw new Error(await response.text());
      setMap((await response.json()) as SystemMap);
      setError(undefined);
    } catch (cause) {
      setError(
        `Could not load the map from this server (${cause instanceof Error ? cause.message : String(cause)}). Open a JSON file written by \`system-map json\` instead.`,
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
      setMap(JSON.parse(await file.text()) as SystemMap);
      setError(undefined);
      setTab("services");
      setSelected(undefined);
      setCurrent(undefined);
    } catch {
      setError(`${file.name} is not a system map.`);
    }
  };

  const options = useMemo<ViewOptions>(
    () => ({ showUtilities, hiddenManagers }),
    [showUtilities, hiddenManagers],
  );
  const graph = useMemo(() => (map ? overview(map, options) : undefined), [map, options]);
  const highlight = useMemo(
    () =>
      map && current
        ? useCase(map, current.manager, current.operation, chosen, options)
        : undefined,
    [map, current, chosen, options],
  );
  const flow = useMemo(() => {
    if (!map || !graph) return { nodes: [], edges: [] };
    if (tab === "schema") return tableFlow(map.schema.tables);
    return toFlow(graph, highlight, selected);
  }, [map, graph, tab, highlight, selected]);

  const [nodes, setNodes, onNodesChange] = useNodesState<BoxNode | TableNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<CallEdge>([]);
  useEffect(() => {
    setNodes(flow.nodes as Array<BoxNode | TableNode>);
    setEdges(flow.edges as Array<CallEdge>);
  }, [flow, setNodes, setEdges]);

  const openUseCase = (manager: string, operation: string) => {
    setCurrent({ manager, operation });
    setChosen(new Map());
    setSelected(undefined);
  };
  const toggleManager = (id: string) => {
    const next = new Set(hiddenManagers);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setHiddenManagers(next);
    if (current?.manager === id) setCurrent(undefined);
    if (selected === id) setSelected(undefined);
  };

  const managers = map?.services.filter((service) => service.kind === "manager") ?? [];
  const currentManager = current ? managers.find((each) => each.id === current.manager) : undefined;
  // Re-fit when the set of boxes changes, but not for a use case or a selection.
  const flowKey = `${tab}|${showUtilities}|${[...hiddenManagers].sort().join(",")}`;

  return (
    <div className="app">
      <header>
        <h1>System map</h1>
        <nav>
          <button
            type="button"
            className={tab === "services" ? "active" : ""}
            onClick={() => setTab("services")}
          >
            Services
          </button>
          <button
            type="button"
            className={tab === "schema" ? "active" : ""}
            onClick={() => setTab("schema")}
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

      {tab === "services" && current && currentManager && (
        <div className="breadcrumb">
          <span className="muted">Use case</span>
          <span>{spaced(currentManager.className)}</span>
          <span>›</span>
          <strong>{current.operation}</strong>
          <button type="button" className="link" onClick={() => setCurrent(undefined)}>
            Clear
          </button>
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
          {map && tab === "services" && (
            <div className="panel">
              <h2>View</h2>
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={showUtilities}
                  onChange={(event) => setShowUtilities(event.target.checked)}
                />
                Show utilities
              </label>
              <h3>Managers</h3>
              {managers.map((service) => (
                <label key={service.id} className="toggle">
                  <input
                    type="checkbox"
                    checked={!hiddenManagers.has(service.id)}
                    onChange={() => toggleManager(service.id)}
                  />
                  {spaced(service.className)}
                </label>
              ))}
            </div>
          )}
          {map && tab === "services" && highlight && current && currentManager && (
            <UseCasePanel
              map={map}
              manager={currentManager}
              operation={current.operation}
              highlight={highlight}
              chosen={chosen}
              onChoose={(service, implementation) => {
                const next = new Map(chosen);
                if (implementation) next.set(service, implementation);
                else next.delete(service);
                setChosen(next);
              }}
              onClear={() => setCurrent(undefined)}
              onOpenType={openType}
            />
          )}
          {map && selected && tab === "services" && (
            <Details map={map} id={selected} onUseCase={openUseCase} onOpenType={openType} />
          )}
          {map && !selected && !current && tab === "services" && (
            <div className="panel">
              <h2>Use cases</h2>
              <p className="muted">
                Pick a manager's operation to highlight its call chain on the diagram, or click a
                box for its details.
              </p>
              {managers
                .filter((service) => !hiddenManagers.has(service.id))
                .map((service) => (
                  <div key={service.id} className="group">
                    <h3>{spaced(service.className)}</h3>
                    <OperationButtons service={service} current={current} onUseCase={openUseCase} />
                  </div>
                ))}
            </div>
          )}
          {map && tab === "schema" && (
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
      {map && trail.length > 0 && (
        <SourceModal
          map={map}
          trail={trail}
          onOpen={(type) => setTrail([...trail, type])}
          onBack={() => setTrail(trail.slice(0, -1))}
          onClose={closeSource}
        />
      )}
    </div>
  );
};

const OperationButtons = ({
  service,
  current,
  onUseCase,
}: {
  service: Service;
  current?: UseCase | undefined;
  onUseCase: (manager: string, operation: string) => void;
}) => (
  <div className="operations">
    {service.operations.map((operation) => (
      <button
        key={operation.name}
        type="button"
        className={
          current?.manager === service.id && current.operation === operation.name ? "active" : ""
        }
        onClick={() => onUseCase(service.id, operation.name)}
        title={operation.signature}
      >
        {operation.name}
      </button>
    ))}
  </div>
);

const Diagnostics = ({ map }: { map: SystemMap }) => (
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
  highlight,
  chosen,
  onChoose,
  onClear,
  onOpenType,
}: {
  map: SystemMap;
  manager: Service;
  operation: string;
  highlight: Highlight;
  chosen: ReadonlyMap<string, string>;
  onChoose: (service: string, implementation: string | undefined) => void;
  onClear: () => void;
  onOpenType: (type: string) => void;
}) => {
  const contract = manager.operations.find((each) => each.name === operation);
  const lines: ReadonlyArray<ChainLine> = highlight.lines;
  return (
    <div className="panel">
      <div className="panel-title">
        <h2>
          {spaced(manager.className)}: {operation}
        </h2>
        <button type="button" onClick={onClear}>
          Clear
        </button>
      </div>
      {contract && (
        <code className="signature">
          <Linked text={contract.signature} references={contract.references} onOpen={onOpenType} />
        </code>
      )}
      {choices(map, highlight.nodes).map((choice) => (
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
  onOpenType,
}: {
  map: SystemMap;
  id: string;
  onUseCase: (manager: string, operation: string) => void;
  onOpenType: (type: string) => void;
}) => {
  const service = map.services.find((each) => each.id === id);
  const client = map.clients.find((each) => each.id === id);
  const table = map.schema.tables.find((each) => each.id === id);

  if (service) {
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
        <div className="section-title">
          <h3>Contract</h3>
          {service.type && (
            <button type="button" className="link" onClick={() => onOpenType(service.type ?? "")}>
              View source
            </button>
          )}
        </div>
        <ul className="plain">
          {service.operations.map((operation) => (
            <li key={operation.name}>
              <code>
                <Linked
                  text={operation.signature}
                  references={operation.references}
                  onOpen={onOpenType}
                />
              </code>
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

const Jobs = ({ map }: { map: SystemMap }) => (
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
