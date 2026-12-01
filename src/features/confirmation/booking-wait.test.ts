import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { STAY_STATES, type StayState } from "../../../shared/schemas/stay";
import {
  BRIGHTNESS_CHANGES_AT_MS,
  createScareLatch,
  needleFor,
  nextScareChangeAfter,
  SCARE_CAP_MS,
  SCARE_CUES,
  SCARE_MS,
  SCARE_PHASE_AT_MS,
  SCARE_PHASES,
  scarePhaseAt,
  SCRAPE_EVERY_MS,
  SCRAPE_FIRST_MS,
  SCRAPE_MAX,
} from "./booking-wait";

describe("needleFor", () => {
  it("stands at the stay's state for every state the confirmation page shows, and nowhere for the rest", () => {
    const expected: Partial<Record<StayState, string>> = { paying: "paying", booking: "booking", confirmed: "ground", booking_failed: "between" };
    for (const state of STAY_STATES) expect(needleFor(state), state).toBe(expected[state] ?? null);
  });
});

describe("the scare's timeline and the scrape schedule", () => {
  it("runs jolt, dark, face, gate, reveal and done in order, with the cues at the stop, the face and the gate", () => {
    expect(SCARE_PHASES.map((p) => SCARE_PHASE_AT_MS[p])).toEqual([0, 300, 600, 1700, 2000, 2400]);
    expect(SCARE_CUES).toEqual({ jolt: "lift-jolt", face: "scream", gate: "gate-rattle" });
  });

  it("scrapes first after 2 s, then every 30 s, at most six times", () => {
    expect([SCRAPE_FIRST_MS, SCRAPE_EVERY_MS, SCRAPE_MAX]).toEqual([2000, 30000, 6]);
  });
});

/**
 * The rule, stated apart from the latch: a `confirmed` right after `paying` or `booking`, or any `confirmed` when the guest
 * pressed Pay this visit, the first time only.
 */
function expectedFires(states: StayState[], rode = false): boolean[] {
  let done = false;
  return states.map((state, i) => {
    const prior = i === 0 ? null : states[i - 1];
    const fires = !done && state === "confirmed" && (rode || prior === "paying" || prior === "booking");
    if (fires) done = true;
    return fires;
  });
}

/** At most this many brightness changes fall in any window [t, t + 1000). */
function mostChangesInOneSecond(changes: readonly number[], t: number): number {
  return changes.filter((at) => at >= t && at < t + 1000).length;
}

describe("properties", () => {
  // The page feeds the latch only when the state changes, so the arbitrary has no two equal states in a row.
  const distinctRuns = fc.array(fc.constantFrom(...STAY_STATES), { maxLength: 12 }).map((states) => states.filter((s, i) => i === 0 || s !== states[i - 1]));

  // Feature: lift-scare, Property 1: the scare fires at most once, only on a seen ride
  it("Property 1: the scare fires at most once, only on a seen ride", () => {
    fc.assert(
      fc.property(distinctRuns, fc.boolean(), (states, rode) => {
        const latch = createScareLatch(rode);
        const fired = states.map((s) => latch.observe(s));
        expect(fired).toEqual(expectedFires(states, rode));
        expect(fired.filter(Boolean).length).toBeLessThanOrEqual(1);
        // Without a Pay press this visit, a stay confirmed on the first read had no ride.
        if (!rode && states[0] === "confirmed") expect(fired[0]).toBe(false);
        // With one, the first confirmed ends the ride whatever came before it.
        if (rode && states.includes("confirmed")) expect(fired[states.indexOf("confirmed")]).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it("Property 1 regression: a reload of a confirmed stay, and a refusal after waiting, never fire", () => {
    const reload = createScareLatch();
    expect(["confirmed", "confirmed"].map((s) => reload.observe(s as StayState))).toEqual([false, false]);
    const refused = createScareLatch();
    expect((["booking", "booking_failed"] as const).map((s) => refused.observe(s))).toEqual([false, false]);
    const ride = createScareLatch();
    expect((["paying", "booking", "confirmed", "booking", "confirmed"] as const).map((s) => ride.observe(s))).toEqual([false, false, true, false, false]);
    // Pay pressed this visit and the booking landed before the first read: the Deed still ends the ride, once.
    const pressed = createScareLatch(true);
    expect((["confirmed", "confirmed"] as const).map((s) => pressed.observe(s))).toEqual([true, false]);
    const pressedRefused = createScareLatch(true);
    expect((["booking_failed"] as const).map((s) => pressedRefused.observe(s))).toEqual([false]);
  });

  // Feature: lift-scare, Property 2: the scare timeline is safe
  it("Property 2: the scare timeline is safe", () => {
    expect(SCARE_CAP_MS).toBe(2500);
    expect(SCARE_MS).toBeLessThanOrEqual(SCARE_CAP_MS);
    expect(SCARE_PHASE_AT_MS.done).toBe(SCARE_MS);
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 3000 }), fc.integer({ min: 0, max: 3000 }), (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        // Phases never go backward, and the scare is done at and after the cap.
        expect(SCARE_PHASES.indexOf(scarePhaseAt(lo))).toBeLessThanOrEqual(SCARE_PHASES.indexOf(scarePhaseAt(hi)));
        if (lo >= SCARE_MS) expect(scarePhaseAt(lo)).toBe("done");
        // The next change is the next start in the table, or none once done.
        const later = SCARE_PHASES.map((p) => SCARE_PHASE_AT_MS[p]).filter((at) => at > lo);
        expect(nextScareChangeAfter(lo)).toBe(later.length === 0 ? null : Math.min(...later));
        // WCAG 2.3.1: no more than three brightness changes, so fewer than three flashes, in any one second.
        expect(mostChangesInOneSecond(BRIGHTNESS_CHANGES_AT_MS, lo - 1000)).toBeLessThanOrEqual(3);
        expect(mostChangesInOneSecond(BRIGHTNESS_CHANGES_AT_MS, lo)).toBeLessThanOrEqual(3);
      }),
      { numRuns: 300 },
    );
  });

  it("Property 2 catches a fourth change in one second (the mutation the spec names)", () => {
    const mutated = [...BRIGHTNESS_CHANGES_AT_MS, 900].sort((x, y) => x - y);
    const worst = Math.max(...Array.from({ length: 3001 }, (_, i) => mostChangesInOneSecond(mutated, i - 1000)));
    expect(worst).toBeGreaterThan(3);
  });
});
