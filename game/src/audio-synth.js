// audio-synth.js — every sound in Tideglass Atlas, synthesized live.
// No audio files, no network: WebAudio oscillators and filtered noise make
// the footsteps, seal chimes, tide bell, gate fanfare and the sea-pad that
// hums underneath. The context starts on the first user gesture, as
// browsers require, and M mutes the master gain.

const MASTER_VOLUME = 0.55;

export class AudioSynth {
  constructor() {
    this.context = null;
    this.master = null;
    this.muted = false;
    this.padNodes = null;
  }

  /** Create (once) and resume the context. Call from any user gesture. */
  unlock() {
    if (!this.context) {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return;
      this.context = new AudioCtor();
      this.master = this.context.createGain();
      this.master.gain.value = this.muted ? 0 : MASTER_VOLUME;
      this.master.connect(this.context.destination);
      this.startSeaPad();
    }
    if (this.context.state === 'suspended') this.context.resume();
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) {
      this.master.gain.setTargetAtTime(muted ? 0 : MASTER_VOLUME, this.context.currentTime, 0.03);
    }
  }

  /** A slow two-oscillator sea pad through a wandering low-pass filter. */
  startSeaPad() {
    const ctx = this.context;
    const gain = ctx.createGain();
    gain.gain.value = 0.035;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 180;
    lfo.connect(lfoGain).connect(filter.frequency);
    const voices = [110, 164.81, 220].map((frequency, i) => {
      const osc = ctx.createOscillator();
      osc.type = i === 2 ? 'sine' : 'triangle';
      osc.frequency.value = frequency;
      osc.detune.value = i * 4 - 4;
      osc.connect(filter);
      osc.start();
      return osc;
    });
    filter.connect(gain).connect(this.master);
    lfo.start();
    this.padNodes = { gain, voices, lfo };
  }

  /** One enveloped oscillator note. */
  tone({ frequency, endFrequency = null, type = 'sine', seconds = 0.25, volume = 0.2, delay = 0 }) {
    if (!this.context) return;
    const ctx = this.context;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, start);
    if (endFrequency) osc.frequency.exponentialRampToValueAtTime(endFrequency, start + seconds);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    osc.connect(gain).connect(this.master);
    osc.start(start);
    osc.stop(start + seconds + 0.05);
  }

  /** A burst of filtered noise: splashes, scuttles, hedge rustles. */
  noise({ seconds = 0.3, volume = 0.15, from = 900, to = 300, delay = 0 }) {
    if (!this.context) return;
    const ctx = this.context;
    const start = ctx.currentTime + delay;
    const frames = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i += 1) data[i] = Math.random() * 2 - 1;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.8;
    filter.frequency.setValueAtTime(from, start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, to), start + seconds);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(start);
  }

  footstep(dashing) {
    this.noise({ seconds: 0.07, volume: dashing ? 0.05 : 0.032, from: 520, to: 240 });
  }

  hedgeBump() {
    this.noise({ seconds: 0.12, volume: 0.06, from: 700, to: 300 });
  }

  sealChime(sealsHeld) {
    const base = 660 * Math.pow(1.122, sealsHeld);
    this.tone({ frequency: base, type: 'sine', seconds: 0.5, volume: 0.22 });
    this.tone({ frequency: base * 1.5, type: 'sine', seconds: 0.65, volume: 0.14, delay: 0.07 });
    this.tone({ frequency: base * 2, type: 'triangle', seconds: 0.4, volume: 0.07, delay: 0.14 });
  }

  gateUnlock() {
    [392, 523.25, 659.25, 783.99].forEach((frequency, i) => {
      this.tone({ frequency, type: 'triangle', seconds: 0.55, volume: 0.16, delay: i * 0.09 });
    });
    this.noise({ seconds: 0.5, volume: 0.05, from: 2400, to: 3600, delay: 0.1 });
  }

  tideBell() {
    for (let strike = 0; strike < 3; strike += 1) {
      this.tone({ frequency: 196, type: 'sine', seconds: 1.1, volume: 0.26, delay: strike * 0.42 });
      this.tone({ frequency: 294, type: 'sine', seconds: 0.7, volume: 0.1, delay: strike * 0.42 });
      this.tone({ frequency: 587, type: 'sine', seconds: 0.35, volume: 0.045, delay: strike * 0.42 });
    }
  }

  floodRush() {
    this.noise({ seconds: 1.6, volume: 0.2, from: 500, to: 1500 });
    this.noise({ seconds: 2.2, volume: 0.1, from: 300, to: 700, delay: 0.2 });
  }

  drainGurgle() {
    this.noise({ seconds: 1.4, volume: 0.09, from: 1200, to: 260 });
  }

  crabPinch() {
    this.tone({ frequency: 880, endFrequency: 220, type: 'square', seconds: 0.18, volume: 0.09 });
    this.noise({ seconds: 0.15, volume: 0.1, from: 1800, to: 700 });
  }

  sweptBack() {
    this.noise({ seconds: 0.7, volume: 0.16, from: 1400, to: 350 });
    this.tone({ frequency: 330, endFrequency: 165, type: 'sine', seconds: 0.5, volume: 0.12 });
  }

  hintInk() {
    this.tone({ frequency: 1046.5, type: 'sine', seconds: 0.3, volume: 0.08 });
    this.tone({ frequency: 1568, type: 'sine', seconds: 0.42, volume: 0.06, delay: 0.08 });
  }

  chartComplete() {
    [523.25, 659.25, 783.99, 1046.5].forEach((frequency, i) => {
      this.tone({ frequency, type: 'triangle', seconds: 0.7, volume: 0.17, delay: i * 0.13 });
    });
  }

  victoryArpeggio() {
    [392, 523.25, 659.25, 783.99, 1046.5, 1318.5, 1568].forEach((frequency, i) => {
      this.tone({ frequency, type: 'triangle', seconds: 0.9, volume: 0.17, delay: i * 0.14 });
      this.tone({ frequency: frequency / 2, type: 'sine', seconds: 0.9, volume: 0.08, delay: i * 0.14 });
    });
  }

  defeatDrift() {
    [440, 349.23, 293.66, 220].forEach((frequency, i) => {
      this.tone({ frequency, type: 'sine', seconds: 0.8, volume: 0.14, delay: i * 0.22 });
    });
  }

  uiClick() {
    this.tone({ frequency: 740, type: 'triangle', seconds: 0.08, volume: 0.07 });
  }
}
