import { describe, expect, it } from "vitest";
import type { FieldDef } from "../../shared/schemas/stay";
import { contactEmail, fieldKeys, fieldsFor, pickValues, requiredKeys } from "./fields";

const fields: FieldDef[] = [
  { key: "title", label: "Title", scope: "traveler", required: true, type: "select", options: [{ value: "Mx", label: "Mx" }] },
  { key: "first_name", label: "Given name", scope: "traveler", required: true, type: "text" },
  { key: "nationality", label: "Country", scope: "traveler", required: false, type: "select", options: [{ value: "GB", label: "United Kingdom" }] },
  { key: "room", label: "Room", scope: "traveler", required: true, type: "text" },
  { key: "email", label: "Email address", scope: "contact", required: true, type: "email" },
  { key: "room", label: "Room", scope: "contact", required: false, type: "text" },
];

describe("field helpers", () => {
  it("splits by scope and never lists a traveler envelope key", () => {
    expect(fieldsFor(fields, "traveler").map((f) => f.key)).toEqual(["title", "first_name", "nationality"]);
    expect(fieldKeys(fields, "contact")).toEqual(["email", "room"]);
    expect(requiredKeys(fields, "traveler")).toEqual(["title", "first_name"]);
    expect(requiredKeys(fields, "contact")).toEqual(["email"]);
  });

  it("picks stored keys only, trimmed, without empty values", () => {
    expect(pickValues({ title: " Mx ", first_name: "  ", nationality: "GB", room: "4", extra: "x" }, fields, "traveler")).toEqual({
      title: "Mx",
      nationality: "GB",
    });
    expect(pickValues({ email: "a@b.cd", room: "2" }, fields, "contact")).toEqual({ email: "a@b.cd", room: "2" });
    const proto = Object.create({ email: "inherited@b.cd" }) as Record<string, string>;
    expect(pickValues(proto, fields, "contact")).toEqual({});
  });

  it("resolves the contact email from the field typed email, else the key that names an address", () => {
    expect(contactEmail(fields, { values: { email: "ada@example.test", room: "2" } })).toBe("ada@example.test");
    // A partner key typed email by its data_type wins over any key that only says email.
    const typed: FieldDef[] = [
      { key: "email_opt_in", label: "Email opt in", scope: "contact", required: false, type: "text" },
      { key: "booking_email", label: "Booking email", scope: "contact", required: false, type: "text" },
      { key: "mailbox", label: "Mailbox", scope: "contact", required: true, type: "email" },
    ];
    expect(contactEmail(typed, { values: { email_opt_in: "yes", booking_email: "bram@example.test", mailbox: "ada@example.test" } })).toBe(
      "ada@example.test",
    );
    // No field typed email: a key that names an address, never one about email.
    const keyed = typed.slice(0, 2);
    expect(contactEmail(keyed, { values: { email_opt_in: "yes", booking_email: "bram@example.test" } })).toBe("bram@example.test");
    expect(contactEmail(keyed.slice(0, 1), { values: { email_opt_in: "ada@example.test" } })).toBeNull();
    // A text field keyed as email that holds no address gives none; one the strict rule would refuse still shows.
    expect(contactEmail(keyed, { values: { booking_email: "not an address" } })).toBeNull();
    expect(contactEmail(keyed, { values: { booking_email: "o'connor@example.test" } })).toBe("o'connor@example.test");
    const joined: FieldDef[] = [{ key: "emailaddress", label: "Email", scope: "contact", required: true, type: "text" }];
    expect(contactEmail(joined, { values: { emailaddress: "ada@example.test" } })).toBe("ada@example.test");
    const contactemail: FieldDef[] = [{ key: "contactemail", label: "Email", scope: "contact", required: true, type: "text" }];
    expect(contactEmail(contactemail, { values: { contactemail: "ada@example.test" } })).toBe("ada@example.test");
    // The contact's own key wins over another address listed before it; a blank one is passed over for the next.
    const two: FieldDef[] = [
      { key: "alternate_email", label: "Alternate email", scope: "contact", required: false, type: "text" },
      { key: "email_address", label: "Email address", scope: "contact", required: true, type: "text" },
    ];
    expect(contactEmail(two, { values: { email_address: "ada@example.test" } })).toBe("ada@example.test");
    expect(contactEmail(two, { values: { alternate_email: "bram@example.test", email_address: "ada@example.test" } })).toBe("ada@example.test");
    expect(contactEmail(two, { values: { alternate_email: "bram@example.test" } })).toBe("bram@example.test");
    // Two typed keys: the contact's own first, and an earlier save that filled only the other still shows (2026-11-21).
    const typedTwo: FieldDef[] = two.map((f) => ({ ...f, type: "email" }));
    expect(contactEmail(typedTwo, { values: { alternate_email: "bram@example.test", email_address: "ada@example.test" } })).toBe("ada@example.test");
    expect(contactEmail(typedTwo, { values: { alternate_email: "bram@example.test" } })).toBe("bram@example.test");
  });

  it("has no contact email before fields and contact exist, or when the value is missing", () => {
    expect(contactEmail(null, { values: { email: "ada@example.test" } })).toBeNull();
    expect(contactEmail(fields, null)).toBeNull();
    expect(contactEmail(fields, { values: { room: "2" } })).toBeNull();
    expect(contactEmail([fields[1] as FieldDef], { values: { first_name: "ada@example.test" } })).toBeNull();
  });
});