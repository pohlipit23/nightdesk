import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FRIGHT_LEVELS } from "../theme/tokens";
import { CUE_MIN_GAP_MS, MASTER_CAP, createCueGate, effectiveGains, soundStateOf } from "./sound-state";
import type { SoundChoice, SoundCue } from "./sound-state";

const levelArb = fc.constantFrom(...FRIGHT_LEVELS);
const choiceArb = fc.constantFrom<SoundChoice | null>("on", "off", null);
const cueArb = fc.constantFrom<SoundCue>("door-knock", "key-jingle", "pen-scratch");

describe("properties", () => {
  // Feature: design-system, Property 2: Effective gains stay in range and are zero when muted
  it("P02.2 keeps gains within 0 to 0.5 and at 0 when not audible", () => {
    fc.assert(
      fc.property(levelArb, choiceArb, (level, choice) => {
        const { audible } = soundStateOf(level, choice);
        const g = effectiveGains(level, audible);
        for (const v of [g.master, g.cue, g.bed]) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(MASTER_CAP);
        }
        if (!audible) expect(g).toEqual({ master: 0, cue: 0, bed: 0 });
        if (level === "lights-on") expect(audible).toBe(false);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: design-system, Property 5: A cue starts at most once per 300 ms
  it("P02.5 accepts a cue at most once in any 300 ms window", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(cueArb, fc.integer({ min: 0, max: 400 })), { maxLength: 60 }), (steps) => {
        const gate = createCueGate(CUE_MIN_GAP_MS);
        let now = 0;
        const accepted = new Map<SoundCue, number[]>();
        for (const [cue, delta] of steps) {
          now += delta;
          if (gate.allow(cue, now)) accepted.set(cue, [...(accepted.get(cue) ?? []), now]);
        }
        for (const times of accepted.values()) {
          for (let i = 1; i < times.length; i++) {
            expect((times[i] as number) - (times[i - 1] as number)).toBeGreaterThanOrEqual(CUE_MIN_GAP_MS);
          }
        }
      }),
      { numRuns: 100 },
    );
  });
});

describe("sound resolution table", () => {
  const rows: Array<[Parameters<typeof soundStateOf>[0], SoundChoice | null, boolean, boolean]> = [
    ["lights-on", null, false, false],
    ["lights-on", "on", true, false],
    ["lights-on", "off", false, false],
    ["dusk", null, false, false],
    ["dusk", "on", true, true],
    ["dusk", "off", false, false],
    ["witching-hour", null, true, true],
    ["witching-hour", "on", true, true],
    ["witching-hour", "off", false, false],
  ];
  it.each(rows)("%s with %s: on=%s audible=%s", (level, choice, on, audible) => {
    expect(soundStateOf(level, choice)).toMatchObject({ on, audible, silentHere: level === "lights-on" });
  });

  it("gives the largest cue gain at Witching Hour", () => {
    expect(effectiveGains("witching-hour", true).cue).toBe(0.5);
    expect(effectiveGains("dusk", true).cue).toBeCloseTo(0.35);
  });

  it("does not let one cue block another", () => {
    const gate = createCueGate(CUE_MIN_GAP_MS);
    expect(gate.allow("door-knock", 0)).toBe(true);
    expect(gate.allow("door-knock", 299)).toBe(false);
    expect(gate.allow("key-jingle", 299)).toBe(true);
    expect(gate.allow("door-knock", 300)).toBe(true);
  });
});
