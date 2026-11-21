import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { BOARD_LETTERS, BOARD_VIEW, boardChar, boardPath } from "./board-path";

const BOARD_CHARS = new Set(BOARD_LETTERS.map((p) => p.char));

/** Strings with spaces, accents, digits, punctuation and long runs, as a destination might be typed. */
const textArb = fc.oneof(
  fc.string({ maxLength: 40 }),
  fc.stringMatching(/^[A-Za-z0-9 ,.'\-éèüñçÅØ]{0,30}$/),
  fc.constantFrom("Brindle Bay", "Saint-Étienne", "Zürich 2", "  ", "", "München", "Oakhurst Heath and Moor"),
);

/** The characters a reader would expect the planchette to visit: the first 12, minus what the board lacks. */
function expectedChars(text: string): string[] {
  const out: string[] = [];
  for (const ch of Array.from(text).slice(0, 12)) {
    const base = ch.normalize("NFD").replace(/\p{M}/gu, "");
    if (base.length !== 1) continue;
    const upper = base >= "a" && base <= "z" ? base.toUpperCase() : base;
    if (/^[A-Z0-9]$/.test(upper)) out.push(upper);
  }
  return out;
}

describe("properties", () => {
  // Feature: ui-redesign, Property 3: The path visits only board letters, in order, at most 12
  it("P07.3 visits only board letters, in order, at most 12", () => {
    fc.assert(
      fc.property(textArb, (text) => {
        const path = boardPath(text);
        expect(path.length).toBeLessThanOrEqual(12);
        for (const stop of path) {
          expect(BOARD_CHARS.has(stop.char)).toBe(true);
          expect(stop.x).toBeGreaterThanOrEqual(0);
          expect(stop.x).toBeLessThanOrEqual(BOARD_VIEW.width);
          expect(stop.y).toBeGreaterThanOrEqual(0);
          expect(stop.y).toBeLessThanOrEqual(BOARD_VIEW.height);
        }
        expect(path.map((p) => p.char)).toEqual(expectedChars(text));
      }),
      { numRuns: 300 },
    );
  });

  // Feature: ui-redesign, Property 3: The path visits only board letters, in order, at most 12
  it("P07.3 is a prefix-stable path: typing one more character never changes the stops before it", () => {
    fc.assert(
      fc.property(textArb, fc.string({ maxLength: 3 }), (text, more) => {
        const before = boardPath(text).map((p) => p.char);
        const after = boardPath(text + more).map((p) => p.char);
        expect(after.slice(0, before.length)).toEqual(before);
      }),
      { numRuns: 200 },
    );
  });
});

describe("boardPath", () => {
  it("spells a destination in capitals, skipping spaces and dropping accents", () => {
    expect(boardPath("Brindle Bay").map((p) => p.char).join("")).toBe("BRINDLEBAY");
    expect(boardPath("Zürich 2").map((p) => p.char).join("")).toBe("ZURICH2");
  });

  it("stops at the first 12 characters, spaces included", () => {
    expect(boardPath("ab cd ef gh ij kl mn").map((p) => p.char).join("")).toBe("ABCDEFGH");
    expect(boardPath("abcdefghijklmnop")).toHaveLength(12);
  });

  it("is empty for text with no board character", () => {
    expect(boardPath("")).toEqual([]);
    expect(boardPath(" -,.' ")).toEqual([]);
    expect(boardPath("東京")).toEqual([]);
  });

  it("lays out all 36 characters once, without overlap", () => {
    expect(BOARD_LETTERS).toHaveLength(36);
    expect(new Set(BOARD_LETTERS.map((p) => p.char)).size).toBe(36);
    expect(new Set(BOARD_LETTERS.map((p) => `${p.x},${p.y}`)).size).toBe(36);
  });

  it("maps a typed character to its board character", () => {
    expect(boardChar("e")).toBe("E");
    expect(boardChar("é")).toBe("E");
    expect(boardChar("7")).toBe("7");
    expect(boardChar(" ")).toBeNull();
    expect(boardChar("+")).toBeNull();
  });
});
