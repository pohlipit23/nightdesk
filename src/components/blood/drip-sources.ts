// Which letters of a written line let a drip go (R07.8.2): pure and deterministic, so the same text drips from the
// same letters on every run. Not every letter drips: one in a few, and never more than a handful for a line.

import type { Source } from "./blood-engine";

export interface Letter {
  char: string;
  /** Where the letter's foot is, in the canvas's own units. */
  x: number;
  y: number;
}

export const MAX_DRIPS = 8;

/** The most letters an echo draws; a longer entry is cut where it is drawn (the field holds all of it). */
export const MAX_ECHO_LETTERS = 32;

function hash(char: string, index: number): number {
  return (char.codePointAt(0) ?? 0) * 31 + index * 17;
}

/** One source per dripping letter. `every` is how many letters pass between drips (smaller drips more). */
export function dripSources(letters: readonly Letter[], every = 5): Source[] {
  const out: Source[] = [];
  letters.forEach((letter, index) => {
    if (out.length >= MAX_DRIPS || letter.char.trim() === "") return;
    if (hash(letter.char, index) % every !== 0) return;
    out.push({ x: letter.x, y: letter.y, rate: 4, drops: 1, key: `${index}:${letter.char}` });
  });
  return out;
}
