import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  ENTRY_TTL_MS,
  MAX_ENTRIES,
  MAX_OPEN_STAYS,
  PROVISIONAL_HOLD_MS,
  close,
  openEntries,
  prune,
  reserve,
  setExpiry,
  type RegistryEntry,
} from "./registry-core";

const T0 = Date.UTC(2026, 10, 20, 12);
const MIN = 60_000;

describe("registry core", () => {
  it("reserves up to three open stays, then refuses with the time until the earliest lapses", () => {
    let entries: RegistryEntry[] = [];
    for (const id of ["a", "b", "c"]) {
      const step = reserve(entries, id, T0);
      expect(step.result).toEqual({ ok: true });
      entries = step.entries;
    }
    entries = setExpiry(entries, "a", T0 + 30 * MIN, T0).entries;
    entries = setExpiry(entries, "b", T0 + 10 * MIN + 500, T0).entries;
    entries = setExpiry(entries, "c", T0 + 20 * MIN, T0).entries;
    const refused = reserve(entries, "d", T0);
    expect(refused.result).toEqual({ ok: false, retryAfter: 601 });
    expect(refused.entries).toEqual(entries);
  });

  it("gives a provisional expiry, so an unfinished create frees its slot", () => {
    const { entries } = reserve([], "a", T0);
    expect(entries[0]).toEqual({ stayId: "a", createdAt: T0, expiresAt: T0 + PROVISIONAL_HOLD_MS, closed: false });
    expect(openEntries(entries, T0 + PROVISIONAL_HOLD_MS)).toEqual([]);
  });

  it("frees a slot on close and on lapse", () => {
    let entries: RegistryEntry[] = [];
    for (const id of ["a", "b", "c"]) entries = reserve(entries, id, T0).entries;
    entries = close(entries, "b", T0).entries;
    expect(reserve(entries, "d", T0).result).toEqual({ ok: true });
    let lapsed: RegistryEntry[] = [];
    for (const id of ["a", "b", "c"]) lapsed = reserve(lapsed, id, T0).entries;
    expect(reserve(lapsed, "d", T0 + PROVISIONAL_HOLD_MS).result).toEqual({ ok: true });
  });

  it("drops a closed entry, never reopens it, and ignores unknown ids and bad times", () => {
    let entries = reserve([], "a", T0).entries;
    entries = close(entries, "a", T0).entries;
    expect(entries).toEqual([]);
    expect(setExpiry(entries, "a", T0 + 30 * MIN, T0)).toEqual({ entries: [], recorded: false });
    const open = reserve([], "b", T0).entries;
    expect(setExpiry(open, "zzz", T0 + 30 * MIN, T0)).toEqual({ entries: open, recorded: false });
    expect(setExpiry(open, "b", Number.NaN, T0)).toEqual({ entries: open, recorded: false });
    expect(setExpiry(open, "b", T0 + 30 * MIN, T0).recorded).toBe(true);
    // A hold that already lapsed frees its slot at once.
    let full: RegistryEntry[] = [];
    for (const id of ["c", "d", "e"]) full = reserve(full, id, T0).entries;
    full = setExpiry(full, "c", T0 - 1, T0).entries;
    expect(reserve(full, "f", T0).result).toEqual({ ok: true });
  });

  it("keeps a bounded history and never drops an open entry", () => {
    let entries: RegistryEntry[] = [];
    let now = T0;
    for (let i = 0; i < 200; i += 1) {
      const step = reserve(entries, `s${i}`, now);
      entries = step.entries;
      now += PROVISIONAL_HOLD_MS + 1;
    }
    expect(entries.length).toBeLessThanOrEqual(MAX_ENTRIES);
    let full: RegistryEntry[] = [];
    for (const id of ["a", "b", "c"]) full = reserve(full, id, T0).entries;
    expect(prune(full, T0)).toHaveLength(3);
  });

  it("does not double-count a repeated reserve of the same stay", () => {
    let entries = reserve([], "a", T0).entries;
    entries = reserve(entries, "a", T0).entries;
    expect(entries).toHaveLength(1);
  });

  it("prunes entries after 24 hours", () => {
    const entries = reserve([], "a", T0).entries;
    expect(prune(entries, T0 + ENTRY_TTL_MS - 1)).toHaveLength(1);
    expect(prune(entries, T0 + ENTRY_TTL_MS)).toEqual([]);
  });

  it("does not reopen a lapsed reservation when three others are open", () => {
    let entries = reserve([], "a", T0).entries;
    const later = T0 + PROVISIONAL_HOLD_MS + 1;
    for (const id of ["b", "c", "d"]) entries = reserve(entries, id, later).entries;
    entries = setExpiry(entries, "a", later + 30 * MIN, later).entries;
    expect(openEntries(entries, later)).toHaveLength(3);
    expect(entries.find((e) => e.stayId === "a")?.expiresAt).toBe(T0 + PROVISIONAL_HOLD_MS);
  });

  it("clamps retryAfter to 1..3600", () => {
    let entries: RegistryEntry[] = [];
    for (const id of ["a", "b", "c"]) entries = reserve(entries, id, T0).entries;
    for (const id of ["a", "b", "c"]) entries = setExpiry(entries, id, T0 + 20 * 60 * MIN, T0).entries;
    expect(reserve(entries, "d", T0).result).toEqual({ ok: false, retryAfter: 3600 });
    let soon: RegistryEntry[] = [];
    for (const id of ["a", "b", "c"]) soon = reserve(soon, id, T0).entries;
    for (const id of ["a", "b", "c"]) soon = setExpiry(soon, id, T0 + 10, T0).entries;
    expect(reserve(soon, "d", T0).result).toEqual({ ok: false, retryAfter: 1 });
  });
});

type Command =
  | { kind: "reserve" }
  | { kind: "setExpiry"; pick: number; inMs: number }
  | { kind: "close"; pick: number }
  | { kind: "advance"; ms: number };

const command: fc.Arbitrary<Command> = fc.oneof(
  { arbitrary: fc.constant<Command>({ kind: "reserve" }), weight: 4 },
  {
    arbitrary: fc.record({ pick: fc.nat(), inMs: fc.integer({ min: -10 * MIN, max: 30 * 60 * MIN }) }).map((r): Command => ({ kind: "setExpiry", ...r })),
    weight: 3,
  },
  { arbitrary: fc.nat().map((pick): Command => ({ kind: "close", pick })), weight: 1 },
  { arbitrary: fc.integer({ min: 0, max: 40 * MIN }).map((ms): Command => ({ kind: "advance", ms })), weight: 2 },
);

describe("properties", () => {
  // Feature: guest-ledger-and-payment-page, Property 16: A session never holds more than 3 open stays
  it("P06.16 the registry never holds more than 3 open stays, and a refusal's retryAfter is 1..3600 and the time until the earliest open stay lapses", () => {
    fc.assert(
      fc.property(fc.array(command, { maxLength: 60 }), (commands) => {
        let now = T0;
        let entries: RegistryEntry[] = [];
        let n = 0;
        const ids: string[] = [];
        for (const cmd of commands) {
          if (cmd.kind === "advance") now += cmd.ms;
          else if (cmd.kind === "reserve") {
            const id = `s${n++}`;
            const openBefore = openEntries(entries, now);
            const step = reserve(entries, id, now);
            entries = step.entries;
            if (step.result.ok) {
              ids.push(id);
              expect(openBefore.length).toBeLessThan(MAX_OPEN_STAYS);
            } else {
              expect(openBefore.length).toBe(MAX_OPEN_STAYS);
              const earliest = Math.min(...openBefore.map((e) => e.expiresAt));
              const expected = Math.min(3600, Math.max(1, Math.ceil((earliest - now) / 1000)));
              expect(step.result.retryAfter).toBe(expected);
              expect(step.result.retryAfter).toBeGreaterThanOrEqual(1);
              expect(step.result.retryAfter).toBeLessThanOrEqual(3600);
            }
          } else if (ids.length > 0) {
            const id = ids[cmd.pick % ids.length] ?? "";
            entries = cmd.kind === "close" ? close(entries, id, now).entries : setExpiry(entries, id, now + cmd.inMs, now).entries;
            if (cmd.kind === "close") expect(openEntries(entries, now).some((e) => e.stayId === id)).toBe(false);
          }
          expect(openEntries(entries, now).length).toBeLessThanOrEqual(MAX_OPEN_STAYS);
        }
      }),
      { numRuns: 300 },
    );
  });
});
