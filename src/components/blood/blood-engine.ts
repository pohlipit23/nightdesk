// The blood engine (R07.6.1, R07.6.2, R07.6.5): a pure drip simulation. A source forms a bead; the bead holds, then
// slips a step (stick-slip); two beads that meet merge and keep their volume; a running bead leaves a thin sheet
// behind it; everything dries over `drain`; the live beads are capped at `maxBeads`, the oldest leaving first.
//
// Nothing here reads a clock, the DOM or Math.random. Time is the caller's `dtMs`; chance is the injected `rng`.
// Units are canvas units (CSS pixels of the box the caller draws into). Volume is the bead's r squared.

export interface BloodConfig {
  /** The box, in canvas units. A bead past `height` has left. */
  width: number;
  height: number;
  /** Cap on live beads; the oldest leaves first. */
  maxBeads: number;
  /** Units per second squared while a bead slips. */
  gravity: number;
  /** Milliseconds a bead holds between slips (scaled by chance and by its size). */
  stick: number;
  /** Two beads merge when their centres are closer than (r1 + r2) times this. */
  merge: number;
  /** How wide the sheet a running bead leaves is, as a multiple of its radius. */
  spread: number;
  /** Milliseconds for wet blood to dry. */
  drain: number;
}

export interface Bead {
  id: number;
  x: number;
  y: number;
  r: number;
  vy: number;
  stuck: boolean;
  /** 1 when fresh, 0 when dry. */
  wet: number;
}

export interface SheetPiece {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Wetness, 1 fresh to 0 dry. */
  a: number;
}

export interface BloodFrame {
  beads: readonly Bead[];
  sheet: readonly SheetPiece[];
  /** No source has anything left to give, every bead has stopped for good and all blood is dry. */
  settled: boolean;
}

export type Rng = () => number;

/** Where a letter or a hand lets blood go. `rate` is beads per second while it still has `drops` left. */
export interface Source {
  x: number;
  y: number;
  rate: number;
  /** How many beads this source may give in all (default: no limit). */
  drops?: number;
  /** Names the source across `setSources`, so a source that stays does not give its drops again. */
  key?: string;
}

export interface BloodVolume {
  /** Total volume given by sources. */
  emitted: number;
  /** Volume that has left: past the bottom, or pushed out by the cap. */
  exited: number;
  /** Volume still on the glass as beads. */
  live: number;
}

export interface Blood {
  step(dtMs: number): BloodFrame;
  reset(): void;
  /** Replaces the sources. Beads already running carry on. */
  setSources(sources: readonly Source[]): void;
  /** What has been given, what has left and what remains: live + exited = emitted. */
  volume(): BloodVolume;
}

/** The most one step may advance: a long pause (a hidden tab) must not throw the simulation across the box. */
export const MAX_STEP_MS = 50;

const BEAD_R_MIN = 2.2;
const BEAD_R_SPAN = 1.6;
/** A bead this wide no longer sticks: it runs until it leaves. */
const RUNAWAY_R = 5.5;
const SLIP_RUN_MIN = 5;
const SLIP_RUN_SPAN = 9;
/** The most distance a bead that can stop is allowed to run in all, before it dries where it is. */
const LIFE_MIN = 28;
const LIFE_SPAN = 48;
const TRAIL_STEP = 3;
/** The sheet is capped relative to the beads, so a long page cannot grow it without end. */
const SHEET_PER_BEAD = 48;

interface Live {
  id: number;
  x: number;
  y: number;
  r: number;
  vy: number;
  stuck: boolean;
  age: number;
  hold: number;
  run: number;
  life: number;
  frozen: boolean;
  trail: number;
  trailY: number;
}

interface Piece {
  x: number;
  y: number;
  w: number;
  h: number;
  age: number;
}

interface Tally {
  gave: number;
}

const wetness = (age: number, drain: number): number => (drain <= 0 ? 0 : Math.max(0, 1 - age / drain));

/** A small seeded generator (mulberry32): the same seed gives the same sequence. */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createBlood(config: BloodConfig, initialSources: readonly Source[], rng: Rng): Blood {
  let sources: Source[] = [...initialSources];
  let gave = new Map<string, Tally>();
  let carry = new Map<string, number>();
  let beads: Live[] = [];
  let sheet: Piece[] = [];
  let nextId = 1;
  let emitted = 0;
  let exited = 0;
  /** Steps taken, so the source that claims the emission budget first changes from step to step. */
  let turn = 0;

  const volumeOf = (r: number): number => r * r;
  const keyOf = (s: Source, i: number): string => s.key ?? `#${i}`;
  const cap = Math.max(1, Math.floor(config.maxBeads));
  const sheetCap = cap * SHEET_PER_BEAD;

  const holdFor = (r: number): number => (config.stick * (0.5 + rng())) / (1 + r * 0.15);
  const runFor = (): number => SLIP_RUN_MIN + rng() * SLIP_RUN_SPAN;

  const emit = (s: Source): void => {
    const r = BEAD_R_MIN + rng() * BEAD_R_SPAN;
    const x = s.x + (rng() - 0.5) * 2;
    beads.push({
      id: nextId++,
      x,
      y: s.y,
      r,
      vy: 0,
      stuck: true,
      age: 0,
      hold: holdFor(r) * (0.3 + rng() * 0.7),
      run: 0,
      life: LIFE_MIN + rng() * LIFE_SPAN,
      frozen: false,
      trail: 0,
      trailY: s.y,
    });
    emitted += volumeOf(r);
  };

  const leave = (b: Live): void => {
    exited += volumeOf(b.r);
  };

  const mergeBeads = (): void => {
    for (let i = 0; i < beads.length; i++) {
      const a = beads[i];
      if (a === undefined) continue;
      for (let j = i + 1; j < beads.length; j++) {
        const b = beads[j];
        if (b === undefined) continue;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        if (Math.hypot(dx, dy) >= (a.r + b.r) * config.merge) continue;
        const va = volumeOf(a.r);
        const vb = volumeOf(b.r);
        const total = va + vb;
        // The merged bead keeps both volumes, sits between them (heavier one pulls), and is as wet as the wetter.
        a.x = (a.x * va + b.x * vb) / total;
        a.y = (a.y * va + b.y * vb) / total;
        a.vy = (a.vy * va + b.vy * vb) / total;
        a.r = Math.sqrt(total);
        a.age = Math.min(a.age, b.age);
        a.stuck = a.stuck && b.stuck;
        if (!a.stuck) a.hold = 0;
        a.frozen = a.frozen && b.frozen;
        a.life = Math.max(a.life, b.life);
        a.trailY = Math.min(a.trailY, b.trailY);
        beads.splice(j, 1);
        j = i;
      }
    }
  };

  const moveBead = (b: Live, dtMs: number): void => {
    if (b.frozen) return;
    if (b.stuck) {
      b.hold -= dtMs;
      if (b.hold > 0) return;
      b.stuck = false;
      b.vy = 0;
      b.run = runFor();
      if (config.gravity <= 0) {
        // With no gravity a bead has nowhere to run: it dries where it hangs, so the blood can still settle.
        b.frozen = true;
        b.stuck = true;
        return;
      }
    }
    const dt = dtMs / 1000;
    b.vy += config.gravity * dt;
    const dy = b.vy * dt;
    b.y += dy;
    b.trail += dy;
    b.life -= dy;
    b.run -= dy;
    while (b.trail >= TRAIL_STEP) {
      const w = b.r * config.spread;
      sheet.push({ x: b.x - w / 2, y: b.trailY, w, h: TRAIL_STEP, age: b.age });
      b.trailY += TRAIL_STEP;
      b.trail -= TRAIL_STEP;
    }
    if (b.r >= RUNAWAY_R) return;
    if (b.life <= 0) {
      // It has run as far as it will: it dries where it is.
      b.frozen = true;
      b.stuck = true;
      b.vy = 0;
      return;
    }
    if (b.run <= 0) {
      b.stuck = true;
      b.vy = 0;
      b.hold = holdFor(b.r);
    }
  };

  const frame = (): BloodFrame => {
    const live = beads.map(
      (b): Bead => ({ id: b.id, x: b.x, y: b.y, r: b.r, vy: b.vy, stuck: b.stuck, wet: wetness(b.age, config.drain) }),
    );
    const pieces = sheet.map((p): SheetPiece => ({ x: p.x, y: p.y, w: p.w, h: p.h, a: wetness(p.age, config.drain) }));
    return { beads: live, sheet: pieces, settled: isSettled() };
  };

  const hasDrops = (): boolean =>
    sources.some((s, i) => s.rate > 0 && (gave.get(keyOf(s, i))?.gave ?? 0) < (s.drops ?? Number.POSITIVE_INFINITY));

  const isSettled = (): boolean => {
    if (hasDrops()) return false;
    for (const b of beads) if (!b.frozen || b.age < config.drain) return false;
    for (const p of sheet) if (p.age < config.drain) return false;
    return true;
  };

  return {
    step(dtMs) {
      const dt = Math.min(Math.max(dtMs, 0), MAX_STEP_MS);
      let room = cap;
      // The first source to claim the step's budget rotates, so a fast early source cannot leave a later one nothing
      // on every step. A source keeps its own index for its key whatever its place in the turn.
      const first = turn++ % Math.max(1, sources.length);
      for (let n = 0; n < sources.length; n++) {
        const i = (first + n) % sources.length;
        const s = sources[i];
        if (s === undefined) continue;
        const key = keyOf(s, i);
        const tally = gave.get(key) ?? { gave: 0 };
        gave.set(key, tally);
        const left = (s.drops ?? Number.POSITIVE_INFINITY) - tally.gave;
        if (s.rate <= 0 || left <= 0) continue;
        const owed = (carry.get(key) ?? 0) + s.rate * (dt / 1000) * (0.5 + rng());
        // At most `cap` beads are made in one step, whatever the rate: more would only leave again at once. What a
        // fast source is owed beyond that is let go, not saved up for later steps.
        const whole = Math.min(Math.floor(owed), left, room);
        carry.set(key, Math.min(owed - whole, 1));
        for (let n = 0; n < whole; n++) {
          emit(s);
          tally.gave += 1;
        }
        room -= whole;
      }

      for (const b of beads) {
        b.age += dt;
        moveBead(b, dt);
      }
      for (const p of sheet) p.age += dt;
      // The pairwise merge sees at most twice `cap` beads (the cap held after the last step, and the budget above
      // adds at most `cap`). The cap is kept after it, once beads that met have merged and beads that left the box
      // are gone, so a bead that was about to merge or to leave never pushes out a bead that is still there.
      mergeBeads();
      beads = beads.filter((b) => {
        if (b.y - b.r <= config.height) return true;
        leave(b);
        return false;
      });
      while (beads.length > cap) {
        const oldest = beads.shift();
        if (oldest !== undefined) leave(oldest);
      }
      if (sheet.length > sheetCap) sheet = sheet.slice(sheet.length - sheetCap);
      return frame();
    },
    reset() {
      beads = [];
      sheet = [];
      gave = new Map();
      carry = new Map();
      turn = 0;
      nextId = 1;
      emitted = 0;
      exited = 0;
    },
    setSources(next) {
      sources = [...next];
      // Only a source that is still there keeps what it has given: a letter that left and came back drips again.
      const kept = new Set(sources.map(keyOf));
      for (const key of [...gave.keys()]) if (!kept.has(key)) gave.delete(key);
      for (const key of [...carry.keys()]) if (!kept.has(key)) carry.delete(key);
    },
    volume() {
      const live = beads.reduce((sum, b) => sum + volumeOf(b.r), 0);
      return { emitted, exited, live };
    },
  };
}

/** Steps a fresh engine until it settles (or `maxSteps`), for the one still frame drawn at reduced motion. */
export function settle(blood: Blood, stepMs: number = MAX_STEP_MS, maxSteps = 600): BloodFrame {
  let last = blood.step(0);
  for (let i = 0; i < maxSteps && !last.settled; i++) last = blood.step(stepMs);
  return last;
}
