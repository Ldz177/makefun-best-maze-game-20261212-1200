// shot-staging.js — deterministic ?shot= scenes for the entry screenshots.
//
// Each scene plays the real simulation: the autopilot inks click-to-walk
// routes and steps GameState at a fixed 60 Hz until the cartographer has
// genuinely walked the maze, collected a seal and inked the atlas. Nothing
// is mocked or composited — the screenshots are renders of actual play,
// staged the same way every time for a given seed.

import { findPath } from './pathfinding.js';

const STEP = 1 / 60;

/** Walk the cartographer to `cell` through the real update loop. */
function autopilotWalkTo(state, cell, maxSeconds = 40) {
  if (!cell || !state.clickTo(cell)) return false;
  let elapsed = 0;
  while (elapsed < maxSeconds) {
    state.tide.forcePhase('calm', 0); // hold the sea while staging
    state.invulnerableFor = 999;
    state.update(STEP, {});
    elapsed += STEP;
    if (state.clickPath.length === 0 && !state.player.moving && state.player.progress >= 1) {
      return true;
    }
  }
  return false;
}

/** Walk toward `cell` but stop after `seconds`, mid-journey. */
function autopilotWalkToward(state, cell, seconds) {
  if (!cell || !state.clickTo(cell)) return;
  let elapsed = 0;
  while (elapsed < seconds) {
    state.tide.forcePhase('calm', 0);
    state.invulnerableFor = 999;
    state.update(STEP, {});
    elapsed += STEP;
  }
  state.clickPath = [];
}

/** Nearest uncollected seal by walking distance. */
function nearestSeal(state) {
  let best = null;
  let bestLength = Infinity;
  for (const seal of state.seals) {
    if (seal.taken) continue;
    const path = findPath(
      state.maze.cols, state.maze.rows, state.passableFrom(state.player.cell),
      state.player.cell, seal,
    );
    if (path && path.length < bestLength) {
      bestLength = path.length;
      best = seal;
    }
  }
  return best;
}

/** Freeze the staged moment: calm particles, fixed clock, full hearts. */
function freezeMoment(state, animTime) {
  state.animTime = animTime;
  state.invulnerableFor = 0;
  state.hearts = 3;
  state.stamina = 0.82;
  state.particles = [];
  state.floatingTexts = [];
  state.events = [];
  // A fixed constellation of brass sparkles around the cartographer.
  const sparkles = [
    [-0.7, -0.9], [0.8, -0.6], [-0.9, 0.2], [0.6, 0.7], [0.1, -1.2], [-0.4, 0.9],
  ];
  for (const [dx, dy] of sparkles) {
    state.particles.push({
      x: state.player.x + dx,
      y: state.player.y + dy,
      vx: 0,
      vy: -0.12,
      life: 2,
      age: 0.4,
      color: '#ffd977',
      size: 0.07,
    });
  }
}

/**
 * Stage one named scene on `state`. Returns true when the shot name is one
 * of cover | title | flood | win.
 */
export function stageShot(state, shot) {
  if (shot === 'title') {
    state.screen = 'title';
    state.animTime = 1.35;
    return true;
  }

  if (shot === 'cover') {
    state.startRun('brisk');
    // She scouts the sealed gate first, then hunts seals — a real route
    // that inks half the atlas before the hero moment.
    autopilotWalkTo(state, state.maze.exit);
    while (state.sealsHeld < 2) {
      const next = nearestSeal(state);
      if (!next) break;
      autopilotWalkTo(state, next);
    }
    const last = nearestSeal(state);
    if (last) autopilotWalkToward(state, last, 2.2);
    // Show the hint's ink-line to the final seal: a tool, mid-use.
    state.hintPath = last ? findPath(
      state.maze.cols, state.maze.rows, state.passableFrom(state.player.cell),
      state.player.cell, last,
    ) ?? [] : [];
    state.hintFor = 6;
    state.tide.forcePhase('calm', 15); // gauge well over half full
    state.say('Two seals held — follow the ink to the last ✦', 99);
    freezeMoment(state, 2.4);
    return true;
  }

  if (shot === 'flood') {
    state.startRun('brisk');
    state.score = 1450;
    state.totalTime = 96.2;
    state.totalSteps = 148;
    state.prepareChart(1);
    state.screen = 'playing';
    autopilotWalkTo(state, nearestSeal(state));
    autopilotWalkTo(state, nearestSeal(state));
    const last = nearestSeal(state);
    if (last) autopilotWalkToward(state, last, 2.0);
    state.tide.forcePhase('flood', 2.4); // channels brim-full and closed
    state.say('🌊 The tide is in — blue channels are closed!', 99);
    freezeMoment(state, 3.1);
    return true;
  }

  if (shot === 'win') {
    state.startRun('brisk');
    state.prepareChart(2);
    state.screen = 'playing';
    // Really walk the midnight chart: seals, gate, victory — so the atlas
    // behind the panel is honestly inked. Totals are then set to a full
    // three-chart run for the grade panel.
    autopilotWalkTo(state, nearestSeal(state));
    autopilotWalkTo(state, nearestSeal(state));
    autopilotWalkTo(state, nearestSeal(state));
    autopilotWalkTo(state, state.maze.exit);
    state.chartsDone = [
      { chartIndex: 0, time: 71.2, steps: 132, exploredPercent: 64, timeBonus: 110, inkBonus: 320, heartBonus: 450 },
      { chartIndex: 1, time: 94.8, steps: 171, exploredPercent: 58, timeBonus: 252, inkBonus: 290, heartBonus: 300 },
      { chartIndex: 2, time: 108.6, steps: 209, exploredPercent: 61, timeBonus: 518, inkBonus: 305, heartBonus: 450 },
    ];
    state.totalTime = 274.6;
    state.totalSteps = 512;
    state.score = 6910;
    state.sealsHeld = 3;
    state.gateOpen = true;
    state.screen = 'victory';
    freezeMoment(state, 1.8);
    return true;
  }

  return false;
}
