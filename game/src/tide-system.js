// tide-system.js — the returning sea, Tideglass Atlas's clockwork hazard.
//
// The tide runs a four-beat cycle: a long calm while the gauge drains, a
// three-second bell warning, the flood itself (low channels fill and close),
// then the drain. Difficulty sets the tempo. The system is pure timing: it
// reports phase and flood depth, and the game decides what the water does.

export const DIFFICULTIES = {
  calm: {
    id: 'calm',
    label: 'Calm',
    blurb: 'Slow tide, sleepy crabs',
    calmSeconds: 34,
    floodSeconds: 8,
    crabSpeed: 1.7,
    crabCountBonus: 0,
    scoreScale: 1,
  },
  brisk: {
    id: 'brisk',
    label: 'Brisk',
    blurb: 'The chart as drawn',
    calmSeconds: 27,
    floodSeconds: 9,
    crabSpeed: 2.2,
    crabCountBonus: 0,
    scoreScale: 1.25,
  },
  tempest: {
    id: 'tempest',
    label: 'Tempest',
    blurb: 'Fast tide, bold crabs, rich score',
    calmSeconds: 20,
    floodSeconds: 10,
    crabSpeed: 2.8,
    crabCountBonus: 1,
    scoreScale: 1.6,
  },
};

export const BELL_WARNING_SECONDS = 3;
export const DRAIN_SECONDS = 2.5;

export class TideSystem {
  constructor(difficulty) {
    this.difficulty = difficulty;
    this.reset();
  }

  reset() {
    this.phase = 'calm'; // calm -> bell -> flood -> drain -> calm …
    this.phaseTime = 0;
    this.floodsSurvived = 0;
  }

  get phaseLength() {
    switch (this.phase) {
      case 'calm': return this.difficulty.calmSeconds;
      case 'bell': return BELL_WARNING_SECONDS;
      case 'flood': return this.difficulty.floodSeconds;
      case 'drain': return DRAIN_SECONDS;
      default: return 1;
    }
  }

  /** Seconds until the water next closes the channels (0 while flooded). */
  get secondsToFlood() {
    if (this.phase === 'calm') return this.phaseLength - this.phaseTime + BELL_WARNING_SECONDS;
    if (this.phase === 'bell') return BELL_WARNING_SECONDS - this.phaseTime;
    return 0;
  }

  /** 0 = channels bone dry, 1 = brim-full. Eases in and out. */
  get floodDepth() {
    if (this.phase === 'flood') {
      const rise = Math.min(1, this.phaseTime / 1.1);
      return rise * rise * (3 - 2 * rise);
    }
    if (this.phase === 'drain') {
      const left = 1 - this.phaseTime / DRAIN_SECONDS;
      return Math.max(0, left * left);
    }
    if (this.phase === 'bell') return 0.12 * (this.phaseTime / BELL_WARNING_SECONDS);
    return 0;
  }

  /** Channels are impassable once the water is knee-deep. */
  get channelsClosed() {
    return this.floodDepth > 0.45;
  }

  get bellRinging() {
    return this.phase === 'bell';
  }

  /** Short gauge heading for the current beat of the tide. */
  get phaseLabel() {
    switch (this.phase) {
      case 'flood': return '🌊 TIDE IN — CLOSED!';
      case 'bell': return '🔔 TIDE BELL!';
      case 'drain': return 'TIDE DRAINING…';
      default: return 'TIDE GAUGE — flood in';
    }
  }

  /**
   * Advance the tide. Returns event names fired this step ('bell', 'flood',
   * 'drain', 'calm') so the game can ring, splash and warn.
   */
  update(dt) {
    const events = [];
    this.phaseTime += dt;
    while (this.phaseTime >= this.phaseLength) {
      this.phaseTime -= this.phaseLength;
      if (this.phase === 'calm') {
        this.phase = 'bell';
        events.push('bell');
      } else if (this.phase === 'bell') {
        this.phase = 'flood';
        events.push('flood');
      } else if (this.phase === 'flood') {
        this.phase = 'drain';
        this.floodsSurvived += 1;
        events.push('drain');
      } else {
        this.phase = 'calm';
        events.push('calm');
      }
    }
    return events;
  }

  /** Jump straight to a phase — used by the screenshot staging scenes. */
  forcePhase(phase, phaseTime = 0) {
    this.phase = phase;
    this.phaseTime = phaseTime;
  }
}
