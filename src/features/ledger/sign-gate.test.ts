import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createSignGate, SIGN_HOLD_MS } from "./sign-gate";

describe("the sign gate (R07.8.4, R07.8.5)", () => {
  it("holds for about 900 ms", () => {
    expect(SIGN_HOLD_MS).toBe(900);
  });

  it("signs on a release after a full hold and not on an early one", () => {
    const gate = createSignGate();
    gate.down(1000);
    expect(gate.up(1000 + SIGN_HOLD_MS - 1)).toBe(false);
    gate.down(5000);
    expect(gate.up(5000 + SIGN_HOLD_MS)).toBe(true);
  });

  it("signs once when the timer asks at the end of the hold, and not again on release", () => {
    const gate = createSignGate();
    gate.down(0);
    expect(gate.held(SIGN_HOLD_MS - 1)).toBe(false);
    expect(gate.held(SIGN_HOLD_MS)).toBe(true);
    expect(gate.up(SIGN_HOLD_MS + 200)).toBe(false);
    expect(gate.held(SIGN_HOLD_MS + 300)).toBe(false);
  });

  it("signs nothing after a cancel, and nothing for a release without a press", () => {
    const gate = createSignGate();
    gate.down(0);
    gate.cancel();
    expect(gate.held(10_000)).toBe(false);
    expect(gate.up(10_000)).toBe(false);
  });

  it("signs at once on a key, and on a click with no pointer behind it", () => {
    const gate = createSignGate();
    expect(gate.key()).toBe(true);
    expect(gate.click(0)).toBe(true);
    expect(gate.click(1)).toBe(false);
    expect(gate.click(2)).toBe(false);
  });
});

describe("properties", () => {
  // Feature: ui-redesign, Property 8: Signing happens exactly on a full hold or a key or click activation
  it("P07.8 signs on release iff the hold lasted at least SIGN_HOLD_MS", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1_000_000 }), fc.integer({ min: 0, max: 5000 }), (down, held) => {
        const gate = createSignGate();
        gate.down(down);
        expect(gate.up(down + held)).toBe(held >= SIGN_HOLD_MS);
      }),
      { numRuns: 200, examples: [[0, SIGN_HOLD_MS - 1], [0, SIGN_HOLD_MS], [123, 0]] },
    );
  });

  // Feature: ui-redesign, Property 8: Signing happens exactly on a full hold or a key or click activation
  it("P07.8 signs on the timer iff the hold has lasted at least SIGN_HOLD_MS, and never before", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1_000_000 }), fc.integer({ min: 0, max: 5000 }), (down, elapsed) => {
        const gate = createSignGate();
        gate.down(down);
        expect(gate.held(down + elapsed)).toBe(elapsed >= SIGN_HOLD_MS);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: ui-redesign, Property 8: Signing happens exactly on a full hold or a key or click activation
  it("P07.8 never signs on an early release, whatever came before", () => {
    const event = fc.oneof(
      fc.record({ kind: fc.constant("down" as const), at: fc.integer({ min: 0, max: 10_000 }) }),
      fc.record({ kind: fc.constant("up" as const), at: fc.integer({ min: 0, max: 10_000 }) }),
      fc.record({ kind: fc.constant("cancel" as const), at: fc.constant(0) }),
    );
    fc.assert(
      fc.property(fc.array(event, { maxLength: 30 }), (events) => {
        const gate = createSignGate();
        let downAt: number | null = null;
        for (const e of events) {
          if (e.kind === "down") {
            gate.down(e.at);
            downAt = e.at;
          } else if (e.kind === "cancel") {
            gate.cancel();
            downAt = null;
          } else {
            const signed = gate.up(e.at);
            const expected = downAt !== null && e.at - downAt >= SIGN_HOLD_MS;
            expect(signed).toBe(expected);
            downAt = null;
          }
        }
      }),
      { numRuns: 100 },
    );
  });

  // Feature: ui-redesign, Property 8: Signing happens exactly on a full hold or a key or click activation
  it("P07.8 signs on every key and on a click exactly when it carries no pointer", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 5 }), (detail) => {
        const gate = createSignGate();
        expect(gate.key()).toBe(true);
        expect(gate.click(detail)).toBe(detail === 0);
      }),
      { numRuns: 100 },
    );
  });
});
