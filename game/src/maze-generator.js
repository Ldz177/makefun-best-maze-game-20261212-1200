// maze-generator.js — grows one chart of Tideglass Atlas from a seed.
//
// A chart is a hedge maze on an odd lattice, carved by a recursive
// backtracker, then braided with extra loops so a flooded channel or a
// patrolling crab never means a dead run. On top of the maze the generator
// places the start jetty, the brass exit gate (the farthest walk from the
// start), three brass seals spread into far corners, and the low tide
// channels: path cells the sea will flood. Channels are only accepted while
// start, seals and gate stay mutually reachable with every channel closed,
// so the tide can reroute the cartographer but can never seal her in.

import { chartRandom, randomInt, shuffleInPlace } from './seeded-random.js';
import {
  DIRECTIONS,
  breadthFirstDistances,
  cellKey,
  farthestReachableCell,
} from './pathfinding.js';

/** The three charts of one atlas, dawn to midnight, each larger than the last. */
export const CHARTS = [
  {
    name: 'Chart I — The Dawn Hedge',
    shortName: 'DAWN HEDGE',
    cols: 21,
    rows: 15,
    crabs: 2,
    loops: 14,
    channelShare: 0.13,
    palette: {
      sky: ['#0d4a56', '#072e3a'],
      hedgeDeep: '#0a3d33',
      hedge: '#14624c',
      hedgeLight: '#2e9e6b',
      hedgeSparkle: '#8fe3ae',
      stone: '#e8d9ae',
      stoneShade: '#cdbb85',
      stoneInk: '#a68d55',
      exploredTint: 'rgba(255, 190, 84, 0.20)',
      water: '#1b9ec4',
      waterDeep: '#0d6e96',
      accent: '#ffb84d',
    },
  },
  {
    name: 'Chart II — The Violet Reeds',
    shortName: 'VIOLET REEDS',
    cols: 25,
    rows: 17,
    crabs: 3,
    loops: 20,
    channelShare: 0.15,
    palette: {
      sky: ['#3a2a5e', '#1c1438'],
      hedgeDeep: '#241a4a',
      hedge: '#3d2c7d',
      hedgeLight: '#6a4fc4',
      hedgeSparkle: '#c4a8ff',
      stone: '#e6d7c8',
      stoneShade: '#c3a892',
      stoneInk: '#96755c',
      exploredTint: 'rgba(255, 140, 200, 0.18)',
      water: '#3f8fe0',
      waterDeep: '#2456b8',
      accent: '#ff9ed2',
    },
  },
  {
    name: 'Chart III — The Midnight Gold',
    shortName: 'MIDNIGHT GOLD',
    cols: 29,
    rows: 19,
    crabs: 4,
    loops: 28,
    channelShare: 0.17,
    palette: {
      sky: ['#14263f', '#081426'],
      hedgeDeep: '#0d2136',
      hedge: '#17456b',
      hedgeLight: '#2a7ba8',
      hedgeSparkle: '#ffd977',
      stone: '#f0dfae',
      stoneShade: '#d3ba78',
      stoneInk: '#a8894a',
      exploredTint: 'rgba(255, 210, 90, 0.22)',
      water: '#17b6c9',
      waterDeep: '#0a7d99',
      accent: '#ffd24d',
    },
  },
];

/** Brass seals that unseal one chart's exit gate. */
export const SEALS_PER_CHART = 3;

/** Carve the perfect maze, then knock extra loops through hedge walls. */
function carveHedgeMaze(random, cols, rows, loopCount) {
  const wall = new Array(cols * rows).fill(true);
  const at = (x, y) => y * cols + x;
  const stack = [{ x: 1, y: 1 }];
  wall[at(1, 1)] = false;
  while (stack.length > 0) {
    const cell = stack[stack.length - 1];
    const options = DIRECTIONS
      .map((dir) => ({ x: cell.x + dir.x * 2, y: cell.y + dir.y * 2, dir }))
      .filter((next) =>
        next.x > 0 && next.y > 0 && next.x < cols - 1 && next.y < rows - 1 && wall[at(next.x, next.y)]);
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const next = options[randomInt(random, options.length)];
    wall[at(cell.x + next.dir.x, cell.y + next.dir.y)] = false;
    wall[at(next.x, next.y)] = false;
    stack.push({ x: next.x, y: next.y });
  }
  // Braid: open some hedge walls that join two paths, making escape loops.
  const braidCandidates = [];
  for (let y = 1; y < rows - 1; y += 1) {
    for (let x = 1; x < cols - 1; x += 1) {
      if (!wall[at(x, y)]) continue;
      const joinsHorizontally = !wall[at(x - 1, y)] && !wall[at(x + 1, y)];
      const joinsVertically = !wall[at(x, y - 1)] && !wall[at(x, y + 1)];
      if (joinsHorizontally !== joinsVertically) braidCandidates.push({ x, y });
    }
  }
  shuffleInPlace(random, braidCandidates);
  for (const cell of braidCandidates.slice(0, loopCount)) {
    wall[at(cell.x, cell.y)] = false;
  }
  return wall;
}

/** Spread the seals: repeatedly take the cell farthest from all chosen so far. */
function placeSeals(cols, rows, passable, start, exit, count) {
  const chosen = [];
  const anchors = [start, exit];
  for (let i = 0; i < count; i += 1) {
    const fields = anchors.map(
      (anchor) => breadthFirstDistances(cols, rows, passable, anchor).distance,
    );
    let best = null;
    let bestScore = -1;
    for (let y = 1; y < rows - 1; y += 1) {
      for (let x = 1; x < cols - 1; x += 1) {
        if (!passable(x, y)) continue;
        if (anchors.some((a) => a.x === x && a.y === y)) continue;
        const key = cellKey(x, y);
        const nearest = Math.min(...fields.map((field) => field.get(key) ?? 0));
        if (nearest > bestScore) {
          bestScore = nearest;
          best = { x, y };
        }
      }
    }
    chosen.push(best);
    anchors.push(best);
  }
  return chosen;
}

/**
 * Choose the low channels the tide will flood. A candidate is kept only if,
 * with every channel chosen so far closed, the start can still reach each
 * seal and the gate — the flood reroutes, it never entombs.
 */
function chooseTideChannels(random, chart, wall, start, seals, exit) {
  const { cols, rows } = chart;
  const open = (x, y) => x >= 0 && y >= 0 && x < cols && y < rows && !wall[y * cols + x];
  const pathCells = [];
  for (let y = 1; y < rows - 1; y += 1) {
    for (let x = 1; x < cols - 1; x += 1) {
      if (open(x, y)) pathCells.push({ x, y });
    }
  }
  const wanted = Math.round(pathCells.length * chart.channelShare);
  const protectedCells = new Set(
    [start, exit, ...seals].map((cell) => cellKey(cell.x, cell.y)),
  );
  const candidates = shuffleInPlace(
    random,
    pathCells.filter((cell) => !protectedCells.has(cellKey(cell.x, cell.y))),
  );
  const channels = new Set();
  const stillSolvable = () => {
    const dry = (x, y) => open(x, y) && !channels.has(cellKey(x, y));
    const { distance } = breadthFirstDistances(cols, rows, dry, start);
    return [exit, ...seals].every((goal) => distance.has(cellKey(goal.x, goal.y)));
  };
  for (const candidate of candidates) {
    if (channels.size >= wanted) break;
    channels.add(cellKey(candidate.x, candidate.y));
    if (!stillSolvable()) channels.delete(cellKey(candidate.x, candidate.y));
  }
  return channels;
}

/** Crab dens: open cells a long walk from the start, spread apart. */
function placeCrabDens(cols, rows, passable, start, count, avoid) {
  const dens = [];
  const anchors = [start, ...avoid];
  for (let i = 0; i < count; i += 1) {
    const fields = anchors.map(
      (anchor) => breadthFirstDistances(cols, rows, passable, anchor).distance,
    );
    let best = null;
    let bestScore = -1;
    for (let y = 1; y < rows - 1; y += 1) {
      for (let x = 1; x < cols - 1; x += 1) {
        if (!passable(x, y)) continue;
        if (anchors.some((a) => a.x === x && a.y === y)) continue;
        const key = cellKey(x, y);
        const fromStart = fields[0].get(key) ?? 0;
        if (fromStart < 10) continue;
        const nearest = Math.min(...fields.map((field) => field.get(key) ?? 0));
        if (nearest > bestScore) {
          bestScore = nearest;
          best = { x, y };
        }
      }
    }
    if (best) {
      dens.push(best);
      anchors.push(best);
    }
  }
  return dens;
}

/**
 * Grow chart `chartIndex` (0-based) of the atlas seeded by `runSeed`.
 * Returns everything the game needs: walls, start, exit, seals, tide
 * channels (a Set of cellKeys), crab dens and the path-cell census.
 */
export function generateChart(runSeed, chartIndex) {
  const chart = CHARTS[chartIndex];
  const random = chartRandom(runSeed, chartIndex);
  const { cols, rows } = chart;
  const wall = carveHedgeMaze(random, cols, rows, chart.loops);
  const open = (x, y) => x >= 0 && y >= 0 && x < cols && y < rows && !wall[y * cols + x];

  const start = { x: 1, y: 1 };
  const exit = farthestReachableCell(cols, rows, open, start).cell;
  const seals = placeSeals(cols, rows, open, start, exit, SEALS_PER_CHART);
  const channels = chooseTideChannels(random, chart, wall, start, seals, exit);
  const crabDens = placeCrabDens(cols, rows, open, start, chart.crabs, [exit, ...seals]);

  let pathCellCount = 0;
  for (let i = 0; i < wall.length; i += 1) if (!wall[i]) pathCellCount += 1;

  return {
    chart,
    chartIndex,
    cols,
    rows,
    wall,
    start,
    exit,
    seals,
    channels,
    crabDens,
    pathCellCount,
    isWall(x, y) {
      return x < 0 || y < 0 || x >= cols || y >= rows || wall[y * cols + x];
    },
    isChannel(x, y) {
      return channels.has(cellKey(x, y));
    },
  };
}
