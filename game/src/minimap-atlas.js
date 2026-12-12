// minimap-atlas.js — the parchment atlas that inks itself as you walk.
//
// Unexplored ground stays blank parchment with faint chart gridlines; every
// path cell the cartographer has seen is inked in dark teal, hedge walls she
// has brushed past are hatched, and seals, the exit gate and her own brass
// dot appear once charted. The panel is always on screen: it is the map
// that fills as you go, and the screenshot proof of it.

import { cellKey } from './pathfinding.js';

export const PARCHMENT = '#f2e3bd';
export const PARCHMENT_SHADE = '#e2cd97';
export const INK = '#173f4a';
export const BRASS = '#c9962e';
export const BRASS_LIGHT = '#ffd977';

/** Rounded-rectangle path helper shared by every parchment panel. */
export function roundedRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.arcTo(x + width, y, x + width, y + r, r);
  ctx.lineTo(x + width, y + height - r);
  ctx.arcTo(x + width, y + height, x + width - r, y + height, r);
  ctx.lineTo(x + r, y + height);
  ctx.arcTo(x, y + height, x, y + height - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

/** A parchment panel with brass double-rule border and corner rivets. */
export function drawParchmentPanel(ctx, x, y, width, height) {
  const gradient = ctx.createLinearGradient(x, y, x, y + height);
  gradient.addColorStop(0, '#f7ead0');
  gradient.addColorStop(0.55, PARCHMENT);
  gradient.addColorStop(1, PARCHMENT_SHADE);
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  roundedRect(ctx, x, y, width, height, 14);
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.restore();
  roundedRect(ctx, x, y, width, height, 14);
  ctx.strokeStyle = BRASS;
  ctx.lineWidth = 3;
  ctx.stroke();
  roundedRect(ctx, x + 6, y + 6, width - 12, height - 12, 10);
  ctx.strokeStyle = 'rgba(160, 116, 40, 0.55)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.fillStyle = BRASS;
  for (const [cx, cy] of [[x + 14, y + 14], [x + width - 14, y + 14], [x + 14, y + height - 14], [x + width - 14, y + height - 14]]) {
    ctx.beginPath();
    ctx.arc(cx, cy, 3.4, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Draw the atlas inside `rect` (the whole panel). The map itself is fitted
 * into the panel under its heading, preserving the maze's aspect.
 */
export function drawAtlasMap(ctx, state, rect) {
  const { maze } = state;
  drawParchmentPanel(ctx, rect.x, rect.y, rect.w, rect.h);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = INK;
  ctx.font = '700 21px Georgia, serif';
  ctx.fillText('✦  A T L A S  ✦', rect.x + rect.w / 2, rect.y + 32);
  ctx.font = 'italic 14.5px Georgia, serif';
  ctx.fillStyle = 'rgba(23, 63, 74, 0.78)';
  ctx.fillText('inked as you walk — blank is uncharted', rect.x + rect.w / 2, rect.y + 54);
  ctx.restore();

  const mapArea = { x: rect.x + 18, y: rect.y + 66, w: rect.w - 36, h: rect.h - 96 };
  const cell = Math.min(mapArea.w / maze.cols, mapArea.h / maze.rows);
  const mapW = cell * maze.cols;
  const mapH = cell * maze.rows;
  const originX = mapArea.x + (mapArea.w - mapW) / 2;
  const originY = mapArea.y + (mapArea.h - mapH) / 2;

  ctx.save();
  // Blank parchment sea with faint sounding gridlines.
  ctx.fillStyle = '#e9d6a8';
  ctx.fillRect(originX, originY, mapW, mapH);
  ctx.strokeStyle = 'rgba(140, 110, 60, 0.20)';
  ctx.lineWidth = 1;
  for (let gx = 0; gx <= maze.cols; gx += 2) {
    ctx.beginPath();
    ctx.moveTo(originX + gx * cell, originY);
    ctx.lineTo(originX + gx * cell, originY + mapH);
    ctx.stroke();
  }
  for (let gy = 0; gy <= maze.rows; gy += 2) {
    ctx.beginPath();
    ctx.moveTo(originX, originY + gy * cell);
    ctx.lineTo(originX + mapW, originY + gy * cell);
    ctx.stroke();
  }

  // Inked ground: explored paths solid, brushed hedges hatched dark.
  for (let y = 0; y < maze.rows; y += 1) {
    for (let x = 0; x < maze.cols; x += 1) {
      const px = originX + x * cell;
      const py = originY + y * cell;
      if (state.explored.has(cellKey(x, y))) {
        ctx.fillStyle = maze.isChannel(x, y) ? '#2e7fa8' : INK;
        ctx.fillRect(px, py, cell + 0.5, cell + 0.5);
      } else if (maze.isWall(x, y) && touchesExplored(state, x, y)) {
        ctx.fillStyle = 'rgba(23, 63, 74, 0.34)';
        ctx.fillRect(px + cell * 0.16, py + cell * 0.16, cell * 0.68, cell * 0.68);
      }
    }
  }

  // Charted landmarks: seals and gate only once the ink has reached them.
  for (const seal of state.seals) {
    if (seal.taken || !state.explored.has(cellKey(seal.x, seal.y))) continue;
    drawMapStar(ctx, originX + (seal.x + 0.5) * cell, originY + (seal.y + 0.5) * cell, cell * 0.62, '#e8a91c');
  }
  if (state.explored.has(cellKey(maze.exit.x, maze.exit.y)) || state.gateOpen) {
    const ex = originX + (maze.exit.x + 0.5) * cell;
    const ey = originY + (maze.exit.y + 0.5) * cell;
    ctx.fillStyle = state.gateOpen ? '#2e9e5b' : '#b8432f';
    ctx.strokeStyle = '#fff3d0';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(ex, ey, Math.max(5, cell * 0.44), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff8e2';
    ctx.font = `700 ${Math.max(9, cell * 0.62)}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('⚑', ex, ey + 0.5);
    ctx.textBaseline = 'alphabetic';
  }

  // The cartographer herself: a pulsing brass dot with a white core.
  const pulse = 1 + 0.16 * Math.sin(state.animTime * 5);
  const playerPx = originX + (state.player.x + 0.5) * cell;
  const playerPy = originY + (state.player.y + 0.5) * cell;
  ctx.fillStyle = 'rgba(201, 150, 46, 0.35)';
  ctx.beginPath();
  ctx.arc(playerPx, playerPy, cell * 0.85 * pulse, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = BRASS;
  ctx.strokeStyle = '#fff8e2';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(playerPx, playerPy, Math.max(4.5, cell * 0.4), 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fffdf4';
  ctx.beginPath();
  ctx.arc(playerPx, playerPy, Math.max(1.8, cell * 0.16), 0, Math.PI * 2);
  ctx.fill();

  // A faint compass rose in the chart's corner, under the ink.
  drawCompassRose(ctx, originX + mapW - cell * 1.5, originY + cell * 1.5, cell * 1.15);

  ctx.strokeStyle = 'rgba(120, 88, 34, 0.8)';
  ctx.lineWidth = 2;
  ctx.strokeRect(originX, originY, mapW, mapH);
  ctx.restore();

  // Charted percentage, big enough to read at thumbnail size.
  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = INK;
  ctx.font = '700 19px Georgia, serif';
  ctx.fillText(
    `${state.exploredPercent}% charted`,
    rect.x + rect.w / 2,
    rect.y + rect.h - 14,
  );
  ctx.restore();
}

function touchesExplored(state, x, y) {
  return state.explored.has(cellKey(x + 1, y))
    || state.explored.has(cellKey(x - 1, y))
    || state.explored.has(cellKey(x, y + 1))
    || state.explored.has(cellKey(x, y - 1));
}

/** A five-pointed brass star, the atlas mark for a seal. */
export function drawMapStar(ctx, cx, cy, radius, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = 'rgba(90, 58, 8, 0.85)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? radius : radius * 0.46;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** An eight-point compass rose, drawn faint so inked ground wins. */
export function drawCompassRose(ctx, cx, cy, radius) {
  ctx.save();
  ctx.globalAlpha = 0.4;
  ctx.strokeStyle = 'rgba(120, 88, 34, 0.9)';
  ctx.fillStyle = 'rgba(160, 116, 40, 0.55)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 8; i += 1) {
    const angle = (i * Math.PI) / 4 - Math.PI / 2;
    const long = i % 2 === 0;
    const reach = long ? radius : radius * 0.55;
    const spread = 0.16;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * reach, cy + Math.sin(angle) * reach);
    ctx.lineTo(
      cx + Math.cos(angle + spread) * radius * 0.22,
      cy + Math.sin(angle + spread) * radius * 0.22,
    );
    ctx.lineTo(
      cx + Math.cos(angle - spread) * radius * 0.22,
      cy + Math.sin(angle - spread) * radius * 0.22,
    );
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(90, 58, 8, 0.95)';
  ctx.font = `700 ${Math.max(10, radius * 0.62)}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', cx, cy - radius - 7);
  ctx.restore();
}
