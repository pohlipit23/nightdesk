// The talking board's letter layout and the planchette's path (R07.3.1 to R07.3.3). Pure: destination text in,
// ordered positions out. The numbers below are drawing units of the board's own viewBox, kept in this one
// module like the hall's geometry constants; nothing else in the board knows them.
import { MAX_RAKED_CHARS } from "../../../components/raked-strokes";

/** The letters of the board, in rows: two arcs of letters, then the digits in a line (the mock's board). */
const ARC_ONE = "ABCDEFGHIJKLM";
const ARC_TWO = "NOPQRSTUVWXYZ";
const DIGITS = "0123456789";

/** The board's drawing box, in drawing units. */
export const BOARD_VIEW = { width: 260, height: 124 } as const;
/** The letters' height in drawing units: about 15 px at the narrowest the board is drawn. */
export const LETTER_SIZE = 13;
/** Where the planchette rests before anything is typed: the middle of the board, under the digits. */
export const BOARD_HOME = { x: 130, y: 112 } as const;

const CENTRE_X = 130;
const ARC_CENTRE_Y = 130;
const ARC_ONE_RADIUS = 108;
const ARC_ONE_SPAN_DEG = 112;
const ARC_TWO_RADIUS = 80;
const ARC_TWO_SPAN_DEG = 128;
const DIGITS_Y = 114;
const DIGITS_FIRST_X = 52;
const DIGITS_STEP = 17.5;

export interface BoardPoint {
  char: string;
  x: number;
  y: number;
}

const round = (n: number) => Math.round(n * 10) / 10;

function arc(letters: string, radius: number, spanDeg: number): BoardPoint[] {
  const last = letters.length - 1;
  return Array.from(letters).map((char, i) => {
    const angle = ((-spanDeg / 2 + (spanDeg * i) / last) * Math.PI) / 180;
    return { char, x: round(CENTRE_X + radius * Math.sin(angle)), y: round(ARC_CENTRE_Y - radius * Math.cos(angle)) };
  });
}

/** All 36 board characters with their positions, in reading order. */
export const BOARD_LETTERS: readonly BoardPoint[] = [
  ...arc(ARC_ONE, ARC_ONE_RADIUS, ARC_ONE_SPAN_DEG),
  ...arc(ARC_TWO, ARC_TWO_RADIUS, ARC_TWO_SPAN_DEG),
  ...Array.from(DIGITS).map((char, i) => ({ char, x: round(DIGITS_FIRST_X + i * DIGITS_STEP), y: DIGITS_Y })),
];

const BY_CHAR: ReadonlyMap<string, BoardPoint> = new Map(BOARD_LETTERS.map((p) => [p.char, p]));

/** The board character a typed character stands for: an accent is dropped, a letter is capitalised; else null. */
export function boardChar(ch: string): string | null {
  const base = ch.normalize("NFD").replace(/\p{M}/gu, "");
  if (base.length !== 1) return null;
  const upper = base >= "a" && base <= "z" ? base.toUpperCase() : base;
  return BY_CHAR.has(upper) ? upper : null;
}

/**
 * The planchette's stops for a destination: the board characters among its first 12 characters (the raked
 * limit), in order. Spaces, punctuation and anything the board lacks are skipped, as `RakedText` skips them.
 */
export function boardPath(text: string): BoardPoint[] {
  const path: BoardPoint[] = [];
  for (const ch of Array.from(text).slice(0, MAX_RAKED_CHARS)) {
    const key = boardChar(ch);
    const point = key === null ? undefined : BY_CHAR.get(key);
    if (point) path.push(point);
  }
  return path;
}
