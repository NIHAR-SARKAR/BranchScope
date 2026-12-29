export interface GraphNode {
  hash: string;
  parents: string[];
}

export interface GraphPoint {
  lane: number;
  /** Index into the colour palette (wraps around). */
  color: number;
}

/** A line from a row to the one below it. */
export interface GraphSegment {
  fromLane: number;
  toLane: number;
  color: number;
}

export interface GraphLayout {
  points: GraphPoint[];
  /** `segments[i]` are the lines between row `i` and row `i + 1`. */
  segments: GraphSegment[][];
  laneCount: number;
}

interface Lane {
  /** Commit this line leads to. */
  target: string;
  color: number;
}

/**
 * Places commits in lanes by following parent links from top to bottom.
 *
 * Requires children to come before their parents. Rows depend only on the rows
 * above them, so loading more history never moves or recolours what is shown.
 */
export function computeGraph(nodes: GraphNode[]): GraphLayout {
  const lanes: (Lane | undefined)[] = [];
  const points: GraphPoint[] = [];
  const segments: GraphSegment[][] = [];
  let nextColor = 0;
  let laneCount = 0;
  // Lines leaving the previous row; they end in this row's lanes.
  let pending: { fromLane: number; lane: number; target: string; color: number }[] = [];

  const freeLane = (): number => {
    const free = lanes.findIndex((lane) => !lane);
    return free === -1 ? lanes.length : free;
  };

  const flush = (next?: { hash: string; lane: number }) => {
    segments.push(
      pending.map(({ fromLane, lane, target, color }) => ({
        fromLane,
        // Lines that lead to the next commit bend towards it; others go straight on.
        toLane: next && target === next.hash ? next.lane : lane,
        color,
      }))
    );
  };

  nodes.forEach((node, row) => {
    const expected = lanes.findIndex((lane) => lane?.target === node.hash);
    const lane = expected === -1 ? freeLane() : expected;
    const color = lanes[lane]?.color ?? nextColor++;
    if (row > 0) flush({ hash: node.hash, lane });
    points.push({ lane, color });

    // Every line that led here ends here.
    for (let i = 0; i < lanes.length; i++) {
      if (lanes[i]?.target === node.hash) lanes[i] = undefined;
    }
    lanes[lane] = undefined;

    pending = [];
    const through: typeof pending = [];
    lanes.forEach((l, i) => {
      if (l) through.push({ fromLane: i, lane: i, target: l.target, color: l.color });
    });

    node.parents.forEach((parent, i) => {
      if (i === 0) {
        // The first parent continues the branch, keeping its lane and colour.
        lanes[lane] = { target: parent, color };
        pending.push({ fromLane: lane, lane, target: parent, color });
        return;
      }
      let target = lanes.findIndex((l) => l?.target === parent);
      if (target === -1) {
        target = freeLane();
        lanes[target] = { target: parent, color: nextColor++ };
      }
      pending.push({ fromLane: lane, lane: target, target: parent, color: lanes[target]!.color });
    });
    // Draw a commit's own lines above the ones passing by.
    pending = [...through, ...pending];

    while (lanes.length && !lanes[lanes.length - 1]) lanes.pop();
    laneCount = Math.max(laneCount, lanes.length, lane + 1);
  });
  if (nodes.length) flush();

  return { points, segments, laneCount };
}

/** Links rows only where nothing is missing between them, for lists of commits picked from all over the history. */
export function adjacentNodes(nodes: GraphNode[]): GraphNode[] {
  return nodes.map(({ hash, parents }, i) => ({ hash, parents: parents.filter((p) => p === nodes[i + 1]?.hash) }));
}

/** Links each row to the next, for lists such as a file's history where parents are skipped. */
export function linearNodes(nodes: { hash: string }[]): GraphNode[] {
  return nodes.map((node, i) => ({ hash: node.hash, parents: i + 1 < nodes.length ? [nodes[i + 1].hash] : [] }));
}
