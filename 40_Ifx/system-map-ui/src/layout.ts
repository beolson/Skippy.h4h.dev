import type { Graph, GraphNode } from "./graph";

export const boxWidth = 200;
export const boxHeight = 66;
const columnGap = 64;
const bandGap = 110;
const rowGap = 110;
/** A manager module's frame: room for its title above its services, and a margin round them. */
export const modulePadding = { top: 46, side: 20, bottom: 20 };
const moduleGap = 40;

/** A frame's size and place, in absolute coordinates. */
export interface Frame {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Placed {
  readonly x: number;
  readonly y: number;
}

/** Which side of each box an edge leaves from and arrives at. */
type Side = "top" | "bottom" | "left" | "right";

export interface Sides {
  /** The side drawn before routing, and the one React Flow's handles use. */
  readonly source: Side;
  readonly target: Side;
  /** Drawn as a step path under the row, because a straight line would cross a box. */
  readonly around?: boolean;
  /** Every side each end may use: the router picks among them. */
  readonly sourceSides: ReadonlyArray<Side>;
  readonly targetSides: ReadonlyArray<Side>;
}

/**
 * IDesign layout, in three bands so that no call has to cross a box:
 * - left: engines, beside the managers that use them (an engine another engine calls sits a row
 *   lower);
 * - centre: clients, managers, ResourceAccess and resources, in that order down the page;
 * - right: utilities, with the queue that carries calls between managers at the top, between
 *   the clients' and the managers' rows.
 */
type Band = "left" | "centre" | "right";

const clientRow = 0;
const queueRow = 1;
const managerRow = 2;

const engineDepths = (graph: Graph) => {
  const engines = new Set(
    graph.nodes.filter((node) => node.kind === "engine").map((node) => node.id),
  );
  const depth = new Map<string, number>([...engines].map((id) => [id, 0]));
  for (let pass = 0; pass < engines.size; pass++) {
    for (const edge of graph.edges) {
      if (engines.has(edge.source) && engines.has(edge.target)) {
        depth.set(
          edge.target,
          Math.max(depth.get(edge.target) ?? 0, (depth.get(edge.source) ?? 0) + 1),
        );
      }
    }
  }
  return depth;
};

const place = (
  node: GraphNode,
  depth: ReadonlyMap<string, number>,
): { band: Band; row: number } => {
  switch (node.kind) {
    case "client":
      return { band: "centre", row: clientRow };
    case "manager":
      return { band: "centre", row: managerRow };
    case "engine":
      return { band: "left", row: managerRow + (depth.get(node.id) ?? 0) };
    case "resource-access":
      return { band: "centre", row: managerRow + 1 };
    case "resource":
      return { band: "centre", row: managerRow + 2 };
    case "utility":
      return { band: "right", row: node.queue ? queueRow : managerRow };
  }
};

/**
 * Lays out the diagram. A module with several services is placed as one wide box in its services'
 * row, then opened into a frame with a box for each service inside it.
 */
export const layout = (
  full: Graph,
): { positions: Map<string, Placed>; sides: Map<string, Sides>; frames: Map<string, Frame> } => {
  // Each module's services, collapsed into one node for the frame while the rows are ordered.
  const members = new Map<string, Array<GraphNode>>();
  const unitOf = new Map<string, string>();
  for (const node of full.nodes) {
    if (!node.module) continue;
    unitOf.set(node.id, node.module.id);
    members.set(node.module.id, [...(members.get(node.module.id) ?? []), node]);
  }
  const collapse = (id: string) => unitOf.get(id) ?? id;
  const graph: Graph = {
    nodes: [
      ...full.nodes.filter((node) => !unitOf.has(node.id)),
      ...[...members.entries()].map(([id, list]): GraphNode => ({
        id,
        // A module sits in its services' row: managers', or accesses'.
        kind: list[0]?.kind ?? "manager",
        title: list[0]?.module?.title ?? id,
      })),
    ],
    edges: full.edges
      .map((edge) => ({ ...edge, source: collapse(edge.source), target: collapse(edge.target) }))
      .filter((edge) => edge.source !== edge.target),
  };
  const frameWidth = (count: number) =>
    modulePadding.side * 2 + count * boxWidth + (count - 1) * moduleGap;
  const nodeWidth = (node: GraphNode) => {
    const list = members.get(node.id);
    return list ? frameWidth(list.length) : boxWidth;
  };

  const depths = engineDepths(graph);
  const cells = new Map<string, Array<GraphNode>>();
  const cellOf = new Map<string, { band: Band; row: number }>();
  for (const node of graph.nodes) {
    const spot = place(node, depths);
    cellOf.set(node.id, spot);
    const key = `${spot.band}:${spot.row}`;
    cells.set(key, [...(cells.get(key) ?? []), node]);
  }

  const neighbors = new Map<string, Array<string>>();
  for (const edge of graph.edges) {
    neighbors.set(edge.source, [...(neighbors.get(edge.source) ?? []), edge.target]);
    neighbors.set(edge.target, [...(neighbors.get(edge.target) ?? []), edge.source]);
  }

  // Order the centre and left bands by where each node's neighbors are, a few sweeps each way.
  const order = new Map<string, number>();
  for (const nodes of cells.values()) nodes.forEach((node, index) => order.set(node.id, index));
  const rows = [...new Set([...cellOf.values()].map((cell) => cell.row))].sort((a, b) => a - b);
  for (let pass = 0; pass < 6; pass++) {
    const sequence = pass % 2 === 0 ? rows : [...rows].reverse();
    for (const row of sequence) {
      for (const band of ["centre", "left"] as const) {
        const key = `${band}:${row}`;
        const nodes = cells.get(key);
        if (!nodes || nodes.length < 2) continue;
        // Neighbors in other rows pull by their position; engines (left) and utilities (right)
        // pull towards their side, so calls to them don't cross the row.
        const pull = (id: string) => {
          const cell = cellOf.get(id);
          if (band === "centre" && cell?.band === "left") return -nodes.length * 2;
          if (band === "centre" && cell?.band === "right") return nodes.length;
          return order.get(id) ?? 0;
        };
        const center = (node: GraphNode) => {
          const others = (neighbors.get(node.id) ?? []).filter((id) => {
            const cell = cellOf.get(id);
            return cell !== undefined && (cell.row !== row || cell.band !== band);
          });
          if (others.length === 0) return order.get(node.id) ?? 0;
          const average = others.reduce((sum, id) => sum + pull(id), 0) / others.length;
          // A centre node that calls an engine goes nearest the engines, whatever else it calls.
          const callsEngine =
            band === "centre" && others.some((id) => cellOf.get(id)?.band === "left");
          return callsEngine ? average - 1000 : average;
        };
        const sorted = [...nodes].sort(
          (a, b) => center(a) - center(b) || a.title.localeCompare(b.title),
        );
        cells.set(key, sorted);
        sorted.forEach((node, index) => order.set(node.id, index));
      }
    }
  }

  // Utilities stack downwards in their column, one per row, below the queue: those called from
  // higher rows first, then those whose callers sit furthest right (nearest the column), so their
  // calls cross as few others as they can.
  const callerSpot = (id: string) => {
    const callers = graph.edges
      .filter((edge) => edge.target === id && graph.nodes.some((node) => node.id === edge.source))
      .map((edge) => cellOf.get(edge.source))
      .filter(
        (cell): cell is { band: Band; row: number } => cell !== undefined && cell.band !== "right",
      );
    if (callers.length === 0) return { row: Number.POSITIVE_INFINITY, across: 0 };
    const across = (cell: { band: Band; row: number }, source: string) =>
      (cell.band === "left" ? -100 : 0) + (order.get(source) ?? 0);
    const sources = graph.edges.filter((edge) => edge.target === id).map((edge) => edge.source);
    return {
      row: Math.max(...callers.map((cell) => cell.row)),
      across:
        sources.reduce((sum, source) => {
          const cell = cellOf.get(source);
          return cell && cell.band !== "right" ? sum + across(cell, source) : sum;
        }, 0) / callers.length,
    };
  };
  const rightNodes = graph.nodes
    .filter((node) => node.kind === "utility" && !node.queue)
    .map((node) => ({ node, spot: callerSpot(node.id) }))
    .sort(
      (a, b) =>
        a.spot.row - b.spot.row ||
        b.spot.across - a.spot.across ||
        a.node.title.localeCompare(b.node.title),
    )
    .map(({ node }) => node);
  rightNodes.forEach((node, index) =>
    cellOf.set(node.id, { band: "right", row: managerRow + index }),
  );

  const widthOf = (nodes: ReadonlyArray<GraphNode>) =>
    nodes.length > 0
      ? nodes.reduce((sum, node) => sum + nodeWidth(node), 0) + (nodes.length - 1) * columnGap
      : 0;
  const bandWidth = (band: Band) =>
    Math.max(
      0,
      ...[...cells.entries()]
        .filter(([key]) => key.startsWith(`${band}:`))
        .map(([, nodes]) => widthOf(nodes)),
    );
  const leftWidth = bandWidth("left");
  const centreWidth = Math.max(boxWidth, bandWidth("centre"));
  const centreX = leftWidth > 0 ? leftWidth + bandGap : 0;
  const rightX = centreX + centreWidth + bandGap;

  const positions = new Map<string, Placed>();
  const y = (row: number) => row * (boxHeight + rowGap);
  for (const [key, nodes] of cells) {
    const [band, rowText] = key.split(":") as [Band, string];
    if (band === "right") continue;
    const row = Number(rowText);
    const width = widthOf(nodes);
    // The left band hugs the managers: right-aligned against the centre band.
    let x = band === "left" ? leftWidth - width : centreX + (centreWidth - width) / 2;
    for (const node of nodes) {
      positions.set(node.id, { x, y: y(row) });
      x += nodeWidth(node) + columnGap;
    }
  }
  for (const node of graph.nodes) {
    if (node.kind !== "utility") continue;
    positions.set(node.id, { x: rightX, y: y(cellOf.get(node.id)?.row ?? managerRow) });
  }

  // Open each module into its frame, its services ordered by where their neighbors are.
  const frames = new Map<string, Frame>();
  const centreOf = (id: string) => {
    const at = positions.get(collapse(id));
    const list = members.get(collapse(id));
    return at ? at.x + (list ? frameWidth(list.length) : boxWidth) / 2 : undefined;
  };
  for (const [id, list] of members) {
    const at = positions.get(id);
    positions.delete(id);
    if (!at) continue;
    frames.set(id, {
      x: at.x,
      y: at.y - modulePadding.top,
      width: frameWidth(list.length),
      height: modulePadding.top + boxHeight + modulePadding.bottom,
    });
    const pull = (node: GraphNode) => {
      const xs = full.edges
        .flatMap((edge) =>
          edge.source === node.id ? [edge.target] : edge.target === node.id ? [edge.source] : [],
        )
        .filter((other) => collapse(other) !== id)
        .map(centreOf)
        .filter((x): x is number => x !== undefined);
      return xs.length > 0 ? xs.reduce((sum, x) => sum + x, 0) / xs.length : at.x;
    };
    [...list]
      .sort((a, b) => pull(a) - pull(b) || a.title.localeCompare(b.title))
      .forEach((node, index) =>
        positions.set(node.id, {
          x: at.x + modulePadding.side + index * (boxWidth + moduleGap),
          y: at.y,
        }),
      );
  }

  const kindOf = new Map(full.nodes.map((node) => [node.id, node]));
  const sides = new Map<string, Sides>();
  for (const edge of full.edges) {
    const from = positions.get(edge.source);
    const to = positions.get(edge.target);
    if (!from || !to) continue;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const sameRow = Math.abs(dy) < boxHeight / 2;
    const toUtility = kindOf.get(edge.target)?.kind === "utility";
    const fromUtility = kindOf.get(edge.source)?.kind === "utility";
    const blocked =
      sameRow &&
      [...positions.entries()].some(
        ([id, other]) =>
          id !== edge.source &&
          id !== edge.target &&
          Math.abs(other.y - from.y) < boxHeight / 2 &&
          other.x > Math.min(from.x, to.x) &&
          other.x < Math.max(from.x, to.x),
      );
    if (sameRow && edge.queued) {
      // A queued call between managers in the same row arcs over the row, with room for its label.
      sides.set(edge.id, {
        source: "top",
        target: "top",
        around: true,
        sourceSides: ["top"],
        targetSides: ["top"],
      });
    } else if (toUtility && !fromUtility && dx > 0) {
      // Into the utility column from its left; a call may leave its box sideways or downwards.
      const leave: Array<Side> = sameRow
        ? ["right"]
        : dy < 0
          ? ["right", "top"]
          : ["right", "bottom"];
      sides.set(edge.id, {
        source: "right",
        target: "left",
        sourceSides: leave,
        targetSides: dy < 0 ? ["left", "bottom"] : ["left", "top"],
      });
    } else if (sameRow) {
      const side = blocked
        ? ({ source: "bottom", target: "bottom", around: true } as const)
        : dx > 0
          ? ({ source: "right", target: "left" } as const)
          : ({ source: "left", target: "right" } as const);
      sides.set(edge.id, { ...side, sourceSides: [side.source], targetSides: [side.target] });
    } else {
      // Between layers, calls run down the page (or up, for the rare call upwards).
      const side =
        dy > 0
          ? ({ source: "bottom", target: "top" } as const)
          : ({ source: "top", target: "bottom" } as const);
      sides.set(edge.id, { ...side, sourceSides: [side.source], targetSides: [side.target] });
    }
  }
  return { positions, sides, frames };
};
