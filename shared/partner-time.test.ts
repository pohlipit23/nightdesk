import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  certainlyAfter,
  certainlyNotAfter,
  certainlyBefore,
  certainlyNotBefore,
  formatPartnerTime,
  parsePartnerTime,
  partnerInstant,
  partnerInstantRange,
  UNZONED_LABEL,
} from "./partner-time";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number, width = 2) => String(n).padStart(width, "0");

describe("parsePartnerTime", () => {
  it("reads the fields literally, with the zone as written", () => {
    expect(parsePartnerTime("2026-12-08T18:00:00Z")).toEqual({ year: 2026, month: 12, day: 8, hour: 18, minute: 0, zone: "Z" });
    expect(parsePartnerTime("2026-12-08T23:59:59.999+01:00")).toEqual({
      year: 2026,
      month: 12,
      day: 8,
      hour: 23,
      minute: 59,
      zone: "+01:00",
    });
    expect(parsePartnerTime("2026-01-31 07:05")).toEqual({ year: 2026, month: 1, day: 31, hour: 7, minute: 5, zone: null });
    expect(parsePartnerTime("2026-12-08T18:00-0530")?.zone).toBe("-05:30");
    expect(parsePartnerTime("2026-12-08T18:00+09")?.zone).toBe("+09:00");
  });

  it("refuses strings that are not a real date and time", () => {
    for (const raw of [
      "",
      "tomorrow",
      "2026-12-08",
      "2026-02-30T10:00:00Z",
      "2026-13-01T10:00:00Z",
      "2026-12-08T24:00:00Z",
      "2026-12-08T18:60:00Z",
      "2026-12-08T18:00:00+15:00",
      "2026-12-08T18:00:00+14:01",
      "2026-12-08T18:00:00-12:01",
      "2026-12-08T18:00:00 Z",
      "2026-12-08T18:00:00+01:",
    ]) {
      expect(parsePartnerTime(raw), raw).toBeNull();
    }
    expect(parsePartnerTime("2028-02-29T10:00:00Z")).not.toBeNull();
    expect(parsePartnerTime("2100-02-29T10:00:00Z")).toBeNull();
  });
});

describe("formatPartnerTime", () => {
  it("shows the partner's digits with the label of the timestamp's own offset", () => {
    expect(formatPartnerTime("2026-12-08T18:00:00Z")).toBe("8 Dec 2026, 18:00 UTC");
    expect(formatPartnerTime("2026-12-08T18:00:00+01:00")).toBe("8 Dec 2026, 18:00 UTC+01:00");
    expect(formatPartnerTime("2026-09-30T06:07:00.250-04:00")).toBe("30 Sep 2026, 06:07 UTC-04:00");
    expect(formatPartnerTime("2026-12-08T00:00:00+00:00")).toBe("8 Dec 2026, 00:00 UTC+00:00");
  });

  it("keeps a four-digit year as sent", () => {
    expect(formatPartnerTime("0099-12-08T18:00:00Z")).toBe("8 Dec 0099, 18:00 UTC");
  });

  it("labels a timestamp with no offset with UNZONED_LABEL and does not guess a zone", () => {
    expect(formatPartnerTime("2026-12-08T18:00:00")).toBe(`8 Dec 2026, 18:00 ${UNZONED_LABEL}`);
  });

  it("returns a string it cannot read as it is", () => {
    expect(formatPartnerTime("when the moon is full")).toBe("when the moon is full");
    expect(formatPartnerTime("")).toBe("");
  });
});

describe("partnerInstant", () => {
  it("reads an offset timestamp as Date.parse does", () => {
    expect(partnerInstant("2026-12-08T18:00:00Z")).toBe(Date.UTC(2026, 11, 8, 18));
    expect(partnerInstant("2026-12-08T18:00:00+01:00")).toBe(Date.UTC(2026, 11, 8, 17));
    expect(partnerInstant("2026-12-08T18:00:00.123456-02:30")).toBe(Date.parse("2026-12-08T18:00:00.123-02:30"));
  });

  it("reads a timestamp with no offset as UTC+14, the earliest instant it can mean", () => {
    expect(partnerInstant("2026-12-08T18:00:00")).toBe(Date.UTC(2026, 11, 8, 4));
  });

  it("is null for a string it cannot read", () => {
    expect(partnerInstant("soon")).toBeNull();
  });
});

describe("partnerInstantRange and certainlyNotBefore", () => {
  it("spans UTC+14 to UTC-12 for a timestamp with no offset, and one instant otherwise", () => {
    expect(partnerInstantRange("2026-12-08T18:00:00")).toEqual({
      earliest: Date.UTC(2026, 11, 8, 4),
      latest: Date.UTC(2026, 11, 9, 6),
      zoned: false,
      beyondMs: false,
    });
    const at = Date.UTC(2026, 11, 8, 17);
    expect(partnerInstantRange("2026-12-08T18:00:00+01:00")).toEqual({ earliest: at, latest: at, zoned: true, beyondMs: false });
    expect(partnerInstantRange("2026-12-08T18:00:00.1239Z")?.beyondMs).toBe(true);
    expect(partnerInstantRange("later")).toBeNull();
  });

  it("compares with the clock to the last fraction digit", () => {
    const at = Date.UTC(2026, 11, 8, 18, 0, 0, 123);
    expect(certainlyAfter("2026-12-08T18:00:00.1239Z", at)).toBe(true);
    expect(certainlyNotAfter("2026-12-08T18:00:00.1239Z", at)).toBe(false);
    expect(certainlyNotAfter("2026-12-08T18:00:00.123Z", at)).toBe(true);
    expect(certainlyAfter("2026-12-08T18:00:00.123Z", at)).toBe(false);
    expect(certainlyAfter("2026-12-08T18:00:00", Date.UTC(2026, 11, 8, 4))).toBe(false);
    expect(certainlyNotAfter("2026-12-08T18:00:00", Date.UTC(2026, 11, 9, 5))).toBe(false);
  });

  it("is certain only when every reading agrees", () => {
    expect(certainlyNotBefore("2026-12-08T18:00:00Z", "2026-12-08T18:00:00+00:00")).toBe(true);
    expect(certainlyNotBefore("2026-12-08T18:00:00", "2026-12-08T18:00:00")).toBe(true);
    // Two times without an offset are read in the same unknown zone: their wall times decide, whatever the spelling.
    expect(certainlyNotBefore("2026-12-08 18:00", "2026-12-08T18:00:00")).toBe(true);
    expect(certainlyNotBefore("2026-12-08T18:00:00", "2026-12-08T08:00:00")).toBe(true);
    expect(certainlyNotBefore("2026-12-08T08:00:00", "2026-12-08T18:00:00")).toBe(false);
    // Inside one millisecond, the fraction digits decide, for mixed readings too.
    expect(certainlyNotBefore("2026-12-08T18:00:00.1231Z", "2026-12-08T18:00:00.1239Z")).toBe(false);
    expect(certainlyNotBefore("2026-12-08T18:00:00.1239Z", "2026-12-08T18:00:00.12390Z")).toBe(true);
    expect(certainlyNotBefore("2026-12-08T04:00:00.1239Z", "2026-12-07T16:00:00.1231")).toBe(true);
    expect(certainlyNotBefore("2026-12-08T04:00:00.1231Z", "2026-12-07T16:00:00.1239")).toBe(false);
    expect(certainlyNotBefore("2026-12-08T12:00:00Z", "2026-12-08T18:00:00")).toBe(false);
    expect(certainlyNotBefore("2026-12-08T18:00:00", "2026-12-08T12:00:00Z")).toBe(false);
    expect(certainlyNotBefore("2026-12-10T18:00:00", "2026-12-08T12:00:00Z")).toBe(true);
    expect(certainlyNotBefore("soon", "2026-12-08T12:00:00Z")).toBe(false);
  });
});

describe("properties", () => {
  const fields = fc.record({
    year: fc.integer({ min: 1970, max: 2200 }),
    month: fc.integer({ min: 1, max: 12 }),
    day: fc.integer({ min: 1, max: 28 }),
    hour: fc.integer({ min: 0, max: 23 }),
    minute: fc.integer({ min: 0, max: 59 }),
    second: fc.option(fc.integer({ min: 0, max: 59 }), { nil: undefined }),
    fraction: fc.option(fc.stringMatching(/^\d{1,9}$/), { nil: undefined }),
    zone: fc.oneof(
      fc.constant("Z"),
      fc.constant(""),
      // Every offset in use, UTC-12:00 to UTC+14:00, in quarter hours, with both signs for zero.
      fc
        .record({ quarters: fc.integer({ min: -48, max: 56 }), minusZero: fc.boolean() })
        .map(({ quarters, minusZero }) => {
          const minutes = Math.abs(quarters) * 15;
          const sign = quarters < 0 || (quarters === 0 && minusZero) ? "-" : "+";
          return `${sign}${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
        }),
    ),
  });
  type Fields = typeof fields extends fc.Arbitrary<infer T> ? T : never;

  function raw(f: Fields): string {
    const seconds = f.second === undefined ? "" : `:${pad(f.second)}${f.fraction === undefined ? "" : `.${f.fraction}`}`;
    return `${pad(f.year, 4)}-${pad(f.month)}-${pad(f.day)}T${pad(f.hour)}:${pad(f.minute)}${seconds}${f.zone}`;
  }

  // Feature: property-and-key-rack, Property 13: Deadlines are shown without conversion
  it("P05.13: the displayed digits are the raw fields and the label is the raw offset", () => {
    fc.assert(
      fc.property(fields, (f) => {
        const text = formatPartnerTime(raw(f));
        const label = f.zone === "" ? UNZONED_LABEL : f.zone === "Z" ? "UTC" : `UTC${f.zone}`;
        expect(text).toBe(`${f.day} ${MONTHS[f.month - 1]} ${f.year}, ${pad(f.hour)}:${pad(f.minute)} ${label}`);
        const parsed = parsePartnerTime(raw(f));
        expect(parsed).toEqual({
          year: f.year,
          month: f.month,
          day: f.day,
          hour: f.hour,
          minute: f.minute,
          zone: f.zone === "" ? null : f.zone,
        });
      }),
      { numRuns: 200 },
    );
  });

  // Feature: property-and-key-rack, Property 13: Deadlines are shown without conversion
  it("P05.13: partnerInstant of a timestamp with an offset equals Date.parse of it", () => {
    fc.assert(
      fc.property(
        fields.filter((f) => f.zone !== ""),
        (f) => {
          expect(partnerInstant(raw(f))).toBe(Date.parse(raw(f)));
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: property-and-key-rack, Property 13: Deadlines are shown without conversion
  it("P05.13: a timestamp with no offset is never later than the same digits read in any offset", () => {
    fc.assert(
      fc.property(
        fields.filter((f) => f.zone === ""),
        fc.integer({ min: -12 * 60, max: 14 * 60 }),
        (f, offsetMinutes) => {
          const sign = offsetMinutes < 0 ? "-" : "+";
          const abs = Math.abs(offsetMinutes);
          const zoned = `${raw(f)}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
          const unzoned = partnerInstant(raw(f));
          expect(unzoned).not.toBeNull();
          expect(unzoned as number).toBeLessThanOrEqual(partnerInstant(zoned) as number);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("certainlyBefore (bugfix cancellation-unconfirmed)", () => {
  it("compares two zoned times as instants and two unzoned times as wall times, to the last fraction digit", () => {
    expect(certainlyBefore("2026-12-08T17:00:00Z", "2026-12-08T18:00:00+00:00")).toBe(true);
    expect(certainlyBefore("2026-12-08T18:00:00Z", "2026-12-08T18:00:00+00:00")).toBe(false);
    expect(certainlyBefore("2026-12-08T18:00:00", "2026-12-08T18:00:00.0001")).toBe(true);
    expect(certainlyBefore("2026-12-08T18:00:00", "2026-12-08T18:00:00")).toBe(false);
  });
  it("calls a mix certain only when every reading of one is before every reading of the other", () => {
    // 18:00 without an offset can mean 04:00Z to 06:00Z the next day.
    expect(certainlyBefore("2026-12-07T03:00:00Z", "2026-12-08T18:00:00")).toBe(true);
    expect(certainlyBefore("2026-12-08T05:59:59Z", "2026-12-08T18:00:00")).toBe(false);
    expect(certainlyBefore("2026-12-08T18:00:00", "2026-12-10T00:00:00Z")).toBe(true);
    expect(certainlyBefore("2026-12-08T18:00:00", "2026-12-09T05:00:00Z")).toBe(false);
  });
  it("is false when either cannot be read", () => {
    expect(certainlyBefore("soon", "2026-12-08T18:00:00Z")).toBe(false);
    expect(certainlyBefore("2026-12-08T18:00:00Z", "")).toBe(false);
  });
});
