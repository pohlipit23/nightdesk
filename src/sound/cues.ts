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
// Something dragged across the roof of the lift car (still waiting for the hotel): low, filtered noise in uneven
// pulls, its band sliding down, quieter than the pen.
const roofScrape: CueDefinition = {
  durationSec: 1.4,
  start(ctx, destination, when) {
    const source = ctx.createBufferSource();
    const lowpass = ctx.createBiquadFilter();
    const band = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    source.buffer = noiseBuffer(ctx, 1.4);
    lowpass.type = "lowpass";
    lowpass.frequency.setValueAtTime(1400, when);
    band.type = "bandpass";
    band.frequency.setValueAtTime(600, when);
    band.frequency.exponentialRampToValueAtTime(300, when + 1.3);
    band.Q.setValueAtTime(1.5, when);
    const pulls = [0.08, 0.3, 0.18, 0.34, 0.12, 0.28, 0.22, 0.32, 0.1, 0.24, 0.06];
    pulls.forEach((level, i) => gain.gain.setValueAtTime(level * 0.7, when + i * 0.12));
    gain.gain.exponentialRampToValueAtTime(SILENCE, when + 1.38);
    source.connect(lowpass);
    lowpass.connect(band);
    band.connect(gain);
    gain.connect(destination);
    releaseWith(source, lowpass, band, gain);
    source.start(when);
    source.stop(when + 1.4);
  },
};

// The lift car stops hard (booking confirmed): a full thud, a second at half level as the car settles, and a short
// metallic ring of the cage.
const liftJolt: CueDefinition = {
  durationSec: 0.5,
  start(ctx, destination, when) {
    thud(ctx, destination, when);
    thud(ctx, destination, when + 0.12, 0.5);
    sineLayer(ctx, destination, when, { fromHz: 220, toHz: 210, sweepSec: 0.3, peak: 0.25, fadeSec: 0.4, stopSec: 0.42 });
    sineLayer(ctx, destination, when, { fromHz: 331, toHz: 325, sweepSec: 0.3, peak: 0.18, fadeSec: 0.35, stopSec: 0.37 });
  },
};

// The scream at the gate (booking confirmed, the scare): two detuned saws rise fast and fall slowly with a wavering
// pitch, through two vocal formants, with breath noise under them.
const SCREAM_END = 0.95;
const scream: CueDefinition = {
  durationSec: 1,
  start(ctx, destination, when) {
    const low = ctx.createBiquadFilter();
    const high = ctx.createBiquadFilter();
    const envelope = ctx.createGain();
    low.type = "bandpass";
    low.frequency.setValueAtTime(900, when);
    low.Q.setValueAtTime(4, when);
    high.type = "bandpass";
    high.frequency.setValueAtTime(2400, when);
    high.Q.setValueAtTime(4, when);
    envelope.gain.setValueAtTime(SILENCE, when);
    envelope.gain.linearRampToValueAtTime(0.8, when + 0.02);
    envelope.gain.linearRampToValueAtTime(0.6, when + 0.6);
    envelope.gain.exponentialRampToValueAtTime(SILENCE, when + SCREAM_END);
    low.connect(envelope);
    high.connect(envelope);
    envelope.connect(destination);
    const voice = (cents: number) => {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.detune.setValueAtTime(cents, when);
      osc.frequency.setValueAtTime(700, when);
      osc.frequency.linearRampToValueAtTime(1300, when + 0.08);
      // The waver: the pitch falls from 1300 Hz to 600 Hz, swinging 40 Hz either side about seven times a second.
      for (let t = 0.15, up = false; t <= 0.9; t += 0.07, up = !up) {
        const base = 1300 * Math.pow(600 / 1300, (t - 0.08) / 0.82);
        osc.frequency.linearRampToValueAtTime(base + (up ? 40 : -40), when + t);
      }
      osc.connect(low);
      osc.connect(high);
      return osc;
    };
    const first = voice(-6);
    const second = voice(6);
    const breath = ctx.createBufferSource();
    const breathBand = ctx.createBiquadFilter();
    const breathGain = ctx.createGain();
    breath.buffer = noiseBuffer(ctx, SCREAM_END);
    breathBand.type = "bandpass";
    breathBand.frequency.setValueAtTime(1800, when);
    breathBand.Q.setValueAtTime(1, when);
    breathGain.gain.setValueAtTime(0.25, when);
    breath.connect(breathBand);
    breathBand.connect(breathGain);
    breathGain.connect(envelope);
    releaseWith(first, low, high, envelope);
    releaseWith(second);
    releaseWith(breath, breathBand, breathGain);
    for (const source of [first, second, breath]) {
      source.start(when);
      source.stop(when + SCREAM_END);
    }
  },
};

// The cage gate rattles open (the Deed is shown): six short metal ticks, falling in level, over a low sliding hum.
const gateRattle: CueDefinition = {
  durationSec: 0.8,
  start(ctx, destination, when) {
    for (let i = 0; i < 6; i++) {
      const at = when + i * 0.1;
      const tick = ctx.createBufferSource();
      const band = ctx.createBiquadFilter();
      const tickGain = ctx.createGain();
      tick.buffer = noiseBuffer(ctx, 0.04);
      band.type = "bandpass";
      band.frequency.setValueAtTime(2200, at);
      band.Q.setValueAtTime(3, at);
      tickGain.gain.setValueAtTime(0.5 * (1 - i * 0.12), at);
      tickGain.gain.exponentialRampToValueAtTime(SILENCE, at + 0.035);
      tick.connect(band);
      band.connect(tickGain);
      tickGain.connect(destination);
      releaseWith(tick, band, tickGain);
      tick.start(at);
      tick.stop(at + 0.04);
    }
    sineLayer(ctx, destination, when, { fromHz: 180, toHz: 120, sweepSec: 0.6, peak: 0.2, fadeSec: 0.7, stopSec: 0.72 });
  },
};

// The clerk's stamp in the fee ledger: a short noise strike through a band filter, then a damped brass ring
// around 520 Hz. One cue per stamp, under a quarter of a second.
const ledgerStamp: CueDefinition = {
  durationSec: 0.25,
  start(ctx, destination, when) {
    const hit = ctx.createBufferSource();
    const band = ctx.createBiquadFilter();
    const hitGain = ctx.createGain();
    hit.buffer = noiseBuffer(ctx, 0.04);
    band.type = "bandpass";
    band.frequency.setValueAtTime(1800, when);
    hitGain.gain.setValueAtTime(0.5, when);
    hitGain.gain.exponentialRampToValueAtTime(SILENCE, when + 0.035);
    hit.connect(band);
    band.connect(hitGain);
    hitGain.connect(destination);
    releaseWith(hit, band, hitGain);
    hit.start(when);
    hit.stop(when + 0.04);
    sineLayer(ctx, destination, when, { fromHz: 540, toHz: 520, sweepSec: 0.05, peak: 0.35, fadeSec: 0.22, stopSec: 0.24 });
    sineLayer(ctx, destination, when, { fromHz: 1300, toHz: 1270, sweepSec: 0.05, peak: 0.12, fadeSec: 0.12, stopSec: 0.14 });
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
  "roof-scrape": roofScrape,
  "lift-jolt": liftJolt,
  scream,
  "gate-rattle": gateRattle,
  "ledger-stamp": ledgerStamp,
};
