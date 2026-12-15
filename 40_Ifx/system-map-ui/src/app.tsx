import {
  Background,
  Controls,
  type Edge,
  MarkerType,
  type Node,
  ReactFlow,
  useEdgesState,
  useNodesState,
} from "@xyflow/react";
import type {
  Change,
  CommitList,
  DesignEntry,
  Service,
  Step,
  SystemDiff,
  SystemMap,
} from "@h4hkit/system-map/model";
import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type ChainLine,
  choices,
  type Graph,
  type Highlight,
  inModule,
  type ManagerModule,
  managerModules,
  moduleNodeId,
  moduleOf,
  moduleOfNode,
  moduleTitle,
  overview,
  schemaChanges,
  schemaName,
  schemaNodeId,
  schemaOfNode,
  schemaOwners,
  serviceTitle,
  spaced,
  stereotype,
  tablesIn,
  useCase,
  type ViewOptions,
  withChanges,
} from "./graph";
import { databaseFlow, type DatabaseView, type Sizes, withRemovedColumns } from "./database";
import {
  ChangedFiles,
  ChangesPanel,
  changedAmong,
  CompareSelect,
  DesignBanner,
  designPrefix,
  diffKey,
  serviceFiles,
  tableSource,
  union,
} from "./changes";
import { DiffModal } from "./diff-modal";
import { layout, modulePadding } from "./layout";
import { Linked, SourceModal } from "./source-modal";
import { type Connection, loadRouter, type Obstacle, route, type Side } from "./routing";
import {
  type BoxNode,
  type CallEdge,
  ChangeBadge,
  edgeTypes,
  type FrameNode,
  type ModuleNode,
  type ModuleTitleNode,
  nodeTypes,
  type SchemaNode,
  type TableNode,
} from "./nodes";

type Tab = "services" | "schema";
interface UseCase {
  readonly manager: string;
  readonly operation: string;
}

const arrowColors: Record<Change, string> = {
  added: "#1f9d55",
  removed: "#d64545",
  changed: "#111",
};
const arrow = (queued: boolean, change?: Change) => ({
  type: MarkerType.ArrowClosed,
  width: 18,
  height: 18,
  color: change ? arrowColors[change] : queued ? "#8a8a8a" : "#111",
});

/** The node for a module's title, inside its frame. */
const moduleTitleId = (frame: string) => `${frame}#title`;

/** A module's change, from its services': added or removed when all were, else changed if any. */
const moduleChange = (changes: ReadonlyArray<Change | undefined>): Change | undefined =>
  changes.every((each) => each === "added")
    ? "added"
    : changes.every((each) => each === "removed")
      ? "removed"
      : changes.some(Boolean)
        ? "changed"
        : undefined;

/**
 * Positions the diagram's boxes and edges. A use case only changes emphasis and labels, never
 * positions, so the diagram stays put while you move between use cases. A manager module with
 * several services is a frame, with each service's box inside it.
 */
const toFlow = (
  graph: Graph,
  highlight: Highlight | undefined,
  selected: string | undefined,
  proposed: boolean,
): { nodes: Array<ModuleNode | ModuleTitleNode | BoxNode>; edges: Array<CallEdge> } => {
  const { positions, sides, frames } = layout(graph);
  const membersOf = (frame: string) => graph.nodes.filter((node) => node.module?.id === frame);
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

  // Without a use case, a selected box lights up with its neighbors; a selected module, with its
  // services and theirs.
  const focused = new Set(
    selected && frames.has(selected) ? membersOf(selected).map((node) => node.id) : [selected],
  );
  const near = new Set<string>();
  if (!highlight && selected) {
    for (const id of focused) if (id) near.add(id);
    for (const edge of edges) {
      if (focused.has(edge.source)) near.add(edge.target);
      if (focused.has(edge.target)) near.add(edge.source);
    }
  }
  const nodeDimmed = (id: string) =>
    highlight ? !highlight.nodes.has(id) : selected !== undefined && !near.has(id);

  const frameNodes = [...frames.entries()].flatMap(
    ([id, frame]): Array<ModuleNode | ModuleTitleNode> => {
      const members = membersOf(id);
      const data = {
        title: members[0]?.module?.title ?? id,
        kind: members[0]?.kind ?? "manager",
        dimmed: id !== selected && members.every((node) => nodeDimmed(node.id)),
        selected: id === selected,
        change: moduleChange(members.map((node) => node.change)),
        proposed,
      };
      return [
        {
          id,
          type: "module",
          position: { x: frame.x, y: frame.y },
          // A size of its own, not a style, so it can grow when a service is dragged past its edge.
          width: frame.width,
          height: frame.height,
          data,
        },
        {
          id: moduleTitleId(id),
          type: "moduleTitle",
          parentId: id,
          position: { x: 0, y: 0 },
          width: frame.width,
          height: modulePadding.top - 12,
          draggable: false,
          selectable: false,
          // Above the arrows into the module's services. It spans the head, but only its text
          // takes clicks: the rest of the head drags the frame.
          zIndex: 2000,
          style: { pointerEvents: "none" },
          data,
        },
      ];
    },
  );

  return {
    nodes: [
      // Parents before their children, as React Flow needs.
      ...frameNodes,
      ...graph.nodes.map((node): BoxNode => {
        const at = positions.get(node.id) ?? { x: 0, y: 0 };
        const frame = node.module && frames.get(node.module.id);
        return {
          id: node.id,
          type: "box",
          ...(node.module && frame
            ? {
                parentId: node.module.id,
                // Dragged past the frame's edge, a service takes the edge with it.
                expandParent: true,
                position: { x: at.x - frame.x, y: at.y - frame.y },
              }
            : { position: at }),
          data: {
            kind: node.kind,
            title: node.title,
            dimmed: nodeDimmed(node.id),
            selected: node.id === selected,
            change: node.change,
            proposed,
          },
        };
      }),
    ],
    edges: edges.map((edge) => {
      const side = sides.get(edge.id);
      const chainLabels = highlight?.edges.get(edge.id);
      const dimmed = highlight
        ? chainLabels === undefined
        : selected !== undefined && !focused.has(edge.source) && !focused.has(edge.target);
      return {
        id: edge.id,
        type: "call",
        source: edge.source,
        target: edge.target,
        sourceHandle: `s-${side?.source ?? "bottom"}`,
        targetHandle: `t-${side?.target ?? "top"}`,
        markerEnd: arrow(edge.queued, edge.change),
        zIndex: chainLabels ? 1 : 0,
        data: {
          queued: edge.queued,
          // In a use case, its numbered calls replace the overview's labels.
          labels: highlight ? (chainLabels ?? []) : edge.labels,
          dimmed,
          around: side?.around ?? false,
          sides: side && { source: side.sourceSides, target: side.targetSides },
          change: edge.change,
        },
      };
    }),
  };
};

/**
 * The boxes the routes go around, in absolute coordinates, once React Flow has measured them all;
 * undefined before. Frames (schemas, manager modules) aren't obstacles: routes go into them, to
 * their tables and services.
 */
const obstaclesOf = (nodes: ReadonlyArray<Node>): Array<Obstacle> | undefined => {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const obstacles: Array<Obstacle> = [];
  for (const node of nodes) {
    if (node.type === "frame" || node.type === "module" || node.type === "moduleTitle") continue;
    const width = node.measured?.width;
    const height = node.measured?.height;
    if (!width || !height) return undefined;
    const parent = node.parentId ? byId.get(node.parentId) : undefined;
    obstacles.push({
      id: node.id,
      x: node.position.x + (parent?.position.x ?? 0),
      y: node.position.y + (parent?.position.y ?? 0),
      width,
      height,
    });
  }
  return obstacles;
};

const handleSide = (handle: string | null | undefined): Side | undefined => {
  const side = handle?.split("-")[1];
  return side === "top" || side === "bottom" || side === "left" || side === "right"
    ? side
    : undefined;
};

/**
 * Where each edge may attach. A call keeps the sides the layout chose, so calls still run down
 * the layers; a foreign key leaves and enters a table at either side, whichever is shorter.
 */
const connectionOf = (edge: Edge): Connection => {
  const either: Array<Side> = ["left", "right"];
  const source = handleSide(edge.sourceHandle);
  const target = handleSide(edge.targetHandle);
  const sides = (
    edge.data as
      | { sides?: { source: ReadonlyArray<string>; target: ReadonlyArray<string> } }
      | undefined
  )?.sides;
  const known = (list: ReadonlyArray<string> | undefined) =>
    list?.map((each) => handleSide(`x-${each}`)).filter((each) => each !== undefined);
  const sourceSides = known(sides?.source);
  const targetSides = known(sides?.target);
  if (edge.type !== "key" && sourceSides?.length && targetSides?.length) {
    return { id: edge.id, source: edge.source, target: edge.target, sourceSides, targetSides };
  }
  return edge.type === "key"
    ? {
        id: edge.id,
        source: edge.source,
        target: edge.target,
        sourceSides: either,
        targetSides: either,
      }
    : {
        id: edge.id,
        source: edge.source,
        target: edge.target,
        sourceSides: source ? [source] : ["bottom"],
        targetSides: target ? [target] : ["top"],
      };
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
  const [databaseView, setDatabaseView] = useState<DatabaseView>("tables");
  /** Manager modules left out, by module name. */
  const [hiddenModules, setHiddenModules] = useState<ReadonlySet<string>>(new Set());
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  /** The types opened in the source window, the last one shown; empty when it is closed. */
  const [trail, setTrail] = useState<ReadonlyArray<string>>([]);
  const openType = useCallback((type: string) => setTrail([type]), []);
  const closeSource = useCallback(() => setTrail([]), []);

  // Comparing with an earlier commit.
  const [commitList, setCommitList] = useState<CommitList>();
  const [designs, setDesigns] = useState<ReadonlyArray<DesignEntry>>([]);
  const [fromFile, setFromFile] = useState(false);
  const [base, setBase] = useState<string>();
  const [diff, setDiff] = useState<SystemDiff>();
  const [comparing, setComparing] = useState(false);
  const [compareError, setCompareError] = useState<string>();
  /** The file whose diff is open. */
  const [diffFile, setDiffFile] = useState<string>();
  const closeDiff = useCallback(() => setDiffFile(undefined), []);

  const load = useCallback(async (refresh: boolean) => {
    setLoading(true);
    try {
      const response = await fetch(refresh ? "/api/map?refresh=1" : "/api/map");
      if (!response.ok) throw new Error(await response.text());
      setMap((await response.json()) as SystemMap);
      setFromFile(false);
      setError(undefined);
      // Whether there are uncommitted changes may have changed too.
      const commits = await fetch("/api/commits");
      setCommitList(commits.ok ? ((await commits.json()) as CommitList) : undefined);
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
      // A file is a map of some other time: there is nothing to compare it with here.
      setFromFile(true);
      setBase(undefined);
      setError(undefined);
      setTab("services");
      setSelected(undefined);
      setCurrent(undefined);
    } catch {
      setError(`${file.name} is not a system map.`);
    }
  };

  // The designs on offer, read again every 2 seconds: an agent may be writing one.
  useEffect(() => {
    if (fromFile) {
      setDesigns([]);
      return;
    }
    let live = true;
    const read = () =>
      fetch("/api/designs")
        .then(async (response) =>
          response.ok ? ((await response.json()) as Array<DesignEntry>) : [],
        )
        .then((list) => {
          if (!live) return;
          setDesigns((now) => (JSON.stringify(now) === JSON.stringify(list) ? now : list));
        })
        .catch(() => undefined);
    void read();
    const timer = setInterval(() => void read(), 2000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [fromFile]);
  const designFile = base?.startsWith(designPrefix) ? base.slice(designPrefix.length) : undefined;
  /** When the design shown was last written: a change means it is read again. */
  const designModified = designs.find((each) => each.file === designFile)?.modified;

  // The comparison follows the map, and a design its file: after either changes it is made again.
  useEffect(() => {
    if (!base || !map || fromFile) {
      setDiff(undefined);
      setCompareError(undefined);
      return;
    }
    let live = true;
    setComparing(true);
    const url = designFile
      ? `/api/design?file=${encodeURIComponent(designFile)}`
      : `/api/compare?base=${encodeURIComponent(base)}`;
    fetch(url)
      .then(async (response) => {
        if (!response.ok) throw new Error(await response.text());
        const result = (await response.json()) as SystemDiff;
        if (live) {
          setDiff(result);
          setCompareError(undefined);
        }
      })
      .catch((cause: unknown) => {
        if (live) {
          setDiff(undefined);
          setCompareError(cause instanceof Error ? cause.message : String(cause));
        }
      })
      .finally(() => live && setComparing(false));
    return () => {
      live = false;
    };
  }, [base, designFile, designModified, map, fromFile]);
  /** The map drawn: the code's, or the one a design proposes. */
  const shown = diff?.map ?? map;
  const proposed = diff?.base.kind === "design";
  const all = useMemo(() => (shown ? union(shown, diff) : undefined), [shown, diff]);
  const changedFileSet = useMemo(
    () =>
      new Set(diff?.files.flatMap((file) => (file.from ? [file.path, file.from] : [file.path]))),
    [diff],
  );

  const options = useMemo<ViewOptions>(
    () => ({ showUtilities, hiddenModules }),
    [showUtilities, hiddenModules],
  );
  const graph = useMemo(() => {
    if (!shown) return undefined;
    const now = overview(shown, options);
    if (!diff) return now;
    const changes = {
      ...diff.changes,
      ...schemaChanges((all ?? shown).schema.tables, diff.changes),
    };
    return withChanges(now, overview(diff.baseMap, options), changes);
  }, [shown, all, diff, options]);
  /** The box to light up: a selected table lights up its schema's. */
  const selectedBox = useMemo(() => {
    const table = selected
      ? (all ?? shown)?.schema.tables.find((each) => each.id === selected)
      : undefined;
    return table ? schemaNodeId(schemaName(table)) : selected;
  }, [selected, all, shown]);
  const highlight = useMemo(
    () =>
      shown && current
        ? useCase(shown, current.manager, current.operation, chosen, options)
        : undefined,
    [shown, current, chosen, options],
  );
  // Re-fit when the set of boxes changes, but not for a use case or a selection.
  const flowKey = `${tab}|${databaseView}|${showUtilities}|${[...hiddenModules].sort().join(",")}|${diff ? diffKey(diff.base) : ""}`;
  /** The tables' measured sizes, for the diagram they were measured in. */
  const [measured, setMeasured] = useState<{ key: string; sizes: Sizes }>();
  const sizes = measured?.key === flowKey ? measured.sizes : undefined;
  /** Changes when the boxes are laid out afresh: once on the estimates, again on measured sizes. */
  const layoutKey = `${flowKey}|${sizes ? "measured" : "estimated"}`;
  const flow = useMemo(() => {
    if (!shown || !graph) return { nodes: [], edges: [] };
    if (tab === "schema") return databaseFlow(all ?? shown, diff, databaseView, selected, sizes);
    return toFlow(graph, highlight, selectedBox, proposed);
  }, [
    shown,
    all,
    diff,
    graph,
    tab,
    highlight,
    selected,
    selectedBox,
    proposed,
    databaseView,
    sizes,
  ]);

  type AnyNode = BoxNode | TableNode | FrameNode | SchemaNode | ModuleNode | ModuleTitleNode;
  const [nodes, setNodes, onNodesChange] = useNodesState<AnyNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  /** The diagram the boxes were laid out for: within it, boxes stay where they were dragged. */
  const laidOut = useRef<string>(undefined);
  useEffect(() => {
    const keep = laidOut.current === layoutKey;
    laidOut.current = layoutKey;
    setNodes((now) => {
      const fresh = flow.nodes as Array<AnyNode>;
      if (!keep) return fresh;
      // A selection or a use case changes what is lit, not where anything is.
      const before = new Map(now.map((node) => [node.id, node]));
      return fresh.map((node) => {
        const old = before.get(node.id);
        return old
          ? ({
              ...node,
              position: old.position,
              width: old.width ?? node.width,
              height: old.height ?? node.height,
              measured: old.measured,
            } as AnyNode)
          : node;
      });
    });
    setEdges(flow.edges as Array<Edge>);
  }, [flow, layoutKey, setNodes, setEdges]);

  // The whole-database view is laid out on estimated table sizes first; once every table has been
  // measured, it is laid out again on the real ones, so no two tables overlap.
  useEffect(() => {
    if (sizes || tab !== "schema" || databaseView !== "tables") return;
    const tables = nodes.filter((node) => node.type === "table");
    if (tables.length === 0 || tables.some((node) => !node.measured?.width)) return;
    setMeasured({
      key: flowKey,
      sizes: new Map(
        tables.map((node) => [
          node.id,
          { width: node.measured?.width ?? 0, height: node.measured?.height ?? 0 },
        ]),
      ),
    });
  }, [nodes, sizes, tab, databaseView, flowKey]);

  // Routes, from libavoid once it has loaded, made again whenever a box moves or is measured.
  const [avoid, setAvoid] = useState<Awaited<ReturnType<typeof loadRouter>>>();
  useEffect(() => {
    loadRouter().then(setAvoid, (cause: unknown) =>
      console.warn("Edge routing is unavailable; edges are drawn straight.", cause),
    );
  }, []);
  const obstacles = useMemo(() => obstaclesOf(nodes), [nodes]);
  const routes = useMemo(
    () => (avoid && obstacles ? route(avoid, obstacles, edges.map(connectionOf)) : undefined),
    [avoid, obstacles, edges],
  );
  const routedEdges = useMemo(
    () =>
      routes
        ? edges.map((edge) => {
            const points = routes.get(edge.id);
            return points ? { ...edge, data: { ...edge.data, route: points } } : edge;
          })
        : edges,
    [edges, routes],
  );

  const openUseCase = (manager: string, operation: string) => {
    setCurrent({ manager, operation });
    setChosen(new Map());
    setSelected(undefined);
  };
  /** Hides or shows a manager module, with all its services. */
  const toggleModule = (module: string) => {
    const next = new Set(hiddenModules);
    if (next.has(module)) next.delete(module);
    else next.add(module);
    setHiddenModules(next);
    const inIt = (id: string | undefined) => {
      const service = shown?.services.find((each) => each.id === id);
      return id === moduleNodeId(module) || (service !== undefined && moduleOf(service) === module);
    };
    if (inIt(current?.manager)) setCurrent(undefined);
    if (inIt(selected)) setSelected(undefined);
  };

  const managers = shown?.services.filter((service) => service.kind === "manager") ?? [];
  const modules = managerModules(managers);
  const currentManager = current ? managers.find((each) => each.id === current.manager) : undefined;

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
        {map && !fromFile && (commitList || designs.length > 0) && (
          <CompareSelect
            list={commitList}
            designs={designs}
            base={base}
            busy={comparing}
            onChange={(sha) => {
              setBase(sha);
              setSelected(undefined);
            }}
          />
        )}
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
          {managerPath(currentManager).map((part) => (
            <span key={part}>
              {part} <span>›</span>
            </span>
          ))}
          <strong>{current.operation}</strong>
          <button type="button" className="link" onClick={() => setCurrent(undefined)}>
            Clear
          </button>
        </div>
      )}

      {diff?.base.kind === "design" && (
        <DesignBanner
          diff={diff}
          onClose={() => {
            setBase(undefined);
            setSelected(undefined);
          }}
        />
      )}

      <main>
        <section className="canvas">
          {error && <div className="notice">{error}</div>}
          {compareError && <div className="notice">{compareError}</div>}
          {map && (
            <ReactFlow
              key={layoutKey}
              nodes={nodes}
              edges={routedEdges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onNodeClick={(_, node) => {
                // A module's title stands for its frame.
                const id = node.type === "moduleTitle" ? (node.parentId ?? node.id) : node.id;
                setSelected(id === selected ? undefined : id);
              }}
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
          {all && diff && (
            <ChangesPanel
              map={all}
              diff={diff}
              onSelect={(id) => {
                setSelected(id);
                setCurrent(undefined);
              }}
              onOpenType={openType}
              onOpenFile={setDiffFile}
            />
          )}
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
              {modules.map((each) => (
                <label
                  key={each.module}
                  className="toggle"
                  title={each.framed ? `${each.services.map(serviceTitle).join(", ")}` : undefined}
                >
                  <input
                    type="checkbox"
                    checked={!hiddenModules.has(each.module)}
                    onChange={() => toggleModule(each.module)}
                  />
                  {each.title}
                  {each.framed && <span className="muted"> ({each.services.length} services)</span>}
                </label>
              ))}
            </div>
          )}
          {shown && tab === "services" && highlight && current && currentManager && (
            <UseCasePanel
              map={shown}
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
              changedFiles={diff && !proposed ? changedFileSet : undefined}
            />
          )}
          {map && selected && (
            <Details
              map={all ?? map}
              id={selected}
              diff={diff}
              onUseCase={openUseCase}
              onSelect={setSelected}
              onOpenType={openType}
              onOpenFile={setDiffFile}
              onShowTable={(table) => {
                setTab("schema");
                setDatabaseView("tables");
                setSelected(table);
              }}
            />
          )}
          {map && !selected && !current && tab === "services" && (
            <div className="panel">
              <h2>Use cases</h2>
              <p className="muted">
                Pick a manager's operation to highlight its call chain on the diagram, or click a
                box for its details.
              </p>
              {modules
                .filter((each) => !hiddenModules.has(each.module))
                .map((each) => (
                  <ModuleUseCases
                    key={each.module}
                    module={each}
                    current={current}
                    diff={diff}
                    onUseCase={openUseCase}
                    onSelectService={setSelected}
                  />
                ))}
            </div>
          )}
          {map && tab === "schema" && !selected && (
            <div className="panel">
              <h2>View</h2>
              <label className="toggle">
                <input
                  type="radio"
                  name="database-view"
                  checked={databaseView === "tables"}
                  onChange={() => setDatabaseView("tables")}
                />
                Whole database
              </label>
              <label className="toggle">
                <input
                  type="radio"
                  name="database-view"
                  checked={databaseView === "schemas"}
                  onChange={() => setDatabaseView("schemas")}
                />
                Schemas only
              </label>
              <p className="muted">
                {(shown ?? map).schema.tables.length} tables in{" "}
                {new Set((shown ?? map).schema.tables.map((table) => schemaName(table))).size}{" "}
                schemas, from Drizzle table definitions. Each ResourceAccess keeps its tables in a
                schema of its own. Click a schema or a table for its details.
              </p>
            </div>
          )}
        </aside>
      </main>
      {all && trail.length > 0 && (
        <SourceModal
          map={all}
          trail={trail}
          change={diff?.changes[trail[trail.length - 1] ?? ""]}
          base={diff?.base}
          changedFiles={diff && !proposed ? changedFileSet : undefined}
          onDiff={diff && !proposed ? setDiffFile : undefined}
          onOpen={(type) => setTrail([...trail, type])}
          onBack={() => setTrail(trail.slice(0, -1))}
          onClose={closeSource}
        />
      )}
      {diff?.base.kind === "commit" && diffFile && (
        <DiffModal base={diff.base.commit} file={diffFile} onClose={closeDiff} />
      )}
    </div>
  );
};

/** A service's operations, with those the base had and it no longer does after them. */
const operationsWithRemoved = (service: Service, diff: SystemDiff | undefined) => {
  const before = diff?.baseMap.services.find((each) => each.id === service.id);
  const gone =
    before?.operations.filter(
      (operation) => !service.operations.some((each) => each.name === operation.name),
    ) ?? [];
  return [...service.operations, ...gone];
};

/** Whether a use case changed: its signature, or the code of any implementation of it. */
const useCaseChange = (
  service: Service,
  operation: string,
  diff: SystemDiff | undefined,
): Change | undefined =>
  diff &&
  (diff.changes[`${service.id}#${operation}`] ??
    (service.implementations.some(
      (implementation) => diff.changes[`${service.id}@${implementation.name}#${operation}`],
    )
      ? "changed"
      : undefined));

/** Where a manager service sits: its module and itself, or just itself in a module of one. */
const managerPath = (service: Service): Array<string> => {
  const module = moduleOf(service);
  return module !== undefined && inModule(service)
    ? [moduleTitle(module), serviceTitle(service)]
    : [serviceTitle(service)];
};

/** A manager module's use cases: under each of its services, when it has several. */
const ModuleUseCases = ({
  module,
  current,
  diff,
  onUseCase,
  onSelectService,
  bare = false,
}: {
  module: ManagerModule;
  /** Leaves out the module's title, where the panel already gives it. */
  bare?: boolean;
  current?: UseCase | undefined;
  diff?: SystemDiff | undefined;
  onUseCase: (manager: string, operation: string) => void;
  /** Selects a service, from its title. */
  onSelectService?: ((id: string) => void) | undefined;
}) => (
  <div className="group">
    {module.framed && !bare ? <h3>{module.title}</h3> : null}
    {module.services.map((service) => (
      <div key={service.id} className={module.framed ? "module-service" : ""}>
        {module.framed ? (
          <h4>
            {onSelectService ? (
              <button type="button" className="link" onClick={() => onSelectService(service.id)}>
                {serviceTitle(service)}
              </button>
            ) : (
              serviceTitle(service)
            )}
          </h4>
        ) : (
          <h3>{serviceTitle(service)}</h3>
        )}
        <OperationButtons service={service} current={current} diff={diff} onUseCase={onUseCase} />
      </div>
    ))}
  </div>
);

const OperationButtons = ({
  service,
  current,
  diff,
  onUseCase,
}: {
  service: Service;
  current?: UseCase | undefined;
  diff?: SystemDiff | undefined;
  onUseCase: (manager: string, operation: string) => void;
}) => (
  <div className="operations">
    {service.operations.map((operation) => {
      const change = useCaseChange(service, operation.name, diff);
      return (
        <button
          key={operation.name}
          type="button"
          className={
            current?.manager === service.id && current.operation === operation.name ? "active" : ""
          }
          onClick={() => onUseCase(service.id, operation.name)}
          title={change ? `${operation.signature}\n(${change})` : operation.signature}
        >
          {operation.name}
          {change && (
            <>
              {" "}
              <ChangeBadge change={change} />
            </>
          )}
        </button>
      );
    })}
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
  changedFiles,
}: {
  map: SystemMap;
  manager: Service;
  operation: string;
  highlight: Highlight;
  chosen: ReadonlyMap<string, string>;
  onChoose: (service: string, implementation: string | undefined) => void;
  onClear: () => void;
  onOpenType: (type: string) => void;
  /** When comparing: the files that changed, to mark the steps in them. */
  changedFiles?: ReadonlySet<string> | undefined;
}) => {
  const contract = manager.operations.find((each) => each.name === operation);
  const lines: ReadonlyArray<ChainLine> = highlight.lines;
  return (
    <div className="panel">
      <div className="panel-title">
        <h2>
          {managerPath(manager).join(" › ")}: {operation}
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
            {changedFiles?.has(line.file) && (
              <>
                {" "}
                <ChangeBadge change="changed" />
              </>
            )}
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
  diff,
  onUseCase,
  onSelect,
  onOpenType,
  onOpenFile,
  onShowTable,
}: {
  /** With what was removed, when comparing. */
  map: SystemMap;
  id: string;
  diff?: SystemDiff | undefined;
  onUseCase: (manager: string, operation: string) => void;
  /** Selects another box: a module's service, or a service's module. */
  onSelect: (id: string) => void;
  onOpenType: (type: string) => void;
  onOpenFile: (path: string) => void;
  /** Shows a table in the Schema tab. */
  onShowTable: (table: string) => void;
}) => {
  const change = (key: string) => diff?.changes[key];
  const designed = diff?.base.kind === "design" ? diff.base.design : undefined;
  /** What the design says about an item. */
  const note = (key: string) => {
    const text = designed?.notes[key];
    return text ? <p className="design-note">{text}</p> : null;
  };
  /** The changed files behind an item, with their diffs a click away. */
  const files = (paths: ReadonlySet<string> | ((path: string) => boolean)) => {
    const changed = diff && !designed ? changedAmong(diff, paths) : [];
    return changed.length > 0 ? (
      <>
        <h3>Changed files</h3>
        <ChangedFiles files={changed} onOpen={onOpenFile} />
      </>
    ) : null;
  };
  const service = map.services.find((each) => each.id === id);
  const client = map.clients.find((each) => each.id === id);
  const table = map.schema.tables.find((each) => each.id === id);
  const schema = schemaOfNode(id);
  const module = moduleOfNode(id);

  if (module !== undefined) {
    const found = managerModules(map.services).find((each) => each.module === module);
    const services = found?.services ?? [];
    const kind = services[0]?.kind ?? "manager";
    return (
      <div className="panel">
        <span className={`chip ${kind}`}>«{stereotype[kind]}»</span>
        <h2>
          {moduleTitle(module)}{" "}
          <ChangeBadge change={moduleChange(services.map((each) => change(each.id)))} />
        </h2>
        <p className="muted">
          {kind === "manager"
            ? `A manager module of ${services.length} services, one for each family of use cases.`
            : `A module of ${services.length} services, each over its own part of the module's resources.`}
        </p>
        <h3>Services</h3>
        <ul className="plain">
          {services.map((service) => (
            <li key={service.id} className={change(service.id) === "removed" ? "removed" : ""}>
              <ChangeBadge change={change(service.id)} />{" "}
              <button type="button" className="link strong" onClick={() => onSelect(service.id)}>
                {serviceTitle(service)}
              </button>{" "}
              <span className="muted">{service.className}</span>
              {note(service.id)}
            </li>
          ))}
        </ul>
        {found && (
          <>
            <h3>Use cases</h3>
            <ModuleUseCases
              module={found}
              diff={diff}
              onUseCase={onUseCase}
              onSelectService={onSelect}
              bare
            />
          </>
        )}
      </div>
    );
  }

  if (schema !== undefined) {
    const tables = tablesIn(map, schema).sort((a, b) => a.name.localeCompare(b.name));
    const owners = schemaOwners(map, schema);
    // Foreign keys between this schema and another, either way.
    const schemaOfTable = new Map(map.schema.tables.map((each) => [each.id, schemaName(each)]));
    const nameOf = (tableId: string) =>
      map.schema.tables.find((each) => each.id === tableId)?.name ?? tableId;
    const crossing = map.schema.tables.flatMap((each) =>
      each.columns.flatMap((column) => {
        const target = column.references && schemaOfTable.get(column.references.table);
        if (!column.references || !target || target === schemaName(each)) return [];
        if (schemaName(each) !== schema && target !== schema) return [];
        return [
          `${schemaName(each)}.${each.name}.${column.name} → ${target}.${nameOf(column.references.table)}.${column.references.column}`,
        ];
      }),
    );
    const schemaChange = diff ? schemaChanges(map.schema.tables, diff.changes)[id] : undefined;
    return (
      <div className="panel">
        <span className="chip resource">«{stereotype.resource}»</span>
        <h2>
          {schema} <ChangeBadge change={schemaChange} />
        </h2>
        <h3>Owned by</h3>
        <p>{owners.length > 0 ? owners.map(spaced).join(", ") : "No ResourceAccess reaches it."}</p>
        <h3>Tables</h3>
        <ul className="plain">
          {tables.map((each) => (
            <li key={each.id} className={change(each.id) === "removed" ? "removed" : ""}>
              <ChangeBadge change={change(each.id)} />{" "}
              <button type="button" className="link" onClick={() => onShowTable(each.id)}>
                {each.name}
              </button>{" "}
              <span className="muted">
                {each.columns.length} {each.columns.length === 1 ? "column" : "columns"}
              </span>
              {note(each.id)}
            </li>
          ))}
        </ul>
        {crossing.length > 0 && (
          <>
            <h3>Foreign keys to other schemas</h3>
            <ul className="plain">
              {crossing.map((key) => (
                <li key={key}>
                  <code>{key}</code>
                </li>
              ))}
            </ul>
          </>
        )}
        {files(new Set(tables.map((each) => each.file)))}
      </div>
    );
  }

  if (service) {
    return (
      <div className="panel">
        <span className={`chip ${service.kind}`}>«{stereotype[service.kind]}»</span>
        {inModule(service) && (
          <div className="module-line">
            <button
              type="button"
              className="link"
              onClick={() => onSelect(moduleNodeId(moduleOf(service) ?? ""))}
            >
              {moduleTitle(moduleOf(service) ?? "")}
            </button>{" "}
            <span className="muted">module ›</span>
          </div>
        )}
        <h2>
          {serviceTitle(service)} <ChangeBadge change={change(service.id)} />
        </h2>
        {inModule(service) && <div className="muted">{service.className}</div>}
        <div className="where">{service.id}</div>
        {!designed || service.file !== designed.file ? (
          <div className="where">{where(service)}</div>
        ) : null}
        {note(service.id)}
        {service.kind === "manager" && (
          <>
            <h3>Use cases</h3>
            <OperationButtons service={service} diff={diff} onUseCase={onUseCase} />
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
          {operationsWithRemoved(service, diff).map((operation) => {
            const key = `${service.id}#${operation.name}`;
            const before =
              change(key) === "changed"
                ? diff?.baseMap.services
                    .find((each) => each.id === service.id)
                    ?.operations.find((each) => each.name === operation.name)
                : undefined;
            return (
              <li key={operation.name} className={change(key) === "removed" ? "removed" : ""}>
                <ChangeBadge change={change(key)} />{" "}
                <code>
                  <Linked
                    text={operation.signature}
                    references={operation.references}
                    onOpen={onOpenType}
                  />
                </code>
                {before && (
                  <div className="was">
                    was <code>{before.signature}</code>
                  </div>
                )}
                {note(key)}
              </li>
            );
          })}
        </ul>
        <h3>Implementations</h3>
        <ul className="plain">
          {service.implementations.map((implementation) => (
            <li key={implementation.name}>
              <ChangeBadge change={change(`${service.id}@${implementation.name}`)} />{" "}
              {implementation.type ? (
                <button
                  type="button"
                  className="link strong"
                  title="Open its code"
                  onClick={() => onOpenType(implementation.type ?? "")}
                >
                  {implementation.name}
                </button>
              ) : (
                <strong>{implementation.name}</strong>
              )}{" "}
              <span className="muted">({implementation.style})</span>
              {(() => {
                const changed = implementation.operations
                  .filter((each) => change(`${service.id}@${implementation.name}#${each.name}`))
                  .map((each) => each.name);
                return changed.length > 0 ? (
                  <div className="changed-operations">
                    {designed ? "To build or change" : "Code changed"}: {changed.join(", ")}
                  </div>
                ) : null;
              })()}
              {implementation.style !== "design" && (
                <div className="where">{where(implementation)}</div>
              )}
            </li>
          ))}
          {service.implementations.length === 0 && <li className="muted">None found.</li>}
        </ul>
        {files(
          new Set([
            ...serviceFiles(service),
            ...[...(diff?.baseMap.services ?? [])]
              .filter((each) => each.id === service.id)
              .flatMap((each) => [...serviceFiles(each)]),
          ]),
        )}
      </div>
    );
  }
  if (client) {
    return (
      <div className="panel">
        <span className="chip client">«Client»</span>
        <h2>
          {client.name} <ChangeBadge change={change(client.id)} />
        </h2>
        <div className="where">{client.dir}</div>
        {note(client.id)}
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
        {files((path) => path.startsWith(`${client.dir}/`))}
      </div>
    );
  }
  if (table) {
    return (
      <div className="panel">
        <span className="chip resource">«Table»</span>
        <h2>
          {table.name} <ChangeBadge change={change(table.id)} />
        </h2>
        <div className="where">
          in schema{" "}
          <button
            type="button"
            className="link"
            onClick={() => onShowTable(schemaNodeId(schemaName(table)))}
          >
            {schemaName(table)}
          </button>
        </div>
        {tableSource(map, table) && (
          <button
            type="button"
            className="link"
            onClick={() => onOpenType(tableSource(map, table)?.id ?? "")}
          >
            View code
          </button>
        )}
        <div className="where">{where(table)}</div>
        {note(table.id)}
        <ul className="plain">
          {withRemovedColumns(table, diff).columns.map((column) => (
            <li
              key={column.name}
              className={change(`${table.id}.${column.name}`) === "removed" ? "removed" : ""}
            >
              <ChangeBadge change={change(`${table.id}.${column.name}`)} />{" "}
              <code>{column.name}</code> {column.type}
              {column.primaryKey ? ", primary key" : column.notNull ? ", not null" : ""}
              {column.enumValues ? `, one of ${column.enumValues.join(", ")}` : ""}
              {column.references
                ? `, refers to ${column.references.table.split("/").pop()}.${column.references.column}`
                : ""}
              {note(`${table.id}.${column.name}`)}
            </li>
          ))}
        </ul>
        {files(new Set([table.file]))}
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
