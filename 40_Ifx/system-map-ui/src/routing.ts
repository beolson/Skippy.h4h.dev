import { type Avoid, AvoidLib } from "libavoid-js";

/**
 * Edge routing with libavoid (libavoid-js, libavoid compiled to WebAssembly): orthogonal routes
 * that go around every box, are nudged apart where they would share a line, and avoid crossing
 * each other where a detour is cheap. The layout places the boxes; this only draws the lines.
 */

export type Side = "top" | "bottom" | "left" | "right";

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A box the routes go around, in absolute coordinates. */
export interface Obstacle {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Connection {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  /** The sides each end may attach to; the router picks the cheapest. */
  readonly sourceSides: ReadonlyArray<Side>;
  readonly targetSides: ReadonlyArray<Side>;
}

let loading: Promise<Avoid> | undefined;

/** Loads the WebAssembly router once; later calls share it. */
export const loadRouter = (): Promise<Avoid> => {
  loading ??= AvoidLib.load().then(() => AvoidLib.getInstance());
  return loading;
};

const pinAt: Record<Side, { x: number; y: number }> = {
  top: { x: 0.5, y: 0 },
  bottom: { x: 0.5, y: 1 },
  left: { x: 0, y: 0.5 },
  right: { x: 1, y: 0.5 },
};

/** Every connection's route, from its source to its target. Unroutable ones are left out. */
export const route = (
  avoid: Avoid,
  obstacles: ReadonlyArray<Obstacle>,
  connections: ReadonlyArray<Connection>,
): Map<string, ReadonlyArray<Point>> => {
  const direction: Record<Side, number> = {
    top: avoid.ConnDirFlag.ConnDirUp,
    bottom: avoid.ConnDirFlag.ConnDirDown,
    left: avoid.ConnDirFlag.ConnDirLeft,
    right: avoid.ConnDirFlag.ConnDirRight,
  };
  const router = new avoid.Router(avoid.RouterFlag.OrthogonalRouting);
  try {
    router.setRoutingParameter(avoid.RoutingParameter.shapeBufferDistance, 14);
    router.setRoutingParameter(avoid.RoutingParameter.idealNudgingDistance, 12);
    router.setRoutingParameter(avoid.RoutingParameter.segmentPenalty, 40);
    router.setRoutingParameter(avoid.RoutingParameter.crossingPenalty, 400);
    router.setRoutingParameter(avoid.RoutingParameter.fixedSharedPathPenalty, 200);
    router.setRoutingOption(avoid.RoutingOption.nudgeOrthogonalSegmentsConnectedToShapes, true);
    router.setRoutingOption(avoid.RoutingOption.nudgeSharedPathsWithCommonEndPoint, true);
    router.setRoutingOption(avoid.RoutingOption.penaliseOrthogonalSharedPathsAtConnEnds, true);

    // One pin class per set of sides; every shape gets a pin for each side of each class used.
    const classes = new Map<string, { id: number; sides: ReadonlyArray<Side> }>();
    const classOf = (sides: ReadonlyArray<Side>) => {
      const key = [...sides].sort().join("+");
      let entry = classes.get(key);
      if (!entry) {
        entry = { id: classes.size + 1, sides };
        classes.set(key, entry);
      }
      return entry.id;
    };
    const ends = connections.map((connection) => ({
      connection,
      sourceClass: classOf(connection.sourceSides),
      targetClass: classOf(connection.targetSides),
    }));

    const shapes = new Map<string, ReturnType<typeof router.addShape>>();
    for (const obstacle of obstacles) {
      const shape = router.addShape({
        x: obstacle.x,
        y: obstacle.y,
        width: obstacle.width,
        height: obstacle.height,
      });
      for (const { id, sides } of classes.values()) {
        for (const side of sides) {
          // libavoid mishandles pins of different classes at one point, so each class's pin sits
          // a little apart along the side. Shared, so every connection can use it; nudging then
          // spreads the connections along the side.
          const offset = ((id % 7) - 3) * 0.04;
          const at = pinAt[side];
          const position =
            side === "top" || side === "bottom"
              ? { x: at.x + offset, y: at.y }
              : { x: at.x, y: at.y + offset };
          shape
            .addPin({ classId: id, ...position, directions: direction[side] })
            .setExclusive(false);
        }
      }
      shapes.set(obstacle.id, shape);
    }

    const routes = new Map<string, ReadonlyArray<Point>>();
    const byId = new Map(obstacles.map((obstacle) => [obstacle.id, obstacle]));
    const refs = new Map<string, ReturnType<typeof router.addConnector>>();
    /** How many loops each box has so far: each further one is drawn outside and below the last. */
    const loops = new Map<string, number>();
    for (const { connection, sourceClass, targetClass } of ends) {
      if (connection.source === connection.target) {
        // A box that refers to itself (a table's key to its own rows): a loop off its right side.
        const box = byId.get(connection.source);
        if (box) {
          const index = loops.get(box.id) ?? 0;
          loops.set(box.id, index + 1);
          const right = box.x + box.width;
          const out = right + 28 + index * 22;
          const top = box.y + Math.min(box.height / 3, 36 + index * 18);
          const bottom = Math.min(box.y + box.height - 8, top + 56 + index * 30);
          routes.set(connection.id, [
            { x: right, y: top },
            { x: out, y: top },
            { x: out, y: bottom },
            { x: right, y: bottom },
          ]);
        }
        continue;
      }
      const source = shapes.get(connection.source);
      const target = shapes.get(connection.target);
      if (!source || !target) continue;
      const ref = router.addConnector(
        { shape: source, pin: sourceClass },
        { shape: target, pin: targetClass },
      );
      ref.setHateCrossings(true);
      refs.set(connection.id, ref);
    }
    router.processTransaction();

    for (const [id, ref] of refs) {
      const points = ref.displayRoute().map(({ x, y }) => ({ x, y }));
      if (points.length >= 2) routes.set(id, points);
    }
    return routes;
  } finally {
    router.delete();
  }
};

/** An SVG path along the points, with rounded corners. */
export const pathOf = (points: ReadonlyArray<Point>, radius = 8): string => {
  const [first, ...rest] = points;
  if (!first) return "";
  let path = `M ${first.x} ${first.y}`;
  rest.forEach((point, index) => {
    const before = index === 0 ? first : rest[index - 1];
    const after = rest[index + 1];
    if (!before || !after) {
      path += ` L ${point.x} ${point.y}`;
      return;
    }
    const into = Math.hypot(point.x - before.x, point.y - before.y);
    const out = Math.hypot(after.x - point.x, after.y - point.y);
    const r = Math.min(radius, into / 2, out / 2);
    if (r <= 0 || into === 0 || out === 0) {
      path += ` L ${point.x} ${point.y}`;
      return;
    }
    const startX = point.x - ((point.x - before.x) / into) * r;
    const startY = point.y - ((point.y - before.y) / into) * r;
    const endX = point.x + ((after.x - point.x) / out) * r;
    const endY = point.y + ((after.y - point.y) / out) * r;
    path += ` L ${startX} ${startY} Q ${point.x} ${point.y} ${endX} ${endY}`;
  });
  return path;
};

/** The point a fraction of the way along the points, by length. */
export const pointAlong = (points: ReadonlyArray<Point>, fraction: number): Point => {
  const lengths = points.slice(1).map((point, index) => {
    const before = points[index] ?? point;
    return Math.hypot(point.x - before.x, point.y - before.y);
  });
  let remaining = lengths.reduce((sum, length) => sum + length, 0) * fraction;
  for (const [index, length] of lengths.entries()) {
    const from = points[index];
    const to = points[index + 1];
    if (!from || !to) break;
    if (remaining <= length && length > 0) {
      const at = remaining / length;
      return { x: from.x + (to.x - from.x) * at, y: from.y + (to.y - from.y) * at };
    }
    remaining -= length;
  }
  return points[points.length - 1] ?? { x: 0, y: 0 };
};
