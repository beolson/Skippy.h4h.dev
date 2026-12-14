import {
  BaseEdge,
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  getSmoothStepPath,
  getStraightPath,
  Handle,
  type Node,
  type NodeProps,
  Position,
} from "@xyflow/react";
import type { Change, Table } from "@h4hkit/system-map/model";
import { ChevronsDownUp, ChevronsUpDown } from "lucide-react";
import { createContext, type MouseEvent, useContext } from "react";
import { type BoxKind, stereotype } from "./graph";
import { boxHeight, boxWidth } from "./layout";
import { pathOf, type Point, pointAlong } from "./routing";

export type BoxData = {
  kind: BoxKind;
  title: string;
  /** A closed module, by name: one box for all its services. */
  module?: string | undefined;
  dimmed: boolean;
  selected: boolean;
  change?: Change | undefined;
  /** Drawn from a design: what is added isn't built yet. */
  proposed?: boolean | undefined;
};
export type BoxNode = Node<BoxData, "box">;
export type TableNodeData = {
  table: Table;
  /** Drawn with its columns; closed, it is its name alone. */
  open?: boolean;
  dimmed: boolean;
  selected?: boolean;
  change?: Change | undefined;
  proposed?: boolean | undefined;
  /** Column name → its change. */
  columns?: ReadonlyMap<string, Change>;
};
export type TableNode = Node<TableNodeData, "table">;
/** A database schema: a frame around its tables, or a box that lists them. */
export type SchemaNodeData = {
  schema: string;
  /** The ResourceAccess services that own it. */
  owners: ReadonlyArray<string>;
  /** Its tables, each with its change; drawn in the box, not in a frame. */
  tables?: ReadonlyArray<{ name: string; change?: Change | undefined }>;
  dimmed: boolean;
  selected: boolean;
  change?: Change | undefined;
  proposed?: boolean | undefined;
};
export type FrameNode = Node<SchemaNodeData, "frame">;
export type FrameToggleNode = Node<{ schema: string; dimmed: boolean }, "frameToggle">;
/** A module drawn around its services, in the Services view. */
export type ModuleNodeData = {
  title: string;
  /** The module's name: `account-manager`. */
  module: string;
  /** Its services' kind, for the stereotype: «Manager», «Resource Access». */
  kind: BoxKind;
  dimmed: boolean;
  selected: boolean;
  change?: Change | undefined;
  proposed?: boolean | undefined;
};
export type ModuleNode = Node<ModuleNodeData, "module">;
/**
 * A module's title, a node of its own inside the frame's head: drawn above the arrows that cross
 * the head into the services, so they pass under it rather than over it.
 */
export type ModuleTitleNode = Node<ModuleNodeData, "moduleTitle">;
export type SchemaNode = Node<SchemaNodeData, "schema">;
export type CallEdgeData = {
  queued: boolean;
  labels: ReadonlyArray<string>;
  dimmed: boolean;
  around: boolean;
  change?: Change | undefined;
  /** Every side each end may use; the router picks among them. */
  sides?: { source: ReadonlyArray<string>; target: ReadonlyArray<string> } | undefined;
  /** The route libavoid found, once it has; until then the edge is drawn straight. */
  route?: ReadonlyArray<Point> | undefined;
};
export type CallEdge = Edge<CallEdgeData, "call">;
export type KeyEdgeData = {
  dimmed?: boolean;
  /** Lit up because a table at one of its ends is selected. */
  lit?: boolean;
  route?: ReadonlyArray<Point> | undefined;
};
export type KeyEdge = Edge<KeyEdgeData, "key">;

const sides = [
  ["top", Position.Top],
  ["bottom", Position.Bottom],
  ["left", Position.Left],
  ["right", Position.Right],
] as const;

/** Invisible connection points on every side, so the layout can pick where edges attach. */
const Handles = () => (
  <>
    {sides.map(([side, position]) => (
      <Handle
        key={`s-${side}`}
        id={`s-${side}`}
        type="source"
        position={position}
        className="handle"
      />
    ))}
    {sides.map(([side, position]) => (
      <Handle
        key={`t-${side}`}
        id={`t-${side}`}
        type="target"
        position={position}
        className="handle"
      />
    ))}
  </>
);

const className = (
  base: string,
  data: {
    dimmed: boolean;
    selected?: boolean;
    change?: Change | undefined;
    proposed?: boolean | undefined;
  },
) =>
  [
    base,
    data.dimmed ? "dimmed" : "",
    data.selected ? "selected" : "",
    data.change ? `change-${data.change}` : "",
    data.proposed && data.change === "added" ? "proposed" : "",
  ]
    .filter(Boolean)
    .join(" ");

const changeSymbol: Record<Change, string> = { added: "+", changed: "•", removed: "−" };
const changeTitle: Record<Change, string> = {
  added: "Added",
  changed: "Changed",
  removed: "Removed",
};

/** A marker for what changed, or what a design changes: + added, • changed, − removed. */
export const ChangeBadge = ({
  change,
  corner = false,
}: {
  change: Change | undefined;
  corner?: boolean;
}) =>
  change ? (
    <span
      className={`change-badge ${change}${corner ? " corner" : ""}`}
      title={changeTitle[change]}
      aria-label={changeTitle[change]}
    >
      {changeSymbol[change]}
    </span>
  ) : null;

/**
 * Opens or closes a box, given to the diagram's boxes by the app: a module, by name; a schema, by
 * its `schemaNodeId`; a table, by id.
 */
export const ToggleModule = createContext<(module: string) => void>(() => undefined);

/** The button that opens a closed module, or closes an open one. */
const ModuleToggle = ({
  module,
  open,
  what = "module",
}: {
  module: string;
  open: boolean;
  what?: string;
}) => {
  const toggle = useContext(ToggleModule);
  const label = open ? `Close ${what}` : `Open ${what}`;
  const Icon = open ? ChevronsDownUp : ChevronsUpDown;
  return (
    <button
      type="button"
      className="module-toggle nodrag nopan"
      title={label}
      aria-label={label}
      onClick={(event: MouseEvent) => {
        // Not a click on the box: it would select it too.
        event.stopPropagation();
        toggle(module);
      }}
      onDoubleClick={(event: MouseEvent) => event.stopPropagation()}
    >
      <Icon size={14} />
    </button>
  );
};

/** A stereotyped box: «Manager» over its name, colored by kind. */
export const BoxView = ({ data }: NodeProps<BoxNode>) => {
  if (data.kind === "resource") {
    return (
      <div
        className={className("cylinder", data)}
        style={{ width: boxWidth, height: boxHeight + 10 }}
      >
        <svg
          width={boxWidth}
          height={boxHeight + 10}
          viewBox={`0 0 ${boxWidth} ${boxHeight + 10}`}
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="resource-fill" x1="0" x2="1">
              <stop offset="0" stopColor="#b3f0fa" />
              <stop offset="1" stopColor="#47cde8" />
            </linearGradient>
          </defs>
          <path
            d={`M1 11 A ${boxWidth / 2 - 1} 10 0 0 1 ${boxWidth - 1} 11 V ${boxHeight - 1} A ${boxWidth / 2 - 1} 10 0 0 1 1 ${boxHeight - 1} Z`}
            fill="url(#resource-fill)"
            stroke="#2b8ea3"
            strokeWidth="1.5"
          />
          <ellipse
            cx={boxWidth / 2}
            cy="11"
            rx={boxWidth / 2 - 1}
            ry="10"
            fill="#c9f5fc"
            stroke="#2b8ea3"
            strokeWidth="1.5"
          />
        </svg>
        <div className="label">
          <span className="stereotype">«{stereotype.resource}»</span>
          <span className="title plain">{data.title}</span>
        </div>
        <ChangeBadge change={data.change} corner />
        <Handles />
      </div>
    );
  }
  return (
    <div
      className={`${className(`box ${data.kind}`, data)}${data.module ? " closed-module" : ""}`}
      style={{ width: boxWidth, height: boxHeight }}
    >
      <span className="stereotype">«{stereotype[data.kind]}»</span>
      <span className="title">{data.title}</span>
      <ChangeBadge change={data.change} corner />
      {data.module !== undefined && <ModuleToggle module={data.module} open={false} />}
      <Handles />
    </div>
  );
};

const owned = (owners: ReadonlyArray<string>) =>
  owners.length > 0 ? owners.join(", ") : "no ResourceAccess reaches it";

/** A schema drawn around its tables, in the whole-database view. */
export const FrameView = ({ data }: NodeProps<FrameNode>) => (
  <div className={className("schema-frame", data)}>
    <div className="frame-head">
      <span className="stereotype">«Schema»</span> <span className="title">{data.schema}</span>
      <span className="owner">{owned(data.owners)}</span>
      <ChangeBadge change={data.change} corner />
    </div>
  </div>
);

/**
 * The button that closes an open schema: a node of its own in the frame's head, above the arrows
 * that cross the head, as a module's title is.
 */
export const FrameToggleView = ({ data }: NodeProps<FrameToggleNode>) => (
  <div className="frame-toggle">
    <ModuleToggle module={`schema:${data.schema}`} open what="schema" />
  </div>
);

/** A module drawn around its services: its stereotype and name over them. */
export const ModuleView = ({ data }: NodeProps<ModuleNode>) => (
  <div className={`${className("module-frame", data)} kind-${data.kind}`}>
    <div className="module-head">
      <ChangeBadge change={data.change} corner />
    </div>
  </div>
);

/** The title in a module's head, over the arrows. */
export const ModuleTitleView = ({ data }: NodeProps<ModuleTitleNode>) => (
  <div className={`module-title kind-${data.kind}${data.dimmed ? " dimmed" : ""}`}>
    <span className={data.change === "removed" ? "change-removed" : ""}>
      <span className="stereotype">«{stereotype[data.kind]}»</span>{" "}
      <span className="title">{data.title}</span>
    </span>
    <ModuleToggle module={data.module} open />
  </div>
);

/** A schema and the names of its tables, in the schemas-only view. */
export const SchemaView = ({ data }: NodeProps<SchemaNode>) => (
  <div className={className("table-node schema-node", data)}>
    <div className="table-head">
      <span className="stereotype">«Schema»</span>
      <span className="title">{data.schema}</span>
      <span className="owner">{owned(data.owners)}</span>
      <ChangeBadge change={data.change} corner />
      <ModuleToggle module={`schema:${data.schema}`} open={false} what="schema" />
    </div>
    <ul>
      {(data.tables ?? []).map((table) => (
        <li key={table.name} className={table.change ? `change-${table.change}` : ""}>
          <span className="column-name">
            <ChangeBadge change={table.change} /> {table.name}
          </span>
        </li>
      ))}
    </ul>
    <Handles />
  </div>
);

/** A table and its columns. */
export const TableView = ({ data }: NodeProps<TableNode>) => (
  <div className={className("table-node", data)}>
    <div className="table-head">
      <span className="stereotype">«Table»</span>
      <span className="title">{data.table.name}</span>
      <span className="owner">{data.table.package}</span>
      <ChangeBadge change={data.change} corner />
      <ModuleToggle module={data.table.id} open={data.open ?? false} what="table" />
    </div>
    {data.open && (
      <ul>
        {data.table.columns.map((column) => (
          <li
            key={column.name}
            className={
              data.columns?.get(column.name) ? `change-${data.columns.get(column.name)}` : ""
            }
          >
            <span className="column-name">
              <ChangeBadge change={data.columns?.get(column.name)} /> {column.name}
            </span>
            <span className="column-type">
              {column.type}
              {column.enumValues ? ` (${column.enumValues.join(" | ")})` : ""}
            </span>
            <span className="badges">
              {column.primaryKey && <span className="badge pk">PK</span>}
              {column.references && <span className="badge fk">FK</span>}
              {column.unique && !column.primaryKey && <span className="badge">unique</span>}
              {column.notNull && !column.primaryKey && <span className="badge">not null</span>}
              {column.hasDefault && <span className="badge">default</span>}
            </span>
          </li>
        ))}
      </ul>
    )}
    <Handles />
  </div>
);

/**
 * A straight edge whose label sits nearer its source than its middle, so labels on edges that
 * meet at one box don't pile up there.
 */
const straightPath = (sourceX: number, sourceY: number, targetX: number, targetY: number) => {
  const [path] = getStraightPath({ sourceX, sourceY, targetX, targetY });
  const at = 0.38;
  return [path, sourceX + (targetX - sourceX) * at, sourceY + (targetY - sourceY) * at] as const;
};

/** A call: a solid black arrow, or dashed grey when queued, with its numbered operations. */
export const CallEdgeView = ({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  markerEnd,
}: EdgeProps<CallEdge>) => {
  const routed = data?.route;
  const [path, labelX, labelY] = routed
    ? ([pathOf(routed), pointAlong(routed, 0.38).x, pointAlong(routed, 0.38).y] as const)
    : data?.around
      ? getSmoothStepPath({
          sourceX,
          sourceY,
          targetX,
          targetY,
          sourcePosition,
          targetPosition,
          offset: 36,
          borderRadius: 10,
        })
      : straightPath(sourceX, sourceY, targetX, targetY);
  const labels = data?.labels ?? [];
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        className={[
          data?.queued ? "queued" : "direct",
          data?.dimmed ? "dimmed" : "",
          data?.change ? `change-${data.change}` : "",
        ].join(" ")}
      />
      {labels.length > 0 && (
        <EdgeLabelRenderer>
          <div
            className={`edge-label${data?.dimmed ? " dimmed" : ""}`}
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            {labels.map((label) => (
              <div key={label}>{label}</div>
            ))}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
};

/** A foreign key between tables. */
export const KeyEdgeView = ({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  label,
  data,
}: EdgeProps<KeyEdge>) => {
  const routed = data?.route;
  const [path, labelX, labelY] = routed
    ? ([pathOf(routed), pointAlong(routed, 0.5).x, pointAlong(routed, 0.5).y] as const)
    : getSmoothStepPath({
        sourceX,
        sourceY,
        targetX,
        targetY,
        sourcePosition,
        targetPosition,
      });
  const state = data?.dimmed ? " dimmed" : data?.lit ? " lit" : "";
  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} className={`direct${state}`} />
      {/* Named only when a table or schema at one end is selected. */}
      {label && data?.lit && (
        <EdgeLabelRenderer>
          <div
            className={`edge-label${state}`}
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
};

export const nodeTypes = {
  box: BoxView,
  table: TableView,
  frame: FrameView,
  frameToggle: FrameToggleView,
  schema: SchemaView,
  module: ModuleView,
  moduleTitle: ModuleTitleView,
};
export const edgeTypes = { call: CallEdgeView, key: KeyEdgeView };
