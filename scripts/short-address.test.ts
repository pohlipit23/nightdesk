import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { shortAddress } from "./short-address.mjs";

// Shapes of the staging search's street address, with invented streets.
describe("shortAddress", () => {
  it("keeps the street, the city and the postcode, and drops region, state and country", () => {
    expect(shortAddress("12 Lantern Row, London, England, W1A 1AA, GB", "London")).toEqual({ street: "12 Lantern Row", locality: "London", postalCode: "W1A 1AA" });
    expect(shortAddress("9 Brindle St, New York, NY, New York, 10001, US", "New York")).toEqual({ street: "9 Brindle St", locality: "New York", postalCode: "10001" });
    expect(shortAddress("4 Moth Lane, Marina Square, Singapore, 039999, SG", "Singapore")).toEqual({
      street: "4 Moth Lane, Marina Square",
      locality: "Singapore",
      postalCode: "039999",
    });
    expect(shortAddress("1-2-3 Kanetsuki, Minato-ku, Tokyo, Tokyo-to, 105-0000, JP", "Tokyo")).toEqual({
      street: "1-2-3 Kanetsuki, Minato-ku",
      locality: "Tokyo",
      postalCode: "105-0000",
    });
  });

  it("leaves the postcode out when the part before the country is not one", () => {
    expect(shortAddress("Old Quay Road, Dubai Marina, Dubai, Dubai, AE", "Dubai")).toEqual({ street: "Old Quay Road, Dubai Marina", locality: "Dubai", postalCode: null });
  });

  it("falls back to the street part when the city is not named after it", () => {
    expect(shortAddress("7 Elsewhere Road, Bellevue, WA, Washington, 98000, US", "Seattle")).toEqual({ street: "7 Elsewhere Road", locality: null, postalCode: null });
    expect(shortAddress(null, "London")).toBeNull();
    expect(shortAddress("  ,  ", "London")).toBeNull();
  });

  it("never invents text: every part it keeps is a part of the input", () => {
    const part = fc.stringMatching(/^[A-Za-z0-9 -]{1,12}$/).filter((s) => s.trim() !== "");
    fc.assert(
      fc.property(fc.array(part, { minLength: 1, maxLength: 7 }), fc.constantFrom("London", "Paris"), (parts, cityName) => {
        const raw = parts.join(", ");
        const out = shortAddress(raw, cityName);
        const pieces = parts.map((p) => p.replace(/\s+/g, " ").trim());
        expect(out).not.toBeNull();
        for (const piece of (out?.street ?? "").split(", ")) expect(pieces).toContain(piece);
        if (out?.locality != null) expect(pieces).toContain(out.locality);
        if (out?.postalCode != null) expect(pieces).toContain(out.postalCode);
      }),
      { numRuns: 100 },
    );
  });
});
