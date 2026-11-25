// Which letters of a written line let a drip go (R07.8.2): pure and deterministic, so the same text drips from the
// same letters on every run. Not every letter drips: one in a few, and never more than a handful for a line, but a line
// with any letter in it always drips from at least one.

import type { Source } from "./blood-engine";

export interface Letter {
  char: string;
  /** Where the letter's foot is, in the canvas's own units. */
  x: number;
  y: number;
}

export const MAX_DRIPS = 8;

/** The most letters an echo measures for drips, so long entries stay bounded while every character still renders. */
export const MAX_ECHO_LETTERS = 32;

function hash(char: string, index: number): number {
  return (char.codePointAt(0) ?? 0) * 31 + index * 17;
}

const sourceOf = (letter: Letter, index: number): Source => ({ x: letter.x, y: letter.y, rate: 4, drops: 1, key: `${index}:${letter.char}` });

/**
 * One source per dripping letter. `every` is how many letters pass between drips (smaller drips more). When no letter
 * falls on the spacing (a short name can miss it), the letter nearest to it drips, so a written line is never dry.
 */
export function dripSources(letters: readonly Letter[], every = 5): Source[] {
  const out: Source[] = [];
  let nearest = -1;
  let nearestMiss = Number.POSITIVE_INFINITY;
  for (const [index, letter] of letters.entries()) {
    if (letter.char.trim() === "") continue;
    const miss = hash(letter.char, index) % every;
    if (miss < nearestMiss) {
      nearest = index;
      nearestMiss = miss;
    }
    if (miss === 0 && out.length < MAX_DRIPS) out.push(sourceOf(letter, index));
  }
  const fallback = letters[nearest];
  return out.length === 0 && fallback !== undefined ? [sourceOf(fallback, nearest)] : out;
}