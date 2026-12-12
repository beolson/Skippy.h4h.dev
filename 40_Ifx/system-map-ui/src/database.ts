import { MarkerType } from "@xyflow/react";
import type { Change, SystemDiff, SystemMap, Table } from "@h4hkit/system-map/model";
import { schemaChanges, schemaName, schemaNodeId, schemaOwners } from "./graph";
import type { FrameNode, KeyEdge, SchemaNode, TableNode } from "./nodes";

/** The Schema tab's two views: every table, framed by its schema, or the schemas alone. */
export type DatabaseView = "tables" | "schemas";

/** A table with the columns the base had and it no longer does, after its own. */
export const withRemovedColumns = (table: Table, diff: SystemDiff | undefined): Table => {
  const before = diff?.baseMap.schema.tables.find((each) => each.id === table.id);
  const gone = before?.columns.filter(
    (column) => !table.columns.some((each) => each.name === column.name),
  );
  return gone && gone.length > 0 ? { ...table, columns: [...table.columns, ...gone] } : table;
};

const keyArrow = { type: MarkerType.ArrowClosed, width: 18, height: 18, color: "#111" };

// Estimated sizes, for the first layout: React Flow measures nodes only after they render. Once it
// has, the tables are laid out again with their measured sizes (`sizes`).
const tableWidth = 340;
/** A column with badges (PK, not null, …) takes a second line. */
const tableHeight = (table: Table) =>
  70 +
  table.columns.reduce(
    (sum, column) =>
      sum +
      (column.primaryKey ||
      column.references ||
      column.unique ||
      column.notNull ||
      column.hasDefault
        ? 40
        : 28),
    0,
  );
const gap = 64;
const framePadding = { top: 64, side: 24, bottom: 24 };
const rowWidth = 2400;

/** The schemas and their tables, each list sorted by name. */
const bySchema = (tables: ReadonlyArray<Table>) => {
  const groups = new Map<string, Array<Table>>();
  for (const table of tables) {
    const list = groups.get(schemaName(table)) ?? [];
    list.push(table);
    groups.set(schemaName(table), list);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([schema, list]) => ({
      schema,
      tables: list.sort((a, b) => a.name.localeCompare(b.name)),
    }));
};

/** Places boxes of known size left to right, starting a new row past `rowWidth`. */
const flowRows = (sizes: ReadonlyArray<{ width: number; height: number }>) => {
  const positions: Array<{ x: number; y: number }> = [];
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  for (const size of sizes) {
    if (x > 0 && x + size.width > rowWidth) {
      x = 0;
      y += rowHeight + gap * 2;
      rowHeight = 0;
    }
    positions.push({ x, y });
    x += size.width + gap * 2;
    rowHeight = Math.max(rowHeight, size.height);
  }
  return positions;
};

/**
 * With a box selected, its direct relationships: the edges at it are lit, and every other box
 * and edge is dimmed except the boxes at the far end of those edges.
 */
const focus = <N extends { id: string; type?: string; data: { dimmed: boolean } }>(
  nodes: Array<N>,
  edges: Array<KeyEdge>,
  selected: string | undefined,
): { nodes: Array<N>; edges: Array<KeyEdge> } => {
  if (!selected || !nodes.some((node) => node.id === selected && node.type !== "frame")) {
    return { nodes, edges };
  }
  const touches = (edge: KeyEdge) => edge.source === selected || edge.target === selected;
  const near = new Set([selected]);
  for (const edge of edges.filter(touches)) {
    near.add(edge.source);
    near.add(edge.target);
  }
  return {
    nodes: nodes.map((node) =>
      // Frames stay as they are: they hold the tables, not the relationships.
      node.type === "frame"
        ? node
        : { ...node, data: { ...node.data, dimmed: !near.has(node.id) } },
    ),
    edges: edges.map((edge) => ({
      ...edge,
      zIndex: touches(edge) ? 2 : 1,
      data: { ...edge.data, dimmed: !touches(edge), lit: touches(edge) },
    })),
  };
};

/** Measured sizes of boxes, by node id. */
export type Sizes = ReadonlyMap<string, { readonly width: number; readonly height: number }>;

/**
 * The whole database, or only its schemas. `map` is the version drawn (with what a comparison
 * removed added back); `diff` marks what changed.
 */
export const databaseFlow = (
  map: SystemMap,
  diff: SystemDiff | undefined,
  view: DatabaseView,
  selected: string | undefined,
  sizes?: Sizes,
) => {
  const widthOf = (table: Table) => sizes?.get(table.id)?.width ?? tableWidth;
  const heightOf = (table: Table) => sizes?.get(table.id)?.height ?? tableHeight(table);
  const changes = diff?.changes ?? {};
  const proposed = diff?.base.kind === "design";
  const schemaChange = schemaChanges(map.schema.tables, changes);
  const groups = bySchema(map.schema.tables);
  const schemaData = (schema: string) => ({
    schema,
    owners: schemaOwners(map, schema),
    dimmed: false,
    selected: selected === schemaNodeId(schema),
    change: schemaChange[schemaNodeId(schema)],
    proposed,
  });

  if (view === "schemas") {
    const sizes = groups.map(({ tables }) => ({
      width: 360,
      height: 80 + 25 * tables.length,
    }));
    const positions = flowRows(sizes);
    const nodes: Array<SchemaNode> = groups.map(({ schema, tables }, index) => ({
      id: schemaNodeId(schema),
      type: "schema",
      position: positions[index] ?? { x: 0, y: 0 },
      data: {
        ...schemaData(schema),
        tables: tables.map((table) => ({ name: table.name, change: changes[table.id] })),
      },
    }));
    // One edge for each pair of schemas a foreign key crosses, listing the keys.
    const schemaOf = new Map(map.schema.tables.map((table) => [table.id, schemaName(table)]));
    const crossing = new Map<string, { source: string; target: string; keys: Array<string> }>();
    for (const table of map.schema.tables) {
      for (const column of table.columns) {
        const target = column.references && schemaOf.get(column.references.table);
        if (!target || target === schemaName(table)) continue;
        const key = `${schemaName(table)}→${target}`;
        const entry = crossing.get(key) ?? {
          source: schemaNodeId(schemaName(table)),
          target: schemaNodeId(target),
          keys: [],
        };
        entry.keys.push(`${table.name}.${column.name}`);
        crossing.set(key, entry);
      }
    }
    const edges: Array<KeyEdge> = [...crossing.entries()].map(([id, edge]) => ({
      id,
      type: "key",
      source: edge.source,
      target: edge.target,
      sourceHandle: "s-right",
      targetHandle: "t-left",
      // The keys themselves are listed in the schema's details, where they have room.
      label: edge.keys.length === 1 ? edge.keys[0] : `${edge.keys.length} foreign keys`,
      markerEnd: keyArrow,
      data: {},
    }));
    return focus(nodes, edges, selected);
  }

  // Every table, inside a frame for its schema.
  const frames = groups.map(({ schema, tables }) => {
    const columns = tables.length <= 2 ? Math.max(tables.length, 1) : tables.length <= 6 ? 2 : 3;
    const rows: Array<Array<Table>> = [];
    tables.forEach((table, index) => {
      const row = Math.floor(index / columns);
      (rows[row] ??= []).push(table);
    });
    const rowHeights = rows.map((row) => Math.max(...row.map(heightOf)));
    // Each grid column is as wide as its widest table.
    const columnWidths = Array.from({ length: columns }, (_, column) =>
      Math.max(0, ...rows.map((row) => (row[column] ? widthOf(row[column]) : 0))),
    );
    const columnX = columnWidths.map(
      (_, column) =>
        framePadding.side +
        columnWidths.slice(0, column).reduce((sum, width) => sum + width + gap, 0),
    );
    const inner = new Map<string, { x: number; y: number }>();
    let y = framePadding.top;
    rows.forEach((row, rowIndex) => {
      row.forEach((table, column) => {
        inner.set(table.id, { x: columnX[column] ?? framePadding.side, y });
      });
      y += (rowHeights[rowIndex] ?? 0) + gap;
    });
    return {
      schema,
      tables,
      inner,
      width:
        framePadding.side * 2 +
        columnWidths.reduce((sum, width) => sum + width, 0) +
        (columns - 1) * gap,
      height: y - gap + framePadding.bottom,
    };
  });
  const positions = flowRows(frames);
  const nodes: Array<FrameNode | TableNode> = frames.flatMap((frame, index) => [
    {
      id: schemaNodeId(frame.schema),
      type: "frame" as const,
      position: positions[index] ?? { x: 0, y: 0 },
      // A size of its own, not a style, so it can grow when a table is dragged past its edge.
      width: frame.width,
      height: frame.height,
      data: schemaData(frame.schema),
    },
    ...frame.tables.map((table) => {
      const shown = withRemovedColumns(table, diff);
      return {
        id: table.id,
        type: "table" as const,
        parentId: schemaNodeId(frame.schema),
        // Dragged past the frame's edge, a table takes the frame with it: the frame grows.
        expandParent: true,
        position: frame.inner.get(table.id) ?? { x: 0, y: 0 },
        data: {
          table: shown,
          proposed,
          dimmed: false,
          selected: selected === table.id,
          change: changes[table.id],
          columns: new Map(
            shown.columns.flatMap((column): Array<[string, Change]> => {
              const change = changes[`${table.id}.${column.name}`];
              return change ? [[column.name, change]] : [];
            }),
          ),
        },
      };
    }),
  ]);
  const edges: Array<KeyEdge> = map.schema.tables.flatMap((table) =>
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
        markerEnd: keyArrow,
        zIndex: 1,
        data: {},
      })),
  );
  return focus(nodes, edges, selected);
};
