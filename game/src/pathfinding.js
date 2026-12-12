// pathfinding.js — breadth-first search over the maze grid.
// One BFS powers click-to-walk, the H hint, crab patrols, seal placement and
// the solvability proof in the tests. Cells are {x, y}; a `passable(x, y)`
// predicate decides what counts as open, so the tide can close channels by
// simply answering differently.

export const DIRECTIONS = [
  { x: 1, y: 0, name: 'east' },
  { x: -1, y: 0, name: 'west' },
  { x: 0, y: 1, name: 'south' },
  { x: 0, y: -1, name: 'north' },
];

export function cellKey(x, y) {
  return y * 4096 + x;
}

export function sameCell(a, b) {
  return a.x === b.x && a.y === b.y;
}

/** Grid steps between two cells ignoring walls (adjacency is 1). */
export function manhattanDistance(a, b) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/**
 * Flood-fill distances from `start`. Returns a Map from cellKey to step
 * count, plus the parent map BFS walked, for path rebuilding.
 */
export function breadthFirstDistances(cols, rows, passable, start) {
  const distance = new Map();
  const parent = new Map();
  if (!passable(start.x, start.y)) return { distance, parent };
  const queue = [start];
  distance.set(cellKey(start.x, start.y), 0);
  for (let head = 0; head < queue.length; head += 1) {
    const cell = queue[head];
    const here = distance.get(cellKey(cell.x, cell.y));
    for (const dir of DIRECTIONS) {
      const nx = cell.x + dir.x;
      const ny = cell.y + dir.y;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const key = cellKey(nx, ny);
      if (distance.has(key) || !passable(nx, ny)) continue;
      distance.set(key, here + 1);
      parent.set(key, cell);
      queue.push({ x: nx, y: ny });
    }
  }
  return { distance, parent };
}

/** Shortest open path from start to goal inclusive, or null if none. */
export function findPath(cols, rows, passable, start, goal) {
  if (sameCell(start, goal)) return [{ x: start.x, y: start.y }];
  const { distance, parent } = breadthFirstDistances(cols, rows, passable, start);
  if (!distance.has(cellKey(goal.x, goal.y))) return null;
  const path = [{ x: goal.x, y: goal.y }];
  let cursor = goal;
  while (!sameCell(cursor, start)) {
    cursor = parent.get(cellKey(cursor.x, cursor.y));
    if (!cursor) return null;
    path.push({ x: cursor.x, y: cursor.y });
  }
  return path.reverse();
}

/** Step distance between two cells, or Infinity when walled apart. */
export function pathDistance(cols, rows, passable, start, goal) {
  const { distance } = breadthFirstDistances(cols, rows, passable, start);
  const found = distance.get(cellKey(goal.x, goal.y));
  return found === undefined ? Infinity : found;
}

/** The reachable open cell farthest (by walking) from `start`. */
export function farthestReachableCell(cols, rows, passable, start, exclude = new Set()) {
  const { distance } = breadthFirstDistances(cols, rows, passable, start);
  let best = null;
  let bestDistance = -1;
  for (const [key, steps] of distance) {
    if (exclude.has(key)) continue;
    if (steps > bestDistance) {
      bestDistance = steps;
      best = { x: key % 4096, y: Math.floor(key / 4096) };
    }
  }
  return best ? { cell: best, steps: bestDistance } : null;
}

/** Every open cell reachable from start, as a Set of cellKeys. */
export function reachableSet(cols, rows, passable, start) {
  return new Set(breadthFirstDistances(cols, rows, passable, start).distance.keys());
}
