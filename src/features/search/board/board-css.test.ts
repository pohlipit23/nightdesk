// jsdom applies no stylesheet, so what the costume's CSS promises is read from the files, as brand-lamp.test.tsx
// does: the glide against the letter step, the moon calendar's columns, opacity and forced-colours fallback, and the
// board's room in the door's own stylesheet.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LETTER_STEP_MS } from "./talking-board";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8").replaceAll("\r\n", "\n");
const board = read("src/features/search/board/board.css");
const door = read("src/features/search/search-door.css");
const tokens = read("src/theme/tokens.css");

/** The declaration block of the first rule whose selector line contains `selector`, comments removed. */
function rule(css: string, selector: string, from = 0): string {
  const at = css.indexOf(`${selector} {`, from);
  expect(at, `rule ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
}

describe("the planchette's glide", () => {
  it("never lasts longer than the step between letters, at any level", () => {
    const transition = rule(board, '[data-slot="talking-board"] [data-part="planchette"]');
    const token = /transition:\s*transform\s+var\((--nd-dur-[\w-]+)\)/.exec(transition)?.[1];
    expect(token).toBe("--nd-dur-1");
    // Every level that declares the token declares at most one letter step.
    const declared = [...tokens.matchAll(new RegExp(`${token}:\\s*(\\d+)ms`, "g"))].map((m) => Number(m[1]));
    expect(declared.length).toBeGreaterThan(0);
    for (const ms of declared) expect(ms).toBeLessThanOrEqual(LETTER_STEP_MS);
  });
});

describe("the moon calendar's layout", () => {
  it("gives the popup explicit columns, one narrow and two wide, so the nights line spans every month", () => {
    const popup = '[data-slot="search-door"] [data-slot="date-picker-content"]:has(> [data-part="moon-head"])';
    expect(rule(board, popup)).toMatch(/grid-template-columns:\s*auto;/);
    const wide = board.indexOf("@media (width >= 48rem)");
    expect(wide).toBeGreaterThan(0);
    expect(rule(board, popup, wide)).toMatch(/grid-template-columns:\s*repeat\(2, auto\);/);
    expect(rule(board, '[data-slot="search-door"] [data-slot="date-picker-content"] > p[data-part="moon-nights"]')).toMatch(/grid-column:\s*1 \/ -1;/);
  });

  it("leaves the struck look of an unavailable day to the day itself, not the moon inside it", () => {
    expect(board).not.toMatch(/\[data-part="moon-day"\]\s*\{[^}]*opacity/);
    // The day-level rules that already dim the whole day, moon and number together.
    expect(rule(door, '[data-slot="search-door"] [data-slot="calendar-day"]:is([data-unavailable], [data-disabled])')).toMatch(/opacity:\s*var\(--nd-opacity-struck\)/);
  });

  it("falls back to system colours in forced-colours mode: no decorative moon, selected days on Highlight", () => {
    const start = board.indexOf("@media (forced-colors: active)");
    expect(start).toBeGreaterThan(0);
    const forced = board.slice(start);
    expect(rule(forced, '[data-slot="calendar-day"] [data-part="moon"]')).toMatch(/display:\s*none/);
    const selected = rule(forced, '[data-slot="search-door"] [data-slot="calendar-day"][data-selected]:has(> [data-part="moon-day"])');
    expect(selected).toMatch(/background:\s*Highlight;/);
    expect(selected).toMatch(/color:\s*HighlightText;/);
    expect(forced).toMatch(/:is\(\[data-range-start\], \[data-range-end\]\)[^{]*\{[^}]*border:/);
  });

  it("does not keep the bone number of a dark, waxing or waning moon in forced-colours mode, where the day sets the colour", () => {
    const forced = board.slice(board.indexOf("@media (forced-colors: active)"));
    const phases = '[data-part="moon-day"]:has([data-phase="dark"], [data-phase="waxing"], [data-phase="waning"]) [data-part="moon-number"]';
    const base = rule(board, `[data-slot="calendar-day"] ${phases}`);
    expect(base).toMatch(/color:\s*var\(--nd-bone\)/);
    const override = rule(forced, `[data-slot="search-door"] [data-slot="calendar-day"] ${phases}`);
    expect(override).toMatch(/color:\s*inherit;/);
    // It comes after the base rule and is at least as specific (one more attribute selector on the day), so it wins.
    expect(board.indexOf(phases, board.indexOf("@media (forced-colors: active)"))).toBeGreaterThan(board.indexOf(`[data-slot="calendar-day"] ${phases} {`));
    // The day it inherits from is a system colour in every state (selected, unavailable, or neither).
    expect(forced).toMatch(/\[data-selected\]:has\(> \[data-part="moon-day"\]\) \{[^}]*color:\s*HighlightText/);
    expect(forced).toMatch(/\[data-slot="calendar-day"\]:has\(> \[data-part="moon-day"\]\) \{[^}]*color:\s*ButtonText/);
  });
});

describe("the board's room", () => {
  it("is held in the door's own stylesheet, at the board's width and ratio, so the form does not move when the board loads", () => {
    const room = rule(door, '[data-slot="search-door"] [data-part="board-room"]');
    expect(room).toMatch(/inline-size:\s*min\(100%, calc\(var\(--nd-space-8\) \* 6\)\)/);
    // The board itself is as wide as this (board.css), one drawing at its own ratio, a gap, one matches line.
    expect(rule(board, '[data-slot="talking-board"]')).toMatch(/inline-size:\s*min\(100%, calc\(var\(--nd-space-8\) \* 6\)\)/);
    expect(rule(door, '[data-slot="search-door"] [data-part="board-room"]::before')).toMatch(/aspect-ratio:\s*var\(--board-w\) \/ var\(--board-h\)/);
    expect(room).toMatch(/row-gap:\s*var\(--nd-space-1\)/);
    expect(rule(door, '[data-slot="search-door"] [data-part="board-room"]::after')).toMatch(/min-block-size:\s*calc\(var\(--nd-text-1\) \* var\(--nd-leading-snug\)\)/);
    expect(rule(board, '[data-slot="talking-board"] [data-part="matches"]')).toMatch(/min-block-size:\s*calc\(var\(--nd-text-1\) \* var\(--nd-leading-snug\)\)/);
  });

  it("keeps the board one column wide whatever the matches say, so a long label is cut with an ellipsis and never grows the drawing", () => {
    // An implicit `auto` track grows to the longest nowrap label, and the svg (100%) grows with it.
    expect(rule(board, '[data-slot="talking-board"]')).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\);/);
    expect(rule(door, '[data-slot="search-door"] [data-part="board-room"]')).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\);/);
    const matches = rule(board, '[data-slot="talking-board"] [data-part="matches"]');
    expect(matches).toMatch(/min-inline-size:\s*0;/);
    expect(matches).toMatch(/max-inline-size:\s*100%;/);
    const item = rule(board, '[data-slot="talking-board"] [data-part="matches"] li');
    expect(item).toMatch(/min-inline-size:\s*0;/);
    expect(item).toMatch(/text-overflow:\s*ellipsis;/);
    expect(item).toMatch(/white-space:\s*nowrap;/);
  });

  it("holds the candelabra row and the corner words line in the door's own stylesheet, at the size the costume draws them", () => {
    const row = rule(door, '[data-slot="search-door"] [data-part="room"] > [data-part="candles"]');
    const candelabra = rule(board, '[data-slot="candelabra"]');
    const height = /block-size:\s*(calc\([^;]+\));/.exec(candelabra)?.[1];
    expect(height).toBe("calc(var(--nd-space-7) + var(--nd-space-4))");
    expect(row).toContain(`min-block-size: ${height}`);
    expect(row).toMatch(/grid-column:\s*1 \/ -1;/);
    const line = rule(door, '[data-slot="search-door"] [data-part="corner-room"]');
    expect(line).toMatch(/min-block-size:\s*calc\(var\(--nd-text-1\) \* var\(--nd-leading-snug\)\)/);
    // The corner words fill one such line: their own size is the same token pair.
    expect(rule(board, '[data-slot="search-door"] [data-slot="corner-words"]')).toMatch(/font-size:\s*var\(--nd-text-1\);[^}]*line-height:\s*var\(--nd-leading-snug\)/);
  });
});
