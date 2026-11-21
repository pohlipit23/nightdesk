import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BOARD_HOME, BOARD_LETTERS, BOARD_VIEW, LETTER_SIZE, PLANCHETTE_REACH } from "./board-path";
import { LETTER_STEP_MS, MATCHES_SHOWN, TalkingBoard } from "./talking-board";
import type { TalkingBoardProps } from "./talking-board";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const root = () => document.querySelector('[data-slot="talking-board"]') as HTMLElement;
const lit = () => root().querySelector('[data-part="letter"][data-lit]')?.textContent ?? null;
const planchette = () => root().querySelector('[data-part="planchette"]') as SVGElement;
const at = () => [planchette().style.getPropertyValue("--px"), planchette().style.getPropertyValue("--py")].map(Number);
const spot = (char: string) => {
  const p = BOARD_LETTERS.find((l) => l.char === char);
  return [p?.x, p?.y];
};
/** Half the letters' height: the digit row's bottom edge is its y plus this. */
const LETTER_SIZE_HALF = LETTER_SIZE / 2;
const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
/** Lets the planchette take `n` steps: the first at once, each next one a step later (one render apart). */
function steps(n: number) {
  advance(0);
  for (let i = 1; i < n; i++) advance(LETTER_STEP_MS);
}

function board(props: Partial<TalkingBoardProps> = {}) {
  const base: TalkingBoardProps = { text: "", matches: [], motion: "full" };
  const view = render(<TalkingBoard {...base} {...props} />);
  return { ...view, again: (next: Partial<TalkingBoardProps>) => view.rerender(<TalkingBoard {...base} {...props} {...next} />) };
}

describe("TalkingBoard", () => {
  it("draws the letters A to Z and the digits 0 to 9, hidden from assistive technology", () => {
    board();
    expect(root()).toHaveAttribute("aria-hidden", "true");
    expect(root().querySelectorAll('[data-part="letter"]')).toHaveLength(36);
    expect(root().textContent).toContain("ABCDEFGHIJKLM");
    expect(root().textContent).toContain("0123456789");
  });

  it("rests at home before anything is typed", () => {
    board();
    expect(at()).toEqual([BOARD_HOME.x, BOARD_HOME.y]);
    expect(lit()).toBeNull();
  });

  it("goes to the first letter at once, then at most one letter per 120 ms", () => {
    const { again } = board();
    again({ text: "Bri" });
    advance(0);
    expect(lit()).toBe("B");
    expect(at()).toEqual(spot("B"));
    advance(LETTER_STEP_MS - 1);
    expect(lit()).toBe("B");
    advance(1);
    expect(lit()).toBe("R");
    advance(LETTER_STEP_MS);
    expect(lit()).toBe("I");
    expect(at()).toEqual(spot("I"));
    // It stays where the last letter is.
    advance(LETTER_STEP_MS * 5);
    expect(lit()).toBe("I");
  });

  it("skips spaces, punctuation and accents the way the raked word does", () => {
    const { again } = board();
    again({ text: "a, é" });
    advance(0);
    advance(LETTER_STEP_MS);
    advance(LETTER_STEP_MS);
    expect(lit()).toBe("E");
  });

  it("clamps at once when letters are deleted, and spells on from the new end", () => {
    const { again } = board({ text: "Bri" });
    steps(3);
    expect(lit()).toBe("I");
    again({ text: "B" });
    expect(lit()).toBe("B");
    again({ text: "Bra" });
    advance(LETTER_STEP_MS);
    expect(lit()).toBe("R");
    advance(LETTER_STEP_MS);
    expect(lit()).toBe("A");
  });

  it("stops at the first 12 characters", () => {
    board({ text: "abcdefghijklmnop" });
    steps(20);
    expect(lit()).toBe("L");
  });

  it("jumps to the last letter at once, with the glide off, at reduced motion (R07.3.9)", () => {
    board({ text: "Brindle", motion: "reduced" });
    expect(root()).toHaveAttribute("data-glide", "off");
    expect(lit()).toBe("E");
    expect(at()).toEqual(spot("E"));
  });

  it("glides at full motion", () => {
    board();
    expect(root()).toHaveAttribute("data-glide", "on");
  });

  it("lays at most three matches along the bottom edge as plain text", () => {
    board({ matches: ["Brindle Bay", "Brindle Hall", "Brindle Wharf", "Brindle Fell"].map((label) => ({ key: `place_id:${label}`, label })) });
    const items = [...root().querySelectorAll('[data-part="matches"] li')].map((li) => li.textContent);
    expect(items).toEqual(["Brindle Bay", "Brindle Hall", "Brindle Wharf"]);
    expect(items).toHaveLength(MATCHES_SHOWN);
  });

  it("keys each match by the place's own key, so two places with one name draw twice and warn of nothing", () => {
    const warn = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { again } = board({
        matches: [
          { key: "place_id:1", label: "Springfield" },
          { key: "place_id:2", label: "Springfield" },
        ],
      });
      const items = () => [...root().querySelectorAll('[data-part="matches"] li')].map((li) => li.textContent);
      expect(items()).toEqual(["Springfield", "Springfield"]);
      // The rows follow the keys when the answer changes: no stale row stays behind.
      again({ matches: [{ key: "place_id:2", label: "Springfield" }, { key: "place_id:3", label: "Springfield Wells" }] });
      expect(items()).toEqual(["Springfield", "Springfield Wells"]);
      expect(warn.mock.calls.flat().join(" ")).not.toMatch(/same key|unique "key"/);
    } finally {
      warn.mockRestore();
    }
  });

  it("cuts a real window in the planchette, so the lit letter shows through it", () => {
    board({ text: "B" });
    const body = root().querySelector('[data-part="planchette-shape"] path') as SVGPathElement;
    // Two subpaths (the teardrop, then the window) filled even-odd: the window is a hole, not a pane on top.
    expect(body.getAttribute("d")?.match(/M/g)).toHaveLength(2);
    expect(body).toHaveAttribute("fill-rule", "evenodd");
    expect(root().querySelector('[data-part="planchette-shape"] circle[data-part="window"]')).not.toBeNull();
  });

  it("rests below the digit row, inside the drawing, with nothing under it", () => {
    board();
    const digits = BOARD_LETTERS.filter((p) => /\d/.test(p.char));
    const digitsBottom = Math.max(...digits.map((p) => p.y)) + LETTER_SIZE_HALF;
    expect(BOARD_HOME.y - PLANCHETTE_REACH.up).toBeGreaterThan(digitsBottom);
    expect(BOARD_HOME.y + PLANCHETTE_REACH.down).toBeLessThanOrEqual(BOARD_VIEW.height);
    // The home stop is what the planchette is drawn at before anything is typed.
    expect(at()).toEqual([BOARD_HOME.x, BOARD_HOME.y]);
  });

  it("walks the letters the edited word has that the old one did not: Bri then Bath visits A", () => {
    const { again } = board();
    const seen: (string | null)[] = [];
    const note = () => {
      const now = lit();
      if (seen[seen.length - 1] !== now) seen.push(now);
    };
    again({ text: "Bri" });
    advance(0);
    note();
    advance(LETTER_STEP_MS);
    note();
    advance(LETTER_STEP_MS);
    note();
    expect(seen).toEqual(["B", "R", "I"]);
    // `Bri` becomes `Bath`: it stands on B at once (the part both words share), then goes to A, T and H in turn.
    again({ text: "Bath" });
    note();
    expect(lit()).toBe("B");
    advance(LETTER_STEP_MS);
    note();
    advance(LETTER_STEP_MS);
    note();
    advance(LETTER_STEP_MS);
    note();
    expect(seen.slice(3)).toEqual(["B", "A", "T", "H"]);
    expect(at()).toEqual(spot("H"));
  });

  it("carries the cursor to the end at reduced motion, so full motion does not jump back and replay the word", () => {
    const { again } = board({ text: "Brindle", motion: "reduced" });
    expect(lit()).toBe("E");
    again({ motion: "full" });
    const seen = new Set<string | null>([lit()]);
    for (let i = 0; i < 10; i++) {
      advance(LETTER_STEP_MS);
      seen.add(lit());
    }
    // It never went back to an earlier letter of the word.
    expect([...seen]).toEqual(["E"]);
    expect(at()).toEqual(spot("E"));
    // And typing on spells from where it stands.
    again({ text: "Brindled" });
    advance(LETTER_STEP_MS);
    expect(lit()).toBe("D");
  });

  it("does not postpone a step that is already queued when more letters arrive faster than a step", () => {
    const { again } = board();
    again({ text: "a" });
    advance(0);
    expect(lit()).toBe("A");
    // One letter every 80 ms, shorter than the 120 ms step: each keystroke used to restart the pending timer.
    again({ text: "ab" });
    advance(80);
    again({ text: "abc" });
    advance(80);
    again({ text: "abcd" });
    advance(80);
    // 240 ms after A: the planchette has moved on, and is not held on the first letter until typing pauses.
    expect(lit()).not.toBe("A");
    expect(["B", "C"]).toContain(lit());
    for (let i = 0; i < 4; i++) advance(LETTER_STEP_MS);
    expect(lit()).toBe("D");
  });

  it("draws the planchette's teardrop to PLANCHETTE_REACH, so the clearance above is about what is rendered", () => {
    board();
    const body = root().querySelector('[data-part="planchette-shape"] path') as SVGPathElement;
    // The first subpath is the teardrop: every coordinate pair in it (curve controls included) stays within the reach.
    const teardrop = (body.getAttribute("d") ?? "").split("Z")[0] ?? "";
    const numbers = teardrop.replace(/[A-Za-z]/g, " ").trim().split(/\s+/).map(Number);
    const ys = numbers.filter((_, i) => i % 2 === 1);
    expect(Math.min(...ys)).toBe(-PLANCHETTE_REACH.up);
    expect(Math.max(...ys)).toBe(PLANCHETTE_REACH.down);
  });

  it("keeps a replaced word to the step interval: B is replaced by A before the step has passed, A waits the rest of it", () => {
    const { again } = board();
    again({ text: "Bx" });
    advance(0);
    expect(lit()).toBe("B");
    advance(60);
    // The word now starts with another letter: nothing is shared, but the planchette moved 60 ms ago.
    again({ text: "Ax" });
    expect(lit()).toBeNull();
    advance(0);
    expect(lit()).toBeNull();
    advance(LETTER_STEP_MS - 60 - 1);
    expect(lit()).toBeNull();
    advance(1);
    expect(lit()).toBe("A");
  });

  it("does not stall when the text changes in the same render as a step: Bri becomes Bath as the step fires", () => {
    const { again } = board();
    again({ text: "Bri" });
    advance(0);
    expect(lit()).toBe("B");
    // The step to R fires with the old path and the new text renders together, so the planchette trims back to B
    // with `reached` unchanged: a fresh step must still be armed.
    act(() => {
      again({ text: "Bath" });
      vi.advanceTimersByTime(LETTER_STEP_MS);
    });
    expect(lit()).toBe("B");
    advance(LETTER_STEP_MS);
    expect(lit()).toBe("A");
    advance(LETTER_STEP_MS);
    expect(lit()).toBe("T");
    advance(LETTER_STEP_MS);
    expect(lit()).toBe("H");
  });
});
