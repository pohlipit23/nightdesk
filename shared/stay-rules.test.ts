import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FIELD_ERROR_KEY_PATTERN } from "./errors";
import { FieldErrorsSchema } from "./schemas/errors-body";
import {
  FIELD_TYPES,
  FieldsResponseSchema,
  PriceChangeSchema,
  StayViewSchema,
  type FieldDef,
  type FieldType,
  type StayRoom,
  type Traveler,
} from "./schemas/stay";
import {
  KNOWN_FIELDS,
  MESSAGES,
  PARTY_MISMATCH_KEY,
  autocompleteFor,
  contactEmailFields,
  offerFitsSearch,
  expectedTravelers,
  isEnvelopeErrorKey,
  latestTodayIso,
  leadFields,
  leadIndex,
  leadLines,
  limitFieldErrors,
  validateContact,
  validateTravelers,
  validateValue,
} from "./stay-rules";
import { sampleStayView } from "./testing/stay-view";

const TODAY = "2026-11-20";
const ctx = { todayIso: TODAY };

function field(over: Partial<FieldDef> & Pick<FieldDef, "key">): FieldDef {
  return { label: "Label", scope: "traveler", required: true, type: "text", ...over };
}

const given = field({ key: "first_name", label: "Given name", maxLength: 60 });
const email = field({ key: "email", label: "Email address", type: "email", scope: "contact", maxLength: 254 });
const phone = field({ key: "phone", label: "Phone number", type: "tel", scope: "contact", maxLength: 20 });
const title = field({ key: "title", label: "Title", type: "select", options: [{ value: "Mr", label: "Mr" }, { value: "Ms", label: "Ms" }] });
const dob = field({ key: "birthday", label: "Date of birth", type: "date", required: false });
const loyalty = field({ key: "loyalty_ref", label: "Loyalty ref", type: "number", required: false });

const EMAIL_254 = `${"l".repeat(64)}@${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(61)}`;
const EMAIL_255 = `${"l".repeat(64)}@${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(62)}`;

describe("validateValue", () => {
  it("requires a non-empty value after trimming, and lets an empty optional field pass", () => {
    expect(validateValue(given, "   ")).toBe("Given name - enter this detail.");
    expect(validateValue(dob, "  ")).toBeNull();
  });

  it("keeps names to 1 to 60 characters", () => {
    expect(validateValue(given, "a".repeat(60))).toBeNull();
    expect(validateValue(given, ` ${"a".repeat(60)} `)).toBeNull();
    expect(validateValue(given, "a".repeat(61))).toBe("Given name - use 1 to 60 characters.");
  });

  it("checks the email pattern and the 254 limit", () => {
    expect(EMAIL_254).toHaveLength(254);
    expect(validateValue(email, "ada.lovelace+desk@example.test")).toBeNull();
    expect(validateValue(email, EMAIL_254)).toBeNull();
    expect(validateValue(email, EMAIL_255)).toBe("Enter a valid email address");
    for (const bad of ["no-at-sign", "two@@example.test", "a@nodot", "a@-dash.test", "a b@example.test", `${"l".repeat(65)}@example.test`]) {
      expect(validateValue(email, bad)).toBe("Enter a valid email address");
    }
  });

  it("accepts 7 to 15 digits with an optional leading plus, ignoring spaces and hyphens", () => {
    expect(validateValue(phone, "1234567")).toBeNull();
    expect(validateValue(phone, "+44 7700-900 123")).toBeNull();
    expect(validateValue(phone, "123456789012345")).toBeNull();
    for (const bad of ["123456", "1234567890123456", "12+34567", "(0)1234567", "phone", "123\n4567", "123\t4567"]) {
      expect(validateValue(phone, bad)).toBe("Phone number - use 7 to 15 digits, with + for the country code if you like.");
    }
  });

  it("accepts only listed options for a select", () => {
    expect(validateValue(title, "Ms")).toBeNull();
    expect(validateValue(title, "Lord")).toBe("Title - choose one from the list.");
  });

  it("accepts real ISO dates that are not in the future", () => {
    expect(validateValue(dob, "1990-04-21", ctx)).toBeNull();
    expect(validateValue(dob, TODAY, ctx)).toBeNull();
    expect(validateValue(dob, "2026-11-21", ctx)).toBe("Date of birth - enter a date like 1990-04-21.");
    expect(validateValue(dob, "1990-02-30", ctx)).toBe("Date of birth - enter a date like 1990-04-21.");
    expect(validateValue(dob, "21/04/1990", ctx)).toBe("Date of birth - enter a date like 1990-04-21.");
    expect(validateValue(dob, "2999-01-01")).toBeNull();
  });

  it("checks numbers and maxLength", () => {
    expect(validateValue(loyalty, "12.5")).toBeNull();
    expect(validateValue(loyalty, "twelve")).toBe("Loyalty ref - enter a number.");
    const postcode = field({ key: "postcode", label: "Postcode", maxLength: 16 });
    expect(validateValue(postcode, "x".repeat(16))).toBeNull();
    expect(validateValue(postcode, "x".repeat(17))).toBe("Postcode - use at most 16 characters.");
    const open = field({ key: "seat_pref", label: "Seat" });
    expect(validateValue(open, "x".repeat(254))).toBeNull();
    expect(validateValue(open, "x".repeat(255))).toBe("Seat - use at most 254 characters.");
    expect(validateValue(field({ key: "title", label: "Title", type: "select" }), "Mr")).toBe("Title - choose one from the list.");
  });

  it("uses the latest calendar date in use anywhere for the Worker", () => {
    expect(latestTodayIso(Date.UTC(2026, 10, 20, 9, 59))).toBe("2026-11-20");
    expect(latestTodayIso(Date.UTC(2026, 10, 20, 10, 0))).toBe("2026-11-21");
  });
});

describe("known fields", () => {
  it("gives the autocomplete tokens of R06.4.2", () => {
    expect(autocompleteFor("first_name")).toBe("given-name");
    expect(autocompleteFor("family_name")).toBe("family-name");
    expect(autocompleteFor("email")).toBe("email");
    expect(autocompleteFor("phone")).toBe("tel");
    expect(autocompleteFor("country_code")).toBe("country");
    expect(autocompleteFor("address")).toBe("street-address");
    expect(autocompleteFor("postcode")).toBe("postal-code");
    expect(autocompleteFor("loyalty_ref")).toBeUndefined();
    expect(autocompleteFor("constructor")).toBeUndefined();
    expect(KNOWN_FIELDS.title?.options?.map((o) => o.value)).toEqual(["Mr", "Ms", "Mrs", "Dr"]);
  });
});

describe("travelers", () => {
  const search = { rooms: [{ adults: 2, children: [7] }, { adults: 1, children: [] }] };
  const offerRooms = [{ idx: 3 }, { idx: 5 }];
  const fields = [given, field({ key: "last_name", label: "Family name" }), email];

  // The lead guest written, every other guest bare, as the Ledger sends them (amended 2026-11-21, owner UAT).
  function signed(travelers: readonly Traveler[], rooms: readonly { idx: number }[] = offerRooms): Traveler[] {
    const lead = leadIndex(travelers, rooms);
    const named: Record<string, string> = { first_name: "Ada", last_name: "Byron" };
    return travelers.map((t, i) => ({ ...t, values: i === lead ? named : {} }));
  }
  function filled(): Traveler[] {
    return signed(expectedTravelers(search, offerRooms));
  }

  it("builds one traveler per adult and child, room by offer idx, children with their ages", () => {
    expect(expectedTravelers(search, offerRooms)).toEqual([
      { room: 3, type: "adult", values: {} },
      { room: 3, type: "adult", values: {} },
      { room: 3, type: "child", age: 7, values: {} },
      { room: 5, type: "adult", values: {} },
    ]);
  });

  it("accepts a filled party and applies only traveler fields", () => {
    expect(validateTravelers(fields, filled(), search, offerRooms, ctx)).toEqual({});
  });

  it("reports each invalid value as t<i>.<key>: the lead guest's lines are required, other guests carry nothing", () => {
    const travelers = filled();
    travelers[0] = { ...travelers[0]!, values: { last_name: "a".repeat(61) } };
    travelers[3] = { ...travelers[3]!, values: { first_name: "Bram" } };
    expect(validateTravelers(fields, travelers, search, offerRooms)).toEqual({
      "t0.first_name": "Given name - enter this detail.",
      "t0.last_name": "Family name - use 1 to 60 characters.",
      "t3.first_name": MESSAGES.unknownKey(),
    });
  });

  it("requires the lead lines whatever the partner's importance says, and asks for no other key", () => {
    const advisory = [field({ key: "first_name", label: "Given name", required: false }), field({ key: "nationality", label: "Nationality" })];
    const lead = expectedTravelers(search, offerRooms);
    expect(validateTravelers(advisory, lead, search, offerRooms)).toEqual({ "t0.first_name": "Given name - enter this detail." });
    lead[0] = { ...lead[0]!, values: { first_name: "Ada", nationality: "GB" } };
    expect(validateTravelers(advisory, lead, search, offerRooms)).toEqual({ "t0.nationality": MESSAGES.unknownKey() });
  });

  it("names the first adult of the first booked room the lead guest", () => {
    expect(leadIndex(expectedTravelers(search, offerRooms), offerRooms)).toBe(0);
    const reordered = [...expectedTravelers(search, offerRooms)].reverse();
    expect(leadIndex(reordered, offerRooms)).toBe(2);
    expect(leadIndex([{ room: 1, type: "child" }, { room: 1, type: "adult" }], [])).toBe(1);
  });

  it("rejects a child age that differs from the search", () => {
    const travelers = filled();
    travelers[2] = { ...travelers[2]!, age: 8 };
    expect(validateTravelers(fields, travelers, search, offerRooms)).toEqual({ "t2.age": MESSAGES.childAge() });
  });

  it("rejects keys that are not traveler fields, reserved envelope keys included", () => {
    const travelers = filled();
    travelers[0] = { ...travelers[0]!, values: { first_name: "Ada", last_name: "Byron", email: "a@b.test", room: "1" } };
    const out = validateTravelers(fields, travelers, search, offerRooms);
    expect(Object.keys(out).sort()).toEqual(["t0.email", "t0.room"]);
  });

  it.each([
    ["one guest missing", (t: Traveler[]) => t.slice(1)],
    ["one guest too many", (t: Traveler[]) => [...t, { room: 5, type: "adult" as const, values: {} }]],
    ["a room that is not in the offer", (t: Traveler[]) => t.map((x, i) => (i === 3 ? { ...x, room: 9 } : x))],
    ["guests moved between rooms", (t: Traveler[]) => t.map((x, i) => (i === 1 ? { ...x, room: 5 } : x))],
    ["a child sent as an adult", (t: Traveler[]) => t.map((x, i) => (i === 2 ? { room: x.room, type: "adult" as const, values: x.values } : x))],
    ["an adult with an age", (t: Traveler[]) => t.map((x, i) => (i === 0 ? { ...x, age: 30 } : x))],
  ])("answers one form-level message for %s", (_name, mutate) => {
    expect(validateTravelers(fields, mutate(filled()), search, offerRooms)).toEqual({ [PARTY_MISMATCH_KEY]: MESSAGES.party() });
    expect(isEnvelopeErrorKey(PARTY_MISMATCH_KEY)).toBe(true);
    expect(isEnvelopeErrorKey("t0.first_name")).toBe(false);
  });

  it("accepts the party in any order and children's ages in any order within their room", () => {
    const twins = { rooms: [{ adults: 1, children: [4, 9] }] };
    const offer = [{ idx: 2 }];
    const party: Traveler[] = [
      { room: 2, type: "child", age: 9, values: {} },
      { room: 2, type: "adult", values: { first_name: "Ada", last_name: "Byron" } },
      { room: 2, type: "child", age: 4, values: {} },
    ];
    expect(validateTravelers(fields, party, twins, offer)).toEqual({});
    const reversed = signed([...expectedTravelers(search, offerRooms)].reverse());
    expect(validateTravelers(fields, reversed, search, offerRooms)).toEqual({});
    const wrong = party.map((t, i) => (i === 2 ? { ...t, age: 9 } : t));
    expect(validateTravelers(fields, wrong, twins, offer)).toEqual({ "t2.age": MESSAGES.childAge() });
  });

  it("answers the party message when two searched rooms share one offer room index", () => {
    const travelers = filled().map((t) => ({ ...t, room: 3 }));
    expect(validateTravelers(fields, travelers, search, [{ idx: 3 }, { idx: 3 }])).toEqual({ [PARTY_MISMATCH_KEY]: MESSAGES.party() });
    expect(isEnvelopeErrorKey("c.age")).toBe(false);
    expect(isEnvelopeErrorKey("t12.age")).toBe(true);
  });

  it("answers the party message when the offer has fewer rooms than the search", () => {
    const travelers = filled();
    expect(validateTravelers(fields, travelers, search, [{ idx: 3 }])).toEqual({ [PARTY_MISMATCH_KEY]: MESSAGES.party() });
    expect(validateTravelers(fields, travelers, search, [{ idx: 3 }, { idx: 5 }, { idx: 7 }])).toEqual({ [PARTY_MISMATCH_KEY]: MESSAGES.party() });
    expect(offerFitsSearch(search, offerRooms)).toBe(true);
    expect(offerFitsSearch(search, [{ idx: 3 }, { idx: 3 }])).toBe(false);
  });
});

describe("field list contract", () => {
  const ok = { fields: [given, email, title] };
  it("accepts a completable list", () => {
    expect(FieldsResponseSchema.safeParse(ok).success).toBe(true);
  });
  it.each([
    ["a repeated key in one scope", { fields: [given, given] }],
    ["a traveler field named after an envelope key", { fields: [field({ key: "room" })] }],
    ["a select with no options", { fields: [field({ key: "title", type: "select" })] }],
    ["a select whose only option is longer than its limit", { fields: [field({ key: "title", type: "select", maxLength: 1, options: [{ value: "Mr", label: "Mr" }] })] }],
    ["an option value with outer spaces", { fields: [field({ key: "title", type: "select", options: [{ value: " Mr", label: "Mr" }] })] }],
    ["41 fields in one scope", { fields: Array.from({ length: 41 }, (_, i) => field({ key: `k${i}`, required: false })) }],
  ])("rejects %s", (_name, list) => {
    expect(FieldsResponseSchema.safeParse(list).success).toBe(false);
  });
  it("allows the same key once per scope", () => {
    expect(FieldsResponseSchema.safeParse({ fields: [given, { ...given, scope: "contact" }] }).success).toBe(true);
  });
  it("refuses a price change across currencies", () => {
    const base = { previous: { amount: 1, currency: "USD" }, current: { amount: 2, currency: "USD" }, resumeTo: "held" };
    expect(PriceChangeSchema.safeParse(base).success).toBe(true);
    expect(PriceChangeSchema.safeParse({ ...base, current: { amount: 2, currency: "EUR" } }).success).toBe(false);
  });
});

describe("contact", () => {
  it("validates the lead lines' contact keys only, keyed c.<key>", () => {
    const fields = [given, email, phone, field({ key: "first_name", label: "Given name", scope: "contact", required: false })];
    expect(validateContact(fields, { values: { email: "ada@example.test", first_name: "Ada" } })).toEqual({});
    // The phone is listed by the partner but not asked for: it is never accepted or sent.
    expect(validateContact(fields, { values: { email: "nope", phone: "+44 7700 900123" } })).toEqual({
      "c.email": "Enter a valid email address",
      "c.first_name": "Given name - enter this detail.",
      "c.phone": MESSAGES.unknownKey(),
    });
  });

  it("caps field errors at 50 and keeps their order", () => {
    const many = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`t${i}.first_name`, "m"]));
    const capped = limitFieldErrors(many);
    expect(Object.keys(capped)).toHaveLength(50);
    expect(Object.keys(capped)[0]).toBe("t0.first_name");
    expect(FieldErrorsSchema.safeParse(capped).success).toBe(true);
    expect(FieldErrorsSchema.safeParse(many).success).toBe(false);
  });
});

// Generators shared by the properties.

const KEY_POOL = ["first_name", "last_name", "title", "email", "phone", "nationality", "birthday", "postcode", "loyalty_ref", "seat_pref"];

function fieldArb(scope: FieldDef["scope"]): fc.Arbitrary<FieldDef[]> {
  const one = (key: string) =>
    fc
      .record({
        type: fc.constantFrom<FieldType>(...FIELD_TYPES),
        required: fc.boolean(),
        maxLength: fc.option(fc.integer({ min: 1, max: 254 }), { nil: undefined }),
        label: fc.constantFrom("Given name", "Email address", "Phone", "Postcode", "Code"),
      })
      .map(({ type, required, maxLength, label }): FieldDef => ({
        key,
        label,
        scope,
        required,
        type,
        ...(maxLength === undefined ? {} : { maxLength }),
        ...(type === "select" ? { options: [{ value: "Mr", label: "Mr" }, { value: "Dr", label: "Dr" }] } : {}),
      }));
  return fc.uniqueArray(fc.constantFrom(...KEY_POOL), { minLength: 1, maxLength: 6 }).chain((keys) => fc.tuple(...keys.map(one)));
}

// Inputs around every boundary of the rules, plus anything at all.
const boundaryValue = fc.oneof(
  fc.constantFrom("", "   ", "a", "a".repeat(60), "a".repeat(61), ` ${"a".repeat(60)} `, "x".repeat(254), "x".repeat(255)),
  fc.constantFrom(EMAIL_254, EMAIL_255, "ada@example.test", "ada@example", "@example.test"),
  fc.constantFrom("123456", "1234567", "+123456789012345", "1234567890123456", "+44 7700-900 123", "12 34"),
  fc.constantFrom("1990-04-21", TODAY, "2026-11-21", "1990-02-30", "Mr", "Dr", "Lord", "12", "-3.5", "1e5"),
  fc.string({ maxLength: 80 }),
);

const roomArb: fc.Arbitrary<StayRoom> = fc.record({
  adults: fc.integer({ min: 1, max: 3 }),
  children: fc.array(fc.integer({ min: 0, max: 17 }), { maxLength: 2 }),
});

describe("contact email", () => {
  it("names the contact field typed email first, else a key that names an address, never one about email", () => {
    const key = (fields: FieldDef[]) => contactEmailFields(fields)[0]?.key ?? null;
    expect(key([given, email, phone])).toBe("email");
    const optIn = field({ key: "email_opt_in", scope: "contact" });
    const address = field({ key: "email_address", scope: "contact" });
    const mailbox = field({ key: "mailbox", scope: "contact", type: "email" });
    expect(key([optIn, address, mailbox])).toBe("mailbox");
    expect(key([optIn, address])).toBe("email_address");
    for (const k of ["contact_email", "emailaddress", "contact_emailaddress", "e_mail", "contactemail", "bookingemail"]) {
      expect(key([optIn, field({ key: k, scope: "contact" })])).toBe(k);
    }
    for (const k of ["email_opt_in", "emails_ok", "email_address_confirmed"]) expect(key([field({ key: k, scope: "contact" })])).toBeNull();
    // Every keyed candidate when none is typed, the contact's own names first, so a blank one can be passed over.
    const alternate = field({ key: "alternate_email", scope: "contact", required: false });
    expect(contactEmailFields([optIn, alternate, address]).map((f) => f.key)).toEqual(["email_address", "alternate_email"]);
    // A traveler field is never the booking contact's address.
    expect(key([field({ key: "email", type: "email", scope: "traveler" })])).toBeNull();
  });
  it("the view's contactEmail is one of the saved contact values", () => {
    const view = sampleStayView({ state: "contact_saved", contact: { values: { email: "ada@example.test" } } });
    expect(StayViewSchema.safeParse({ ...view, contactEmail: "ada@example.test" }).success).toBe(true);
    expect(StayViewSchema.safeParse({ ...view, contactEmail: null }).success).toBe(true);
    expect(StayViewSchema.safeParse({ ...view, contactEmail: "bram@example.test" }).success).toBe(false);
    expect(StayViewSchema.safeParse({ ...view, contact: null, contactEmail: "ada@example.test" }).success).toBe(false);
    expect(StayViewSchema.safeParse({ ...view, contactEmail: "" }).success).toBe(false);
    const withoutKey: Partial<typeof view> = { ...view };
    delete withoutKey.contactEmail;
    expect(StayViewSchema.safeParse(withoutKey).success).toBe(false);
  });
});

describe("properties", () => {
  // Feature: guest-ledger-and-payment-page, Property 9: Client validation and server validation agree on validity
  it("P06.9 the Ledger's per-field check and the server's list check agree on every field and on overall validity", () => {
    fc.assert(
      fc.property(
        fieldArb("traveler"),
        fieldArb("contact"),
        fc.array(roomArb, { minLength: 1, maxLength: 3 }),
        fc.uniqueArray(fc.integer({ min: 0, max: 20 }), { minLength: 3, maxLength: 3 }),
        fc.array(boundaryValue, { minLength: 60, maxLength: 60 }),
        (travelerFields, contactFields, rooms, idxs, pool) => {
          let n = 0;
          const next = () => pool[n++ % pool.length] ?? "";
          const search = { rooms };
          const offerRooms = idxs.slice(0, rooms.length).map((idx) => ({ idx }));
          const all = [...travelerFields, ...contactFields];
          const lines = leadLines(all);
          const party = expectedTravelers(search, offerRooms);
          const lead = leadIndex(party, offerRooms);
          // As the Ledger sends them (amended 2026-11-21, owner UAT): each lead line's value under every key it
          // writes, and every other guest bare.
          const lineValues = lines.map(() => next());
          const written = (scope: FieldDef["scope"]) =>
            Object.fromEntries(lines.flatMap((l, j) => l.targets.filter((t) => t.scope === scope).map((t) => [t.key, lineValues[j] ?? ""])));
          const travelers = party.map((t, i) => ({ ...t, values: i === lead ? written("traveler") : {} }));
          const contact = { values: written("contact") };

          // Ledger path: one line at a time, as on blur, its message under every key the line writes.
          const ledger: Record<string, string> = {};
          lines.forEach((l, j) => {
            const m = validateValue(l.field, lineValues[j] ?? "", ctx);
            if (m !== null) for (const t of l.targets) ledger[t.scope === "traveler" ? `t${lead}.${t.key}` : `c.${t.key}`] = m;
          });
          // Every line is required and writes only keys the partner lists, in at most four lines.
          expect(lines.every((l) => l.field.required && l.targets.every((t) => all.some((f) => f.scope === t.scope && f.key === t.key)))).toBe(true);
          expect(lines.length).toBeLessThanOrEqual(4);

          // Server path: the whole list, as before the partner call.
          const server = { ...validateTravelers(all, travelers, search, offerRooms, ctx), ...validateContact(all, contact, ctx) };

          expect(server).toEqual(ledger);
          expect(Object.keys(server).length === 0).toBe(Object.keys(ledger).length === 0);
          for (const key of Object.keys(server)) expect(key).toMatch(FIELD_ERROR_KEY_PATTERN);
        },
      ),
      { numRuns: 300 },
    );
  });

  // Characters that appear in no label and no message template, so any overlap could only come from the value.
  const FOREIGN = [..."#~^|<>{}[]`æøЖ中אΩ"];
  const foreign = (min: number, max: number) => fc.array(fc.constantFrom(...FOREIGN), { minLength: min, maxLength: max }).map((c) => c.join(""));

  function possibleMessages(f: FieldDef): string[] {
    return [
      MESSAGES.required(f.label),
      MESSAGES.name(f.label),
      MESSAGES.email(),
      MESSAGES.tel(f.label),
      MESSAGES.select(f.label),
      MESSAGES.date(f.label),
      MESSAGES.number(f.label),
      MESSAGES.maxLength(f.label, Math.min(f.maxLength ?? 254, 254)),
    ];
  }

  // Feature: guest-ledger-and-payment-page, Property 13: Validation messages never contain a submitted value (message part)
  it("P06.13 a failing value never appears in its message: no 3-character substring of it, and the message comes from the fixed table", () => {
    const failing = fc.oneof(
      // name rule: too long
      fc.tuple(fc.constant(field({ key: "first_name", label: "Given name" })), foreign(61, 120)),
      // email, tel, select, date, number rules
      fc.tuple(fc.constantFrom<FieldType>("email", "tel", "select", "date", "number"), foreign(3, 200)).map(
        ([type, v]) =>
          [field({ key: "some_code", label: "Code", type, ...(type === "select" ? { options: [{ value: "Mr", label: "Mr" }] } : {}) }), v] as const,
      ),
      // maxLength rule on a text field
      fc.integer({ min: 1, max: 40 }).chain((max) => fc.tuple(fc.constant(field({ key: "postcode", label: "Postcode", maxLength: max })), foreign(max + 1, max + 60))),
    );
    fc.assert(
      fc.property(failing, ([f, value]) => {
        const message = validateValue(f, value, ctx);
        expect(message).not.toBeNull();
        expect(possibleMessages(f)).toContain(message);
        for (let i = 0; i + 3 <= value.length; i += 1) expect(message).not.toContain(value.slice(i, i + 3));
        // A key no lead line writes is not asked for (amended 2026-11-21): the Worker answers the fixed unknown-key line.
        const asked = leadFields([f], "traveler").length > 0;
        const travelers = { [`t0.${f.key}`]: asked ? message : MESSAGES.unknownKey() };
        const server = f.scope === "traveler" ? validateTravelers([f], [{ room: 0, type: "adult", values: { [f.key]: value } }], { rooms: [{ adults: 1, children: [] }] }, [{ idx: 0 }], ctx) : {};
        expect(server).toEqual(travelers);
        for (const m of Object.values(server)) for (let i = 0; i + 3 <= value.length; i += 1) expect(m).not.toContain(value.slice(i, i + 3));
      }),
      { numRuns: 300 },
    );
  });

  it("P06.13 any value, failing or not, yields either null or a message from the fixed table", () => {
    fc.assert(
      fc.property(fieldArb("contact"), fc.array(boundaryValue, { minLength: 6, maxLength: 6 }), (fields, values) => {
        fields.forEach((f, i) => {
          const m = validateValue(f, values[i] ?? "", ctx);
          if (m !== null) expect(possibleMessages(f)).toContain(m);
        });
      }),
      { numRuns: 200 },
    );
  });
});
