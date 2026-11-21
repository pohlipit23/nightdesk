import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BOARD_HOME, BOARD_LETTERS } from "./board-path";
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
    board({ matches: ["Brindle Bay", "Brindle Hall", "Brindle Wharf", "Brindle Fell"] });
    const items = [...root().querySelectorAll('[data-part="matches"] li')].map((li) => li.textContent);
    expect(items).toEqual(["Brindle Bay", "Brindle Hall", "Brindle Wharf"]);
    expect(items).toHaveLength(MATCHES_SHOWN);
  });
});
