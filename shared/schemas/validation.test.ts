import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { ZodType } from "zod";
import { ImagesQuerySchema } from "./property";
import { RoomsQuerySchema } from "./offer";
import { PlacesQuerySchema } from "./place";
import { createSearchRequestSchema } from "./search";
import { formatFirstIssue } from "./validation";

const searchSchema = createSearchRequestSchema(() => "2026-11-20");

const validSearch = {
  location: { id: "nd-city-1", type: "city_code" },
  checkIn: "2026-12-01",
  checkOut: "2026-12-03",
  rooms: [{ adults: 2, children: [] }],
};

// The marker prefix keeps a random value from colliding with a field name in the message.
const longValue = fc.stringMatching(/^[A-Za-z0-9]{8,40}$/).map((s) => `§${s}`);

function message(schema: ZodType, input: unknown): string {
  const result = schema.safeParse(input);
  if (result.success) throw new Error("expected the input to be rejected");
  return formatFirstIssue(result.error);
}

describe("formatFirstIssue", () => {
  it("names a nested path", () => {
    expect(message(searchSchema, { ...validSearch, rooms: [{ adults: 2, children: ["x"] }] })).toBe(
      "Invalid field: rooms.0.children.0",
    );
  });

  it("names an unknown key", () => {
    expect(message(searchSchema, { ...validSearch, extra: 1 })).toBe("Unknown field: extra");
  });

  it("names a date rule failure by field", () => {
    expect(message(searchSchema, { ...validSearch, checkIn: "2026-11-01" })).toBe("Invalid field: checkIn");
  });
});

describe("properties", () => {
  it("P03.12 names the failing field and never echoes the value", () => {
    // Feature: partner-proxy, Property 12: Validation messages name the field and never echo values
    const cases: { schema: ZodType; field: string; build: (v: string) => unknown }[] = [
      {
        schema: searchSchema,
        field: "location.type",
        build: (v) => ({ ...validSearch, location: { id: "nd-city-1", type: v } }),
      },
      { schema: searchSchema, field: "sort", build: (v) => ({ ...validSearch, sort: v }) },
      {
        schema: searchSchema,
        field: "filter.name",
        build: (v) => ({ ...validSearch, filter: { name: v.repeat(10) } }),
      },
      { schema: searchSchema, field: "checkIn", build: (v) => ({ ...validSearch, checkIn: v }) },
      { schema: PlacesQuerySchema, field: "q", build: (v) => ({ q: v.repeat(10) }) },
      { schema: ImagesQuerySchema, field: "perPage", build: (v) => ({ page: "1", perPage: v }) },
      { schema: RoomsQuerySchema, field: "propertyId", build: (v) => ({ propertyId: v.repeat(20) }) },
    ];
    fc.assert(
      fc.property(fc.constantFrom(...cases), longValue, (c, value) => {
        const rejected = c.build(value);
        const msg = message(c.schema, rejected);
        expect(msg).toContain(c.field);
        expect(msg).not.toContain(value);
      }),
      { numRuns: 200 },
    );
  });

  it("P03.12 names an unknown key and never echoes its value", () => {
    // Feature: partner-proxy, Property 12: Validation messages name the field and never echo values
    const keyName = fc.stringMatching(/^[a-z]{3,12}$/).map((s) => `zz${s}`);
    fc.assert(
      fc.property(keyName, longValue, fc.boolean(), (key, value, nested) => {
        const input = nested
          ? { ...validSearch, location: { id: "nd-city-1", type: "city_code", [key]: value } }
          : { ...validSearch, [key]: value };
        const msg = message(searchSchema, input);
        expect(msg).toContain(key);
        expect(msg).not.toContain(value);
      }),
      { numRuns: 100 },
    );
  });
});
