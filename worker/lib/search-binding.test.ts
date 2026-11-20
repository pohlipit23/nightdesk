import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { bindSearchId, canonicalCriteria, unbindSearchId, unbindSearchIdFor } from "./search-binding";

const SECRET = "test-session-secret-0123456789abcdef";
const SID_A = "ab".repeat(16);
const SID_B = "cd".repeat(16);

describe("search id binding", () => {
  it("returns the partner id for the session it was issued to", async () => {
    const bound = await bindSearchId("6f1c2a9b0d7e4c55", SID_A, SECRET);
    expect(bound.startsWith("6f1c2a9b0d7e4c55.")).toBe(true);
    expect(await unbindSearchId(bound, SID_A, SECRET)).toBe("6f1c2a9b0d7e4c55");
  });

  it("rejects another session, another secret, a bare partner id and a malformed value", async () => {
    const bound = await bindSearchId("s-1", SID_A, SECRET);
    expect(await unbindSearchId(bound, SID_B, SECRET)).toBeUndefined();
    expect(await unbindSearchId(bound, SID_A, "another-secret-0123456789abcdef")).toBeUndefined();
    for (const bad of ["s-1", "", ".", "s-1.", ".abc", "s-1.not base64!", `s-1.${"A".repeat(40)}`]) {
      expect(await unbindSearchId(bad, SID_A, SECRET)).toBeUndefined();
    }
  });
});

describe("properties", () => {
  const partnerId = fc.stringMatching(/^[A-Za-z0-9_.$-]{1,60}$/);
  const sid = fc.stringMatching(/^[a-f0-9]{32}$/);

  // Feature: partner-proxy, Property 18: a bound search id is accepted only by the session it was issued to
  it("P03.18 a bound search id round-trips for its session and is rejected for any other session or any change", async () => {
    await fc.assert(
      fc.asyncProperty(partnerId, sid, sid, fc.nat(80), async (id, owner, other, at) => {
        const bound = await bindSearchId(id, owner, SECRET);
        expect(await unbindSearchId(bound, owner, SECRET)).toBe(id);
        if (other !== owner) expect(await unbindSearchId(bound, other, SECRET)).toBeUndefined();
        const i = at % bound.length;
        const flipped = `${bound.slice(0, i)}${bound[i] === "A" ? "B" : "A"}${bound.slice(i + 1)}`;
        expect(await unbindSearchId(flipped, owner, SECRET)).toBeUndefined();
      }),
      { numRuns: 100 },
    );
  });
});

describe("search criteria binding", () => {
  const criteria = { checkIn: "2026-12-10", checkOut: "2026-12-13", rooms: [{ adults: 2, children: [7, 3] }], currency: "usd" };

  it("binds the criteria and still unbinds for every route that only needs the partner id", async () => {
    const bound = await bindSearchId("s-1", SID_A, SECRET, criteria);
    expect(await unbindSearchId(bound, SID_A, SECRET)).toBe("s-1");
    expect(await unbindSearchIdFor(bound, SID_A, SECRET, criteria)).toBe("s-1");
    // Child ages in any order and the currency in any case are the same party.
    expect(await unbindSearchIdFor(bound, SID_A, SECRET, { ...criteria, rooms: [{ adults: 2, children: [3, 7] }], currency: "USD" })).toBe("s-1");
    expect(await unbindSearchIdFor(bound, SID_B, SECRET, criteria)).toBeUndefined();
    expect(await unbindSearchIdFor(await bindSearchId("s-1", SID_A, SECRET), SID_A, SECRET, criteria)).toBeUndefined();
  });
});

describe("properties", () => {
  const room = fc.record({ adults: fc.integer({ min: 1, max: 6 }), children: fc.array(fc.integer({ min: 0, max: 17 }), { maxLength: 4 }) });
  const criteriaArb = fc.record({
    checkIn: fc.constantFrom("2026-12-10", "2026-12-11"),
    checkOut: fc.constantFrom("2026-12-12", "2026-12-13"),
    rooms: fc.array(room, { minLength: 1, maxLength: 4 }),
    currency: fc.constantFrom("USD", "EUR"),
  });

  // Feature: guest-ledger-and-payment-page, Property 20: a stay can only repeat the criteria its search ran with
  it("P06.20 a search id unbinds for a stay exactly when the stay repeats the search's criteria", async () => {
    await fc.assert(
      fc.asyncProperty(fc.stringMatching(/^[A-Za-z0-9_-]{1,40}$/), criteriaArb, criteriaArb, async (id, issued, claimed) => {
        const bound = await bindSearchId(id, SID_A, SECRET, issued);
        expect(await unbindSearchId(bound, SID_A, SECRET)).toBe(id);
        const same = canonicalCriteria(issued) === canonicalCriteria(claimed);
        expect(await unbindSearchIdFor(bound, SID_A, SECRET, claimed)).toBe(same ? id : undefined);
      }),
      { numRuns: 200 },
    );
  });
});

describe("criteria form integrity", () => {
  const criteria = { checkIn: "2026-12-10", checkOut: "2026-12-13", rooms: [{ adults: 2, children: [] }], currency: "USD" };

  it("refuses a changed criteria tag on every route, not only on stays", async () => {
    const bound = await bindSearchId("s-1", SID_A, SECRET, criteria);
    const [partner, tag, session] = bound.split(".");
    const otherTag = (await bindSearchId("s-1", SID_A, SECRET, { ...criteria, currency: "EUR" })).split(".")[1];
    expect(otherTag).not.toBe(tag);
    const swapped = `${partner}.${otherTag}.${session}`;
    expect(await unbindSearchId(swapped, SID_A, SECRET)).toBeUndefined();
    expect(await unbindSearchIdFor(swapped, SID_A, SECRET, { ...criteria, currency: "EUR" })).toBeUndefined();
    // Dropping the tag does not turn it into a plain id either.
    expect(await unbindSearchId(`${partner}.${session}`, SID_A, SECRET)).toBeUndefined();
  });
});

describe("properties", () => {
  // Feature: partner-proxy, Property 18 (criteria form): any change to a criteria-bound id is refused
  it("P03.18 a criteria-bound id round-trips for its session and is refused after any one-character change", async () => {
    const criteria = { checkIn: "2026-12-10", checkOut: "2026-12-13", rooms: [{ adults: 2, children: [4] }], currency: "USD" };
    await fc.assert(
      fc.asyncProperty(fc.stringMatching(/^[A-Za-z0-9_-]{1,40}$/), fc.nat(120), async (id, at) => {
        const bound = await bindSearchId(id, SID_A, SECRET, criteria);
        expect(await unbindSearchId(bound, SID_A, SECRET)).toBe(id);
        const i = at % bound.length;
        const flipped = `${bound.slice(0, i)}${bound[i] === "A" ? "B" : "A"}${bound.slice(i + 1)}`;
        expect(await unbindSearchId(flipped, SID_A, SECRET)).toBeUndefined();
      }),
      { numRuns: 100 },
    );
  });
});
