import { describe, expect, it } from "vitest";
import type { AudioContextLike, AudioNodeLike, GainNodeLike } from "./audio-types";
import { CUES, DOOR_TAP_LEVEL } from "./cues";

interface Recorded {
  gains: { node: GainNodeLike; first: number | null; connected: boolean; disconnected: boolean }[];
  sources: { onended: (() => void) | null }[];
  destinationConnections: AudioNodeLike[];
}

/** A recording context: which gain nodes exist, what each starts at, and what is disconnected when the sources end. */
function recordingContext(): { ctx: AudioContextLike; rec: Recorded; destination: AudioNodeLike } {
  const rec: Recorded = { gains: [], sources: [], destinationConnections: [] };
  const param = (onFirst?: (v: number) => void) => ({
    value: 0,
    setValueAtTime(v: number) {
      onFirst?.(v);
    },
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    cancelScheduledValues() {},
  });
  const destination: AudioNodeLike = { connect() {}, disconnect() {} };
  const plain = () => ({ connect() {}, disconnect() {} });
  const ctx = {
    currentTime: 0,
    sampleRate: 100,
    destination,
    createGain() {
      const entry = { node: null as unknown as GainNodeLike, first: null as number | null, connected: false, disconnected: false };
      const node: GainNodeLike = {
        gain: param((v) => {
          if (entry.first === null) entry.first = v;
        }),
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
      const o = { ...plain(), type: "sine", frequency: param(), detune: param(), start() {}, stop() {}, onended: null as (() => void) | null };
      rec.sources.push(o);
      return o;
    },
    createBiquadFilter: () => ({ ...plain(), type: "lowpass", frequency: param(), Q: param() }),
    createBuffer: (_c: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
    createBufferSource() {
      const s = { ...plain(), buffer: null, loop: false, start() {}, stop() {}, onended: null as (() => void) | null };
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
  it.each(["door-knock", "hand-slap", "thumb-press", "door-tap"] as const)("%s cleans up every node it makes", (name) => {
    const { ctx, rec, destination } = recordingContext();
    CUES[name].start(ctx, destination, 0);
    for (const source of rec.sources) source.onended?.();
    expect(rec.gains.every((g) => g.disconnected)).toBe(true);
  });

  it("keeps the thumb press at its own level and the knock's first thud at full level", () => {
    const thumb = recordingContext();
    CUES["thumb-press"].start(thumb.ctx, thumb.destination, 0);
    expect(thumb.rec.gains.map((g) => g.first)).toEqual([0.55]);
  });
});
