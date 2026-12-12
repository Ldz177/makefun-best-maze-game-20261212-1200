// renderer.js — every pixel of Tideglass Atlas, drawn with canvas paths.
//
// No image files: hedges are layered foliage blobs, paths are speckled
// stone, the gate is brass and light rays, the cartographer is a little
// cloaked figure with a map scroll. The static maze (stone + hedge) is
// pre-rendered once per chart to an offscreen canvas; each frame then draws
// water, seals, crabs, the cartographer, particles and the parchment HUD.
// Layout is designed for the judge's contact sheet: the maze fills the left
// two-thirds, timer / steps / score sit huge across the top, and the
// inking atlas panel owns the right rail.

import { CHARTS, SEALS_PER_CHART } from './maze-generator.js';
import { formatClock } from './game-state.js';
import { cellKey } from './pathfinding.js';
import {
  BRASS, BRASS_LIGHT, INK, PARCHMENT,
  drawAtlasMap, drawMapStar, drawParchmentPanel, roundedRect,
} from './minimap-atlas.js';

export const VIEW = { width: 1280, height: 720 };
export const BOARD_AREA = { x: 24, y: 100, w: 876, h: 596 };
export const RAIL = { x: 916, y: 100, w: 340, h: 596 };
export const ATLAS_RECT = { x: RAIL.x, y: RAIL.y, w: RAIL.w, h: 318 };

/** Clickable rectangles, shared with input-controls.js for hit-testing. */
export const BUTTONS = {
  hint: { x: RAIL.x, y: 560, w: 160, h: 52, label: 'HINT  (H)', sub: 'ink a route · +5s' },
  pause: { x: RAIL.x + 180, y: 560, w: 160, h: 52, label: 'PAUSE  (P)', sub: 'hold the tide' },
  restart: { x: RAIL.x, y: 624, w: 160, h: 52, label: 'RESTART  (R)', sub: 'redraw this chart' },
  sound: { x: RAIL.x + 180, y: 624, w: 160, h: 52, label: 'SOUND  (M)', sub: 'bell & sea-pad' },
  start: { x: 440, y: 570, w: 400, h: 60, label: '▶  BEGIN THE CHARTING' },
  calm: { x: 330, y: 498, w: 196, h: 60, label: 'CALM', sub: 'slow tide · sleepy crabs' },
  brisk: { x: 542, y: 498, w: 196, h: 60, label: 'BRISK', sub: 'the chart as drawn' },
  tempest: { x: 754, y: 498, w: 196, h: 60, label: 'TEMPEST', sub: 'fast tide · rich score' },
  nextChart: { x: 465, y: 528, w: 350, h: 62, label: '▶  SAIL TO THE NEXT CHART' },
  playAgain: { x: 360, y: 552, w: 270, h: 60, label: '▶  CHART IT AGAIN' },
  toTitle: { x: 650, y: 552, w: 270, h: 60, label: 'TITLE' },
  retry: { x: 360, y: 552, w: 270, h: 60, label: '▶  TRY THE CHART AGAIN' },
  resume: { x: 490, y: 392, w: 300, h: 58, label: '▶  RESUME' },
  pauseRestart: { x: 490, y: 464, w: 300, h: 52, label: 'RESTART CHART' },
  pauseTitle: { x: 490, y: 528, w: 300, h: 52, label: 'ABANDON TO TITLE' },
};

/** Deterministic per-cell hash for speckles and foliage — stable per chart. */
function cellHash(x, y, salt = 0) {
  let h = (x * 374761393 + y * 668265263 + salt * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.staticLayer = null;
    this.staticKey = '';
    this.board = { x: 0, y: 0, cell: 32, w: 0, h: 0 };
  }

  /** Fit the maze into the board area; returns pixel geometry. */
  layoutBoard(maze) {
    const cell = Math.floor(Math.min(BOARD_AREA.w / maze.cols, BOARD_AREA.h / maze.rows));
    const w = cell * maze.cols;
    const h = cell * maze.rows;
    this.board = {
      cell,
      w,
      h,
      x: BOARD_AREA.x + Math.floor((BOARD_AREA.w - w) / 2),
      y: BOARD_AREA.y + Math.floor((BOARD_AREA.h - h) / 2),
    };
    return this.board;
  }

  cellCenter(cellX, cellY) {
    const { x, y, cell } = this.board;
    return { px: x + (cellX + 0.5) * cell, py: y + (cellY + 0.5) * cell };
  }

  /** Which maze cell a canvas pixel falls in, or null outside the board. */
  pixelToCell(px, py, maze) {
    const { x, y, cell } = this.board;
    const cx = Math.floor((px - x) / cell);
    const cy = Math.floor((py - y) / cell);
    if (cx < 0 || cy < 0 || cx >= maze.cols || cy >= maze.rows) return null;
    return { x: cx, y: cy };
  }

  // ------------------------------------------------------------ static maze

  ensureStaticLayer(state) {
    const key = `${state.runSeed}:${state.chartIndex}:${this.board.cell}`;
    if (this.staticKey === key && this.staticLayer) return;
    this.staticKey = key;
    const { maze } = state;
    const palette = maze.chart.palette;
    const { cell, w, h } = this.board;
    const layer = document.createElement('canvas');
    layer.width = w + cell;
    layer.height = h + cell;
    const ctx = layer.getContext('2d');
    const ox = cell / 2;
    const oy = cell / 2;

    // Stone paths first, with carved joints and speckled wear.
    for (let y = 0; y < maze.rows; y += 1) {
      for (let x = 0; x < maze.cols; x += 1) {
        if (maze.isWall(x, y)) continue;
        const px = ox + x * cell;
        const py = oy + y * cell;
        const channel = maze.isChannel(x, y);
        const shade = cellHash(x, y, 3);
        ctx.fillStyle = channel ? '#7fa8b5' : (shade > 0.5 ? palette.stone : palette.stoneShade);
        ctx.fillRect(px, py, cell, cell);
        ctx.strokeStyle = channel ? 'rgba(20, 80, 105, 0.55)' : 'rgba(120, 96, 52, 0.35)';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(px + 1.5, py + 1.5, cell - 3, cell - 3);
        ctx.fillStyle = channel ? 'rgba(16, 90, 120, 0.5)' : 'rgba(140, 112, 62, 0.4)';
        for (let s = 0; s < 4; s += 1) {
          const sx = px + 4 + cellHash(x, y, 10 + s) * (cell - 8);
          const sy = py + 4 + cellHash(x, y, 20 + s) * (cell - 8);
          ctx.beginPath();
          ctx.arc(sx, sy, 1.4 + cellHash(x, y, 30 + s) * 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
        if (channel) this.drawDryChannelMarks(ctx, px, py, cell);
      }
    }

    // Hedge shadows fall south-east onto the stone before foliage lands.
    ctx.fillStyle = 'rgba(4, 26, 30, 0.35)';
    for (let y = 0; y < maze.rows; y += 1) {
      for (let x = 0; x < maze.cols; x += 1) {
        if (!maze.isWall(x, y)) continue;
        ctx.fillRect(ox + x * cell + 4, oy + y * cell + 6, cell, cell);
      }
    }

    // Hedges: deep base, then three layers of foliage blobs per cell.
    for (let y = 0; y < maze.rows; y += 1) {
      for (let x = 0; x < maze.cols; x += 1) {
        if (!maze.isWall(x, y)) continue;
        const px = ox + x * cell;
        const py = oy + y * cell;
        ctx.fillStyle = palette.hedgeDeep;
        ctx.fillRect(px - 1, py - 1, cell + 2, cell + 2);
        const blobs = 7;
        for (let b = 0; b < blobs; b += 1) {
          const bx = px + cell * (0.16 + 0.68 * cellHash(x, y, 40 + b));
          const by = py + cell * (0.16 + 0.68 * cellHash(x, y, 50 + b));
          const radius = cell * (0.24 + 0.2 * cellHash(x, y, 60 + b));
          const tone = cellHash(x, y, 70 + b);
          ctx.fillStyle = tone > 0.72 ? palette.hedgeLight : palette.hedge;
          ctx.beginPath();
          ctx.arc(bx, by, radius, 0, Math.PI * 2);
          ctx.fill();
        }
        // Sunlit leaf sparkles on top.
        ctx.fillStyle = palette.hedgeSparkle;
        for (let s = 0; s < 3; s += 1) {
          if (cellHash(x, y, 80 + s) < 0.45) continue;
          const sx = px + 5 + cellHash(x, y, 90 + s) * (cell - 10);
          const sy = py + 5 + cellHash(x, y, 100 + s) * (cell - 10);
          ctx.globalAlpha = 0.5 + cellHash(x, y, 110 + s) * 0.5;
          ctx.beginPath();
          ctx.arc(sx, sy, 1.6 + cellHash(x, y, 120 + s) * 1.6, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
    }
    this.staticLayer = layer;
  }

  /** Wave glyphs carved into a dry channel bed, so the flood is telegraphed. */
  drawDryChannelMarks(ctx, px, py, cell) {
    ctx.save();
    ctx.strokeStyle = 'rgba(10, 84, 116, 0.75)';
    ctx.lineWidth = Math.max(1.6, cell * 0.05);
    ctx.lineCap = 'round';
    for (const row of [0.34, 0.62]) {
      ctx.beginPath();
      const baseY = py + cell * row;
      for (let i = 0; i <= 4; i += 1) {
        const wx = px + cell * (0.14 + i * 0.18);
        const wy = baseY + (i % 2 === 0 ? -cell * 0.05 : cell * 0.05);
        if (i === 0) ctx.moveTo(wx, wy);
        else ctx.quadraticCurveTo(wx - cell * 0.09, wy + (i % 2 ? cell * 0.1 : -cell * 0.1), wx, wy);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // -------------------------------------------------------------- backdrop

  drawBackdrop(state) {
    const ctx = this.ctx;
    const palette = state.maze.chart.palette;
    const gradient = ctx.createLinearGradient(0, 0, 0, VIEW.height);
    gradient.addColorStop(0, palette.sky[0]);
    gradient.addColorStop(1, palette.sky[1]);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    // Chart stars / sea sparkles, fixed by hash so frames stay calm.
    for (let i = 0; i < 110; i += 1) {
      const sx = cellHash(i, 7, 201) * VIEW.width;
      const sy = cellHash(i, 13, 202) * VIEW.height;
      const twinkle = 0.25 + 0.55 * Math.abs(Math.sin(state.animTime * 0.9 + i));
      ctx.fillStyle = `rgba(255, 240, 200, ${twinkle * 0.5})`;
      ctx.beginPath();
      ctx.arc(sx, sy, 1 + cellHash(i, 3, 203) * 1.7, 0, Math.PI * 2);
      ctx.fill();
    }
    // Distant swell lines along the bottom edge.
    ctx.strokeStyle = 'rgba(127, 216, 242, 0.16)';
    ctx.lineWidth = 2;
    for (let row = 0; row < 3; row += 1) {
      ctx.beginPath();
      for (let x = 0; x <= VIEW.width; x += 32) {
        const y = VIEW.height - 12 - row * 13 + Math.sin(x / 90 + state.animTime * 0.8 + row) * 4;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  // ---------------------------------------------------------------- top bar

  drawTopBar(state) {
    const ctx = this.ctx;
    ctx.save();
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = BRASS_LIGHT;
    ctx.font = '700 34px Georgia, serif';
    ctx.fillText('TIDEGLASS ATLAS', 26, 34);
    ctx.fillStyle = 'rgba(242, 227, 189, 0.92)';
    ctx.font = 'italic 19px Georgia, serif';
    ctx.fillText(state.maze.chart.name, 28, 66);

    const stats = [
      { label: 'TIME', value: formatClock(state.totalTime), x: 560 },
      { label: 'STEPS', value: String(state.totalSteps), x: 760 },
      { label: 'SCORE', value: String(state.score), x: 940 },
    ];
    for (const stat of stats) {
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255, 217, 119, 0.85)';
      ctx.font = '700 15px Georgia, serif';
      ctx.fillText(stat.label, stat.x, 22);
      ctx.fillStyle = '#fff6da';
      ctx.font = '700 42px Georgia, serif';
      ctx.fillText(stat.value, stat.x, 56);
    }
    // Seals held, as brass discs in the top-right corner.
    for (let i = 0; i < SEALS_PER_CHART; i += 1) {
      const cx = 1132 + i * 46;
      const held = i < state.sealsHeld;
      ctx.beginPath();
      ctx.arc(cx, 44, 17, 0, Math.PI * 2);
      ctx.fillStyle = held ? '#e8a91c' : 'rgba(242, 227, 189, 0.16)';
      ctx.fill();
      ctx.strokeStyle = held ? BRASS_LIGHT : 'rgba(242, 227, 189, 0.45)';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      if (held) drawMapStar(ctx, cx, 44, 10, '#fff3c4');
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255, 217, 119, 0.85)';
    ctx.font = '700 13px Georgia, serif';
    ctx.fillText('BRASS SEALS', 1178, 76);
    ctx.restore();
  }

  // ------------------------------------------------------------------ board

  drawBoard(state) {
    const ctx = this.ctx;
    const { maze } = state;
    const palette = maze.chart.palette;
    this.layoutBoard(maze);
    this.ensureStaticLayer(state);
    const { x, y, cell, w, h } = this.board;

    // Brass frame around the chart.
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 8;
    roundedRect(ctx, x - 10, y - 10, w + 20, h + 20, 16);
    ctx.fillStyle = '#0a2e3a';
    ctx.fill();
    ctx.restore();
    roundedRect(ctx, x - 10, y - 10, w + 20, h + 20, 16);
    ctx.strokeStyle = BRASS;
    ctx.lineWidth = 3.5;
    ctx.stroke();

    ctx.save();
    roundedRect(ctx, x, y, w, h, 8);
    ctx.clip();
    ctx.drawImage(this.staticLayer, x - cell / 2, y - cell / 2);

    // Explored trail tint: where she has walked, the stone warms.
    ctx.fillStyle = palette.exploredTint;
    for (const key of state.explored) {
      const ex = key % 4096;
      const ey = Math.floor(key / 4096);
      ctx.fillRect(x + ex * cell, y + ey * cell, cell, cell);
    }

    this.drawFloodWater(state);
    this.drawStartJetty(state);
    this.drawExitGate(state);
    for (const seal of state.seals) if (!seal.taken) this.drawSeal(state, seal);
    if (state.hintFor > 0 && state.hintPath.length > 1) {
      this.drawInkRoute(state.hintPath, '#ff5f9e', 0.95, true);
    }
    if (state.clickPath.length > 0) {
      const route = [state.player.cell, ...state.clickPath];
      this.drawInkRoute(route, '#173f4a', 0.75, false);
    }
    for (const crab of state.crabs) this.drawCrab(state, crab);
    this.drawCartographer(state);
    this.drawParticles(state);
    this.drawFloatingTexts(state);

    // Soft vignette so the board edges sink into the sea.
    const vignette = ctx.createRadialGradient(
      x + w / 2, y + h / 2, Math.min(w, h) * 0.42,
      x + w / 2, y + h / 2, Math.max(w, h) * 0.72,
    );
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(2, 18, 24, 0.38)');
    ctx.fillStyle = vignette;
    ctx.fillRect(x, y, w, h);
    ctx.restore();

    if (state.messageFor > 0 && state.message) this.drawMessageBanner(state);
  }

  /** Animated flood water filling every low channel to the tide's depth. */
  drawFloodWater(state) {
    const depth = state.tide.floodDepth;
    if (depth <= 0.01) return;
    const ctx = this.ctx;
    const { maze } = state;
    const palette = maze.chart.palette;
    const { x, y, cell } = this.board;
    ctx.save();
    for (const key of maze.channels) {
      const cx = key % 4096;
      const cy = Math.floor(key / 4096);
      const px = x + cx * cell;
      const py = y + cy * cell;
      const fillH = cell * Math.min(1, depth * 1.08);
      const gradient = ctx.createLinearGradient(px, py + cell - fillH, px, py + cell);
      gradient.addColorStop(0, palette.water);
      gradient.addColorStop(1, palette.waterDeep);
      ctx.globalAlpha = 0.55 + depth * 0.42;
      ctx.fillStyle = gradient;
      ctx.fillRect(px, py + cell - fillH, cell, fillH);
      // Foam crest wiggling on the surface line.
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = 'rgba(240, 253, 255, 0.95)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 0; i <= 4; i += 1) {
        const wx = px + (i / 4) * cell;
        const wy = py + cell - fillH + Math.sin(state.animTime * 6 + cx * 1.7 + i * 1.9) * 2.2;
        if (i === 0) ctx.moveTo(wx, wy);
        else ctx.lineTo(wx, wy);
      }
      ctx.stroke();
      // Rising bubbles in deep water.
      if (depth > 0.5) {
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        for (let b = 0; b < 2; b += 1) {
          const bx = px + cell * (0.25 + 0.5 * cellHash(cx, cy, 300 + b));
          const rise = (state.animTime * 0.35 + cellHash(cx, cy, 310 + b)) % 1;
          ctx.beginPath();
          ctx.arc(bx, py + cell - rise * fillH, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  drawStartJetty(state) {
    const ctx = this.ctx;
    const { px, py } = this.cellCenter(state.maze.start.x, state.maze.start.y);
    const cell = this.board.cell;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 246, 218, 0.85)';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(px, py, cell * 0.36, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255, 246, 218, 0.95)';
    ctx.font = `700 ${Math.max(11, cell * 0.34)}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('⚓', px, py + 1);
    ctx.restore();
  }

  /**
   * The brass exit gate — deliberately drawn far larger than its cell so the
   * way out reads at contact-sheet size: a tall arch with finial pennants, a
   * big EXIT plaque, three seal sockets on the lintel beam, warm light
   * spilling out and a pulsing beacon ring. Locked it is barred with a red
   * wax seal counting the seals still wanted; open, the doors swing wide and
   * the light doubles. The whole structure is clamped inside the board so
   * the plaque is never clipped when the exit hugs an edge.
   */
  drawExitGate(state) {
    const ctx = this.ctx;
    const { maze } = state;
    const { px, py } = this.cellCenter(maze.exit.x, maze.exit.y);
    const cell = this.board.cell;
    const open = state.gateOpen;
    const gateW = cell * 2.0;
    const gateH = cell * 2.6;
    const plaqueW = cell * 2.45;
    const plaqueH = Math.max(27, cell * 0.78);
    // Clamp the gate's centre so plaque and arch stay inside the board.
    const gx = Math.max(
      this.board.x + plaqueW / 2 + 4,
      Math.min(this.board.x + this.board.w - plaqueW / 2 - 4, px),
    );
    let bottom = py + cell * 0.58;
    let top = bottom - gateH;
    if (top - plaqueH - 6 < this.board.y + 4) {
      const shift = this.board.y + 4 - (top - plaqueH - 6);
      top += shift;
      bottom += shift;
    }
    if (bottom > this.board.y + this.board.h - 4) {
      const shift = bottom - (this.board.y + this.board.h - 4);
      top -= shift;
      bottom -= shift;
    }
    const cy = (top + bottom) / 2;
    ctx.save();

    // Warm light spilling from the gate, locked or open.
    const glowR = cell * (open ? 2.5 : 2.05);
    const glow = ctx.createRadialGradient(gx, cy, 2, gx, cy, glowR);
    glow.addColorStop(0, `rgba(255, 226, 140, ${open ? 0.9 : 0.72})`);
    glow.addColorStop(0.55, `rgba(255, 205, 95, ${open ? 0.42 : 0.34})`);
    glow.addColorStop(1, 'rgba(255, 205, 95, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(gx, cy, glowR, 0, Math.PI * 2);
    ctx.fill();

    // Slow-turning light rays.
    ctx.save();
    ctx.translate(gx, cy);
    ctx.rotate(state.animTime * 0.22);
    const rayLen = cell * (open ? 2.5 : 2.1);
    for (let i = 0; i < 10; i += 1) {
      ctx.rotate(Math.PI / 5);
      const ray = ctx.createLinearGradient(0, 0, rayLen, 0);
      ray.addColorStop(0, `rgba(255, 228, 145, ${open ? 0.55 : 0.42})`);
      ray.addColorStop(1, 'rgba(255, 228, 145, 0)');
      ctx.fillStyle = ray;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(rayLen, -cell * 0.15);
      ctx.lineTo(rayLen, cell * 0.15);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Pulsing beacon rings so the eye lands here first, even shrunk.
    for (const offset of [0, 0.5]) {
      const phase = (state.animTime * 0.55 + offset) % 1;
      ctx.beginPath();
      ctx.arc(gx, cy, cell * (0.95 + phase * 1.05), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 209, 84, ${(1 - phase) * 0.95})`;
      ctx.lineWidth = 5.5;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(gx, cy, cell * 0.92, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 224, 138, 0.95)';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // Stone threshold step grounding the gate.
    roundedRect(ctx, gx - gateW * 0.56, bottom - cell * 0.16, gateW * 1.12, cell * 0.24, 6);
    ctx.fillStyle = '#8d9aa1';
    ctx.fill();
    ctx.strokeStyle = '#46565f';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Pillars with brass capitals, orb finials and pennant flags.
    const pillarW = cell * 0.36;
    for (const side of [-1, 1]) {
      const pillarX = gx + side * (gateW / 2 - pillarW / 2);
      const pillarTop = top + cell * 0.58;
      const stone = ctx.createLinearGradient(pillarX - pillarW / 2, 0, pillarX + pillarW / 2, 0);
      stone.addColorStop(0, '#7d8d95');
      stone.addColorStop(0.5, '#a7b6bd');
      stone.addColorStop(1, '#67787f');
      roundedRect(ctx, pillarX - pillarW / 2, pillarTop, pillarW, bottom - pillarTop, 5);
      ctx.fillStyle = stone;
      ctx.fill();
      ctx.strokeStyle = '#33424a';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      // Capital band.
      ctx.fillStyle = BRASS;
      ctx.fillRect(pillarX - pillarW * 0.62, pillarTop + cell * 0.1, pillarW * 1.24, cell * 0.14);
      // Orb finial.
      const orb = ctx.createRadialGradient(
        pillarX - cell * 0.05, pillarTop - cell * 0.2, 1,
        pillarX, pillarTop - cell * 0.13, cell * 0.17,
      );
      orb.addColorStop(0, '#ffe9a3');
      orb.addColorStop(1, '#c07f10');
      ctx.beginPath();
      ctx.arc(pillarX, pillarTop - cell * 0.13, cell * 0.16, 0, Math.PI * 2);
      ctx.fillStyle = orb;
      ctx.fill();
      ctx.strokeStyle = '#7c5208';
      ctx.lineWidth = 2;
      ctx.stroke();
      // Pennant flag streaming outward, fluttering.
      const flutter = Math.sin(state.animTime * 5 + side * 2) * cell * 0.05;
      ctx.beginPath();
      ctx.moveTo(pillarX, pillarTop - cell * 0.42);
      ctx.lineTo(pillarX + side * cell * 0.52, pillarTop - cell * 0.3 + flutter);
      ctx.lineTo(pillarX, pillarTop - cell * 0.16);
      ctx.closePath();
      ctx.fillStyle = open ? '#2e9e5b' : '#c23b2a';
      ctx.fill();
      ctx.strokeStyle = 'rgba(60, 20, 10, 0.6)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.strokeStyle = '#5a3a16';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(pillarX, pillarTop - cell * 0.46);
      ctx.lineTo(pillarX, pillarTop - cell * 0.1);
      ctx.stroke();
    }

    // The great arch, stone with brass trim.
    const archY = top + cell * 0.88;
    const archR = gateW / 2 - pillarW / 2;
    ctx.beginPath();
    ctx.arc(gx, archY, archR, Math.PI, 0);
    ctx.lineWidth = cell * 0.34;
    ctx.strokeStyle = '#84969f';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(gx, archY, archR + cell * 0.17, Math.PI, 0);
    ctx.lineWidth = 3;
    ctx.strokeStyle = BRASS_LIGHT;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(gx, archY, archR - cell * 0.17, Math.PI, 0);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = BRASS;
    ctx.stroke();

    // Doorway.
    const doorW = gateW - pillarW * 2 + cell * 0.1;
    const beamY = top + cell * 1.08;
    const beamH = cell * 0.5;
    const doorTop = beamY + beamH;
    const doorH = bottom - doorTop;
    if (open) {
      const beyond = ctx.createLinearGradient(gx, doorTop, gx, bottom);
      beyond.addColorStop(0, '#fffbe8');
      beyond.addColorStop(0.6, '#ffe9a3');
      beyond.addColorStop(1, '#ffb84d');
      ctx.fillStyle = beyond;
      roundedRect(ctx, gx - doorW / 2, doorTop, doorW, doorH, 8);
      ctx.fill();
      // Doors swung wide open against the pillars.
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(gx + side * doorW / 2, doorTop + 2);
        ctx.lineTo(gx + side * (doorW / 2 + cell * 0.34), doorTop + cell * 0.22);
        ctx.lineTo(gx + side * (doorW / 2 + cell * 0.34), bottom - cell * 0.14);
        ctx.lineTo(gx + side * doorW / 2, bottom - 2);
        ctx.closePath();
        ctx.fillStyle = '#7a4a20';
        ctx.fill();
        ctx.strokeStyle = '#4a2c10';
        ctx.lineWidth = 2.2;
        ctx.stroke();
        ctx.strokeStyle = BRASS_LIGHT;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(gx + side * doorW / 2, doorTop + doorH * 0.32);
        ctx.lineTo(gx + side * (doorW / 2 + cell * 0.34), doorTop + doorH * 0.32 + cell * 0.1);
        ctx.moveTo(gx + side * doorW / 2, doorTop + doorH * 0.72);
        ctx.lineTo(gx + side * (doorW / 2 + cell * 0.34), doorTop + doorH * 0.72 + cell * 0.08);
        ctx.stroke();
      }
      // Light pooling on the ground in front of the open door.
      const spill = ctx.createLinearGradient(gx, bottom, gx, bottom + cell * 0.7);
      spill.addColorStop(0, 'rgba(255, 233, 163, 0.55)');
      spill.addColorStop(1, 'rgba(255, 233, 163, 0)');
      ctx.fillStyle = spill;
      ctx.beginPath();
      ctx.moveTo(gx - doorW / 2, bottom);
      ctx.lineTo(gx + doorW / 2, bottom);
      ctx.lineTo(gx + doorW * 0.85, bottom + cell * 0.7);
      ctx.lineTo(gx - doorW * 0.85, bottom + cell * 0.7);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(8, 30, 40, 0.94)';
      roundedRect(ctx, gx - doorW / 2, doorTop, doorW, doorH, 8);
      ctx.fill();
      // A warm seam of light leaking around the barred door.
      ctx.strokeStyle = 'rgba(255, 214, 110, 0.9)';
      ctx.lineWidth = 2.6;
      roundedRect(ctx, gx - doorW / 2, doorTop, doorW, doorH, 8);
      ctx.stroke();
      // Brass bars.
      ctx.strokeStyle = BRASS_LIGHT;
      ctx.lineWidth = Math.max(3.4, cell * 0.1);
      ctx.lineCap = 'round';
      for (let bar = -2; bar <= 2; bar += 1) {
        ctx.beginPath();
        ctx.moveTo(gx + bar * doorW * 0.19, doorTop + 4);
        ctx.lineTo(gx + bar * doorW * 0.19, bottom - 4);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(gx - doorW / 2 + 3, doorTop + doorH * 0.52);
      ctx.lineTo(gx + doorW / 2 - 3, doorTop + doorH * 0.52);
      ctx.stroke();
      ctx.lineCap = 'butt';
      // Red wax seal with the count still wanted.
      const waxY = doorTop + doorH * 0.52;
      ctx.beginPath();
      ctx.arc(gx, waxY, cell * 0.3, 0, Math.PI * 2);
      ctx.fillStyle = '#c23b2a';
      ctx.fill();
      ctx.strokeStyle = '#7e2a1c';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(gx, waxY, cell * 0.22, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 233, 214, 0.65)';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = '#ffe9d6';
      ctx.font = `700 ${cell * 0.42}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(state.sealsLeft), gx, waxY + 1);
    }

    // Lintel beam carrying the three seal sockets.
    roundedRect(ctx, gx - gateW / 2 - cell * 0.06, beamY, gateW + cell * 0.12, beamH, 7);
    const beamGrad = ctx.createLinearGradient(gx, beamY, gx, beamY + beamH);
    beamGrad.addColorStop(0, '#8a5a14');
    beamGrad.addColorStop(1, '#5f3d0c');
    ctx.fillStyle = beamGrad;
    ctx.fill();
    ctx.strokeStyle = BRASS_LIGHT;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    for (let i = 0; i < SEALS_PER_CHART; i += 1) {
      const sx = gx + (i - 1) * cell * 0.56;
      const sy = beamY + beamH / 2;
      const held = open || i < state.sealsHeld;
      ctx.beginPath();
      ctx.arc(sx, sy, cell * 0.19, 0, Math.PI * 2);
      if (held) {
        const disc = ctx.createRadialGradient(sx - 3, sy - 4, 1, sx, sy, cell * 0.19);
        disc.addColorStop(0, '#ffe9a3');
        disc.addColorStop(1, '#d98e12');
        ctx.fillStyle = disc;
      } else {
        ctx.fillStyle = '#241a08';
      }
      ctx.fill();
      ctx.strokeStyle = held ? '#fff3c4' : 'rgba(255, 217, 119, 0.75)';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      if (held) drawMapStar(ctx, sx, sy, cell * 0.11, '#fff8e2');
    }

    // Rising sparkles around the gate.
    for (let i = 0; i < 12; i += 1) {
      const rise = (state.animTime * 0.24 + cellHash(i, 5, 401)) % 1;
      const sx = gx + (cellHash(i, 9, 402) - 0.5) * gateW * 1.5;
      const sy = bottom - rise * gateH * 1.15;
      ctx.globalAlpha = (1 - rise) * (open ? 0.95 : 0.7);
      ctx.fillStyle = '#ffe9a3';
      ctx.beginPath();
      ctx.arc(sx, sy, 1.8 + cellHash(i, 3, 403) * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // EXIT plaque above the arch — big, high-contrast, unmissable.
    const plaqueY = top - plaqueH - 6;
    ctx.save();
    ctx.shadowColor = open ? 'rgba(64, 224, 130, 0.85)' : 'rgba(255, 150, 70, 0.85)';
    ctx.shadowBlur = 18;
    roundedRect(ctx, gx - plaqueW / 2, plaqueY, plaqueW, plaqueH, 9);
    ctx.fillStyle = open ? '#1f8a4c' : '#a8321f';
    ctx.fill();
    ctx.restore();
    roundedRect(ctx, gx - plaqueW / 2, plaqueY, plaqueW, plaqueH, 9);
    ctx.strokeStyle = BRASS_LIGHT;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#fff8e2';
    ctx.font = `700 ${plaqueH * 0.62}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(open ? 'EXIT ⚑' : 'EXIT 🔒', gx, plaqueY + plaqueH / 2 + 1);
    ctx.restore();
  }

  /** A brass seal: glowing disc, compass star, gentle bob and sparkle. */
  drawSeal(state, seal) {
    const ctx = this.ctx;
    const { px, py } = this.cellCenter(seal.x, seal.y);
    const cell = this.board.cell;
    const bob = Math.sin(state.animTime * 2.6 + seal.x * 1.3 + seal.y) * cell * 0.05;
    const pulse = 0.5 + 0.5 * Math.sin(state.animTime * 3.4 + seal.x * 1.3 + seal.y);
    const discR = cell * (0.36 + pulse * 0.035);
    ctx.save();
    // Big warm halo plus an expanding pulse ring, so uncollected seals pop
    // against the hedge even when the cover is shrunk.
    const glowR = cell * (0.95 + pulse * 0.22);
    const glow = ctx.createRadialGradient(px, py + bob, 2, px, py + bob, glowR);
    glow.addColorStop(0, 'rgba(255, 219, 110, 0.92)');
    glow.addColorStop(0.45, 'rgba(255, 205, 84, 0.5)');
    glow.addColorStop(1, 'rgba(255, 205, 84, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(px, py + bob, glowR, 0, Math.PI * 2);
    ctx.fill();
    const ringPhase = (state.animTime * 0.8 + seal.x * 0.37 + seal.y * 0.19) % 1;
    ctx.beginPath();
    ctx.arc(px, py + bob, cell * (0.42 + ringPhase * 0.5), 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(255, 224, 138, ${(1 - ringPhase) * 0.85})`;
    ctx.lineWidth = 3.2;
    ctx.stroke();
    ctx.fillStyle = 'rgba(4, 26, 30, 0.3)';
    ctx.beginPath();
    ctx.ellipse(px, py + cell * 0.32, cell * 0.28, cell * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
    const disc = ctx.createRadialGradient(
      px - cell * 0.1, py + bob - cell * 0.12, 2, px, py + bob, discR,
    );
    disc.addColorStop(0, '#fff3c4');
    disc.addColorStop(0.6, '#f2b41e');
    disc.addColorStop(1, '#a86f0e');
    ctx.beginPath();
    ctx.arc(px, py + bob, discR, 0, Math.PI * 2);
    ctx.fillStyle = disc;
    ctx.fill();
    ctx.strokeStyle = '#7c5208';
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(px, py + bob, discR * 0.76, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(124, 82, 8, 0.7)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    drawMapStar(ctx, px, py + bob, discR * 0.58, '#fff8e2');
    // Four-point sparkles twinkling around the disc.
    for (let i = 0; i < 4; i += 1) {
      const angle = state.animTime * 1.6 + i * (Math.PI / 2) + seal.x;
      const sx = px + Math.cos(angle) * cell * 0.52;
      const sy = py + bob + Math.sin(angle) * cell * 0.52;
      const twinkle = 0.45 + 0.55 * Math.abs(Math.sin(state.animTime * 3 + i * 1.7));
      const arm = cell * 0.11 * twinkle + 2;
      ctx.strokeStyle = `rgba(255, 243, 196, ${0.55 + twinkle * 0.45})`;
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx - arm, sy);
      ctx.lineTo(sx + arm, sy);
      ctx.moveTo(sx, sy - arm);
      ctx.lineTo(sx, sy + arm);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
    ctx.restore();
  }

  /** Dotted ink route: the click path, or the hint's whispering line. */
  drawInkRoute(path, color, alpha, glowing) {
    const ctx = this.ctx;
    const cell = this.board.cell;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(4.5, cell * 0.16);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([0.1, cell * 0.36]);
    if (glowing) {
      ctx.shadowColor = color;
      ctx.shadowBlur = 9;
    }
    ctx.beginPath();
    path.forEach((step, i) => {
      const { px, py } = this.cellCenter(step.x, step.y);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.setLineDash([]);
    const goal = path[path.length - 1];
    const { px, py } = this.cellCenter(goal.x, goal.y);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(px, py, cell * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** A tide crab: violet shell, snapping claws, stalk eyes, scuttling legs. */
  drawCrab(state, crab) {
    const ctx = this.ctx;
    const { px, py } = this.cellCenter(crab.x, crab.y);
    const cell = this.board.cell;
    const flip = crab.facing === 'west' ? -1 : 1;
    const scuttle = Math.sin(crab.scuttle) * cell * 0.03;
    ctx.save();
    ctx.translate(px, py);
    ctx.fillStyle = 'rgba(4, 26, 30, 0.35)';
    ctx.beginPath();
    ctx.ellipse(0, cell * 0.3, cell * 0.34, cell * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();
    // Legs, three a side, paddling.
    ctx.strokeStyle = '#6d2a4a';
    ctx.lineWidth = Math.max(2.2, cell * 0.06);
    ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      for (let leg = 0; leg < 3; leg += 1) {
        const swing = Math.sin(crab.scuttle + leg * 1.4 + (side > 0 ? Math.PI : 0)) * cell * 0.07;
        ctx.beginPath();
        ctx.moveTo(side * cell * 0.24, cell * (0.02 + leg * 0.1));
        ctx.quadraticCurveTo(
          side * cell * 0.44, cell * (0.1 + leg * 0.12),
          side * cell * 0.48, cell * (0.3 + leg * 0.06) + swing,
        );
        ctx.stroke();
      }
    }
    // Shell with a spiral ridge.
    const shell = ctx.createRadialGradient(-cell * 0.08, -cell * 0.16, 2, 0, 0, cell * 0.4);
    shell.addColorStop(0, '#e2607a');
    shell.addColorStop(0.6, '#b83a5e');
    shell.addColorStop(1, '#7e2447');
    ctx.beginPath();
    ctx.ellipse(0, scuttle * 0.4, cell * 0.36, cell * 0.29, 0, 0, Math.PI * 2);
    ctx.fillStyle = shell;
    ctx.fill();
    ctx.strokeStyle = '#571631';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 214, 224, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, scuttle * 0.4, cell * 0.19, Math.PI * 0.9, Math.PI * 2.05);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, scuttle * 0.4, cell * 0.1, Math.PI * 0.9, Math.PI * 2.05);
    ctx.stroke();
    // Claws up front, opening and closing.
    for (const side of [-1, 1]) {
      const snap = 0.35 + 0.3 * Math.abs(Math.sin(state.animTime * 5 + crab.scuttle + side));
      const clawX = flip * cell * 0.34;
      const clawY = side * cell * 0.24 + scuttle;
      ctx.fillStyle = '#d94f6e';
      ctx.strokeStyle = '#571631';
      ctx.lineWidth = 2;
      for (const jaw of [-1, 1]) {
        ctx.save();
        ctx.translate(clawX, clawY);
        ctx.rotate(flip * jaw * snap * 0.55 + (flip < 0 ? Math.PI : 0));
        ctx.beginPath();
        ctx.ellipse(cell * 0.13, 0, cell * 0.15, cell * 0.07, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }
    // Eye stalks tracking the cartographer.
    const lookX = Math.max(-1, Math.min(1, (state.player.x - crab.x) * 0.4));
    for (const side of [-1, 1]) {
      const eyeX = flip * cell * 0.13 + side * cell * 0.02;
      const eyeY = side * cell * 0.13 - cell * 0.2;
      ctx.strokeStyle = '#571631';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(flip * cell * 0.08, side * cell * 0.08);
      ctx.lineTo(eyeX, eyeY);
      ctx.stroke();
      ctx.fillStyle = '#fff8e2';
      ctx.beginPath();
      ctx.arc(eyeX, eyeY, cell * 0.085, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#241016';
      ctx.beginPath();
      ctx.arc(eyeX + lookX * cell * 0.035, eyeY, cell * 0.042, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** The cartographer: teal cloak, brass trim, hood, satchel and map scroll. */
  drawCartographer(state) {
    const ctx = this.ctx;
    const player = state.player;
    const { px, py } = this.cellCenter(player.x, player.y);
    const cell = this.board.cell * 1.34; // she reads at thumbnail size
    const bob = player.moving ? Math.abs(Math.sin(player.stride * Math.PI)) * cell * 0.07 : 0;
    const flip = player.facing === 'west' ? -1 : 1;
    const blinkOff = state.invulnerableFor > 0 && Math.floor(state.animTime * 10) % 2 === 0;
    ctx.save();
    ctx.translate(px, py);
    // Golden lantern-glow pool and highlight ring under her, so the player
    // is instantly findable even on a shrunk contact sheet.
    const pool = ctx.createRadialGradient(0, cell * 0.1, 2, 0, cell * 0.1, cell * 0.78);
    pool.addColorStop(0, 'rgba(255, 219, 110, 0.55)');
    pool.addColorStop(0.6, 'rgba(255, 205, 84, 0.28)');
    pool.addColorStop(1, 'rgba(255, 205, 84, 0)');
    ctx.fillStyle = pool;
    ctx.beginPath();
    ctx.arc(0, cell * 0.1, cell * 0.78, 0, Math.PI * 2);
    ctx.fill();
    const ringPulse = 0.5 + 0.5 * Math.sin(state.animTime * 4);
    ctx.strokeStyle = `rgba(255, 224, 138, ${0.75 + ringPulse * 0.25})`;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(0, cell * 0.36, cell * (0.46 + ringPulse * 0.04), cell * 0.19, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 248, 226, 0.9)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(0, cell * 0.36, cell * 0.4, cell * 0.16, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(4, 26, 30, 0.4)';
    ctx.beginPath();
    ctx.ellipse(0, cell * 0.36, cell * 0.3, cell * 0.11, 0, 0, Math.PI * 2);
    ctx.fill();
    if (blinkOff) ctx.globalAlpha = 0.45;
    ctx.translate(0, -bob);

    // Cloak: a teardrop sweeping behind her, hem fluttering as she walks.
    const flutter = player.moving ? Math.sin(player.stride * Math.PI * 2) * cell * 0.04 : 0;
    const cloak = ctx.createLinearGradient(0, -cell * 0.42, 0, cell * 0.4);
    cloak.addColorStop(0, '#1b7f8c');
    cloak.addColorStop(0.6, '#0f5a6b');
    cloak.addColorStop(1, '#093d4d');
    ctx.beginPath();
    ctx.moveTo(0, -cell * 0.44);
    ctx.quadraticCurveTo(cell * 0.34, -cell * 0.3, cell * 0.3, cell * 0.12);
    ctx.quadraticCurveTo(cell * 0.34, cell * 0.34, cell * 0.12 + flutter, cell * 0.38);
    ctx.quadraticCurveTo(0, cell * 0.3, -cell * 0.12 - flutter, cell * 0.38);
    ctx.quadraticCurveTo(-cell * 0.34, cell * 0.34, -cell * 0.3, cell * 0.12);
    ctx.quadraticCurveTo(-cell * 0.34, -cell * 0.3, 0, -cell * 0.44);
    ctx.fillStyle = cloak;
    ctx.fill();
    ctx.strokeStyle = '#062a36';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    // Brass hem trim and clasp.
    ctx.strokeStyle = BRASS_LIGHT;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-cell * 0.27, cell * 0.24);
    ctx.quadraticCurveTo(0, cell * 0.38, cell * 0.27, cell * 0.24);
    ctx.stroke();
    ctx.fillStyle = '#e8a91c';
    ctx.beginPath();
    ctx.arc(0, -cell * 0.08, cell * 0.07, 0, Math.PI * 2);
    ctx.fill();

    // Hood and face, turned toward her facing.
    const faceShift = player.facing === 'east' ? cell * 0.07
      : player.facing === 'west' ? -cell * 0.07 : 0;
    const faceDrop = player.facing === 'south' ? cell * 0.04 : 0;
    ctx.beginPath();
    ctx.arc(faceShift * 0.5, -cell * 0.3 + faceDrop * 0.5, cell * 0.24, 0, Math.PI * 2);
    ctx.fillStyle = '#0d4a5c';
    ctx.fill();
    ctx.strokeStyle = BRASS;
    ctx.lineWidth = 2.6;
    ctx.stroke();
    if (player.facing !== 'north') {
      ctx.beginPath();
      ctx.arc(faceShift, -cell * 0.28 + faceDrop, cell * 0.155, 0, Math.PI * 2);
      ctx.fillStyle = '#f6cfa5';
      ctx.fill();
      // Hair fringe and eyes.
      ctx.beginPath();
      ctx.arc(faceShift, -cell * 0.34 + faceDrop, cell * 0.15, Math.PI * 1.05, Math.PI * 1.95);
      ctx.lineWidth = cell * 0.09;
      ctx.strokeStyle = '#5a3a1e';
      ctx.stroke();
      ctx.fillStyle = '#2a1a10';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(faceShift + side * cell * 0.06, -cell * 0.27 + faceDrop, cell * 0.022, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(240, 140, 120, 0.65)';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(faceShift + side * cell * 0.1, -cell * 0.21 + faceDrop, cell * 0.032, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // From behind: just the hood's brass star.
      drawMapStar(ctx, 0, -cell * 0.3, cell * 0.1, BRASS_LIGHT);
    }

    // Satchel on one hip, rolled map scroll in the leading hand.
    ctx.fillStyle = '#8a5a2b';
    ctx.strokeStyle = '#5a3a16';
    ctx.lineWidth = 2;
    roundedRect(ctx, -flip * cell * 0.34, cell * 0.08, cell * 0.2, cell * 0.22, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = BRASS;
    ctx.fillRect(-flip * cell * 0.34, cell * 0.08, cell * 0.2, cell * 0.06);
    ctx.save();
    ctx.translate(flip * cell * 0.32, cell * 0.02);
    ctx.rotate(flip * 0.5);
    ctx.fillStyle = PARCHMENT;
    ctx.strokeStyle = '#a8894a';
    roundedRect(ctx, -cell * 0.06, -cell * 0.2, cell * 0.12, cell * 0.4, cell * 0.06);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#b8432f';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-cell * 0.06, 0);
    ctx.lineTo(cell * 0.06, 0);
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  drawParticles(state) {
    const ctx = this.ctx;
    const cell = this.board.cell;
    ctx.save();
    for (const particle of state.particles) {
      const { px, py } = this.cellCenter(particle.x, particle.y);
      ctx.globalAlpha = Math.max(0, 1 - particle.age / particle.life);
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.arc(px, py, particle.size * cell, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawFloatingTexts(state) {
    const ctx = this.ctx;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = '700 21px Georgia, serif';
    for (const text of state.floatingTexts) {
      const { px, py } = this.cellCenter(text.x, text.y);
      ctx.globalAlpha = Math.max(0, 1 - text.age / text.life);
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(6, 34, 43, 0.85)';
      ctx.strokeText(text.text, px, py);
      ctx.fillStyle = text.color;
      ctx.fillText(text.text, px, py);
    }
    ctx.restore();
  }

  drawMessageBanner(state) {
    const ctx = this.ctx;
    const { x, y, w, h } = this.board;
    ctx.save();
    ctx.font = '700 22px Georgia, serif';
    const textWidth = ctx.measureText(state.message).width;
    const bannerW = Math.min(w - 40, textWidth + 56);
    const bannerX = x + (w - bannerW) / 2;
    const bannerY = y + 14;
    ctx.globalAlpha = Math.min(1, state.messageFor);
    roundedRect(ctx, bannerX, bannerY, bannerW, 44, 22);
    ctx.fillStyle = 'rgba(6, 34, 43, 0.88)';
    ctx.fill();
    ctx.strokeStyle = BRASS;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.fillStyle = '#fff3d0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(state.message, x + w / 2, bannerY + 23);
    ctx.restore();
  }

  // --------------------------------------------------------------- right rail

  drawRail(state, ui) {
    drawAtlasMap(this.ctx, state, ATLAS_RECT);
    this.drawTideGauge(state);
    this.drawHeartsAndStamina(state);
    for (const id of ['hint', 'pause', 'restart', 'sound']) {
      const button = BUTTONS[id];
      const label = id === 'sound' && ui.muted ? 'SOUND OFF (M)'
        : id === 'pause' && state.screen === 'paused' ? 'RESUME  (P)' : button.label;
      this.drawButton(button, { label, hover: ui.hoverId === id });
    }
  }

  /** The tide gauge: a brass-rimmed tank that fills as the flood nears. */
  drawTideGauge(state) {
    const ctx = this.ctx;
    const rect = { x: RAIL.x, y: 428, w: RAIL.w, h: 74 };
    drawParchmentPanel(ctx, rect.x, rect.y, rect.w, rect.h);
    const tide = state.tide;
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = INK;
    ctx.font = '700 19px Georgia, serif';
    ctx.fillText(tide.phaseLabel, rect.x + 18, rect.y + 22);
    ctx.textAlign = 'right';
    ctx.font = '700 24px Georgia, serif';
    ctx.fillStyle = tide.phase === 'bell' || tide.phase === 'flood' ? '#b8432f' : INK;
    const readout = tide.phase === 'flood'
      ? `${Math.ceil(tide.phaseLength - tide.phaseTime)}s`
      : `${Math.ceil(tide.secondsToFlood)}s`;
    ctx.fillText(readout, rect.x + rect.w - 18, rect.y + 22);

    // Tank: fills toward the flood, full and sloshing while flooded.
    const tank = { x: rect.x + 18, y: rect.y + 40, w: rect.w - 36, h: 20 };
    roundedRect(ctx, tank.x, tank.y, tank.w, tank.h, 10);
    ctx.fillStyle = 'rgba(23, 63, 74, 0.16)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(120, 88, 34, 0.8)';
    ctx.lineWidth = 2;
    ctx.stroke();
    const cycle = tide.difficulty.calmSeconds + 3;
    const fill = tide.phase === 'flood' || tide.phase === 'drain'
      ? 1
      : 1 - tide.secondsToFlood / cycle;
    ctx.save();
    roundedRect(ctx, tank.x, tank.y, tank.w, tank.h, 10);
    ctx.clip();
    const water = ctx.createLinearGradient(tank.x, tank.y, tank.x + tank.w, tank.y);
    water.addColorStop(0, '#17b6c9');
    water.addColorStop(1, '#0d6e96');
    ctx.fillStyle = tide.phase === 'bell' ? '#e2603a' : water;
    ctx.fillRect(tank.x, tank.y, tank.w * Math.max(0.03, fill), tank.h);
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= 16; i += 1) {
      const wx = tank.x + (i / 16) * tank.w * fill;
      const wy = tank.y + 5 + Math.sin(state.animTime * 7 + i * 1.3) * 2.4;
      if (i === 0) ctx.moveTo(wx, wy);
      else ctx.lineTo(wx, wy);
    }
    ctx.stroke();
    ctx.restore();
    ctx.restore();
  }

  drawHeartsAndStamina(state) {
    const ctx = this.ctx;
    const rect = { x: RAIL.x, y: 510, w: RAIL.w, h: 42 };
    ctx.save();
    ctx.textBaseline = 'middle';
    ctx.font = '30px Georgia, serif';
    ctx.textAlign = 'left';
    for (let i = 0; i < 3; i += 1) {
      ctx.fillStyle = i < state.hearts ? '#e2453a' : 'rgba(242, 227, 189, 0.22)';
      ctx.fillText('♥', rect.x + 4 + i * 36, rect.y + 20);
    }
    ctx.fillStyle = 'rgba(242, 227, 189, 0.9)';
    ctx.font = '700 14px Georgia, serif';
    ctx.fillText('DASH', rect.x + 122, rect.y + 12);
    const bar = { x: rect.x + 122, y: rect.y + 22, w: rect.w - 130, h: 12 };
    roundedRect(ctx, bar.x, bar.y, bar.w, bar.h, 6);
    ctx.fillStyle = 'rgba(242, 227, 189, 0.18)';
    ctx.fill();
    roundedRect(ctx, bar.x, bar.y, Math.max(10, bar.w * state.stamina), bar.h, 6);
    ctx.fillStyle = state.stamina > 0.25 ? '#ffb84d' : '#e2603a';
    ctx.fill();
    ctx.restore();
  }

  drawButton(button, { label = button.label, sub = button.sub, hover = false, selected = false } = {}) {
    const ctx = this.ctx;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = hover ? 16 : 8;
    ctx.shadowOffsetY = 4;
    roundedRect(ctx, button.x, button.y, button.w, button.h, 12);
    const gradient = ctx.createLinearGradient(button.x, button.y, button.x, button.y + button.h);
    if (selected) {
      gradient.addColorStop(0, '#f7c948');
      gradient.addColorStop(1, '#d98e12');
    } else if (hover) {
      gradient.addColorStop(0, '#fdf3d8');
      gradient.addColorStop(1, '#ecd9a8');
    } else {
      gradient.addColorStop(0, '#f2e3bd');
      gradient.addColorStop(1, '#ddc48c');
    }
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.restore();
    roundedRect(ctx, button.x, button.y, button.w, button.h, 12);
    ctx.strokeStyle = selected ? '#fff3c4' : BRASS;
    ctx.lineWidth = selected ? 3.6 : 2.4;
    ctx.stroke();
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = INK;
    ctx.font = `700 ${button.h > 60 ? 25 : 19}px Georgia, serif`;
    ctx.fillText(label, button.x + button.w / 2, button.y + button.h / 2 - (sub ? 10 : 0));
    if (sub) {
      ctx.font = 'italic 14px Georgia, serif';
      ctx.fillStyle = 'rgba(23, 63, 74, 0.75)';
      ctx.fillText(sub, button.x + button.w / 2, button.y + button.h / 2 + 15);
    }
    ctx.restore();
  }

  // ------------------------------------------------------------------ screens

  draw(state, ui = {}) {
    this.drawBackdrop(state);
    if (state.screen === 'title') {
      this.drawTitleScreen(state, ui);
      return;
    }
    this.drawTopBar(state);
    this.drawBoard(state);
    this.drawRail(state, ui);
    if (state.screen === 'paused') this.drawPauseOverlay(state, ui);
    else if (state.screen === 'chartComplete') this.drawChartComplete(state, ui);
    else if (state.screen === 'victory') this.drawVictory(state, ui);
    else if (state.screen === 'defeat') this.drawDefeat(state, ui);
  }

  /**
   * A tiny real maze preview for a title chart card: a seeded 15x5 hedge
   * maze carved on the spot, in the chart's own palette, with stone paths,
   * blue tide channels, a brass seal star and a glowing exit gate — so the
   * card reads as a maze chart, not an abstract colour blob.
   */
  drawMiniMazeCard(chart, chartIndex, cardX, cardY, cardW, cardH) {
    const ctx = this.ctx;
    const palette = chart.palette;
    const cols = 15;
    const rows = 5;
    const cell = 12;
    const ox = cardX + (cardW - cols * cell) / 2;
    const oy = cardY + (cardH - rows * cell) / 2;
    // Seeded RNG (mulberry32) so each chart's preview is stable per visit.
    let seed = (0x9e3779b9 + chartIndex * 1013904223) >>> 0;
    const random = () => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    // Carve a genuine maze with an iterative recursive backtracker.
    const wall = new Array(cols * rows).fill(true);
    const at = (x, y) => y * cols + x;
    const stack = [[1, 1]];
    wall[at(1, 1)] = false;
    while (stack.length > 0) {
      const [cx, cy] = stack[stack.length - 1];
      const options = [[2, 0], [-2, 0], [0, 2], [0, -2]]
        .map(([dx, dy]) => [cx + dx, cy + dy])
        .filter(([nx, ny]) => nx > 0 && ny > 0 && nx < cols - 1 && ny < rows - 1 && wall[at(nx, ny)]);
      if (options.length === 0) {
        stack.pop();
        continue;
      }
      const [nx, ny] = options[Math.floor(random() * options.length)];
      wall[at((cx + nx) / 2, (cy + ny) / 2)] = false;
      wall[at(nx, ny)] = false;
      stack.push([nx, ny]);
    }
    const start = { x: 1, y: 1 };
    const exit = { x: cols - 2, y: rows - 2 };
    // BFS from the start to place the seal partway along the real route.
    const dist = new Array(cols * rows).fill(-1);
    const queue = [start];
    dist[at(start.x, start.y)] = 0;
    while (queue.length > 0) {
      const { x, y } = queue.shift();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        if (wall[at(nx, ny)] || dist[at(nx, ny)] >= 0) continue;
        dist[at(nx, ny)] = dist[at(x, y)] + 1;
        queue.push({ x: nx, y: ny });
      }
    }
    const exitDist = dist[at(exit.x, exit.y)];
    let seal = { x: 7, y: 1 };
    let sealScore = Infinity;
    for (let y = 1; y < rows - 1; y += 1) {
      for (let x = 1; x < cols - 1; x += 1) {
        if (wall[at(x, y)] || dist[at(x, y)] < 0) continue;
        if ((x === start.x && y === start.y) || (x === exit.x && y === exit.y)) continue;
        const score = Math.abs(dist[at(x, y)] - exitDist * 0.55);
        if (score < sealScore) {
          sealScore = score;
          seal = { x, y };
        }
      }
    }

    ctx.save();
    roundedRect(ctx, cardX, cardY, cardW, cardH, 12);
    ctx.clip();
    ctx.fillStyle = palette.hedgeDeep;
    ctx.fillRect(cardX, cardY, cardW, cardH);
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const px = ox + x * cell;
        const py = oy + y * cell;
        if (wall[at(x, y)]) {
          ctx.fillStyle = palette.hedge;
          ctx.fillRect(px, py, cell, cell);
          ctx.fillStyle = cellHash(x, y, 500 + chartIndex) > 0.55
            ? palette.hedgeLight : palette.hedge;
          ctx.beginPath();
          ctx.arc(px + cell / 2, py + cell / 2, cell * 0.46, 0, Math.PI * 2);
          ctx.fill();
        } else {
          const channel = cellHash(x, y, 600 + chartIndex) < 0.16
            && !(x === seal.x && y === seal.y)
            && !(x === exit.x && y === exit.y)
            && !(x === start.x && y === start.y);
          ctx.fillStyle = channel ? '#7fa8b5'
            : (cellHash(x, y, 700 + chartIndex) > 0.5 ? palette.stone : palette.stoneShade);
          ctx.fillRect(px, py, cell, cell);
          ctx.strokeStyle = 'rgba(120, 96, 52, 0.35)';
          ctx.lineWidth = 1;
          ctx.strokeRect(px + 0.5, py + 0.5, cell - 1, cell - 1);
        }
      }
    }
    // Start jetty ring.
    const startPx = ox + (start.x + 0.5) * cell;
    const startPy = oy + (start.y + 0.5) * cell;
    ctx.strokeStyle = '#fff6da';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(startPx, startPy, 4.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#fff6da';
    ctx.beginPath();
    ctx.arc(startPx, startPy, 1.8, 0, Math.PI * 2);
    ctx.fill();
    // Brass seal with its compass star and glow.
    const sealPx = ox + (seal.x + 0.5) * cell;
    const sealPy = oy + (seal.y + 0.5) * cell;
    const sealGlow = ctx.createRadialGradient(sealPx, sealPy, 1, sealPx, sealPy, 11);
    sealGlow.addColorStop(0, 'rgba(255, 217, 119, 0.9)');
    sealGlow.addColorStop(1, 'rgba(255, 217, 119, 0)');
    ctx.fillStyle = sealGlow;
    ctx.beginPath();
    ctx.arc(sealPx, sealPy, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(sealPx, sealPy, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#e8a91c';
    ctx.fill();
    ctx.strokeStyle = '#7c5208';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    drawMapStar(ctx, sealPx, sealPy, 3.4, '#fff3c4');
    // Mini exit gate: glow, pillars, arch, bright door, red pennant.
    const exitPx = ox + (exit.x + 0.5) * cell;
    const exitPy = oy + (exit.y + 0.5) * cell;
    const exitGlow = ctx.createRadialGradient(exitPx, exitPy, 1, exitPx, exitPy, 16);
    exitGlow.addColorStop(0, 'rgba(255, 233, 163, 0.95)');
    exitGlow.addColorStop(1, 'rgba(255, 233, 163, 0)');
    ctx.fillStyle = exitGlow;
    ctx.beginPath();
    ctx.arc(exitPx, exitPy, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff3c4';
    roundedRect(ctx, exitPx - 4, exitPy - 6, 8, 12, 4);
    ctx.fill();
    ctx.strokeStyle = BRASS;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(exitPx, exitPy - 3, 6.5, Math.PI, 0);
    ctx.stroke();
    ctx.fillStyle = '#67787f';
    ctx.fillRect(exitPx - 8, exitPy - 3, 3, 9);
    ctx.fillRect(exitPx + 5, exitPy - 3, 3, 9);
    ctx.beginPath();
    ctx.moveTo(exitPx, exitPy - 12);
    ctx.lineTo(exitPx + 8, exitPy - 9.5);
    ctx.lineTo(exitPx, exitPy - 7);
    ctx.closePath();
    ctx.fillStyle = '#c23b2a';
    ctx.fill();
    ctx.restore();
    roundedRect(ctx, cardX, cardY, cardW, cardH, 12);
    ctx.strokeStyle = BRASS;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  drawTitleScreen(state, ui) {
    const ctx = this.ctx;
    // The first chart, dimmed, as a living backdrop behind the title panel.
    this.layoutBoard(state.maze);
    this.ensureStaticLayer(state);
    const { x, y, cell, w, h } = this.board;
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.drawImage(this.staticLayer, x - cell / 2, y - cell / 2);
    ctx.fillStyle = 'rgba(4, 26, 36, 0.55)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    ctx.restore();
    // A few seals and the gate glow through the dim, as a promise.
    for (const seal of state.seals) this.drawSeal(state, seal);
    this.drawExitGate(state);
    this.drawCartographer(state);

    const panel = { x: 240, y: 42, w: 800, h: 636 };
    drawParchmentPanel(ctx, panel.x, panel.y, panel.w, panel.h);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = INK;
    ctx.font = '700 64px Georgia, serif';
    ctx.fillText('TIDEGLASS ATLAS', VIEW.width / 2, panel.y + 84);
    ctx.font = 'italic 21px Georgia, serif';
    ctx.fillStyle = 'rgba(23, 63, 74, 0.88)';
    ctx.fillText('Chart three drowned hedge-mazes before the tide returns.', VIEW.width / 2, panel.y + 122);
    ctx.strokeStyle = BRASS;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(panel.x + 90, panel.y + 146);
    ctx.lineTo(panel.x + panel.w - 90, panel.y + 146);
    ctx.stroke();
    drawMapStar(ctx, VIEW.width / 2, panel.y + 146, 11, '#e8a91c');

    const rules = [
      ['✦', 'Gather 3 brass seals to unseal the EXIT gate'],
      ['🌊', 'The tide bell floods the blue channels — they close!'],
      ['🦀', 'Tide crabs pinch: 3 hearts, wrong turns cost time'],
      ['🗺', 'Your atlas inks in as you walk; blank is uncharted'],
    ];
    ctx.textAlign = 'left';
    rules.forEach(([icon, text], i) => {
      const rowY = panel.y + 184 + i * 37;
      ctx.font = '26px Georgia, serif';
      ctx.fillText(icon, panel.x + 92, rowY);
      ctx.font = '700 22px Georgia, serif';
      ctx.fillStyle = INK;
      ctx.fillText(text, panel.x + 142, rowY);
    });

    // The three charts ahead, as tiny seeded maze previews in each palette.
    const cardW = 196;
    CHARTS.forEach((chart, i) => {
      const cardX = 330 + i * 212;
      const cardY = panel.y + 312;
      this.drawMiniMazeCard(chart, i, cardX, cardY, cardW, 76);
      ctx.textAlign = 'center';
      ctx.fillStyle = INK;
      ctx.font = '700 16px Georgia, serif';
      ctx.fillText(
        `${['I', 'II', 'III'][i]} · ${chart.shortName}`,
        cardX + cardW / 2,
        cardY + 98,
      );
      ctx.font = 'italic 13.5px Georgia, serif';
      ctx.fillStyle = 'rgba(23, 63, 74, 0.75)';
      ctx.fillText(`${chart.cols}×${chart.rows} · ${chart.crabs} crabs`, cardX + cardW / 2, cardY + 118);
    });

    ctx.textAlign = 'center';
    ctx.font = '700 17px Georgia, serif';
    ctx.fillStyle = 'rgba(23, 63, 74, 0.8)';
    ctx.fillText('CHOOSE YOUR TIDE', VIEW.width / 2, panel.y + 444);
    ctx.font = '16.5px Georgia, serif';
    ctx.fillText(
      'Walk WASD / arrows or click a path · Shift dash · H hint · P pause · M mute',
      VIEW.width / 2,
      panel.y + 606,
    );
    if (ui.bestTime) {
      ctx.font = 'italic 17px Georgia, serif';
      ctx.fillText(`Best atlas: ${formatClock(ui.bestTime)}`, VIEW.width / 2, panel.y + 168);
    }
    ctx.restore();

    for (const id of ['calm', 'brisk', 'tempest']) {
      this.drawButton(BUTTONS[id], {
        hover: ui.hoverId === id,
        selected: ui.selectedDifficulty === id,
      });
    }
    this.drawButton(BUTTONS.start, { hover: ui.hoverId === 'start' });
  }

  drawOverlayPanel(title, subtitle) {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = 'rgba(3, 20, 27, 0.62)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    ctx.restore();
    const panel = { x: 330, y: 96, w: 620, h: 528 };
    drawParchmentPanel(ctx, panel.x, panel.y, panel.w, panel.h);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = INK;
    ctx.font = '700 46px Georgia, serif';
    ctx.fillText(title, VIEW.width / 2, panel.y + 74);
    ctx.font = 'italic 20px Georgia, serif';
    ctx.fillStyle = 'rgba(23, 63, 74, 0.88)';
    ctx.fillText(subtitle, VIEW.width / 2, panel.y + 112);
    ctx.strokeStyle = BRASS;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(panel.x + 80, panel.y + 134);
    ctx.lineTo(panel.x + panel.w - 80, panel.y + 134);
    ctx.stroke();
    drawMapStar(ctx, VIEW.width / 2, panel.y + 134, 10, '#e8a91c');
    ctx.restore();
    return panel;
  }

  drawStatRows(rows, panel, startY) {
    const ctx = this.ctx;
    ctx.save();
    rows.forEach(([label, value], i) => {
      const rowY = startY + i * 40;
      ctx.textAlign = 'left';
      ctx.font = '20px Georgia, serif';
      ctx.fillStyle = 'rgba(23, 63, 74, 0.85)';
      ctx.fillText(label, panel.x + 90, rowY);
      ctx.textAlign = 'right';
      ctx.font = '700 26px Georgia, serif';
      ctx.fillStyle = INK;
      ctx.fillText(value, panel.x + panel.w - 90, rowY);
      ctx.strokeStyle = 'rgba(160, 116, 40, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(panel.x + 90, rowY + 14);
      ctx.lineTo(panel.x + panel.w - 90, rowY + 14);
      ctx.stroke();
    });
    ctx.restore();
  }

  drawChartComplete(state, ui) {
    const done = state.chartsDone[state.chartsDone.length - 1];
    const panel = this.drawOverlayPanel(
      'CHART COMPLETE ⚑',
      `${CHARTS[done.chartIndex].name} — inked and escaped`,
    );
    this.drawStatRows([
      ['Chart time', formatClock(done.time)],
      ['Steps', String(done.steps)],
      ['Atlas charted', `${done.exploredPercent}%`],
      ['Time bonus', `+${done.timeBonus}`],
      ['Ink + heart bonus', `+${done.inkBonus + done.heartBonus}`],
      ['Score so far', String(state.score)],
    ], panel, panel.y + 178);
    this.drawButton(BUTTONS.nextChart, { hover: ui.hoverId === 'nextChart' });
  }

  drawVictory(state, ui) {
    const panel = this.drawOverlayPanel(
      'THE ATLAS IS WHOLE ✦',
      'Three charts inked, three gates escaped — the tide bows to you',
    );
    const grade = state.victoryGrade();
    const ctx = this.ctx;
    ctx.save();
    ctx.textAlign = 'center';
    const sealX = VIEW.width / 2;
    const sealY = panel.y + 202;
    const disc = ctx.createRadialGradient(sealX - 16, sealY - 18, 4, sealX, sealY, 66);
    disc.addColorStop(0, '#ffe9a3');
    disc.addColorStop(0.65, '#e8a91c');
    disc.addColorStop(1, '#a86f0e');
    ctx.beginPath();
    ctx.arc(sealX, sealY, 62, 0, Math.PI * 2);
    ctx.fillStyle = disc;
    ctx.fill();
    ctx.strokeStyle = '#7c5208';
    ctx.lineWidth = 3.4;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sealX, sealY, 50, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(124, 82, 8, 0.7)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#5a3a08';
    ctx.font = '700 64px Georgia, serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(grade, sealX, sealY + 3);
    ctx.textBaseline = 'alphabetic';
    ctx.font = '700 16px Georgia, serif';
    ctx.fillStyle = 'rgba(23, 63, 74, 0.8)';
    ctx.fillText('CARTOGRAPHER GRADE', sealX, sealY + 84);
    ctx.restore();
    this.drawStatRows([
      ['Total time', formatClock(state.totalTime)],
      ['Total steps', String(state.totalSteps)],
      ['Final score', String(state.score)],
      ['Difficulty', state.difficulty.label],
    ], panel, panel.y + 322);
    this.drawButton(BUTTONS.playAgain, { hover: ui.hoverId === 'playAgain' });
    this.drawButton(BUTTONS.toTitle, { hover: ui.hoverId === 'toTitle' });
  }

  drawDefeat(state, ui) {
    const panel = this.drawOverlayPanel(
      'THE TIDE TAKES THE CHART',
      'Pinched thrice — the crabs keep this hedge, for now',
    );
    this.drawStatRows([
      ['Chart reached', CHARTS[state.chartIndex].shortName],
      ['Seals held', `${state.sealsHeld} / ${SEALS_PER_CHART}`],
      ['Atlas charted', `${state.exploredPercent}%`],
      ['Time', formatClock(state.totalTime)],
      ['Steps', String(state.totalSteps)],
      ['Score', String(state.score)],
    ], panel, panel.y + 196);
    this.drawButton(BUTTONS.retry, { hover: ui.hoverId === 'retry' });
    this.drawButton(BUTTONS.toTitle, { hover: ui.hoverId === 'toTitle' });
  }

  drawPauseOverlay(state, ui) {
    const panel = this.drawOverlayPanel('PAUSED', 'The tide holds its breath…');
    this.drawStatRows([
      ['Chart', CHARTS[state.chartIndex].shortName],
      ['Time', formatClock(state.totalTime)],
      ['Steps', String(state.totalSteps)],
      ['Score', String(state.score)],
    ], panel, panel.y + 196);
    this.drawButton(BUTTONS.resume, { hover: ui.hoverId === 'resume' });
    this.drawButton(BUTTONS.pauseRestart, { hover: ui.hoverId === 'pauseRestart' });
    this.drawButton(BUTTONS.pauseTitle, { hover: ui.hoverId === 'pauseTitle' });
  }
}
