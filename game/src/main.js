// main.js — boot and glue for Tideglass Atlas.
//
// Wires the simulation (game-state.js) to the canvas renderer, keyboard and
// mouse input, and the synthesized audio. A fresh run seed is drawn per
// visit; ?seed=N pins it, and ?shot=cover|title|flood|win stages the
// deterministic screenshot scenes instead of starting at the title.

import { GameState } from './game-state.js';
import { Renderer } from './renderer.js';
import { InputControls } from './input-controls.js';
import { AudioSynth } from './audio-synth.js';
import { stageShot } from './shot-staging.js';

const BEST_TIME_KEY = 'tideglass-atlas-best-time';

function readBestTime() {
  try {
    const value = Number(window.localStorage.getItem(BEST_TIME_KEY));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function storeBestTime(seconds) {
  try {
    window.localStorage.setItem(BEST_TIME_KEY, String(seconds));
  } catch {
    // Private browsing: the atlas simply forgets. Play on.
  }
}

const params = new URLSearchParams(window.location.search);
const seedParam = Number(params.get('seed'));
const runSeed = Number.isFinite(seedParam) && seedParam !== 0
  ? Math.floor(seedParam)
  : Math.floor(Math.random() * 900000) + 1000;
const shot = params.get('shot');

const canvas = document.getElementById('game-canvas');
const state = new GameState(runSeed, 'brisk');
const renderer = new Renderer(canvas);
const audio = new AudioSynth();
const ui = {
  selectedDifficulty: 'brisk',
  muted: false,
  hoverId: null,
  bestTime: readBestTime(),
};

const EVENT_SOUNDS = {
  step: () => audio.footstep(false),
  dashStep: () => audio.footstep(true),
  hedgeBump: () => audio.hedgeBump(),
  seal: () => audio.sealChime(state.sealsHeld),
  gateOpen: () => audio.gateUnlock(),
  gateLocked: () => audio.hedgeBump(),
  bell: () => audio.tideBell(),
  flood: () => audio.floodRush(),
  drain: () => audio.drainGurgle(),
  pinch: () => audio.crabPinch(),
  swept: () => audio.sweptBack(),
  hint: () => audio.hintInk(),
  inkRoute: () => audio.hintInk(),
  chartComplete: () => audio.chartComplete(),
  victory: () => audio.victoryArpeggio(),
  defeat: () => audio.defeatDrift(),
  runStart: () => audio.gateUnlock(),
};

function drainEvents() {
  for (const event of state.events) {
    const play = EVENT_SOUNDS[event];
    if (play) play();
  }
  state.events = [];
}

function recordVictoryBest() {
  if (ui.bestTime === null || state.totalTime < ui.bestTime) {
    ui.bestTime = state.totalTime;
    storeBestTime(state.totalTime);
  }
}

function handleAction(action) {
  audio.unlock();
  switch (action) {
    case 'calm':
    case 'brisk':
    case 'tempest':
      ui.selectedDifficulty = action;
      audio.uiClick();
      break;
    case 'start':
    case 'playAgain':
      state.startRun(ui.selectedDifficulty);
      break;
    case 'confirm':
      if (state.screen === 'title') state.startRun(ui.selectedDifficulty);
      else if (state.screen === 'chartComplete') state.nextChart();
      else if (state.screen === 'victory') state.startRun(ui.selectedDifficulty);
      else if (state.screen === 'defeat') state.restartChart();
      else if (state.screen === 'paused') state.togglePause();
      break;
    case 'nextChart':
      state.nextChart();
      audio.uiClick();
      break;
    case 'retry':
      state.restartChart();
      break;
    case 'restart':
    case 'pauseRestart':
      if (state.screen === 'playing' || state.screen === 'paused') state.restartChart();
      break;
    case 'pause':
    case 'resume':
      state.togglePause();
      audio.uiClick();
      break;
    case 'hint':
      state.requestHint();
      break;
    case 'sound':
      ui.muted = !ui.muted;
      audio.setMuted(ui.muted);
      break;
    case 'toTitle':
    case 'pauseTitle':
      state.screen = 'title';
      state.prepareChart(0);
      audio.uiClick();
      break;
    default:
      break;
  }
  drainEvents();
}

const input = new InputControls(canvas, renderer, () => state, {
  onAction: handleAction,
  onBoardClick: (cell) => {
    audio.unlock();
    state.clickTo(cell);
    drainEvents();
  },
  onAnyGesture: () => audio.unlock(),
});

const staged = shot ? stageShot(state, shot) : false;
if (shot && !staged) state.screen = 'title';

// A hidden tab should not let the tide flood an unattended cartographer.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.screen === 'playing') state.screen = 'paused';
});

let lastTimestamp = performance.now();
let wasVictory = false;
function frame(now) {
  const dt = Math.min(0.05, (now - lastTimestamp) / 1000);
  lastTimestamp = now;
  if (!staged) {
    state.update(dt, input.currentInput());
    drainEvents();
    if (state.screen === 'victory' && !wasVictory) recordVictoryBest();
    wasVictory = state.screen === 'victory';
  }
  ui.hoverId = input.hoverId;
  renderer.draw(state, ui);
  window.requestAnimationFrame(frame);
}
window.requestAnimationFrame(frame);

// A small handle for headless play-tests; harmless in normal play.
window.__tideglass = { state, renderer, stageShot };
