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
import { type BoxKind, stereotype } from "./graph";
import { boxHeight, boxWidth } from "./layout";

export type BoxData = {
  kind: BoxKind;
  title: string;
  dimmed: boolean;
  selected: boolean;
  change?: Change | undefined;
  /** Drawn from a design: what is added isn't built yet. */
  proposed?: boolean | undefined;
};
export type BoxNode = Node<BoxData, "box">;
export type TableNodeData = {
  table: Table;
  dimmed: boolean;
  change?: Change | undefined;
  proposed?: boolean | undefined;
  /** Column name → its change. */
  columns?: ReadonlyMap<string, Change>;
};
export type TableNode = Node<TableNodeData, "table">;
export type CallEdgeData = {
  queued: boolean;
  labels: ReadonlyArray<string>;
  dimmed: boolean;
  around: boolean;
  change?: Change | undefined;
};
export type CallEdge = Edge<CallEdgeData, "call">;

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
      className={className(`box ${data.kind}`, data)}
      style={{ width: boxWidth, height: boxHeight }}
    >
      <span className="stereotype">«{stereotype[data.kind]}»</span>
      <span className="title">{data.title}</span>
      <ChangeBadge change={data.change} corner />
      <Handles />
    </div>
  );
};

/** A table and its columns. */
export const TableView = ({ data }: NodeProps<TableNode>) => (
  <div className={className("table-node", data)}>
    <div className="table-head">
      <span className="stereotype">«Table»</span>
      <span className="title">{data.table.name}</span>
      <span className="owner">{data.table.package}</span>
      <ChangeBadge change={data.change} corner />
    </div>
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
  const [path, labelX, labelY] = data?.around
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
}: EdgeProps) => {
  const [path, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  });
  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} className="direct" />
      {label && (
        <EdgeLabelRenderer>
          <div
            className="edge-label"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
};

export const nodeTypes = { box: BoxView, table: TableView };
export const edgeTypes = { call: CallEdgeView, key: KeyEdgeView };
