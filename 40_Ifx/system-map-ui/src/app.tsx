import {
  Background,
  Controls,
  type Edge,
  MarkerType,
  type Node,
  ReactFlow,
  type ReactFlowInstance,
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
import { FolderOpen, RefreshCw, TriangleAlert, X } from "lucide-react";
import {
  type ChangeEvent,
  Fragment,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppSidebar, type Tab, type UseCase } from "./app-sidebar";
import {
  type ChainLine,
  choices,
  type Graph,
  type Highlight,
  collapsedInto,
  inModule,
  moduleChange,
  type ManagerModule,
  hideKey,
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
import { databaseFlow, type Sizes, withRemovedColumns } from "./database";
import {
  ChangedFiles,
  ChangesPanel,
  changedAmong,
  DesignBanner,
  designPrefix,
  diffKey,
  serviceFiles,
  tableSource,
  union,
  useCaseChange,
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
  type FrameToggleNode,
  type ModuleNode,
  type ModuleTitleNode,
  nodeTypes,
  type SchemaNode,
  ToggleModule,
  type TableNode,
} from "./nodes";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";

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

/** React Flow reads a number as pixels: a share of the canvas is a percentage. */
const fitViewOptions = { padding: "8%" as const, maxZoom: 1.1 };

/** The node for a module's title, inside its frame. */
const moduleTitleId = (frame: string) => `${frame}#title`;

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
        module: moduleOfNode(id) ?? id,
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
            ...(node.collapsed ? { module: node.collapsed.module } : {}),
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
          // In a use case, its numbered calls; else only the selection's calls are named, so the
          // plain diagram is just its lines.
          labels: highlight
            ? (chainLabels ?? [])
            : focused.has(edge.source) || focused.has(edge.target)
              ? edge.labels
              : [],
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
    if (
      node.type === "frame" ||
      node.type === "frameToggle" ||
      node.type === "module" ||
      node.type === "moduleTitle"
    ) {
      continue;
    }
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
  /** Manager modules left out, by module name. */
  const [hiddenModules, setHiddenModules] = useState<ReadonlySet<string>>(new Set());
  /** Modules drawn open, around their services; every other module is one closed box. */
  const [expandedModules, setExpandedModules] = useState<ReadonlySet<string>>(new Set());
  const toggleExpanded = useCallback((module: string) => {
    setExpandedModules((now) => {
      const next = new Set(now);
      if (next.has(module)) next.delete(module);
      else next.add(module);
      return next;
    });
  }, []);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  /** The types opened in the source window, the last one shown; empty when it is closed. */
  const [trail, setTrail] = useState<ReadonlyArray<string>>([]);
  const openType = useCallback((type: string) => setTrail([type]), []);
  const fileInput = useRef<HTMLInputElement>(null);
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
    () => ({ hiddenModules, expandedModules }),
    [hiddenModules, expandedModules],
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
    if (table) return schemaNodeId(schemaName(table));
    // A service in a closed module lights up the module's box.
    const service = selected
      ? (all ?? shown)?.services.find((each) => each.id === selected)
      : undefined;
    return (service && collapsedInto(service, options)) ?? selected;
  }, [selected, all, shown, options]);
  const highlight = useMemo(
    () =>
      shown && current
        ? useCase(shown, current.manager, current.operation, chosen, options)
        : undefined,
    [shown, current, chosen, options],
  );
  // Re-fit when the set of boxes changes, but not for a use case or a selection.
  const flowKey = `${tab}|${[...hiddenModules].sort().join(",")}|${[...expandedModules].sort().join(",")}|${diff ? diffKey(diff.base) : ""}`;
  /** The tables' measured sizes, for the diagram they were measured in. */
  const [measured, setMeasured] = useState<{ key: string; sizes: Sizes }>();
  const sizes = measured?.key === flowKey ? measured.sizes : undefined;
  /** Changes when the boxes are laid out afresh: once on the estimates, again on measured sizes. */
  const layoutKey = `${flowKey}|${sizes ? "measured" : "estimated"}`;
  const flow = useMemo(() => {
    if (!shown || !graph) return { nodes: [], edges: [] };
    if (tab === "schema") {
      return databaseFlow(all ?? shown, diff, selected, expandedModules, hiddenModules, sizes);
    }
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
    expandedModules,
    hiddenModules,
    sizes,
  ]);

  type AnyNode =
    | BoxNode
    | TableNode
    | FrameNode
    | FrameToggleNode
    | SchemaNode
    | ModuleNode
    | ModuleTitleNode;
  const [nodes, setNodes, onNodesChange] = useNodesState<AnyNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  /** The diagram the boxes were laid out for: within it, boxes stay where they were dragged. */
  const laidOut = useRef<string>(undefined);
  /** The layout `nodes` hold: until the effect below runs, they are still the last one's. */
  const [nodesFor, setNodesFor] = useState<string>();
  useEffect(() => {
    const keep = laidOut.current === layoutKey;
    laidOut.current = layoutKey;
    setNodesFor(layoutKey);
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

  // The Schema view is laid out on estimated sizes first; once every table and schema box has
  // been measured, it is laid out again on the real ones, so no two overlap.
  useEffect(() => {
    // Sizes measured for the last layout would place a table just opened at its closed height.
    if (sizes || tab !== "schema" || nodesFor !== layoutKey) return;
    const tables = nodes.filter((node) => node.type === "table" || node.type === "schema");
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
  }, [nodes, nodesFor, layoutKey, sizes, tab, flowKey]);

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

  /** Opens the module a service is in, on the diagram, so its own box shows. */
  const reveal = (id: string) => {
    const service = (all ?? shown)?.services.find((each) => each.id === id);
    const module = service && inModule(service) ? moduleOf(service) : undefined;
    if (module === undefined || expandedModules.has(module)) return;
    setExpandedModules((now) => new Set(now).add(module));
  };
  /**
   * Shows a table, or a schema, in the Schema view: its schema opened around it, and a table
   * opened to its columns.
   */
  const showTable = (id: string) => {
    const table = (all ?? shown)?.schema.tables.find((each) => each.id === id);
    const open = table ? [schemaNodeId(schemaName(table)), table.id] : [id];
    setExpandedModules((now) => new Set([...now, ...open]));
    setTab("schema");
    setCurrent(undefined);
    setSelected(id);
  };
  /** From the sidebar: a use case or a box, with its module opened. */
  const pickUseCase = (manager: string, operation: string) => {
    // A service a comparison removed has no use case to trace: show what it was.
    if (!services.some((each) => each.id === manager)) {
      setCurrent(undefined);
      setSelected(manager);
      return;
    }
    reveal(manager);
    openUseCase(manager, operation);
  };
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
      return (
        id === module ||
        id === moduleNodeId(module) ||
        (service !== undefined && hideKey(service) === module)
      );
    };
    if (inIt(current?.manager)) setCurrent(undefined);
    if (inIt(selected)) setSelected(undefined);
  };

  const services = shown?.services ?? [];
  /** Every module, or service in none, for the sidebar: with what a comparison removed. */
  const modules = managerModules((all ?? shown)?.services ?? []);
  /** The service whose operation is the use case: a manager's, or any other service's. */
  const currentManager = current ? services.find((each) => each.id === current.manager) : undefined;

  const inspecting = Boolean(
    (map && showDiagnostics) ||
    (all && diff) ||
    (shown && tab === "services" && highlight && current && currentManager) ||
    (map && selected),
  );
  // The canvas changes size as the sidebar settles on load, and when it or the inspector opens or
  // closes: fit the diagram to its new size.
  const flowInstance = useRef<ReactFlowInstance<AnyNode, Edge>>(undefined);
  const canvas = useRef<HTMLElement>(null);
  // Each new layout (a module opened or closed, utilities shown) mounts React Flow afresh: fit it
  // once that instance is up and its boxes are measured, which its own fit can come before.
  const [readyFor, setReadyFor] = useState<string>();
  const fitted = useRef<string>(undefined);
  useEffect(() => {
    if (readyFor !== layoutKey || fitted.current === layoutKey || nodes.length === 0) return;
    if (nodes.some((node) => !node.measured?.width)) return;
    fitted.current = layoutKey;
    requestAnimationFrame(
      () => void flowInstance.current?.fitView({ ...fitViewOptions, duration: 200 }),
    );
  }, [nodes, layoutKey, readyFor]);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(
        () => void flowInstance.current?.fitView({ ...fitViewOptions, duration: 200 }),
      );
    });
    observer.observe(element);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  /** The breadcrumb's steps, each but the last one a link. */
  const crumbs = ((): Array<{ label: string; onClick?: () => void }> => {
    const root = {
      label: tab === "services" ? "Services" : "Schema",
      onClick: () => {
        setCurrent(undefined);
        setSelected(undefined);
      },
    };
    const known = all ?? shown;
    if (!known) return [root];
    if (tab === "services" && current && currentManager) {
      const module = moduleOf(currentManager);
      return [
        root,
        ...(module !== undefined && inModule(currentManager)
          ? [{ label: moduleTitle(module), onClick: () => setSelected(moduleNodeId(module)) }]
          : []),
        { label: serviceTitle(currentManager), onClick: () => setSelected(currentManager.id) },
        { label: current.operation },
      ];
    }
    if (!selected) return [root];
    const module = moduleOfNode(selected);
    if (module !== undefined) return [root, { label: moduleTitle(module) }];
    const schema = schemaOfNode(selected);
    if (schema !== undefined) return [root, { label: schema }];
    const table = known.schema.tables.find((each) => each.id === selected);
    if (table) {
      return [
        root,
        {
          label: schemaName(table),
          onClick: () => setSelected(schemaNodeId(schemaName(table))),
        },
        { label: table.name },
      ];
    }
    const service = known.services.find((each) => each.id === selected);
    if (service) {
      const at = moduleOf(service);
      return [
        root,
        ...(at !== undefined && inModule(service)
          ? [{ label: moduleTitle(at), onClick: () => setSelected(moduleNodeId(at)) }]
          : []),
        { label: serviceTitle(service) },
      ];
    }
    const client = known.clients.find((each) => each.id === selected);
    return [root, { label: client?.name ?? "Job queue" }];
  })();

  return (
    <SidebarProvider className="h-svh overflow-hidden">
      <AppSidebar
        map={all ?? shown}
        tab={tab}
        onTab={(next) => {
          setTab(next);
          setSelected(undefined);
        }}
        modules={modules}
        hiddenModules={hiddenModules}
        onToggleModule={toggleModule}
        current={current}
        onUseCase={pickUseCase}
        selected={selected}
        onSelect={(id) => {
          reveal(id);
          setSelected(id);
          setCurrent(undefined);
        }}
        diff={diff}
        onShowTable={showTable}
        comparison={
          map && !fromFile && (commitList || designs.length > 0)
            ? {
                list: commitList,
                designs,
                base,
                busy: comparing,
                onChange: (value) => {
                  setBase(value);
                  setSelected(undefined);
                },
              }
            : undefined
        }
      />
      <SidebarInset className="min-h-0 min-w-0 overflow-hidden">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-background px-4">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mr-2 h-4 self-center" />
          <Breadcrumb className="min-w-0 flex-1">
            <BreadcrumbList className="flex-nowrap">
              {crumbs.map((crumb, index) => {
                const last = index === crumbs.length - 1;
                return (
                  <Fragment key={`${index}${crumb.label}`}>
                    {index > 0 && <BreadcrumbSeparator />}
                    <BreadcrumbItem className="min-w-0">
                      {last || !crumb.onClick ? (
                        <BreadcrumbPage className="truncate">{crumb.label}</BreadcrumbPage>
                      ) : (
                        <BreadcrumbLink
                          render={<button type="button" />}
                          className="truncate"
                          onClick={crumb.onClick}
                        >
                          {crumb.label}
                        </BreadcrumbLink>
                      )}
                    </BreadcrumbItem>
                  </Fragment>
                );
              })}
            </BreadcrumbList>
          </Breadcrumb>
          {tab === "services" && current && (
            <Button variant="ghost" size="sm" onClick={() => setCurrent(undefined)}>
              <X />
              Clear use case
            </Button>
          )}
          {map && (
            <Button
              variant={showDiagnostics ? "secondary" : "ghost"}
              size="sm"
              onClick={() => setShowDiagnostics(!showDiagnostics)}
              title="What the analysis could not resolve"
            >
              <TriangleAlert />
              {map.diagnostics.length}
              <span className="hidden lg:inline">
                {map.diagnostics.length === 1 ? "diagnostic" : "diagnostics"}
              </span>
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => void load(true)}
            disabled={loading}
            title="Analyze the code again"
          >
            <RefreshCw className={loading ? "animate-spin" : ""} />
            {loading ? "Analyzing…" : "Refresh"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => fileInput.current?.click()}
            title="Open a JSON file written by system-map json"
          >
            <FolderOpen />
            Open JSON
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            onChange={(event) => void openFile(event)}
            hidden
          />
        </header>

        {diff?.base.kind === "design" && (
          <DesignBanner
            diff={diff}
            onClose={() => {
              setBase(undefined);
              setSelected(undefined);
            }}
          />
        )}

        <div className="flex min-h-0 flex-1">
          <section className="canvas" ref={canvas}>
            {error && <div className="notice">{error}</div>}
            {compareError && <div className="notice">{compareError}</div>}
            {map && (
              <ToggleModule.Provider value={toggleExpanded}>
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
                  onNodeDoubleClick={(_, node) => {
                    // Double-click opens a closed module, or closes an open one by its frame; a
                    // schema's box or frame opens and closes it, and a table its columns.
                    const module =
                      node.type === "box"
                        ? (node.data as BoxNode["data"]).module
                        : node.type === "module" || node.type === "moduleTitle"
                          ? (node.data as ModuleNode["data"]).module
                          : node.type === "schema" || node.type === "frame" || node.type === "table"
                            ? node.id
                            : undefined;
                    if (module !== undefined) toggleExpanded(module);
                  }}
                  onPaneClick={() => setSelected(undefined)}
                  nodesConnectable={false}
                  onInit={(instance) => {
                    flowInstance.current = instance;
                    setReadyFor(layoutKey);
                  }}
                  fitView
                  fitViewOptions={fitViewOptions}
                  minZoom={0.2}
                  proOptions={{ hideAttribution: true }}
                >
                  <Background gap={24} color="#e3e3e3" />
                  <Controls showInteractive={false} />
                </ReactFlow>
              </ToggleModule.Provider>
            )}
          </section>
          {inspecting && (
            <aside className="inspector">
              {map && showDiagnostics && (
                <Closable label="Close diagnostics" onClose={() => setShowDiagnostics(false)}>
                  <Diagnostics map={map} />
                </Closable>
              )}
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
                <Closable label="Close details" onClose={() => setSelected(undefined)}>
                  <Details
                    map={all ?? map}
                    id={selected}
                    diff={diff}
                    onUseCase={openUseCase}
                    onSelect={setSelected}
                    onOpenType={openType}
                    onOpenFile={setDiffFile}
                    onShowTable={showTable}
                  />
                </Closable>
              )}
            </aside>
          )}
        </div>
      </SidebarInset>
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
    </SidebarProvider>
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
        <Button
          key={operation.name}
          variant={
            current?.manager === service.id && current.operation === operation.name
              ? "default"
              : "outline"
          }
          size="xs"
          onClick={() => onUseCase(service.id, operation.name)}
          title={change ? `${operation.signature}\n(${change})` : operation.signature}
        >
          {operation.name}
          {change && <ChangeBadge change={change} />}
        </Button>
      );
    })}
  </div>
);

/** The value of the "every implementation" choice, since a select's value can't be undefined. */
const every = "every";

/** A panel of the inspector, with a button that closes it. */
const Closable = ({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
}) => (
  <div className="relative">
    <Button
      variant="ghost"
      size="icon-xs"
      className="absolute top-3 right-3 z-10"
      onClick={onClose}
      aria-label={label}
      title={label}
    >
      <X />
    </Button>
    {children}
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
        <Button variant="outline" size="sm" onClick={onClear}>
          Clear
        </Button>
      </div>
      {contract && (
        <code className="signature">
          <Linked text={contract.signature} references={contract.references} onOpen={onOpenType} />
        </code>
      )}
      {choices(map, highlight.nodes).map((choice) => (
        <label key={choice.id} className="choice">
          {choice.className}
          <Select
            value={chosen.get(choice.id) ?? every}
            onValueChange={(value: unknown) =>
              onChoose(choice.id, value === every || typeof value !== "string" ? undefined : value)
            }
          >
            <SelectTrigger size="sm" className="min-w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={every}>Every implementation</SelectItem>
              {choice.implementations.map((name) => (
                <SelectItem key={name} value={name}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      ))}
      <h3>Called by</h3>
      {highlight.callers.length === 0 ? (
        <p className="muted">Nothing in the map calls this operation.</p>
      ) : (
        <ul className="plain">
          {highlight.callers.map((caller) => (
            <li key={`${caller.text} ${where(caller)}`}>
              {caller.text}
              <div className="where">{where(caller)}</div>
            </li>
          ))}
        </ul>
      )}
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
        {service.operations.length > 0 && (
          <>
            <h3>{service.kind === "manager" ? "Use cases" : "Operations"}</h3>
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
