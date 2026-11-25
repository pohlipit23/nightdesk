import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  FIELD_KEY_PATTERN,
  FIELD_TYPES,
  FieldsResponseSchema,
  MAX_VALUE_KEYS,
  RESERVED_TRAVELER_KEYS,
  type FieldDef,
  type FieldScope,
  type Traveler,
} from "../../shared/schemas/stay";
import { KNOWN_FIELDS } from "../../shared/stay-rules";
import { PartnerFailureError, type PartnerFailure } from "./schemas";
import {
  COUNTRY_OPTIONS,
  PartnerBookSchema,
  PartnerBookingSchema,
  PartnerCartSchema,
  PartnerOptionsSchema,
  checkedOptionEntries,
  PartnerPrebookSchema,
  buildContactBody,
  buildTravelersBody,
  noBookingForCart,
  normalizeBook,
  normalizeBooking,
  normalizeCart,
  normalizeOptions,
  normalizePrebook,
  partnerChoices,
} from "./shopping";

const cart = (over: Record<string, unknown> = {}) =>
  PartnerCartSchema.parse({
    shoppingId: "shop-1",
    shopping: { expire_at: "2026-11-20T12:40:00Z", currency_code: "USD" },
    product: { price_info: { total_amount: 486.0, old_amount: 486.0 } },
    ...over,
  });

function contractPath(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    if (e instanceof PartnerFailureError && e.failure.kind === "contract") return e.failure.fieldPath;
    throw e;
  }
  return undefined;
}

describe("cart", () => {
  it("normalizes the held total in minor units with the cart currency", () => {
    expect(normalizeCart(cart(), "USD")).toEqual({
      shoppingId: "shop-1",
      total: { amount: 48600, currency: "USD" },
      previousTotal: { amount: 48600, currency: "USD" },
      priceChanged: false,
      expiresAt: "2026-11-20T12:40:00Z",
    });
  });

  it("reads decimal strings, the price change flag and a JPY exponent", () => {
    const c = cart({ shopping: { currency_code: "jpy" }, product: { price_info: { total_amount: "41237", old_amount: 40000, price_changed: true } } });
    expect(normalizeCart(c, "JPY")).toMatchObject({ total: { amount: 41237, currency: "JPY" }, priceChanged: true, expiresAt: null });
    expect(normalizeCart(cart({ product: { price_info: { total_amount: "51.70" } } }), "USD").total).toEqual({ amount: 5170, currency: "USD" });
  });

  it("reads an expiry that is not a string as absent", () => {
    expect(normalizeCart(cart({ shopping: { expire_at: 1_790_000_000, currency_code: "USD" } }), "USD").expiresAt).toBeNull();
  });

  it("tolerates a cart with no price and no shopping block", () => {
    expect(normalizeCart(PartnerCartSchema.parse({ shoppingId: "s" }), "EUR")).toEqual({
      shoppingId: "s",
      total: null,
      previousTotal: null,
      priceChanged: false,
      expiresAt: null,
    });
  });

  it("is a contract failure without a usable shopping id, in another currency, with a negative or unsafe total, or with a price change and no price", () => {
    expect(PartnerCartSchema.safeParse({ shopping: {} }).success).toBe(false);
    expect(PartnerCartSchema.safeParse({ shoppingId: "   " }).success).toBe(false);
    expect(PartnerCartSchema.safeParse({ shoppingId: "a\nb" }).success).toBe(false);
    expect(contractPath(() => normalizeCart(cart({ product: { price_info: { total_amount: 1e14 } } }), "USD"))).toBe("product.price_info.total_amount");
    expect(contractPath(() => normalizeCart(cart({ product: { price_info: { price_changed: true } } }), "USD"))).toBe("product.price_info.total_amount");
    expect(contractPath(() => normalizeCart(cart(), "EUR"))).toBe("shopping.currency_code");
    expect(contractPath(() => normalizeCart(cart({ product: { price_info: { total_amount: -1 } } }), "USD"))).toBe("product.price_info.total_amount");
  });
});

describe("prebook", () => {
  it("counts error items and reads an optional total", () => {
    expect(normalizePrebook(PartnerPrebookSchema.parse({ error_items: [] }), "USD")).toEqual({ errorItemCount: 0, total: null });
    expect(normalizePrebook(PartnerPrebookSchema.parse({}), "USD")).toEqual({ errorItemCount: 0, total: null });
    expect(normalizePrebook(PartnerPrebookSchema.parse({ error_items: [], total_amount: 324 }), "USD")).toEqual({
      errorItemCount: 0,
      total: { amount: 32400, currency: "USD" },
    });
    // Error items win over anything wrong with the price: the room slipped away, whatever the total says.
    expect(normalizePrebook(PartnerPrebookSchema.parse({ error_items: [{ code: "x" }, {}], total_amount: "n/a", total_currency: "GBP" }), "USD")).toEqual({
      errorItemCount: 2,
      total: null,
    });
    expect(contractPath(() => normalizePrebook(PartnerPrebookSchema.parse({ total_amount: "lots" }), "USD"))).toBe("total_amount");
    expect(contractPath(() => normalizePrebook(PartnerPrebookSchema.parse({ total_amount: 1e14 }), "USD"))).toBe("total_amount");
    expect(contractPath(() => normalizePrebook(PartnerPrebookSchema.parse({ total_amount: 1, total_currency: "GBP" }), "USD"))).toBe("total_currency");
    expect(PartnerPrebookSchema.safeParse({ error_items: "none" }).success).toBe(false);
  });
});

describe("options", () => {
  it("applies the known-key table, the hotel mandatory rule and the unknown-key fallbacks", () => {
    const fields = normalizeOptions(
      [
        { key: "title", importance: "optional", product_condition: { products: { hotel: { importance: "mandatory" } } } },
        { key: "first_name", importance: "mandatory" },
        { key: "nationality" },
        { key: "loyalty_ref", data_type: "riddle", translation_label: "<b>Lantern</b> club &amp; more" },
        { key: "visits", data_type: "integer" },
        { key: "passport_number", importance: "mandatory", product_condition: { products: { hotel: { enabled: false } } } },
        { key: "skipped", enabled: false },
        { key: "room" },
        { key: "Bad-Key" },
        { key: "first_name", importance: "optional" },
        "not an object",
      ],
      "traveler",
    );
    expect(fields.map((f) => f.key)).toEqual(["title", "first_name", "nationality", "loyalty_ref", "visits"]);
    expect(fields[0]).toMatchObject({ label: "Title", type: "select", required: true, autocomplete: "honorific-prefix" });
    expect(fields[1]).toMatchObject({ label: "Given name", type: "text", required: true, maxLength: 60, autocomplete: "given-name" });
    expect(fields[2]).toMatchObject({ label: "Country", type: "select", required: false, autocomplete: "country" });
    expect(fields[2]?.options?.length).toBe(COUNTRY_OPTIONS.length);
    expect(fields[3]).toEqual({ key: "loyalty_ref", label: "Lantern club & more", scope: "traveler", required: false, type: "text" });
    expect(fields[4]).toMatchObject({ label: "Visits", type: "number" });
    expect(FieldsResponseSchema.safeParse({ fields }).success).toBe(true);
  });

  it("refuses an options list it cannot read or cannot fit in one value map", () => {
    expect(contractPath(() => checkedOptionEntries([1, "x", { nokey: true }]))).toBe("result");
    expect(checkedOptionEntries([])).toEqual([]);
    expect(checkedOptionEntries([{ key: "first_name", enabled: false }, 3])).toHaveLength(2);
    expect(PartnerOptionsSchema.safeParse({}).success).toBe(false);
    const many = Array.from({ length: 41 }, (_, i) => ({ key: `field_${i}` }));
    expect(contractPath(() => normalizeOptions(many, "contact"))).toBe("result");
    expect(normalizeOptions(many.slice(0, 40), "contact")).toHaveLength(40);
  });

  it("keeps envelope-named keys in the contact scope, where they are ordinary fields", () => {
    expect(normalizeOptions([{ key: "type" }], "contact").map((f) => f.key)).toEqual(["type"]);
  });

  it("lists every ISO 3166-1 alpha-2 country once", () => {
    const codes = COUNTRY_OPTIONS.map((o) => o.value);
    expect(new Set(codes).size).toBe(249);
    expect(codes).toContain("GB");
    expect(COUNTRY_OPTIONS.find((o) => o.value === "FR")?.label).toBe("France");
  });
});

describe("bodies", () => {
  const fields: FieldDef[] = [
    { key: "first_name", label: "Given name", scope: "traveler", required: true, type: "text" },
    { key: "email", label: "Email address", scope: "contact", required: true, type: "email" },
  ];

  it("sends renew: true, the envelope and the stored traveler keys only", () => {
    const travelers: Traveler[] = [
      { room: 3, type: "adult", values: { first_name: " Ada ", email: "x@y.zz", type: "child" } },
      { room: 3, type: "child", age: 7, values: { first_name: "" } },
    ];
    expect(buildTravelersBody(travelers, fields)).toEqual({
      renew: true,
      travelers: [
        { first_name: "Ada", type: "adult", room: 3 },
        { type: "child", room: 3, age: 7 },
      ],
    });
  });

  it("sends the stored contact keys only", () => {
    expect(buildContactBody({ values: { email: "a@b.cd", first_name: "Ada", extra: "x" } }, fields)).toEqual({ contact: { email: "a@b.cd" } });
  });
});

const optionEntry = fc.record(
  {
    key: fc.oneof(fc.constantFrom(...Object.keys(KNOWN_FIELDS), ...RESERVED_TRAVELER_KEYS, "Bad Key", ""), fc.stringMatching(/^[a-z][a-z0-9_]{0,20}$/)),
    enabled: fc.option(fc.boolean(), { nil: undefined }),
    importance: fc.option(fc.constantFrom("mandatory", "optional", "Mandatory", "other"), { nil: null }),
    data_type: fc.option(fc.constantFrom("string", "number", "integer", "date", "email", "riddle", "boolean"), { nil: null }),
    translation_label: fc.option(fc.oneof(fc.string({ maxLength: 80 }), fc.constant("<i>Club</i> number"), fc.constant("<script>x</script>")), { nil: null }),
    product_condition: fc.option(
      fc.record({
        products: fc.record({
          hotel: fc.option(
            fc.record({ enabled: fc.option(fc.boolean(), { nil: undefined }), importance: fc.option(fc.constantFrom("mandatory", "optional"), { nil: undefined }) }, { requiredKeys: [] }),
            { nil: null },
          ),
        }),
      }),
      { nil: null },
    ),
  },
  { requiredKeys: ["key"] },
);

describe("properties", () => {
  // Feature: guest-ledger-and-payment-page, Property 12: Options normalize to one valid FieldDef per enabled key
  it("P06.12 normalizeOptions keeps each enabled key once and unchanged, required iff the hotel rule says mandatory, with a label and an allowed type", () => {
    fc.assert(
      fc.property(fc.array(optionEntry, { maxLength: 60 }), fc.constantFrom<FieldScope>("traveler", "contact"), (entries, scope) => {
        // The expected keys, from the rules written out again.
        const expected: string[] = [];
        const required = new Map<string, boolean>();
        for (const e of entries) {
          const hotel = e.product_condition?.products.hotel;
          if (!FIELD_KEY_PATTERN.test(e.key)) continue;
          if (scope === "traveler" && RESERVED_TRAVELER_KEYS.includes(e.key)) continue;
          if (e.enabled === false || hotel?.enabled === false) continue;
          const mandatory = (hotel?.importance ?? e.importance)?.toLowerCase() === "mandatory";
          // A repeated key keeps its first position and is mandatory when any enabled definition says so.
          if (!expected.includes(e.key)) expected.push(e.key);
          required.set(e.key, (required.get(e.key) ?? false) || mandatory);
        }
        if (expected.length > MAX_VALUE_KEYS) {
          expect(contractPath(() => normalizeOptions(entries, scope))).toBe("result");
          return;
        }
        const fields = normalizeOptions(entries, scope);
        expect(fields.map((f) => f.key)).toEqual(expected);
        for (const f of fields) {
          expect(f.scope).toBe(scope);
          expect(f.required).toBe(required.get(f.key));
          expect(f.label.trim().length).toBeGreaterThan(0);
          expect(f.label).not.toMatch(/</);
          expect(FIELD_TYPES).toContain(f.type);
          if (!Object.hasOwn(KNOWN_FIELDS, f.key)) expect(["text", "number", "date", "email"]).toContain(f.type);
        }
        expect(FieldsResponseSchema.safeParse({ fields }).success).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  // Feature: guest-ledger-and-payment-page, Property 13: Partner bodies carry only stored keys
  it("P06.13 (payload) travelers and contact bodies carry only stored keys plus type, room, age and renew", () => {
    const key = fc.stringMatching(/^[a-z][a-z0-9_]{0,12}$/);
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.record({ key, scope: fc.constantFrom<FieldScope>("traveler", "contact") }), { selector: (f) => `${f.scope}:${f.key}`, maxLength: 12 }),
        fc.array(fc.record({ room: fc.nat(8), type: fc.constantFrom("adult" as const, "child" as const), age: fc.option(fc.nat(17), { nil: undefined }), values: fc.dictionary(fc.oneof(key, fc.constantFrom(...RESERVED_TRAVELER_KEYS)), fc.string({ maxLength: 20 })) }), { minLength: 1, maxLength: 6 }),
        fc.dictionary(fc.oneof(key, fc.constantFrom("type", "room")), fc.string({ maxLength: 20 })),
        (defs, travelers, contactValues) => {
          const fields: FieldDef[] = defs.map((d) => ({ key: d.key, label: "L", scope: d.scope, required: false, type: "text" }));
          const travelerKeys = new Set(fields.filter((f) => f.scope === "traveler" && !RESERVED_TRAVELER_KEYS.includes(f.key)).map((f) => f.key));
          const contactKeys = new Set(fields.filter((f) => f.scope === "contact").map((f) => f.key));
          const body = buildTravelersBody(travelers as Traveler[], fields);
          expect(Object.keys(body).sort()).toEqual(["renew", "travelers"]);
          expect(body.renew).toBe(true);
          body.travelers.forEach((t, i) => {
            const source = travelers[i];
            for (const k of Object.keys(t)) expect(travelerKeys.has(k) || ["type", "room", "age"].includes(k), k).toBe(true);
            expect(t.type).toBe(source?.type);
            expect(t.room).toBe(source?.room);
            if (source?.type !== "child") expect("age" in t).toBe(false);
          });
          const contact = buildContactBody({ values: contactValues }, fields);
          expect(Object.keys(contact)).toEqual(["contact"]);
          for (const k of Object.keys(contact.contact)) expect(contactKeys.has(k), k).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe("shopping review round 2", () => {
  it("refuses a prebook whose two currency fields disagree, and an options list with no usable key", () => {
    expect(contractPath(() => normalizePrebook(PartnerPrebookSchema.parse({ total_amount: 1, total_currency: "USD", currency_code: "EUR" }), "USD"))).toBe("currency_code");
    expect(contractPath(() => checkedOptionEntries([{ key: "First name", importance: "mandatory" }]))).toBe("result");
  });

  it("keeps a field whose display label is malformed", () => {
    const fields = normalizeOptions([{ key: "first_name", importance: "mandatory", translation_label: { en: "x" }, group: 7 }], "traveler");
    expect(fields).toMatchObject([{ key: "first_name", label: "Given name", required: true }]);
  });
});

describe("shopping review round 3", () => {
  it("refuses a list in which a usable key has unreadable controls, and merges required across repeats", () => {
    expect(contractPath(() => normalizeOptions([{ key: "first_name" }, { key: "last_name", enabled: "yes" }], "traveler"))).toBe("result");
    expect(normalizeOptions([{ key: "first_name", importance: "optional" }, { key: "first_name", importance: "mandatory" }], "traveler")).toMatchObject([
      { key: "first_name", required: true },
    ]);
  });
});

describe("staging shapes (2026-11-20)", () => {
  it("drops envelope and capitalised keys, reads boolean or empty hotel importances, and maps data_type str to text", () => {
    const hotel = (enabled: boolean, importance: unknown) => ({ products: { hotel: { enabled, importance, route_type: "all" } } });
    const travelers = normalizeOptions(
      [
        { key: "type", importance: "mandatory", data_type: "str", product_condition: hotel(true, "mandatory") },
        { key: "first_name", importance: "mandatory", data_type: "str", product_condition: hotel(true, "mandatory") },
        { key: "country_code", importance: "mandatory", data_type: "str", product_condition: hotel(false, true) },
        { key: "document_expiration", importance: null, data_type: "date", product_condition: hotel(false, "") },
        { key: "member_ref", importance: "optional", data_type: "str", translation_label: "Member reference" },
      ],
      "traveler",
    );
    expect(travelers.map((f) => [f.key, f.required, f.type])).toEqual([
      ["first_name", true, "text"],
      ["member_ref", false, "text"],
    ]);
    const contact = normalizeOptions([{ key: "Nationality", importance: "mandatory", product_condition: hotel(true, "") }, { key: "email", importance: "mandatory" }], "contact");
    expect(contact.map((f) => f.key)).toEqual(["email"]);
  });

  it("offers only the title values the partner lists, and falls back to a list without Mx", () => {
    const listed = normalizeOptions([{ key: "title", importance: "mandatory", values: ["Mr", { value: "Mrs", label: "Mrs" }, "Miss", "Mr", " ", 7] }], "traveler");
    expect(listed[0]?.options?.map((o) => o.value)).toEqual(["Mr", "Mrs", "Miss"]);
    const fallback = normalizeOptions([{ key: "title", importance: "mandatory" }], "contact");
    expect(fallback[0]?.options?.map((o) => o.value)).toEqual(["Mr", "Ms", "Mrs", "Dr"]);
    // A country select keeps the frozen ISO list even when the entry lists values.
    const country = normalizeOptions([{ key: "country_code", importance: "mandatory", options: ["GB"] }], "contact");
    expect(country[0]?.options?.length).toBeGreaterThan(200);
    expect(partnerChoices({ options: [] })).toBeUndefined();
    expect(partnerChoices({ enum: [{ code: "DR", name: "<b>Dr</b>" }] })).toEqual([{ value: "DR", label: "Dr" }]);
    // Values go back exactly as listed: one with outer spaces is left out, not rewritten.
    expect(partnerChoices({ values: [" Dr ", "Ms"] })).toEqual([{ value: "Ms", label: "Ms" }]);
    // A label longer than the schema allows shows the value instead of dropping the choice.
    expect(partnerChoices({ values: [{ value: "Dr", label: "D".repeat(119) + "\u{1F47B}" }] })).toEqual([{ value: "Dr", label: "Dr" }]);
    // A repeated entry's list replaces the fallback, at the first entry's place.
    const repeated = normalizeOptions([{ key: "title", importance: "optional" }, { key: "first_name" }, { key: "title", importance: "mandatory", values: ["Miss"] }], "contact");
    expect(repeated.map((f) => [f.key, f.required, f.options?.map((o) => o.value)])).toEqual([
      ["title", true, ["Miss"]],
      ["first_name", false, undefined],
    ]);
  });
});

describe("book and booking records", () => {
  const record = (over: Record<string, unknown> = {}) =>
    PartnerBookingSchema.parse({ code: "NDX-1", status: "success", currency_code: "USD", total_amount: 300, ...over });

  it("reads the book reference, and leaves out everything else", () => {
    expect(normalizeBook(PartnerBookSchema.parse({ booking_code: "NDX-1", status: "processing", transaction_id: "tx-1", extra: 1 }))).toEqual({
      bookingCode: "NDX-1",
      transactionId: "tx-1",
      replayed: false,
    });
    expect(normalizeBook(PartnerBookSchema.parse({ booking_code: "NDX-1", transaction_id: null, replayed: true }))).toEqual({
      bookingCode: "NDX-1",
      transactionId: null,
      replayed: true,
    });
    // A reference that cannot go in a path is not a reference.
    for (const booking_code of ["", " a", "a b", "x".repeat(65), ".", "..", 7, null]) {
      expect(PartnerBookSchema.safeParse({ booking_code }).success, String(booking_code)).toBe(false);
    }
    expect(PartnerBookSchema.safeParse({}).success).toBe(false);
  });

  it("reads the booking status, the reference and the recorded total in minor units", () => {
    expect(normalizeBooking(record(), undefined, "USD")).toEqual({ code: "NDX-1", status: "success", total: { amount: 30000, currency: "USD" } });
    expect(normalizeBooking(record({ total_amount: "51.70", currency_code: "sgd" }), undefined, "USD").total).toEqual({ amount: 5170, currency: "SGD" });
    for (const [sent, expected] of [
      ["processing", "processing"],
      ["confirmed", "confirmed"],
      ["failed", "failed"],
      ["Canceled", "canceled"],
      ["quote", "other"],
      ["", "other"],
    ] as const) {
      expect(normalizeBooking(record({ status: sent }), undefined, "USD").status, sent).toBe(expected);
    }
  });

  it("uses the asked-for reference when the record carries none, and refuses a record with neither", () => {
    expect(normalizeBooking(record({ code: undefined }), "NDX-9", "USD").code).toBe("NDX-9");
    expect(normalizeBooking(record({ code: "bad code" }), "NDX-9", "USD").code).toBe("NDX-9");
    expect(contractPath(() => normalizeBooking(record({ code: undefined }), undefined, "USD"))).toBe("code");
    expect(PartnerBookingSchema.safeParse({ code: "NDX-1" }).success).toBe(false);
  });

  it("reads a total it cannot trust as no total, never as a failure of a booking that exists", () => {
    for (const over of [{ total_amount: "lots" }, { total_amount: -1 }, { total_amount: 1e30 }, { total_amount: undefined }, { currency_code: 5 }, { currency_code: "US" }]) {
      expect(normalizeBooking(record(over), undefined, "USD"), JSON.stringify(over)).toMatchObject({ status: "success", total: null });
    }
    // No currency named: the stay's.
    expect(normalizeBooking(record({ currency_code: undefined }), undefined, "eur").total).toEqual({ amount: 30000, currency: "EUR" });
  });

  it("recognises the partner's no-booking-for-this-cart answer by status and the end of its message only", () => {
    const http = (status: number, message?: string): PartnerFailure => ({ kind: "http", status, ...(message === undefined ? {} : { partnerError: { message } }) });
    expect(noBookingForCart(http(400, "traveldesk.booking: Booking not found"))).toBe(true);
    expect(noBookingForCart(http(400, "Booking not found "))).toBe(true);
    expect(noBookingForCart(http(404, "Booking not found"))).toBe(false);
    expect(noBookingForCart(http(400, "Booking not found, try later"))).toBe(false);
    expect(noBookingForCart(http(400))).toBe(false);
    expect(noBookingForCart({ kind: "timeout" })).toBe(false);
  });
});
