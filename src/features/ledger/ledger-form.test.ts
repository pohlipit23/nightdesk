import { describe, expect, it } from "vitest";
import type { FieldDef } from "../../../shared/schemas/stay";
import { expectedTravelers, PARTY_MISMATCH_KEY, validateContact, validateTravelers } from "../../../shared/stay-rules";
import { sampleStayView } from "../../../shared/testing/stay-view";
import { ledgerTestFields } from "../../components/stay/stay-test-utils";
import {
  contactOf,
  createLedgerForm,
  firstInvalid,
  hasErrors,
  inputForErrorKey,
  isDirty,
  isGood,
  ledgerReducer,
  localTodayIso,
  travelersOf,
  validateForm,
  type LedgerForm,
  type Party,
} from "./ledger-form";

const TEST_FIELDS = ledgerTestFields();

const view = sampleStayView();
const party: Party = { search: view.search, offerRooms: view.offer.rooms };
const ctx = { todayIso: "2026-11-20" };

function fresh(over: Partial<Parameters<typeof createLedgerForm>[2]> = {}, fields: readonly FieldDef[] = TEST_FIELDS): LedgerForm {
  return createLedgerForm(fields, expectedTravelers(view.search, view.offer.rooms), { state: "held", travelers: null, contact: null, offer: view.offer, ...over });
}

function type(form: LedgerForm, values: Record<string, string>): LedgerForm {
  return Object.entries(values).reduce((f, [key, value]) => ledgerReducer(f, { type: "change", key, value, ctx }), form);
}

const FILLED = { "lead.title": "Ms", "lead.given": "Ada", "lead.family": "Lantern", "lead.email": "ada@example.test" };

describe("createLedgerForm", () => {
  it("has the lead guest's four lines only, whatever else the partner lists", () => {
    const form = fresh();
    expect(form.inputs.map((i) => i.key)).toEqual(["lead.title", "lead.given", "lead.family", "lead.email"]);
    expect(form.inputs.map((i) => i.targets)).toEqual([
      [{ scope: "traveler", key: "title" }],
      [
        { scope: "traveler", key: "first_name" },
        { scope: "contact", key: "first_name" },
      ],
      [
        { scope: "traveler", key: "last_name" },
        { scope: "contact", key: "last_name" },
      ],
      [{ scope: "contact", key: "email" }],
    ]);
    expect(form.lead).toBe(0);
    expect(form.saved).toEqual({ travelers: null, contact: null });
  });

  it("fills saved lines from the lead traveler and the contact, and counts them as saved", () => {
    const travelers = expectedTravelers(view.search, view.offer.rooms).map((t, i) =>
      i === 0 ? { ...t, values: { title: "Ms", first_name: "Ada", last_name: "Lantern" } } : t,
    );
    const form = fresh({ state: "contact_saved", travelers, contact: { values: { first_name: "Ada", last_name: "Lantern", email: "a@b.test" } } });
    expect(form.values).toEqual({ "lead.title": "Ms", "lead.given": "Ada", "lead.family": "Lantern", "lead.email": "a@b.test" });
    expect(isDirty(form, "travelers")).toBe(false);
    expect(isDirty(form, "contact")).toBe(false);
    expect(isDirty(type(form, { "lead.email": "c@d.test" }), "contact")).toBe(true);
    expect(isDirty(type(form, { "lead.email": "c@d.test" }), "travelers")).toBe(false);
  });

  it("counts a saved contact that differs from what the lines would send as changed, so Continue resends it", () => {
    const travelers = expectedTravelers(view.search, view.offer.rooms).map((t, i) =>
      i === 0 ? { ...t, values: { title: "Ms", first_name: "Ada", last_name: "Lantern" } } : t,
    );
    const form = fresh({ state: "contact_saved", travelers, contact: { values: { first_name: "Grace", last_name: "Hopper", email: "a@b.test" } } });
    expect(form.values["lead.given"]).toBe("Ada");
    expect(isDirty(form, "travelers")).toBe(false);
    expect(isDirty(form, "contact")).toBe(true);
    // A key the ledger no longer writes, saved earlier on another guest, also counts as changed.
    const legacy = travelers.map((t, i) => (i === 1 ? { ...t, values: { first_name: "Bram" } } : t));
    expect(isDirty(fresh({ state: "travelers_saved", travelers: legacy }), "travelers")).toBe(true);
  });
});

describe("ledgerReducer", () => {
  it("validates a line on blur, then keeps its message in step with typing", () => {
    let form = ledgerReducer(fresh(), { type: "blur", key: "lead.email", ctx });
    expect(form.errors["lead.email"]).toBe("Email address - enter this detail.");
    form = type(form, { "lead.email": "nope" });
    expect(form.errors["lead.email"]).toBe("Enter a valid email address");
    form = type(form, { "lead.email": "ada@example.test" });
    expect(form.errors["lead.email"]).toBeUndefined();
  });

  it("leaves an untouched line alone while it is typed", () => {
    expect(type(fresh(), { "lead.given": "" }).errors).toEqual({});
  });

  it("on submit marks every line and names the first invalid one", () => {
    const form = ledgerReducer(type(fresh(), { "lead.title": "Ms", "lead.given": "Ada" }), { type: "submit", ctx, party });
    expect(firstInvalid(form)).toBe("lead.family");
    expect(Object.keys(form.errors)).toEqual(["lead.family", "lead.email"]);
    expect(hasErrors(form)).toBe(true);
    expect(hasErrors(ledgerReducer(type(fresh(), FILLED), { type: "submit", ctx, party }))).toBe(false);
  });

  it("puts a party mismatch on the whole block", () => {
    const bad: Party = { search: view.search, offerRooms: [] };
    const form = ledgerReducer(type(fresh(), FILLED), { type: "submit", ctx, party: bad });
    expect(form.formError).toBe("The guests do not match this booking. Reload the page.");
    expect(firstInvalid(form)).toBeNull();
  });

  it("maps server errors for the lead traveler and the contact onto the lines they came from", () => {
    const form = ledgerReducer(fresh(), {
      type: "serverErrors",
      fields: { "t0.first_name": "Given name - use 1 to 60 characters.", "c.email": "Enter a valid email address" },
      fallback: "rejected",
      unasked: "unasked",
    });
    expect(form.errors).toEqual({ "lead.given": "Given name - use 1 to 60 characters.", "lead.email": "Enter a valid email address" });
    expect(form.formError).toBeNull();
  });

  it("puts envelope keys, details the ledger does not ask for and an empty refusal on the block", () => {
    const base = fresh();
    const said = (fields: Record<string, string>) => ledgerReducer(base, { type: "serverErrors", fields, fallback: "rejected", unasked: "unasked" }).formError;
    expect(said({ [PARTY_MISMATCH_KEY]: "mismatch" })).toBe("mismatch");
    expect(said({ "c.postcode": "Postcode - enter this detail." })).toBe("unasked");
    expect(said({ "t1.first_name": "Given name - enter this detail." })).toBe("unasked");
    expect(said({})).toBe("rejected");
  });

  it("keeps a rejected value's message until the value changes", () => {
    let form = type(fresh(), { "lead.email": "ada@example.test" });
    form = ledgerReducer(form, { type: "serverErrors", fields: { "c.email": "Enter a valid email address" }, fallback: "r", unasked: "u" });
    form = ledgerReducer(form, { type: "blur", key: "lead.email", ctx });
    expect(form.errors["lead.email"]).toBe("Enter a valid email address");
    form = type(form, { "lead.email": "bram@example.test" });
    expect(form.errors["lead.email"]).toBeUndefined();
  });

  it("keeps an unchanged Worker refusal when the ledger's own check stops the send, and drops it when a send goes", () => {
    let form = type(fresh(), FILLED);
    form = ledgerReducer(form, { type: "serverErrors", fields: { "t0.first_name": "The booking system did not accept this detail." }, fallback: "r", unasked: "u" });
    form = ledgerReducer(type(form, { "lead.email": "" }), { type: "submit", ctx, party });
    expect(form.errors).toEqual({ "lead.given": "The booking system did not accept this detail.", "lead.email": "Email address - enter this detail." });
    form = ledgerReducer(type(form, { "lead.email": "ada@example.test" }), { type: "submit", ctx, party });
    expect(form.errors).toEqual({});
    expect(hasErrors(form)).toBe(false);
  });

  it("records a saved section and clears the block's message", () => {
    let form = ledgerReducer(fresh(), { type: "formError", message: "x" });
    form = type(form, { "lead.given": "Ada" });
    form = ledgerReducer(form, { type: "saved", section: "contact" });
    expect(form.formError).toBeNull();
    expect(isDirty(form, "contact")).toBe(false);
    expect(isDirty(form, "travelers")).toBe(true);
  });
});

describe("payloads", () => {
  it("writes the block to the lead traveler and the contact, trimmed, and sends the other guests bare", () => {
    const form = type(fresh(), { "lead.title": "Ms", "lead.given": "  Ada ", "lead.family": "", "lead.email": " a@b.test " });
    const travelers = travelersOf(form);
    expect(travelers[0]).toEqual({ room: 0, type: "adult", values: { title: "Ms", first_name: "Ada" } });
    expect(travelers.slice(1).every((t) => Object.keys(t.values).length === 0)).toBe(true);
    expect(contactOf(form)).toEqual({ values: { first_name: "Ada", email: "a@b.test" } });
  });

  it("agrees with the Worker's checks for the same values (P06.9)", () => {
    for (const values of [{}, FILLED, { ...FILLED, "lead.email": "nope" }, { ...FILLED, "lead.given": "x".repeat(61) }]) {
      const form = type(fresh(), values);
      const client = validateForm(form, ctx, party).lines;
      const server = {
        ...validateTravelers(TEST_FIELDS, travelersOf(form), view.search, view.offer.rooms, ctx),
        ...validateContact(TEST_FIELDS, contactOf(form), ctx),
      };
      const mapped = new Set(Object.keys(server).map((k) => inputForErrorKey(form, k)?.key));
      expect(mapped).toEqual(new Set(Object.keys(client)));
    }
  });
});

describe("lines", () => {
  const f = (key: string, scope: "traveler" | "contact", extra: Partial<FieldDef> = {}): FieldDef => ({ key, label: key, scope, required: false, type: "text", ...extra });

  it("writes only keys the partner lists, requires every line whatever its importance, and never asks a traveler email", () => {
    const form = fresh({}, [
      f("given_name", "traveler"),
      f("family_name", "contact"),
      f("email", "traveler", { type: "email" }),
      f("phone", "contact", { type: "tel", required: true }),
      f("address", "contact", { required: true }),
    ]);
    expect(form.inputs.map((i) => [i.key, i.field.required, i.targets.map((t) => `${t.scope}:${t.key}`)])).toEqual([
      ["lead.given", true, ["traveler:given_name"]],
      ["lead.family", true, ["contact:family_name"]],
    ]);
  });

  it("takes the shorter limit and only the titles both list", () => {
    const titles = (...v: string[]) => v.map((x) => ({ value: x, label: x }));
    const form = fresh({}, [
      f("title", "traveler", { type: "select", options: titles("Mr", "Ms", "Dr") }),
      f("title", "contact", { type: "select", required: true, options: titles("Ms", "Dr", "Mrs") }),
      f("first_name", "traveler", { maxLength: 60 }),
      f("first_name", "contact", { maxLength: 40 }),
    ]);
    const [title, given] = form.inputs;
    expect(title?.field.required).toBe(true);
    expect(title?.field.options?.map((o) => o.value)).toEqual(["Ms", "Dr"]);
    expect(given?.field.maxLength).toBe(40);
  });

  it("leaves out a title key whose choices share none with the traveler's", () => {
    const titles = (...v: string[]) => v.map((x) => ({ value: x, label: x }));
    const form = fresh({}, [
      f("title", "traveler", { type: "select", options: titles("Mr", "Ms") }),
      f("title", "contact", { type: "select", options: titles("Herr", "Frau") }),
    ]);
    expect(form.inputs[0]?.targets).toEqual([{ scope: "traveler", key: "title" }]);
    expect(form.inputs[0]?.field.options?.map((o) => o.value)).toEqual(["Mr", "Ms"]);
    expect(validateContact([f("title", "traveler", { type: "select", options: titles("Mr") }), f("title", "contact", { type: "select", options: titles("Frau") })], { values: { title: "Mr" } })).toEqual({
      "c.title": "This detail is not asked for on this booking.",
    });
  });

  it("checks the email line as an address whatever type the partner gave its key, and prefers the contact's own key", () => {
    const form = fresh({}, [f("email_address", "contact"), f("alternate_email", "contact", { type: "email" }), f("email", "contact", { type: "email" })]);
    const email = form.inputs.find((i) => i.role === "email");
    expect(email?.targets).toEqual([{ scope: "contact", key: "email" }]);
    const text = fresh({}, [f("email_address", "contact")]).inputs[0];
    expect(text?.field).toMatchObject({ type: "email", autocomplete: "email", label: "Email address", maxLength: 254 });
    expect(validateContact([f("email_address", "contact")], { values: { email_address: "not-an-email" } })).toEqual({ "c.email_address": "Enter a valid email address" });
  });
});

describe("helpers", () => {
  it("calls a line good only when it holds an accepted value", () => {
    const email = TEST_FIELDS.find((x) => x.key === "email");
    if (!email) throw new Error("fixture");
    expect(isGood(email, "")).toBe(false);
    expect(isGood(email, "x")).toBe(false);
    expect(isGood(email, "a@b.test")).toBe(true);
  });

  it("gives the local calendar date", () => {
    expect(localTodayIso(new Date(2026, 0, 5, 23, 30).getTime())).toBe("2026-01-05");
  });
});
