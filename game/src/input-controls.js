// input-controls.js — keyboard and mouse for Tideglass Atlas.
//
// Held keys become a walking direction (last pressed wins, so corners feel
// responsive), Shift dashes, and single-press keys fire actions: H hint,
// P pause, R restart, M mute, Enter to confirm screens. The mouse clicks
// parchment buttons and, on the board, inks a click-to-walk route. Pointer
// coordinates are mapped from CSS pixels into the canvas's 1280×720 world.

import { BUTTONS, VIEW } from './renderer.js';

const KEY_DIRECTIONS = {
  KeyW: { x: 0, y: -1 },
  ArrowUp: { x: 0, y: -1 },
  KeyS: { x: 0, y: 1 },
  ArrowDown: { x: 0, y: 1 },
  KeyA: { x: -1, y: 0 },
  ArrowLeft: { x: -1, y: 0 },
  KeyD: { x: 1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

export class InputControls {
  /**
   * `handlers`: { onAction(name), onBoardClick(cell), onAnyGesture() }.
   * `renderer` converts pixels to maze cells; `getState()` reads the game.
   */
  constructor(canvas, renderer, getState, handlers) {
    this.canvas = canvas;
    this.renderer = renderer;
    this.getState = getState;
    this.handlers = handlers;
    this.heldDirections = [];
    this.dashHeld = false;
    this.hoverId = null;
    this.bindKeyboard();
    this.bindPointer();
  }

  bindKeyboard() {
    window.addEventListener('keydown', (event) => {
      this.handlers.onAnyGesture();
      const direction = KEY_DIRECTIONS[event.code];
      if (direction) {
        event.preventDefault();
        if (!this.heldDirections.some((held) => held.code === event.code)) {
          this.heldDirections.push({ code: event.code, direction });
        }
        return;
      }
      if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') {
        this.dashHeld = true;
        return;
      }
      if (event.repeat) return;
      const actions = {
        KeyH: 'hint',
        KeyP: 'pause',
        Escape: 'pause',
        KeyR: 'restart',
        KeyM: 'sound',
        Enter: 'confirm',
        Space: 'confirm',
        Digit1: 'calm',
        Digit2: 'brisk',
        Digit3: 'tempest',
      };
      const action = actions[event.code];
      if (action) {
        event.preventDefault();
        this.handlers.onAction(action);
      }
    });
    window.addEventListener('keyup', (event) => {
      this.heldDirections = this.heldDirections.filter((held) => held.code !== event.code);
      if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') this.dashHeld = false;
    });
    window.addEventListener('blur', () => {
      this.heldDirections = [];
      this.dashHeld = false;
    });
  }

  /** The input snapshot the simulation consumes each frame. */
  currentInput() {
    const latest = this.heldDirections[this.heldDirections.length - 1];
    return {
      dir: latest ? latest.direction : null,
      dash: this.dashHeld,
    };
  }

  canvasPoint(event) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      px: ((event.clientX - rect.left) / rect.width) * VIEW.width,
      py: ((event.clientY - rect.top) / rect.height) * VIEW.height,
    };
  }

  buttonAt(px, py, ids) {
    for (const id of ids) {
      const button = BUTTONS[id];
      if (px >= button.x && px <= button.x + button.w
        && py >= button.y && py <= button.y + button.h) return id;
    }
    return null;
  }

  /** Which buttons are live on the current screen. */
  liveButtonIds() {
    const screen = this.getState().screen;
    if (screen === 'title') return ['calm', 'brisk', 'tempest', 'start'];
    if (screen === 'chartComplete') return ['nextChart'];
    if (screen === 'victory') return ['playAgain', 'toTitle'];
    if (screen === 'defeat') return ['retry', 'toTitle'];
    if (screen === 'paused') return ['resume', 'pauseRestart', 'pauseTitle', 'hint', 'pause', 'restart', 'sound'];
    return ['hint', 'pause', 'restart', 'sound'];
  }

  bindPointer() {
    this.canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    this.canvas.addEventListener('pointermove', (event) => {
      const { px, py } = this.canvasPoint(event);
      this.hoverId = this.buttonAt(px, py, this.liveButtonIds());
      this.canvas.style.cursor = this.hoverId ? 'pointer' : 'crosshair';
    });
    this.canvas.addEventListener('pointerdown', (event) => {
      this.handlers.onAnyGesture();
      this.canvas.focus();
      const { px, py } = this.canvasPoint(event);
      const buttonId = this.buttonAt(px, py, this.liveButtonIds());
      if (buttonId) {
        this.handlers.onAction(buttonId);
        return;
      }
      const state = this.getState();
      if (state.screen !== 'playing') return;
      const cell = this.renderer.pixelToCell(px, py, state.maze);
      if (cell) this.handlers.onBoardClick(cell);
    });
  }
}
