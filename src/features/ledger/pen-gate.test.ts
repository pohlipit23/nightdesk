import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createPenGate, PEN_GAP_MS } from "./pen-gate";

describe("createPenGate", () => {
  it("allows a line once, and holds a second line inside the gap", () => {
    const gate = createPenGate();
    expect(gate.allow("t0.first_name", 1000)).toBe(true);
    expect(gate.allow("t0.first_name", 5000)).toBe(false);
    expect(gate.allow("t0.last_name", 1000 + PEN_GAP_MS - 1)).toBe(false);
    expect(gate.allow("t0.last_name", 1000 + PEN_GAP_MS)).toBe(true);
  });

  it("does not count a refused line as played", () => {
    const gate = createPenGate(500);
    expect(gate.allow("a", 0)).toBe(true);
    expect(gate.allow("b", 100)).toBe(false);
    expect(gate.allow("b", 700)).toBe(true);
  });
});

describe("properties", () => {
  // Feature: guest-ledger-and-payment-page, Property 14: pen-scratch plays at most once per field and never twice within 500 ms
  it("P06.14: at most one play per line, no two plays under 500 ms apart, and a play whenever one is due", () => {
    const step = fc.record({ field: fc.constantFrom("t0.first_name", "t0.last_name", "t1.first_name", "c.email", "c.phone"), valid: fc.boolean(), gap: fc.nat(1200) });
    fc.assert(
      fc.property(fc.array(step, { maxLength: 60 }), (steps) => {
        const gate = createPenGate();
        const validity = new Map<string, boolean>();
        const played = new Map<string, number>();
        let now = 0;
        let last: number | null = null;
        for (const { field, valid, gap } of steps) {
          now += gap;
          const was = validity.get(field) ?? false;
          validity.set(field, valid);
          // The ledger asks the gate only when a line goes from empty or invalid to valid.
          if (was || !valid) continue;
          const due = !played.has(field) && (last === null || now - last >= PEN_GAP_MS);
          const allowed = gate.allow(field, now);
          expect(allowed).toBe(due);
          if (allowed) {
            if (last !== null) expect(now - last).toBeGreaterThanOrEqual(PEN_GAP_MS);
            played.set(field, now);
            last = now;
          }
        }
        // Once per line per page load.
        expect(new Set(played.keys()).size).toBe(played.size);
      }),
      { numRuns: 200 },
    );
  });
});
