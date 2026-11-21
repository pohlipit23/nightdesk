export interface Stroke {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  index: number;
}

export interface Sliver {
  d: string;
  shadowD: string;
  role: "middle" | "outer";
}

export interface Runnel {
  x: number;
  y1: number;
  y2: number;
  index: number;
}

export const MAX_RAKED_CHARS = 12;
export const MAX_TALLY_MARKS = 20;
export const LEAN_DEG = 11;

const CELL_W = 6;
export const CELL_H = 10;
const ADVANCE = 9;
export const PAD = 1.5;
const RUNNEL_ROOM = 2;
const LEAN_TAN = Math.tan((LEAN_DEG * Math.PI) / 180);
const LEAN_EXTRA = 2;
const WOBBLE_DEG = 3;
const OVERSHOOT_MIN = 0.2;
const OVERSHOOT_MAX = 0.6;
const SLIVER_GAP = 0.32;
const SLIVER_HALF_WIDTH = 0.14;
const SLIVER_INSET = 0.5;
const SHADOW_SHIFT = 0.25;
const MARK_PITCH = 2.6;
const GROUP_PITCH = 14;

type Segment = readonly [number, number, number, number];

const SEGMENTS: Readonly<Record<string, Segment>> = {
  a: [0, 0, 6, 0],
  b: [6, 0, 6, 5],
  c: [6, 5, 6, 10],
  d: [0, 10, 6, 10],
  e: [0, 5, 0, 10],
  f: [0, 0, 0, 5],
  g: [0, 5, 6, 5],
  g1: [0, 5, 3, 5],
  g2: [3, 5, 6, 5],
  a1: [0, 0, 3, 0],
  d1: [0, 10, 3, 10],
  i: [3, 0, 3, 5],
  l: [3, 5, 3, 10],
  q: [0, 0, 3, 5],
  w: [3, 5, 6, 0],
  z: [3, 5, 0, 10],
  x: [3, 5, 6, 10],
  nd: [0, 0, 6, 10],
  ne: [0, 10, 6, 0],
  v1: [0, 0, 3, 10],
  v2: [6, 0, 3, 10],
  tr1: [3, 0, 6, 3],
  tr2: [6, 3, 6, 7],
  tr3: [6, 7, 3, 10],
  ph: [1.5, 5, 4.5, 5],
  pv: [3, 3.5, 3, 6.5],
};

const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  "0": ["a", "b", "c", "d", "e", "f"],
  "1": ["b", "c"],
  "2": ["a", "b", "g", "e", "d"],
  "3": ["a", "b", "g", "c", "d"],
  "4": ["f", "g", "b", "c"],
  "5": ["a", "f", "g", "c", "d"],
  "6": ["a", "f", "g", "e", "d", "c"],
  "7": ["a", "b", "c"],
  "8": ["a", "b", "c", "d", "e", "f", "g"],
  "9": ["a", "b", "c", "d", "f", "g"],
  "+": ["ph", "pv"],
  A: ["a", "b", "c", "e", "f", "g"],
  B: ["a", "b", "c", "d", "e", "f", "g", "i", "l"],
  C: ["a", "f", "e", "d"],
  D: ["f", "e", "a1", "d1", "tr1", "tr2", "tr3"],
  E: ["a", "f", "e", "d", "g1"],
  F: ["a", "f", "e", "g1"],
  G: ["a", "f", "e", "d", "c", "g2"],
  H: ["f", "e", "b", "c", "g"],
  I: ["a", "i", "l", "d"],
  J: ["b", "c", "d", "e"],
  K: ["f", "e", "g1", "w", "x"],
  L: ["f", "e", "d"],
  M: ["e", "f", "b", "c", "q", "w"],
  N: ["f", "e", "b", "c", "nd"],
  O: ["a", "b", "c", "d", "e", "f"],
  P: ["a", "b", "f", "e", "g"],
  Q: ["a", "b", "c", "d", "e", "f", "x"],
  R: ["a", "b", "f", "e", "g", "x"],
  S: ["a", "f", "g", "c", "d"],
  T: ["a", "i", "l"],
  U: ["f", "e", "d", "b", "c"],
  V: ["v1", "v2"],
  W: ["f", "e", "b", "c", "z", "x"],
  X: ["nd", "ne"],
  Y: ["q", "w", "l"],
  Z: ["a", "d", "ne"],
};

const round = (n: number) => Math.round(n * 1000) / 1000;

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function prng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalise(text: string): string {
  let out = "";
  for (const ch of Array.from(text)) {
    const base = ch.normalize("NFD").replace(/\p{M}/gu, "");
    if (base.length !== 1) continue;
    const upper = base >= "a" && base <= "z" ? base.toUpperCase() : base;
    if (/^[A-Z0-9+ ]$/.test(upper)) out += upper;
  }
  return out;
}

export function seedOf(text: string): number {
  return fnv1a(normalise(text));
}

export function drawableText(text: string): string | null {
  if (Array.from(text).length > MAX_RAKED_CHARS) return null;
  return normalise(text);
}

function shape(start: readonly [number, number], end: readonly [number, number], rng: () => number, index: number): Stroke {
  const cx = (start[0] + end[0]) / 2;
  const cy = (start[1] + end[1]) / 2;
  const angle = Math.atan2(end[1] - start[1], end[0] - start[0]) + ((rng() * 2 - 1) * WOBBLE_DEG * Math.PI) / 180;
  const half = Math.hypot(end[0] - start[0], end[1] - start[1]) / 2;
  const back = half + OVERSHOOT_MIN + rng() * (OVERSHOOT_MAX - OVERSHOOT_MIN);
  const front = half + OVERSHOOT_MIN + rng() * (OVERSHOOT_MAX - OVERSHOOT_MIN);
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const leaned = (x: number, y: number): [number, number] => [x + (CELL_H - y) * LEAN_TAN + PAD, y + PAD];
  const [x1, y1] = leaned(cx - dx * back, cy - dy * back);
  const [x2, y2] = leaned(cx + dx * front, cy + dy * front);
  return { x1: round(x1), y1: round(y1), x2: round(x2), y2: round(y2), index };
}

export function rakedStrokes(text: string): Stroke[] {
  const drawn = drawableText(text);
  if (drawn === null || drawn.length === 0) return [];
  const strokes: Stroke[] = [];
  Array.from(drawn).forEach((ch, position) => {
    // Each letter is seeded by the text up to and including it, never by the whole word, so a letter keeps its exact
    // strokes when more is typed after it (the echo then rakes only what is new), and a changed letter changes
    // itself and every letter after it, which is what a replaced word should do.
    const rng = prng(fnv1a(drawn.slice(0, position + 1)));
    for (const name of GLYPHS[ch] ?? []) {
      const seg = SEGMENTS[name] as Segment;
      const offset = position * ADVANCE;
      strokes.push(shape([seg[0] + offset, seg[1]], [seg[2] + offset, seg[3]], rng, strokes.length));
    }
  });
  return strokes;
}

export function tallyStrokes(count: number): Stroke[] {
  if (!Number.isInteger(count) || count < 1 || count > MAX_TALLY_MARKS) return [];
  const rng = prng(fnv1a(`tally:${count}`));
  const strokes: Stroke[] = [];
  for (let n = 0; n < count; n++) {
    const group = Math.floor(n / 5);
    const inGroup = n % 5;
    const gx = group * GROUP_PITCH;
    if (inGroup < 4) {
      const x = gx + inGroup * MARK_PITCH;
      strokes.push(shape([x, 0.5], [x, CELL_H - 0.5], rng, n));
    } else {
      strokes.push(shape([gx - 0.9, CELL_H - 1.5], [gx + 3 * MARK_PITCH + 0.9, 1.5], rng, n));
    }
  }
  return strokes;
}

export function rakedBox(text: string): { width: number; height: number } {
  const drawn = drawableText(text);
  const length = drawn === null ? 0 : drawn.length;
  if (length === 0) return { width: 0, height: 0 };
  return {
    width: round((length - 1) * ADVANCE + CELL_W + LEAN_EXTRA + 2 * PAD),
    height: CELL_H + 2 * PAD + RUNNEL_ROOM,
  };
}

export function tallyBox(count: number): { width: number; height: number } {
  if (!Number.isInteger(count) || count < 1 || count > MAX_TALLY_MARKS) return { width: 0, height: 0 };
  const groups = Math.ceil(count / 5);
  const inLast = count - (groups - 1) * 5;
  const lastExtent = inLast >= 5 ? 3 * MARK_PITCH + 1.8 : (inLast - 1) * MARK_PITCH;
  return {
    width: round((groups - 1) * GROUP_PITCH + lastExtent + LEAN_EXTRA + 2 * PAD + 1),
    height: CELL_H + 2 * PAD + RUNNEL_ROOM,
  };
}

export function strikeStroke(text: string): Stroke {
  const { width, height } = rakedBox(text);
  return { x1: PAD, y1: PAD, x2: round(width - PAD), y2: round(height - RUNNEL_ROOM - PAD), index: rakedStrokes(text).length };
}

export function sliversOf(stroke: Stroke): Sliver[] {
  const dx = stroke.x2 - stroke.x1;
  const dy = stroke.y2 - stroke.y1;
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy;
  const ny = ux;
  const inset = Math.min(SLIVER_INSET, length / 4);

  const build = (offset: number, trim: number, shift: number) => {
    const sx = stroke.x1 + nx * offset + ux * trim + shift;
    const sy = stroke.y1 + ny * offset + uy * trim + shift;
    const ex = stroke.x2 + nx * offset - ux * trim + shift;
    const ey = stroke.y2 + ny * offset - uy * trim + shift;
    const mx = (sx + ex) / 2;
    const my = (sy + ey) / 2;
    const w = SLIVER_HALF_WIDTH * 2;
    const p = (v: number) => round(v).toString();
    return (
      `M${p(sx)} ${p(sy)}Q${p(mx + nx * w)} ${p(my + ny * w)} ${p(ex)} ${p(ey)}` +
      `Q${p(mx - nx * w)} ${p(my - ny * w)} ${p(sx)} ${p(sy)}Z`
    );
  };

  const specs: Array<{ offset: number; trim: number; role: Sliver["role"] }> = [
    { offset: -SLIVER_GAP, trim: inset, role: "outer" },
    { offset: 0, trim: 0, role: "middle" },
    { offset: SLIVER_GAP, trim: inset, role: "outer" },
  ];
  return specs.map(({ offset, trim, role }) => ({
    d: build(offset, trim, 0),
    shadowD: build(offset, trim, SHADOW_SHIFT),
    role,
  }));
}

export function runnelsOf(text: string): Runnel[] {
  const drawn = drawableText(text);
  if (drawn === null || drawn.length === 0) return [];
  const rng = prng(fnv1a(`runnel:${drawn}`));
  const baseline = CELL_H + PAD;
  const candidates = rakedStrokes(text)
    .filter((s) => Math.max(s.y1, s.y2) >= baseline - 1)
    .map((s) => ({ index: s.index, x: s.y1 > s.y2 ? s.x1 : s.x2 }));
  const picked: Runnel[] = [];
  const pool = [...candidates];
  while (pool.length > 0 && picked.length < 3) {
    const [choice] = pool.splice(Math.floor(rng() * pool.length), 1);
    if (!choice) break;
    picked.push({
      x: round(choice.x),
      y1: baseline,
      y2: round(baseline + 0.8 + rng() * (RUNNEL_ROOM - 0.8)),
      index: choice.index,
    });
  }
  return picked.sort((a, b) => a.index - b.index);
}

