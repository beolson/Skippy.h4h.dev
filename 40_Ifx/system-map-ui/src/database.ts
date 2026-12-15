import { MarkerType } from "@xyflow/react";
import type { Change, SystemDiff, SystemMap, Table } from "@h4hkit/system-map/model";
import { schemaChanges, schemaName, schemaNodeId, schemaOwners } from "./graph";
import type { FrameNode, FrameToggleNode, KeyEdge, SchemaNode, TableNode } from "./nodes";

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
/** A closed table: its head alone. */
const closedTableHeight = 70;
/** A column with badges (PK, not null, …) takes a second line. */
const tableHeight = (table: Table) =>
  closedTableHeight +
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
 * The database: each schema closed, as one box listing its tables, or open, as a frame around
 * them; each table closed, as its name, or open, with its columns. `map` is the version drawn
 * (with what a comparison removed added back); `diff` marks what changed. `open` names the
 * schemas (by `schemaNodeId`) and tables (by id) drawn open, and `hidden` those left out.
 */
export const databaseFlow = (
  map: SystemMap,
  diff: SystemDiff | undefined,
  selected: string | undefined,
  open: ReadonlySet<string>,
  hidden: ReadonlySet<string>,
  sizes?: Sizes,
) => {
  const tableOpen = (table: Table) => open.has(table.id);
  const widthOf = (table: Table) => sizes?.get(table.id)?.width ?? tableWidth;
  const heightOf = (table: Table) =>
    sizes?.get(table.id)?.height ?? (tableOpen(table) ? tableHeight(table) : closedTableHeight);
  const changes = diff?.changes ?? {};
  const proposed = diff?.base.kind === "design";
  const schemaChange = schemaChanges(map.schema.tables, changes);
  const groups = bySchema(map.schema.tables.filter((table) => !hidden.has(table.id))).filter(
    ({ schema }) => !hidden.has(schemaNodeId(schema)),
  );
  const schemaOpen = (schema: string) => open.has(schemaNodeId(schema));

  // Where each table is drawn: in its own box, or in its closed schema's.
  const boxOf = new Map<string, string>();
  for (const { schema, tables } of groups) {
    for (const table of tables) {
      boxOf.set(table.id, schemaOpen(schema) ? table.id : schemaNodeId(schema));
    }
  }
  // A table in a closed schema lights up its schema's box.
  const selectedBox = (selected && boxOf.get(selected)) ?? selected;
  const schemaData = (schema: string) => ({
    schema,
    owners: schemaOwners(map, schema),
    dimmed: false,
    selected: selectedBox === schemaNodeId(schema),
    change: schemaChange[schemaNodeId(schema)],
    proposed,
  });

  // A closed schema is one box; an open one, a frame with its tables in a grid.
  const units = groups.map(({ schema, tables }) => {
    if (!schemaOpen(schema)) {
      const id = schemaNodeId(schema);
      return {
        schema,
        tables,
        inner: undefined,
        width: sizes?.get(id)?.width ?? 360,
        height: sizes?.get(id)?.height ?? 80 + 25 * tables.length,
      };
    }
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
  const positions = flowRows(units);
  const nodes: Array<FrameNode | FrameToggleNode | TableNode | SchemaNode> = units.flatMap(
    (unit, index): Array<FrameNode | FrameToggleNode | TableNode | SchemaNode> => {
      const position = positions[index] ?? { x: 0, y: 0 };
      if (!unit.inner) {
        return [
          {
            id: schemaNodeId(unit.schema),
            type: "schema",
            position,
            data: {
              ...schemaData(unit.schema),
              tables: unit.tables.map((table) => ({
                name: table.name,
                change: changes[table.id],
              })),
            },
          },
        ];
      }
      const inner = unit.inner;
      return [
        {
          id: schemaNodeId(unit.schema),
          type: "frame",
          position,
          // A size of its own, not a style, so it can grow when a table is dragged past its edge.
          width: unit.width,
          height: unit.height,
          data: schemaData(unit.schema),
        },
        {
          id: `${schemaNodeId(unit.schema)}#toggle`,
          type: "frameToggle",
          parentId: schemaNodeId(unit.schema),
          position: { x: unit.width - 36, y: 10 },
          width: 26,
          height: 26,
          draggable: false,
          selectable: false,
          // Above the arrows that cross the frame's head.
          zIndex: 2000,
          data: { schema: unit.schema, dimmed: false },
        },
        ...unit.tables.map((table): TableNode => {
          const shown = withRemovedColumns(table, diff);
          return {
            id: table.id,
            type: "table",
            parentId: schemaNodeId(unit.schema),
            // Dragged past the frame's edge, a table takes the frame with it: the frame grows.
            expandParent: true,
            position: inner.get(table.id) ?? { x: 0, y: 0 },
            data: {
              table: shown,
              open: tableOpen(table),
              proposed,
              dimmed: false,
              selected: selectedBox === table.id,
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
      ];
    },
  );

  // A foreign key between two tables drawn on their own is an arrow of its own; one with an end
  // in a closed schema shares an arrow with the other keys between the same two boxes.
  const tableName = new Map(map.schema.tables.map((table) => [table.id, table.name]));
  const edges = new Map<string, KeyEdge & { keys: Array<string> }>();
  for (const { tables } of groups) {
    for (const table of tables) {
      for (const column of table.columns) {
        const reference = column.references;
        const source = boxOf.get(table.id);
        const target = reference && boxOf.get(reference.table);
        if (!reference || !source || !target || source === target) continue;
        const own = source === table.id && target === reference.table;
        const id = own ? `${table.id}.${column.name}` : `${source}→${target}`;
        const key = own
          ? `${column.name} → ${reference.column}`
          : `${table.name}.${column.name} → ${tableName.get(reference.table) ?? reference.table}`;
        const edge = edges.get(id) ?? {
          id,
          type: "key" as const,
          source,
          target,
          sourceHandle: "s-right",
          targetHandle: "t-left",
          markerEnd: keyArrow,
          zIndex: 1,
          data: {},
          keys: [] as Array<string>,
        };
        edge.keys.push(key);
        edges.set(id, edge);
      }
    }
  }
  return focus(
    nodes,
    [...edges.values()].map(({ keys, ...edge }) => ({
      ...edge,
      // Several keys are listed in the schema's details, where they have room.
      label: keys.length === 1 ? keys[0] : `${keys.length} foreign keys`,
    })),
    selectedBox,
  );
};
