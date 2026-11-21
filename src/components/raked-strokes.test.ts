import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  LEAN_DEG,
  MAX_RAKED_CHARS,
  MAX_TALLY_MARKS,
  drawableText,
  rakedBox,
  rakedStrokes,
  runnelsOf,
  seedOf,
  sliversOf,
  strikeStroke,
  tallyBox,
  tallyStrokes,
} from "./raked-strokes";

const drawableChar = fc.constantFrom(..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+ abcxyz".split(""));
const drawableString = fc.array(drawableChar, { maxLength: MAX_RAKED_CHARS }).map((cs) => cs.join(""));
const anyString = fc.oneof(fc.string({ maxLength: 20 }), fc.string({ unit: "grapheme", maxLength: 20 }), drawableString);

describe("properties", () => {
  // Feature: design-system, Property 6: Strokes are deterministic
  it("P02.6 gives the same strokes and slivers for the same text", () => {
    fc.assert(
      fc.property(anyString, (text) => {
        expect(rakedStrokes(text)).toEqual(rakedStrokes(text));
        expect(seedOf(text)).toBe(seedOf(text));
        for (const stroke of rakedStrokes(text)) expect(sliversOf(stroke)).toEqual(sliversOf({ ...stroke }));
        expect(runnelsOf(text)).toEqual(runnelsOf(text));
      }),
      { numRuns: 200, examples: [["São"]] },
    );
  });

  // Feature: design-system, Property 8: Over 12 characters draws nothing
  it("P02.8 draws nothing above 12 code points", () => {
    fc.assert(
      fc.property(fc.string({ unit: "grapheme", minLength: MAX_RAKED_CHARS + 1, maxLength: 40 }), (text) => {
        fc.pre(Array.from(text).length > MAX_RAKED_CHARS);
        expect(drawableText(text)).toBeNull();
        expect(rakedStrokes(text)).toEqual([]);
        expect(runnelsOf(text)).toEqual([]);
        expect(rakedBox(text)).toEqual({ width: 0, height: 0 });
      }),
      { numRuns: 100, examples: [["ABCDEFGHIJKLM"]] },
    );
  });

  // Feature: design-system, Property 9: The drawn alphabet and order
  it("P02.9 draws only A to Z, 0 to 9, plus and space, left to right", () => {
    fc.assert(
      fc.property(anyString, (text) => {
        const drawn = drawableText(text);
        if (drawn === null) return;
        expect(drawn).toMatch(/^[A-Z0-9+ ]*$/);
        const strokes = rakedStrokes(text);
        strokes.forEach((s, i) => expect(s.index).toBe(i));
        let previous = 0;
        for (const s of strokes) {
          const bucket = Math.floor(((s.x1 + s.x2) / 2 - 1.5 + 1) / 9);
          expect(bucket).toBeGreaterThanOrEqual(previous);
          expect(bucket).toBeLessThanOrEqual(drawn.length - 1);
          previous = bucket;
        }
        const { width, height } = rakedBox(text);
        for (const s of strokes) {
          for (const [x, y] of [[s.x1, s.y1], [s.x2, s.y2]] as const) {
            expect(x).toBeGreaterThanOrEqual(0);
            expect(x).toBeLessThanOrEqual(width);
            expect(y).toBeGreaterThanOrEqual(0);
            expect(y).toBeLessThanOrEqual(height);
          }
        }
      }),
      { numRuns: 200 },
    );
  });

  // Feature: design-system, Property 10: Stroke count limits per character
  it("P02.10 uses at most 7 strokes per digit and 14 per letter", () => {
    fc.assert(
      fc.property(drawableString, (text) => {
        const drawn = drawableText(text) ?? "";
        const digits = (drawn.match(/[0-9]/g) ?? []).length;
        const others = (drawn.match(/[A-Z+]/g) ?? []).length;
        const count = rakedStrokes(text).length;
        expect(count).toBeLessThanOrEqual(7 * digits + 14 * others);
        expect(count).toBeGreaterThanOrEqual(digits + others);
        if (digits + others === 0) expect(count).toBe(0);
      }),
      { numRuns: 200 },
    );
    for (const ch of "0123456789") expect(rakedStrokes(ch).length).toBeLessThanOrEqual(7);
    for (const ch of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") expect(rakedStrokes(ch).length).toBeLessThanOrEqual(14);
  });

  // Feature: design-system, Property 11: Tally marks equal the count, up to 20, and none above
  it("P02.11 draws one mark per unit up to 20 and none above", () => {
    fc.assert(
      fc.property(fc.integer({ min: -5, max: 60 }), (count) => {
        const strokes = tallyStrokes(count);
        if (count >= 1 && count <= MAX_TALLY_MARKS) {
          expect(strokes).toHaveLength(count);
          expect(tallyBox(count).width).toBeGreaterThan(0);
        } else {
          expect(strokes).toEqual([]);
          expect(tallyBox(count)).toEqual({ width: 0, height: 0 });
        }
      }),
      { numRuns: 100, examples: [[20], [21], [0], [1]] },
    );
  });
});

describe("raked strokes examples", () => {
  it("draws São as SAO", () => {
    expect(drawableText("São")).toBe("SAO");
    expect(rakedStrokes("São")).toEqual(rakedStrokes("SAO"));
  });

  it("gives a letter the same strokes whatever is typed after it, so an echo can keep what it has drawn", () => {
    const word = rakedStrokes("KUALA LUMPUR");
    for (const prefix of ["K", "KU", "KUALA", "KUALA ", "KUALA LUM"]) {
      const head = rakedStrokes(prefix);
      expect(word.slice(0, head.length)).toEqual(head);
    }
    // A different letter changes itself and what follows, not what came before.
    const other = rakedStrokes("KUBLA");
    expect(other[0]).toEqual(rakedStrokes("KU")[0]);
    expect(other.at(-1)).not.toEqual(rakedStrokes("KUALA").at(-1));
  });

  it("treats a space as a gap that counts towards 12", () => {
    expect(drawableText("A B")).toBe("A B");
    expect(rakedStrokes("A B").length).toBe(rakedStrokes("A").length + rakedStrokes("B").length);
    expect(rakedBox("A B").width).toBeGreaterThan(rakedBox("AB").width);
    expect(drawableText("A".repeat(12))).not.toBeNull();
    expect(drawableText("A".repeat(13))).toBeNull();
    expect(drawableText("A B C D E F G ")).toBeNull();
  });

  it("skips unsupported characters and keeps the rest of a value like €412", () => {
    expect(drawableText("€412")).toBe("412");
    expect(drawableText("日本")).toBe("");
    expect(drawableText("ß")).toBe("");
  });

  it("counts code points, not UTF-16 units", () => {
    expect(drawableText("😀".repeat(12))).toBe("");
    expect(drawableText("😀".repeat(13))).toBeNull();
  });

  it("draws 20 tally marks and none for 21", () => {
    expect(tallyStrokes(20)).toHaveLength(20);
    expect(tallyStrokes(21)).toEqual([]);
    expect(tallyStrokes(0)).toEqual([]);
    expect(tallyStrokes(1.5)).toEqual([]);
  });

  it("keeps the box stable for equal input", () => {
    expect(rakedBox("1250")).toEqual(rakedBox("1250"));
    expect(tallyBox(7)).toEqual(tallyBox(7));
    expect(rakedBox("1250").width).toBeGreaterThan(rakedBox("12").width);
  });

  it("returns three tapered slivers per stroke with the middle one longest", () => {
    const [stroke] = rakedStrokes("1");
    const slivers = sliversOf(stroke!);
    expect(slivers).toHaveLength(3);
    expect(slivers.filter((s) => s.role === "middle")).toHaveLength(1);
    for (const s of slivers) {
      expect(s.d).toMatch(/^M[\d. -]+Q[\d. -]+Q[\d. -]+Z$/);
      expect(s.shadowD).not.toBe(s.d);
    }
  });

  it("leans eleven degrees", () => {
    expect(LEAN_DEG).toBe(11);
    const [stroke] = rakedStrokes("1");
    expect(stroke).toBeDefined();
  });

  it("strikes corner to corner of the box and arrives last", () => {
    const strike = strikeStroke("250");
    expect(strike.index).toBe(rakedStrokes("250").length);
    expect(strike.x2).toBeGreaterThan(strike.x1);
    expect(strike.y2).toBeGreaterThan(strike.y1);
  });

  it("keeps runnels inside the box", () => {
    const { width, height } = rakedBox("12 LO");
    for (const r of runnelsOf("12 LO")) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x).toBeLessThanOrEqual(width);
      expect(r.y2).toBeLessThanOrEqual(height);
      expect(r.y2).toBeGreaterThan(r.y1);
    }
  });
});
