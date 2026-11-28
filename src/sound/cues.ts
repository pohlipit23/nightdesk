import type { AudioBufferLike, AudioContextLike, AudioNodeLike, SourceNodeLike } from "./audio-types";
import type { SoundCue } from "./sound-state";

export interface CueDefinition {
  durationSec: number;
  start(ctx: AudioContextLike, destination: AudioNodeLike, when: number): void;
}

export function noiseBuffer(ctx: AudioContextLike, seconds: number): AudioBufferLike {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 0x9e3779b9;
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = seed / 0x80000000 - 1;
  }
  return buffer;
}

function releaseWith(source: SourceNodeLike, ...nodes: AudioNodeLike[]): void {
  source.onended = () => {
    for (const node of [source, ...nodes]) node.disconnect();
  };
}

/** One falling sine with its own envelope: the body of a thud or a thumb. `peak` is the starting gain, `floor` the gain it fades to. */
interface SineLayer {
  fromHz: number;
  toHz: number;
  sweepSec: number;
  peak: number;
  floor?: number;
  fadeSec: number;
  stopSec: number;
}

/** The gain an envelope fades to: audibly nothing, but above zero because an exponential ramp cannot reach zero. */
const SILENCE = 0.001;

function sineLayer(ctx: AudioContextLike, destination: AudioNodeLike, when: number, layer: SineLayer): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(layer.fromHz, when);
  osc.frequency.exponentialRampToValueAtTime(layer.toHz, when + layer.sweepSec);
  gain.gain.setValueAtTime(layer.peak, when);
  gain.gain.exponentialRampToValueAtTime(layer.floor ?? SILENCE, when + layer.fadeSec);
  osc.connect(gain);
  gain.connect(destination);
  releaseWith(osc, gain);
  osc.start(when);
  osc.stop(when + layer.stopSec);
}

/** The damp thud. `level` scales both of its envelopes, starts and fade endpoints alike (1 is a knock; less is quieter), with no node of its own. */
function thud(ctx: AudioContextLike, destination: AudioNodeLike, when: number, level = 1): void {
  sineLayer(ctx, destination, when, { fromHz: 130, toHz: 45, sweepSec: 0.18, peak: 0.9 * level, floor: SILENCE * level, fadeSec: 0.24, stopSec: 0.26 });

  const click = ctx.createBufferSource();
  const lowpass = ctx.createBiquadFilter();
  const clickGain = ctx.createGain();
  click.buffer = noiseBuffer(ctx, 0.05);
  lowpass.type = "lowpass";
  lowpass.frequency.setValueAtTime(420, when);
  clickGain.gain.setValueAtTime(0.4 * level, when);
  clickGain.gain.exponentialRampToValueAtTime(SILENCE * level, when + 0.04);
  click.connect(lowpass);
  lowpass.connect(clickGain);
  clickGain.connect(destination);
  releaseWith(click, lowpass, clickGain);
  click.start(when);
  click.stop(when + 0.05);
}
const doorKnock: CueDefinition = {
  durationSec: 0.9,
  start(ctx, destination, when) {
    for (const offset of [0, 0.28, 0.56]) thud(ctx, destination, when + offset);
  },
};

const keyJingle: CueDefinition = {
  durationSec: 1.2,
  start(ctx, destination, when) {
    const partials = [2093, 2637, 3136, 4186];
    partials.forEach((hz, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const at = when + i * 0.06;
      osc.type = "sine";
      osc.frequency.setValueAtTime(hz, at);
      osc.detune.setValueAtTime((i - 1.5) * 7, at);
      gain.gain.setValueAtTime(0.25, at);
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.7);
      osc.connect(gain);
      gain.connect(destination);
      releaseWith(osc, gain);
      osc.start(at);
      osc.stop(at + 0.72);
    });
  },
};

const penScratch: CueDefinition = {
  durationSec: 0.4,
  start(ctx, destination, when) {
    const source = ctx.createBufferSource();
    const band = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    source.buffer = noiseBuffer(ctx, 0.4);
    band.type = "bandpass";
    band.frequency.setValueAtTime(3200, when);
    band.Q.setValueAtTime(2, when);
    const steps = [0.5, 0.12, 0.6, 0.2, 0.45, 0.1, 0.35, 0.001];
    steps.forEach((level, i) => gain.gain.setValueAtTime(level * 0.5, when + i * 0.045));
    source.connect(band);
    band.connect(gain);
    gain.connect(destination);
    releaseWith(source, band, gain);
    source.start(when);
    source.stop(when + 0.4);
  },
};

// A hand laid flat on glass (page turn): the damp thud with a short slap of noise over it.
const handSlap: CueDefinition = {
  durationSec: 0.3,
  start(ctx, destination, when) {
    thud(ctx, destination, when);
    const slap = ctx.createBufferSource();
    const band = ctx.createBiquadFilter();
    const slapGain = ctx.createGain();
    slap.buffer = noiseBuffer(ctx, 0.12);
    band.type = "bandpass";
    band.frequency.setValueAtTime(900, when);
    band.Q.setValueAtTime(0.8, when);
    slapGain.gain.setValueAtTime(0.45, when);
    slapGain.gain.exponentialRampToValueAtTime(0.001, when + 0.1);
    slap.connect(band);
    band.connect(slapGain);
    slapGain.connect(destination);
    releaseWith(slap, band, slapGain);
    slap.start(when);
    slap.stop(when + 0.12);
  },
};

// The signing press (hold to sign): one low, soft thumb, quieter and rounder than the thud.
const thumbPress: CueDefinition = {
  durationSec: 0.25,
  start(ctx, destination, when) {
    sineLayer(ctx, destination, when, { fromHz: 95, toHz: 52, sweepSec: 0.2, peak: 0.55, fadeSec: 0.23, stopSec: 0.25 });
  },
};

// A hotel answered in the waiting hall (R07.4.7): one thud at a low level, far softer than a knock. The level scales
// the thud's own envelopes, so the cue adds no node outside the thud's cleanup.
export const DOOR_TAP_LEVEL = 0.35;
const doorTap: CueDefinition = {
  durationSec: 0.3,
  start(ctx, destination, when) {
    thud(ctx, destination, when, DOOR_TAP_LEVEL);
  },
};
// The coin laid on the ferryman's palm (payment taken): a small noise tick, then two bright, short rings.
const coinDrop: CueDefinition = {
  durationSec: 0.6,
  start(ctx, destination, when) {
    const tick = ctx.createBufferSource();
    const high = ctx.createBiquadFilter();
    const tickGain = ctx.createGain();
    tick.buffer = noiseBuffer(ctx, 0.02);
    high.type = "highpass";
    high.frequency.setValueAtTime(4000, when);
    tickGain.gain.setValueAtTime(0.25, when);
    tickGain.gain.exponentialRampToValueAtTime(SILENCE, when + 0.015);
    tick.connect(high);
    high.connect(tickGain);
    tickGain.connect(destination);
    releaseWith(tick, high, tickGain);
    tick.start(when);
    tick.stop(when + 0.02);
    sineLayer(ctx, destination, when + 0.01, { fromHz: 2637, toHz: 2600, sweepSec: 0.2, peak: 0.3, fadeSec: 0.35, stopSec: 0.37 });
    sineLayer(ctx, destination, when + 0.09, { fromHz: 3520, toHz: 3480, sweepSec: 0.2, peak: 0.22, fadeSec: 0.4, stopSec: 0.42 });
  },
};
export const CUES: Readonly<Record<SoundCue, CueDefinition>> = {
  "door-knock": doorKnock,
  "key-jingle": keyJingle,
  "pen-scratch": penScratch,
  "hand-slap": handSlap,
  "thumb-press": thumbPress,
  "door-tap": doorTap,
  "coin-drop": coinDrop,
};
