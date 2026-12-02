import { describe, expect, it } from "vitest";
import type { AudioContextLike, AudioNodeLike, GainNodeLike } from "./audio-types";
import { CUES, DOOR_TAP_LEVEL } from "./cues";

interface Recorded {
  gains: { node: GainNodeLike; first: number | null; ramps: number[]; values: number[]; connected: boolean; disconnected: boolean }[];
  sources: { onended: (() => void) | null }[];
  stops: number[];
  filters: { disconnected: boolean }[];
  destinationConnections: AudioNodeLike[];
}

/** A recording context: which gain nodes exist, what each starts at, and what is disconnected when the sources end. */
function recordingContext(): { ctx: AudioContextLike; rec: Recorded; destination: AudioNodeLike } {
  const rec: Recorded = { gains: [], sources: [], stops: [], filters: [], destinationConnections: [] };
  const param = (onFirst?: (v: number) => void, onRamp?: (v: number) => void, onAny?: (v: number) => void) => ({
    value: 0,
    setValueAtTime(v: number) {
      onFirst?.(v);
      onAny?.(v);
    },
    linearRampToValueAtTime(v: number) {
      onAny?.(v);
    },
    exponentialRampToValueAtTime(v: number) {
      onRamp?.(v);
      onAny?.(v);
    },
    cancelScheduledValues() {},
  });
  const destination: AudioNodeLike = { connect() {}, disconnect() {} };
  const plain = () => ({ connect() {}, disconnect() {} });
  const ctx = {
    currentTime: 0,
    sampleRate: 100,
    destination,
    createGain() {
      const entry = { node: null as unknown as GainNodeLike, first: null as number | null, ramps: [] as number[], values: [] as number[], connected: false, disconnected: false };
      const node: GainNodeLike = {
        gain: param(
          (v) => {
            if (entry.first === null) entry.first = v;
          },
          (v) => entry.ramps.push(v),
          (v) => entry.values.push(v),
        ),
        connect(to) {
          entry.connected = true;
          if (to === destination) rec.destinationConnections.push(node);
        },
        disconnect() {
          entry.disconnected = true;
        },
      };
      entry.node = node;
      rec.gains.push(entry);
      return node;
    },
    createOscillator() {
      const o = { ...plain(), type: "sine", frequency: param(), detune: param(), start() {}, stop: (t: number) => rec.stops.push(t), onended: null as (() => void) | null };
      rec.sources.push(o);
      return o;
    },
    createBiquadFilter() {
      const entry = { disconnected: false };
      rec.filters.push(entry);
      return { connect() {}, disconnect: () => void (entry.disconnected = true), type: "lowpass", frequency: param(), Q: param() };
    },
    createBuffer: (_c: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
    createBufferSource() {
      const s = { ...plain(), buffer: null, loop: false, start() {}, stop: (t: number) => rec.stops.push(t), onended: null as (() => void) | null };
      rec.sources.push(s);
      return s;
    },
    resume: () => Promise.resolve(),
    suspend: () => Promise.resolve(),
  } as unknown as AudioContextLike;
  return { ctx, rec, destination };
}

describe("door-tap (R07.4.7)", () => {
  it("is the thud scaled by its own level: same nodes as one thud, each envelope quieter, none outside the cleanup", () => {
    const tap = recordingContext();
    CUES["door-tap"].start(tap.ctx, tap.destination, 0);
    const knock = recordingContext();
    CUES["door-knock"].start(knock.ctx, knock.destination, 0);

    // One thud is two gain nodes (the sine and the click); the knock is three thuds.
    expect(tap.rec.gains).toHaveLength(2);
    expect(knock.rec.gains).toHaveLength(6);
    // The tap's starting gains are the knock's first thud scaled by the level.
    expect(tap.rec.gains[0]?.first).toBeCloseTo(0.9 * DOOR_TAP_LEVEL, 10);
    expect(tap.rec.gains[1]?.first).toBeCloseTo(0.4 * DOOR_TAP_LEVEL, 10);
    expect(knock.rec.gains[0]?.first).toBeCloseTo(0.9, 10);
    expect(DOOR_TAP_LEVEL).toBeLessThan(0.5);
  });

  it("scales the fade endpoints with the level, so the tap follows the knock's curve at a lower level", () => {
    const tap = recordingContext();
    CUES["door-tap"].start(tap.ctx, tap.destination, 0);
    const knock = recordingContext();
    CUES["door-knock"].start(knock.ctx, knock.destination, 0);
    expect(knock.rec.gains[0]?.ramps).toEqual([0.001]);
    expect(knock.rec.gains[1]?.ramps).toEqual([0.001]);
    expect(tap.rec.gains[0]?.ramps[0]).toBeCloseTo(0.001 * DOOR_TAP_LEVEL, 12);
    expect(tap.rec.gains[1]?.ramps[0]).toBeCloseTo(0.001 * DOOR_TAP_LEVEL, 12);
    // The start-to-end ratio is the knock's first thud's: the same curve, scaled.
    for (const i of [0, 1]) {
      const ratio = (tap.rec.gains[i]?.first ?? 0) / (tap.rec.gains[i]?.ramps[0] ?? 1);
      expect(ratio).toBeCloseTo((knock.rec.gains[i]?.first ?? 0) / (knock.rec.gains[i]?.ramps[0] ?? 1), 6);
    }
  });

  it("connects every gain node to the destination and disconnects them all when its sources end", () => {
    const { ctx, rec, destination } = recordingContext();
    CUES["door-tap"].start(ctx, destination, 0);
    expect(rec.destinationConnections).toHaveLength(rec.gains.length);
    expect(rec.gains.every((g) => !g.disconnected)).toBe(true);
    for (const source of rec.sources) source.onended?.();
    expect(rec.gains.every((g) => g.disconnected)).toBe(true);
  });
});

describe("shared sine layer", () => {
  it.each(["door-knock", "hand-slap", "thumb-press", "door-tap", "coin-drop"] as const)("%s cleans up every node it makes", (name) => {
    const { ctx, rec, destination } = recordingContext();
    CUES[name].start(ctx, destination, 0);
    for (const source of rec.sources) source.onended?.();
    expect(rec.gains.every((g) => g.disconnected)).toBe(true);
  });

  it("keeps the thumb press at its own level and the knock's first thud at full level", () => {
    const thumb = recordingContext();
    CUES["thumb-press"].start(thumb.ctx, thumb.destination, 0);
    expect(thumb.rec.gains.map((g) => g.first)).toEqual([0.55]);
    expect(thumb.rec.gains.map((g) => g.ramps)).toEqual([[0.001]]);
  });
});
describe("coin-drop", () => {
  it("rings within its stated length and stays quiet next to the knock", () => {
    const { ctx, rec, destination } = recordingContext();
    CUES["coin-drop"].start(ctx, destination, 0);
    expect(CUES["coin-drop"].durationSec).toBeLessThanOrEqual(0.6);
    expect(Math.max(...rec.gains.map((g) => g.first ?? 0))).toBeLessThan(0.9);
    expect(rec.gains.every((g) => g.connected)).toBe(true);
  });
});

describe("ledger-stamp (spec last-free-minute)", () => {
  it("strikes once within a quarter of a second, cleans up every node and stays below the knock", () => {
    const { ctx, rec, destination } = recordingContext();
    CUES["ledger-stamp"].start(ctx, destination, 0);
    expect(CUES["ledger-stamp"].durationSec).toBeLessThanOrEqual(0.25);
    expect(Math.max(...rec.stops)).toBeLessThanOrEqual(CUES["ledger-stamp"].durationSec);
    expect(Math.max(...rec.gains.flatMap((g) => g.values))).toBeLessThan(0.9);
    for (const source of rec.sources) source.onended?.();
    expect(rec.gains.every((g) => g.disconnected)).toBe(true);
    expect(rec.filters.every((f) => f.disconnected)).toBe(true);
  });
});

describe("the lift's cues (spec lift-scare)", () => {
  it.each(["roof-scrape", "lift-jolt", "scream", "gate-rattle"] as const)("%s disconnects every node it makes, ends within its length and never gains above 1", (name) => {
    const { ctx, rec, destination } = recordingContext();
    CUES[name].start(ctx, destination, 0);
    expect(rec.sources.length).toBeGreaterThan(0);
    expect(rec.stops.length).toBe(rec.sources.length);
    expect(Math.max(...rec.stops)).toBeLessThanOrEqual(CUES[name].durationSec);
    expect(rec.gains.every((g) => g.connected)).toBe(true);
    expect(Math.max(...rec.gains.flatMap((g) => g.values))).toBeLessThanOrEqual(1);
    for (const source of rec.sources) source.onended?.();
    expect(rec.gains.every((g) => g.disconnected)).toBe(true);
    expect(rec.filters.every((f) => f.disconnected)).toBe(true);
  });

  it("keeps the roof scrape quieter than the pen", () => {
    const peak = (name: "roof-scrape" | "pen-scratch") => {
      const { ctx, rec, destination } = recordingContext();
      CUES[name].start(ctx, destination, 0);
      return Math.max(...rec.gains.flatMap((g) => g.values));
    };
    expect(peak("roof-scrape")).toBeLessThan(peak("pen-scratch"));
  });
});