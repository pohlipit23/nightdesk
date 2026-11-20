import { describe, expect, it } from "vitest";
import { expectedTravelers, PARTY_MISMATCH_KEY } from "../../../shared/stay-rules";
import { sampleStayView } from "../../../shared/testing/stay-view";
import { ledgerTestFields } from "../../components/stay/stay-test-utils";
import {
  contactOf,
  createLedgerForm,
  firstInvalid,
  hasErrors,
  inWritingOrder,
  isDirty,
  isGood,
  ledgerReducer,
  localTodayIso,
  travelersOf,
  type LedgerForm,
  type Party,
} from "./ledger-form";

const TEST_FIELDS = ledgerTestFields();

const view = sampleStayView();
const party: Party = { search: view.search, offerRooms: view.offer.rooms };
const ctx = { todayIso: "2026-11-20" };

function fresh(over: Partial<Parameters<typeof createLedgerForm>[2]> = {}): LedgerForm {
  return createLedgerForm(TEST_FIELDS, expectedTravelers(view.search, view.offer.rooms), { state: "held", travelers: null, contact: null, ...over });
}

function type(form: LedgerForm, values: Record<string, string>): LedgerForm {
  return Object.entries(values).reduce((f, [key, value]) => ledgerReducer(f, { type: "change", key, value, ctx }), form);
}

describe("createLedgerForm", () => {
  it("has one line per traveler field per guest, then the contact lines, in page order", () => {
    const form = fresh();
    expect(form.inputs.map((i) => i.key)).toEqual([
      "t0.title",
      "t0.first_name",
      "t0.last_name",
      "t1.title",
      "t1.first_name",
      "t1.last_name",
      "c.first_name",
      "c.last_name",
      "c.email",
      "c.phone",
    ]);
    expect(form.saved).toEqual({ travelers: null, contact: null });
  });

  it("fills saved lines from the view and counts them as saved", () => {
    const travelers = expectedTravelers(view.search, view.offer.rooms).map((t, i) => ({ ...t, values: { title: "Ms", first_name: `A${i}`, last_name: "B" } }));
    const form = fresh({ state: "contact_saved", travelers, contact: { values: { first_name: "A", last_name: "B", email: "a@b.test" } } });
    expect(form.values["t1.first_name"]).toBe("A1");
    expect(form.values["c.email"]).toBe("a@b.test");
    expect(isDirty(form, "travelers")).toBe(false);
    expect(isDirty(form, "contact")).toBe(false);
    expect(isDirty(type(form, { "c.email": "c@d.test" }), "contact")).toBe(true);
  });
});

describe("ledgerReducer", () => {
  it("validates a line on blur, then keeps its message in step with typing", () => {
    let form = ledgerReducer(fresh(), { type: "blur", key: "c.email", ctx });
    expect(form.errors["c.email"]).toBe("Email address - enter this detail.");
    form = type(form, { "c.email": "nope" });
    expect(form.errors["c.email"]).toBe("Enter a valid email address");
    form = type(form, { "c.email": "ada@example.test" });
    expect(form.errors["c.email"]).toBeUndefined();
  });

  it("leaves an untouched line alone while it is typed", () => {
    expect(type(fresh(), { "t0.first_name": "" }).errors).toEqual({});
  });

  it("on submit marks every line of the section and names the first invalid one", () => {
    const form = ledgerReducer(type(fresh(), { "t0.title": "Ms", "t0.first_name": "Ada" }), { type: "submit", section: "travelers", ctx, party });
    expect(firstInvalid(form, "travelers")).toBe("t0.last_name");
    expect(form.errors["c.email"]).toBeUndefined();
    expect(hasErrors(form, "travelers")).toBe(true);
  });

  it("puts a party mismatch at section level", () => {
    const bad: Party = { search: view.search, offerRooms: [] };
    const form = ledgerReducer(fresh(), { type: "submit", section: "travelers", ctx, party: bad });
    expect(form.sectionErrors.travelers).toBe("The guests do not match this booking. Reload the page.");
    expect(firstInvalid(form, "travelers")).toBeNull();
  });

  it("maps server field errors onto lines, and envelope or unknown keys to the section", () => {
    let form = ledgerReducer(fresh(), {
      type: "serverErrors",
      section: "contact",
      fields: { "c.email": "Enter a valid email address" },
      fallback: "rejected",
    });
    expect(form.errors["c.email"]).toBe("Enter a valid email address");
    expect(form.sectionErrors.contact).toBeNull();
    form = ledgerReducer(form, { type: "serverErrors", section: "travelers", fields: { [PARTY_MISMATCH_KEY]: "mismatch" }, fallback: "rejected" });
    expect(form.sectionErrors.travelers).toBe("mismatch");
    form = ledgerReducer(form, { type: "serverErrors", section: "contact", fields: {}, fallback: "rejected" });
    expect(form.sectionErrors.contact).toBe("rejected");
    expect(form.errors["c.email"]).toBeUndefined();
  });

  it("records a saved section and clears its messages", () => {
    let form = ledgerReducer(fresh(), { type: "formError", section: "contact", message: "x" });
    form = type(form, { "c.first_name": "Ada" });
    form = ledgerReducer(form, { type: "saved", section: "contact" });
    expect(form.sectionErrors.contact).toBeNull();
    expect(isDirty(form, "contact")).toBe(false);
  });
});

describe("payloads", () => {
  it("sends trimmed, non-empty values on the right envelopes", () => {
    const form = type(fresh(), { "t0.first_name": "  Ada ", "t0.last_name": "", "c.email": " a@b.test " });
    const travelers = travelersOf(form);
    expect(travelers[0]).toEqual({ room: 0, type: "adult", values: { first_name: "Ada" } });
    expect(travelers[1]?.values).toEqual({});
    expect(contactOf(form)).toEqual({ values: { email: "a@b.test" } });
  });
});

describe("helpers", () => {
  it("calls a line good only when it holds an accepted value", () => {
    const email = TEST_FIELDS.find((f) => f.key === "email");
    if (!email) throw new Error("fixture");
    expect(isGood(email, "")).toBe(false);
    expect(isGood(email, "x")).toBe(false);
    expect(isGood(email, "a@b.test")).toBe(true);
  });

  it("gives the local calendar date", () => {
    expect(localTodayIso(new Date(2026, 0, 5, 23, 30).getTime())).toBe("2026-01-05");
  });
});

describe("inWritingOrder", () => {
  it("puts title and name before birth and country, and keeps unknown keys in partner order after them", () => {
    const f = (key: string) => ({ key, label: key, scope: "traveler" as const, required: false, type: "text" as const });
    const order = inWritingOrder([f("zz_b"), f("birthday"), f("title"), f("zz_a"), f("last_name"), f("nationality"), f("first_name")]).map((x) => x.key);
    expect(order).toEqual(["title", "first_name", "last_name", "birthday", "nationality", "zz_b", "zz_a"]);
  });
});
