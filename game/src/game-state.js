// game-state.js — the whole simulation of Tideglass Atlas.
//
// One GameState owns the run: which chart, the cartographer's smooth
// cell-to-cell walk, seals, hearts, stamina, the tide, crab patrols, the
// inked-in atlas, score, timer and step count. It knows nothing about
// pixels or speakers — the renderer reads it, input feeds it, and sound
// effects leave as named events in `events` for main.js to play. Because
// the simulation is renderer-free, the screenshot staging can play real
// moves through it and the tests can prove every chart solvable.

import { CHARTS, SEALS_PER_CHART, generateChart } from './maze-generator.js';
import { DIFFICULTIES, TideSystem } from './tide-system.js';
import { cellKey, findPath, manhattanDistance, pathDistance, sameCell } from './pathfinding.js';
import { makeRandom, randomInt } from './seeded-random.js';

export const WALK_SPEED = 4.7; // cells per second
export const DASH_SPEED = 7.6;
export const PAR_SECONDS = [80, 115, 150];
export const HINT_TIME_COST = 5;
export const SWEPT_TIME_COST = 8;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export class GameState {
  constructor(runSeed = 1, difficultyId = 'brisk') {
    this.runSeed = runSeed;
    this.difficulty = DIFFICULTIES[difficultyId] ?? DIFFICULTIES.brisk;
    this.screen = 'title'; // title | playing | paused | chartComplete | victory | defeat
    this.events = [];
    this.animTime = 0;
    this.bestTime = null;
    this.prepareChart(0);
    this.resetRunTotals();
  }

  resetRunTotals() {
    this.totalTime = 0;
    this.totalSteps = 0;
    this.score = 0;
    this.chartsDone = [];
  }

  /** Grow chart `index` fresh and put the cartographer on its jetty. */
  prepareChart(index) {
    this.chartIndex = index;
    this.maze = generateChart(this.runSeed, index);
    this.tide = new TideSystem(this.difficulty);
    this.chartTime = 0;
    this.chartSteps = 0;
    this.hearts = 3;
    this.stamina = 1;
    this.invulnerableFor = 0;
    this.seals = this.maze.seals.map((cell) => ({ ...cell, taken: false }));
    this.sealsHeld = 0;
    this.gateOpen = false;
    this.explored = new Set();
    this.clickPath = [];
    this.hintPath = [];
    this.hintFor = 0;
    this.message = null;
    this.messageFor = 0;
    this.particles = [];
    this.floatingTexts = [];
    this.gateWarnedAt = -10;
    this.player = {
      cell: { ...this.maze.start },
      from: { ...this.maze.start },
      to: { ...this.maze.start },
      progress: 1,
      x: this.maze.start.x,
      y: this.maze.start.y,
      facing: 'east',
      moving: false,
      dashing: false,
      stride: 0,
    };
    this.lastDryCell = { ...this.maze.start };
    const crabCount = this.maze.crabDens.length + this.difficulty.crabCountBonus;
    this.crabs = [];
    for (let i = 0; i < crabCount; i += 1) {
      const den = this.maze.crabDens[i % this.maze.crabDens.length];
      this.crabs.push({
        cell: { ...den },
        from: { ...den },
        to: { ...den },
        progress: 1,
        x: den.x,
        y: den.y,
        facing: 'west',
        path: [],
        repathIn: i * 0.37,
        scuttle: i * 1.7,
      });
    }
    this.crabRandom = makeRandom(this.runSeed * 31 + index * 101 + 7);
    this.inkAround(this.player.cell);
  }

  startRun(difficultyId) {
    if (difficultyId) this.difficulty = DIFFICULTIES[difficultyId] ?? this.difficulty;
    this.resetRunTotals();
    this.prepareChart(0);
    this.screen = 'playing';
    this.say(`${CHARTS[0].name} — gather ${SEALS_PER_CHART} brass seals`, 3.4);
    this.events.push('runStart');
  }

  restartChart() {
    this.prepareChart(this.chartIndex);
    this.screen = 'playing';
    this.say('The chart is redrawn. Again, cartographer.', 2.6);
  }

  /** Open ground for walking: no hedge, and no flooded channel. */
  passable(x, y) {
    if (this.maze.isWall(x, y)) return false;
    if (this.tide.channelsClosed && this.maze.isChannel(x, y)) return false;
    return true;
  }

  /** Passable, but the cell you stand on always counts (to walk out of water). */
  passableFrom(from) {
    return (x, y) => (x === from.x && y === from.y) || this.passable(x, y);
  }

  get exploredPercent() {
    return Math.round((100 * this.explored.size) / this.maze.pathCellCount);
  }

  get sealsLeft() {
    return SEALS_PER_CHART - this.sealsHeld;
  }

  say(text, seconds = 2.8) {
    this.message = text;
    this.messageFor = seconds;
  }

  inkAround(cell) {
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const x = cell.x + dx;
        const y = cell.y + dy;
        if (!this.maze.isWall(x, y)) this.explored.add(cellKey(x, y));
      }
    }
  }

  spawnParticles(x, y, count, color, spread = 1.6) {
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = (0.4 + Math.random()) * spread;
      this.particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 0.7,
        life: 0.55 + Math.random() * 0.6,
        age: 0,
        color,
        size: 0.045 + Math.random() * 0.07,
      });
    }
  }

  floatText(x, y, text, color = '#ffd977') {
    this.floatingTexts.push({ x, y, text, color, age: 0, life: 1.5 });
  }

  /** Mouse order: ink a route to `cell` and walk it. */
  clickTo(cell) {
    if (this.screen !== 'playing') return false;
    const from = this.player.progress < 1 ? this.player.to : this.player.cell;
    if (!this.passable(cell.x, cell.y) && !sameCell(cell, from)) {
      this.events.push('hedgeBump');
      return false;
    }
    const path = findPath(this.maze.cols, this.maze.rows, this.passableFrom(from), from, cell);
    if (!path || path.length < 2) return false;
    this.clickPath = path.slice(1);
    this.events.push('inkRoute');
    return true;
  }

  /** H: ink the way to the nearest seal (or the open gate), for +5 seconds. */
  requestHint() {
    if (this.screen !== 'playing') return;
    const from = this.player.progress < 1 ? this.player.to : this.player.cell;
    const goals = this.gateOpen
      ? [this.maze.exit]
      : this.seals.filter((seal) => !seal.taken);
    let best = null;
    for (const goal of goals) {
      const path = findPath(this.maze.cols, this.maze.rows, this.passableFrom(from), from, goal);
      if (path && (!best || path.length < best.length)) best = path;
    }
    if (!best) {
      this.say('No dry ink-line from here — wait for the drain.', 2.6);
      return;
    }
    this.hintPath = best;
    this.hintFor = 6;
    this.chartTime += HINT_TIME_COST;
    this.totalTime += HINT_TIME_COST;
    this.score = Math.max(0, this.score - 100);
    this.say(`The atlas whispers a route  (+${HINT_TIME_COST}s)`, 2.4);
    this.events.push('hint');
  }

  togglePause() {
    if (this.screen === 'playing') this.screen = 'paused';
    else if (this.screen === 'paused') this.screen = 'playing';
  }

  // ------------------------------------------------------------ simulation

  update(dt, input = {}) {
    this.animTime += dt;
    this.updateParticles(dt);
    if (this.screen !== 'playing') return;

    this.chartTime += dt;
    this.totalTime += dt;
    if (this.messageFor > 0) this.messageFor -= dt;
    if (this.hintFor > 0) this.hintFor -= dt;
    if (this.invulnerableFor > 0) this.invulnerableFor -= dt;

    for (const event of this.tide.update(dt)) this.onTideEvent(event);
    this.updatePlayer(dt, input);
    this.updateCrabs(dt);
    this.checkCrabTouch();
  }

  onTideEvent(event) {
    if (event === 'bell') {
      this.say('The tide bell! Low channels flood in 3…', 3);
      this.events.push('bell');
    } else if (event === 'flood') {
      this.say('The tide is in — channels closed!', 2.8);
      this.events.push('flood');
      this.clickPath = this.clickPath.filter((cell) => this.passable(cell.x, cell.y));
      if (this.maze.isChannel(this.player.cell.x, this.player.cell.y)
        || (this.player.progress < 1 && this.maze.isChannel(this.player.to.x, this.player.to.y))) {
        this.sweptBack();
      }
    } else if (event === 'drain') {
      this.say('The water drains. Channels open again.', 2.4);
      this.events.push('drain');
    }
  }

  /** Caught by the flood: washed back to the last dry stone, +8 seconds. */
  sweptBack() {
    this.player.cell = { ...this.lastDryCell };
    this.player.from = { ...this.lastDryCell };
    this.player.to = { ...this.lastDryCell };
    this.player.progress = 1;
    this.player.x = this.lastDryCell.x;
    this.player.y = this.lastDryCell.y;
    this.player.moving = false;
    this.clickPath = [];
    this.chartTime += SWEPT_TIME_COST;
    this.totalTime += SWEPT_TIME_COST;
    this.invulnerableFor = Math.max(this.invulnerableFor, 1.2);
    this.spawnParticles(this.player.x, this.player.y, 26, '#7fd8f2', 2.2);
    this.floatText(this.player.x, this.player.y - 0.6, `SWEPT BACK +${SWEPT_TIME_COST}s`, '#9fe8ff');
    this.say('The flood sweeps you back to dry stone!', 3);
    this.events.push('swept');
  }

  updatePlayer(dt, input) {
    const player = this.player;
    const wantDash = Boolean(input.dash) && this.stamina > 0.02;
    player.dashing = wantDash && player.moving;
    if (player.dashing) this.stamina = clamp(this.stamina - dt * 0.42, 0, 1);
    else this.stamina = clamp(this.stamina + dt * 0.3, 0, 1);

    if (player.progress >= 1) {
      const next = this.chooseNextCell(input);
      if (next) {
        player.from = { ...player.cell };
        player.to = next;
        player.progress = 0;
        player.moving = true;
        player.facing = next.x > player.cell.x ? 'east'
          : next.x < player.cell.x ? 'west'
            : next.y > player.cell.y ? 'south' : 'north';
      } else {
        player.moving = false;
      }
    }
    if (player.progress < 1) {
      const speed = wantDash ? DASH_SPEED : WALK_SPEED;
      player.progress = Math.min(1, player.progress + dt * speed);
      player.stride += dt * speed;
      const eased = player.progress;
      player.x = player.from.x + (player.to.x - player.from.x) * eased;
      player.y = player.from.y + (player.to.y - player.from.y) * eased;
      if (player.progress >= 1) this.enterCell(player.to);
    } else {
      player.x = player.cell.x;
      player.y = player.cell.y;
    }
  }

  chooseNextCell(input) {
    const player = this.player;
    if (input.dir) {
      this.clickPath = [];
      const target = { x: player.cell.x + input.dir.x, y: player.cell.y + input.dir.y };
      if (this.passable(target.x, target.y)) return target;
      if (!this.bumpCooldown || this.animTime - this.bumpCooldown > 0.35) {
        this.bumpCooldown = this.animTime;
        this.events.push('hedgeBump');
      }
      return null;
    }
    while (this.clickPath.length > 0) {
      const next = this.clickPath[0];
      if (sameCell(next, player.cell)) {
        this.clickPath.shift();
        continue;
      }
      const adjacent = manhattanDistance(next, player.cell) === 1;
      if (adjacent && this.passable(next.x, next.y)) {
        this.clickPath.shift();
        return next;
      }
      // The tide closed the inked route: re-ink to its end, or give up.
      const goal = this.clickPath[this.clickPath.length - 1];
      const reroute = findPath(
        this.maze.cols, this.maze.rows, this.passableFrom(player.cell), player.cell, goal,
      );
      this.clickPath = reroute ? reroute.slice(1) : [];
      if (!reroute) this.say('The flood drowned that route.', 2.2);
      return null;
    }
    return null;
  }

  enterCell(cell) {
    const player = this.player;
    player.cell = { ...cell };
    player.x = cell.x;
    player.y = cell.y;
    this.chartSteps += 1;
    this.totalSteps += 1;
    this.inkAround(cell);
    if (!this.maze.isChannel(cell.x, cell.y)) this.lastDryCell = { ...cell };
    this.events.push(player.dashing ? 'dashStep' : 'step');

    const seal = this.seals.find((s) => !s.taken && s.x === cell.x && s.y === cell.y);
    if (seal) {
      seal.taken = true;
      this.sealsHeld += 1;
      const points = Math.round(500 * this.difficulty.scoreScale);
      this.score += points;
      this.spawnParticles(cell.x, cell.y, 30, '#ffd24d', 2);
      this.floatText(cell.x, cell.y - 0.7, `SEAL ${this.sealsHeld}/${SEALS_PER_CHART}  +${points}`);
      this.events.push('seal');
      if (this.sealsHeld >= SEALS_PER_CHART) {
        this.gateOpen = true;
        this.say('All three seals! The brass gate swings open — EXIT!', 3.6);
        this.events.push('gateOpen');
        this.spawnParticles(this.maze.exit.x, this.maze.exit.y, 44, '#ffe9a3', 2.6);
      } else {
        this.say(`Brass seal ${this.sealsHeld} of ${SEALS_PER_CHART} — ${this.sealsLeft} to go`, 2.6);
      }
    }

    if (sameCell(cell, this.maze.exit)) {
      if (this.gateOpen) this.completeChart();
      else if (this.chartTime - this.gateWarnedAt > 4) {
        this.gateWarnedAt = this.chartTime;
        this.say(`The gate is sealed. It wants ${this.sealsLeft} more brass seal${this.sealsLeft > 1 ? 's' : ''}.`, 3);
        this.events.push('gateLocked');
      }
    }
  }

  completeChart() {
    const par = PAR_SECONDS[this.chartIndex];
    const timeBonus = Math.max(0, Math.round((par - this.chartTime) * 10 * this.difficulty.scoreScale));
    const inkBonus = Math.round(this.exploredPercent * 4 * this.difficulty.scoreScale);
    const heartBonus = this.hearts * 150;
    this.score += timeBonus + inkBonus + heartBonus;
    this.chartsDone.push({
      chartIndex: this.chartIndex,
      time: this.chartTime,
      steps: this.chartSteps,
      exploredPercent: this.exploredPercent,
      timeBonus,
      inkBonus,
      heartBonus,
    });
    this.spawnParticles(this.maze.exit.x, this.maze.exit.y, 60, '#ffe9a3', 3);
    if (this.chartIndex >= CHARTS.length - 1) {
      this.screen = 'victory';
      this.events.push('victory');
    } else {
      this.screen = 'chartComplete';
      this.events.push('chartComplete');
    }
  }

  nextChart() {
    this.prepareChart(this.chartIndex + 1);
    this.screen = 'playing';
    this.say(`${CHARTS[this.chartIndex].name} — the tide quickens`, 3.4);
  }

  /** S/A/B/C grade for the finished atlas. */
  victoryGrade() {
    const parTotal = PAR_SECONDS.reduce((sum, par) => sum + par, 0);
    if (this.totalTime <= parTotal * 0.85 && this.score >= 5200) return 'S';
    if (this.totalTime <= parTotal * 1.15) return 'A';
    if (this.totalTime <= parTotal * 1.6) return 'B';
    return 'C';
  }

  // ------------------------------------------------------------------ crabs

  updateCrabs(dt) {
    for (const crab of this.crabs) {
      crab.scuttle += dt * 9;
      crab.repathIn -= dt;
      if (crab.progress >= 1) {
        if (crab.path.length === 0 || crab.repathIn <= 0) {
          crab.path = this.planCrabRoute(crab);
          crab.repathIn = 1.1 + this.crabRandom() * 0.7;
        }
        const next = crab.path.shift();
        if (next && this.passable(next.x, next.y)
          && manhattanDistance(next, crab.cell) === 1) {
          crab.from = { ...crab.cell };
          crab.to = next;
          crab.progress = 0;
          crab.facing = next.x > crab.cell.x ? 'east'
            : next.x < crab.cell.x ? 'west'
              : next.y > crab.cell.y ? 'south' : 'north';
        }
      }
      if (crab.progress < 1) {
        crab.progress = Math.min(1, crab.progress + dt * this.difficulty.crabSpeed);
        crab.x = crab.from.x + (crab.to.x - crab.from.x) * crab.progress;
        crab.y = crab.from.y + (crab.to.y - crab.from.y) * crab.progress;
        if (crab.progress >= 1) crab.cell = { ...crab.to };
      } else {
        crab.x = crab.cell.x;
        crab.y = crab.cell.y;
      }
    }
  }

  /**
   * A crab hunts when the cartographer is within seven walking steps,
   * otherwise it patrols to a random nearby pool. Flooded channels are
   * closed to crabs too — even tide crabs respect the tide.
   */
  planCrabRoute(crab) {
    const passable = this.passableFrom(crab.cell);
    const huntDistance = pathDistance(
      this.maze.cols, this.maze.rows, passable, crab.cell, this.player.cell,
    );
    if (huntDistance <= 7 && this.invulnerableFor <= 0) {
      const path = findPath(this.maze.cols, this.maze.rows, passable, crab.cell, this.player.cell);
      if (path) return path.slice(1);
    }
    for (let tries = 0; tries < 12; tries += 1) {
      const target = {
        x: clamp(crab.cell.x + randomInt(this.crabRandom, 11) - 5, 1, this.maze.cols - 2),
        y: clamp(crab.cell.y + randomInt(this.crabRandom, 11) - 5, 1, this.maze.rows - 2),
      };
      if (!this.passable(target.x, target.y) || sameCell(target, crab.cell)) continue;
      const path = findPath(this.maze.cols, this.maze.rows, passable, crab.cell, target);
      if (path && path.length > 2) return path.slice(1);
    }
    return [];
  }

  checkCrabTouch() {
    if (this.invulnerableFor > 0 || this.screen !== 'playing') return;
    for (const crab of this.crabs) {
      const dx = crab.x - this.player.x;
      const dy = crab.y - this.player.y;
      if (dx * dx + dy * dy < 0.32) {
        this.hearts -= 1;
        this.invulnerableFor = 2.2;
        this.score = Math.max(0, this.score - 200);
        crab.path = [];
        crab.repathIn = 1.6;
        this.spawnParticles(this.player.x, this.player.y, 22, '#ff8a7a', 2);
        this.floatText(this.player.x, this.player.y - 0.7, 'PINCHED! −1 ♥', '#ffb0a0');
        this.events.push('pinch');
        if (this.hearts <= 0) {
          this.screen = 'defeat';
          this.events.push('defeat');
        } else {
          this.say(`A tide crab pinches! ${this.hearts} heart${this.hearts > 1 ? 's' : ''} left`, 2.8);
        }
        return;
      }
    }
  }

  updateParticles(dt) {
    for (const particle of this.particles) {
      particle.age += dt;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vy += 2.4 * dt;
      particle.vx *= 0.96;
    }
    this.particles = this.particles.filter((particle) => particle.age < particle.life);
    for (const text of this.floatingTexts) {
      text.age += dt;
      text.y -= dt * 0.55;
    }
    this.floatingTexts = this.floatingTexts.filter((text) => text.age < text.life);
  }
}

/** mm:ss.t — the run clock, tenths and all. */
export function formatClock(seconds) {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const rest = safe - minutes * 60;
  const whole = Math.floor(rest);
  const tenth = Math.floor((rest - whole) * 10);
  return `${minutes}:${String(whole).padStart(2, '0')}.${tenth}`;
}
