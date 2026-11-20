// The ledger's form state as a pure reducer: values, touched lines, errors, a form-level message and the saved
// digest per section. Values live in React state only (R06.4.8); nothing here touches storage or the URL.
// Validation is the shared rule set the Worker also runs (shared/stay-rules.ts), so both agree (P06.9).
import type { Contact, FieldDef, StayRoom, StayView, Traveler } from "../../../shared/schemas/stay";
import type { OfferRoom } from "../../../shared/schemas/offer";
import { isEnvelopeErrorKey, validateContact, validateTravelers, validateValue, type RuleContext } from "../../../shared/stay-rules";

export type Section = "travelers" | "contact";

/** One input on the page. `key` is the error key the Worker uses: "t<i>.<field>" or "c.<field>". */
export interface LedgerInput {
  key: string;
  section: Section;
  field: FieldDef;
  /** Index into the travelers list; null for the contact. */
  traveler: number | null;
}

export interface LedgerForm {
  inputs: readonly LedgerInput[];
  /** The traveler envelopes (room, type, age) in page order, with empty values. */
  envelopes: readonly Traveler[];
  values: Readonly<Record<string, string>>;
  touched: Readonly<Record<string, true>>;
  errors: Readonly<Record<string, string>>;
  /** A message for the whole section: a party mismatch, or a rejection the Worker could not tie to a line. */
  sectionErrors: Readonly<Record<Section, string | null>>;
  /** Digest of the values last accepted by the Worker; null when the section was never saved. */
  saved: Readonly<Record<Section, string | null>>;
  /** The value each line held when the Worker rejected it; its message stays until the value changes. */
  rejected: Readonly<Record<string, string>>;
}

export function travelerKey(index: number, fieldKey: string): string {
  return `t${index}.${fieldKey}`;
}

export function contactKey(fieldKey: string): string {
  return `c.${fieldKey}`;
}

// The order a person writes their details in: title and name first, then birth and country, then how to reach
// them and where. The partner may list them in any order (staging puts the date of birth between title and name);
// keys not named here keep the partner's order after these.
const LINE_ORDER: readonly string[] = [
  "title",
  "first_name",
  "given_name",
  "last_name",
  "family_name",
  "birthday",
  "date_of_birth",
  "nationality",
  "email",
  "phone",
  "phone_number",
  "address",
  "city",
  "postcode",
  "postal_code",
  "country_code",
];

function lineRank(key: string): number {
  const at = LINE_ORDER.indexOf(key);
  return at < 0 ? LINE_ORDER.length : at;
}

/** The fields in writing order; a stable sort, so keys not in LINE_ORDER keep the partner's order. */
export function inWritingOrder(fields: readonly FieldDef[]): FieldDef[] {
  return [...fields].sort((a, b) => lineRank(a.key) - lineRank(b.key));
}

function buildInputs(fields: readonly FieldDef[], envelopes: readonly Traveler[]): LedgerInput[] {
  const travelerFields = inWritingOrder(fields.filter((f) => f.scope === "traveler"));
  const contactFields = inWritingOrder(fields.filter((f) => f.scope === "contact"));
  const out: LedgerInput[] = [];
  envelopes.forEach((_, i) => {
    for (const field of travelerFields) out.push({ key: travelerKey(i, field.key), section: "travelers", field, traveler: i });
  });
  for (const field of contactFields) out.push({ key: contactKey(field.key), section: "contact", field, traveler: null });
  return out;
}

function sectionValues(inputs: readonly LedgerInput[], values: Readonly<Record<string, string>>, section: Section): [string, string][] {
  return inputs
    .filter((i) => i.section === section)
    .map((i): [string, string] => [i.key, (values[i.key] ?? "").trim()])
    .filter(([, v]) => v !== "");
}

/** A stable fingerprint of a section's trimmed, non-empty values, for "changed since saved". In memory only. */
export function sectionDigest(form: Pick<LedgerForm, "inputs" | "values">, section: Section): string {
  return JSON.stringify(sectionValues(form.inputs, form.values, section));
}

export function isDirty(form: LedgerForm, section: Section): boolean {
  return form.saved[section] === null || form.saved[section] !== sectionDigest(form, section);
}

// The saved state comes back in the StayView, in the order it was sent. Each guest on the page takes the first
// unused saved traveler with the same room, type and age, so a child never gets another child's details. When
// the saved party is not this party, nothing is filled.
function savedTravelers(view: Pick<StayView, "travelers">, envelopes: readonly Traveler[]): readonly Traveler[] | null {
  const saved = view.travelers;
  if (saved === null || saved.length !== envelopes.length) return null;
  const used = new Set<number>();
  const out: Traveler[] = [];
  for (const e of envelopes) {
    const at = saved.findIndex((t, i) => !used.has(i) && t.room === e.room && t.type === e.type && t.age === e.age);
    const match = saved[at];
    if (at < 0 || match === undefined) return null;
    used.add(at);
    out.push(match);
  }
  return out;
}

/**
 * A new form for the fields the Worker published and the party the search holds. Lines already saved on the
 * stay are filled from the view and count as saved.
 */
export function createLedgerForm(
  fields: readonly FieldDef[],
  envelopes: readonly Traveler[],
  view: Pick<StayView, "state" | "travelers" | "contact">,
): LedgerForm {
  const inputs = buildInputs(fields, envelopes);
  const values: Record<string, string> = {};
  const travelers = savedTravelers(view, envelopes);
  for (const input of inputs) {
    const source = input.traveler === null ? view.contact?.values : travelers?.[input.traveler]?.values;
    const value = source && Object.hasOwn(source, input.field.key) ? source[input.field.key] : undefined;
    values[input.key] = value ?? "";
  }
  const base = { inputs, values };
  const travelersSaved = travelers !== null && (view.state === "travelers_saved" || view.state === "contact_saved");
  const contactSaved = view.contact !== null && view.state === "contact_saved";
  return {
    inputs,
    envelopes,
    values,
    touched: {},
    errors: {},
    sectionErrors: { travelers: null, contact: null },
    rejected: {},
    saved: {
      travelers: travelersSaved ? sectionDigest(base, "travelers") : null,
      contact: contactSaved ? sectionDigest(base, "contact") : null,
    },
  };
}

/** The travelers to send: the envelopes with each traveler's non-empty, trimmed values. */
export function travelersOf(form: LedgerForm): Traveler[] {
  return form.envelopes.map((t, i) => {
    const values: Record<string, string> = {};
    for (const input of form.inputs) {
      if (input.traveler !== i) continue;
      const v = (form.values[input.key] ?? "").trim();
      if (v !== "") values[input.field.key] = v;
    }
    return { ...t, values };
  });
}

/** The booking contact to send: non-empty, trimmed values only. */
export function contactOf(form: LedgerForm): Contact {
  const values: Record<string, string> = {};
  for (const input of form.inputs) {
    if (input.section !== "contact") continue;
    const v = (form.values[input.key] ?? "").trim();
    if (v !== "") values[input.field.key] = v;
  }
  return { values };
}

/** A line that holds a value the rules accept. An empty optional line is not "good": nothing was written. */
export function isGood(field: FieldDef, value: string, ctx: RuleContext = {}): boolean {
  return value.trim() !== "" && validateValue(field, value, ctx) === null;
}

export interface Party {
  search: { rooms: readonly StayRoom[] };
  offerRooms: readonly Pick<OfferRoom, "idx">[];
}

export type LedgerEvent =
  | { type: "change"; key: string; value: string; ctx: RuleContext }
  | { type: "blur"; key: string; ctx: RuleContext }
  | { type: "submit"; section: Section; ctx: RuleContext; party: Party }
  | { type: "serverErrors"; section: Section; fields: Readonly<Record<string, string>>; fallback: string }
  | { type: "formError"; section: Section; message: string | null }
  /** The Worker may not count these sections as saved (it asked for them again, or a save went unconfirmed). */
  | { type: "unsaved"; section?: Section }
  /** `digest` is of the values that were sent, so lines typed while the save was on its way still count as unsaved. */
  | { type: "saved"; section: Section; digest?: string };

function inputFor(form: LedgerForm, key: string): LedgerInput | undefined {
  return form.inputs.find((i) => i.key === key);
}

function withFieldError(errors: Readonly<Record<string, string>>, key: string, message: string | null): Record<string, string> {
  const next = { ...errors };
  if (message === null) delete next[key];
  else next[key] = message;
  return next;
}

/** The section's errors as the Worker would report them for the same values (the shared rules, P06.9). */
export function validateSection(form: LedgerForm, section: Section, ctx: RuleContext, party: Party): Record<string, string> {
  const fields = form.inputs.filter((i) => i.section === section).map((i) => i.field);
  const unique = [...new Map(fields.map((f) => [`${f.scope}:${f.key}`, f])).values()];
  return section === "travelers"
    ? validateTravelers(unique, travelersOf(form), party.search, party.offerRooms, ctx)
    : validateContact(unique, contactOf(form), ctx);
}

// Splits an error map from the rules or the Worker into line errors and one section message.
function place(form: LedgerForm, section: Section, map: Readonly<Record<string, string>>, fallback: string | null) {
  const lineErrors: Record<string, string> = {};
  let sectionError: string | null = null;
  for (const [key, message] of Object.entries(map)) {
    const input = inputFor(form, key);
    if (input !== undefined && input.section === section && !isEnvelopeErrorKey(key)) lineErrors[key] = message;
    else sectionError ??= message;
  }
  return { lineErrors, sectionError: sectionError ?? (Object.keys(lineErrors).length === 0 ? fallback : null) };
}

// Values are trimmed before they are sent, so a rejection stands for the trimmed value.
function sameValue(rejected: string | undefined, value: string): boolean {
  return rejected !== undefined && rejected.trim() === value.trim();
}

function withoutKey(map: Readonly<Record<string, string>>, key: string): Record<string, string> {
  const next = { ...map };
  delete next[key];
  return next;
}

function keepOtherSection(form: LedgerForm, map: Readonly<Record<string, string>>, section: Section): Record<string, string> {
  return Object.fromEntries(Object.entries(map).filter(([key]) => inputFor(form, key)?.section !== section));
}

function clearSection(form: LedgerForm, section: Section): Record<string, string> {
  const keep: Record<string, string> = {};
  for (const [key, message] of Object.entries(form.errors)) {
    if (inputFor(form, key)?.section !== section) keep[key] = message;
  }
  return keep;
}

export function ledgerReducer(form: LedgerForm, event: LedgerEvent): LedgerForm {
  switch (event.type) {
    case "change": {
      const input = inputFor(form, event.key);
      if (input === undefined) return form;
      const values = { ...form.values, [event.key]: event.value };
      // A rejection by the Worker stands while the rejected value is still there.
      if (sameValue(form.rejected[event.key], event.value)) return { ...form, values };
      const rejected = withoutKey(form.rejected, event.key);
      // A line already marked keeps its message in step with what is typed; an untouched one waits for blur.
      const live = form.touched[event.key] === true || form.errors[event.key] !== undefined;
      const errors = live ? withFieldError(form.errors, event.key, validateValue(input.field, event.value, event.ctx)) : form.errors;
      return { ...form, values, errors, rejected };
    }
    case "blur": {
      const input = inputFor(form, event.key);
      if (input === undefined) return form;
      const value = form.values[event.key] ?? "";
      const touched = { ...form.touched, [event.key]: true as const };
      const message = validateValue(input.field, value, event.ctx);
      if (message === null && sameValue(form.rejected[event.key], value)) return { ...form, touched };
      return { ...form, touched, errors: withFieldError(form.errors, event.key, message) };
    }
    case "submit": {
      const touched = { ...form.touched };
      for (const input of form.inputs) if (input.section === event.section) touched[input.key] = true;
      const { lineErrors, sectionError } = place(form, event.section, validateSection(form, event.section, event.ctx, event.party), null);
      return {
        ...form,
        touched,
        errors: { ...clearSection(form, event.section), ...lineErrors },
        sectionErrors: { ...form.sectionErrors, [event.section]: sectionError },
        rejected: keepOtherSection(form, form.rejected, event.section),
      };
    }
    case "serverErrors": {
      const { lineErrors, sectionError } = place(form, event.section, event.fields, event.fallback);
      const rejected: Record<string, string> = { ...keepOtherSection(form, form.rejected, event.section) };
      for (const key of Object.keys(lineErrors)) rejected[key] = form.values[key] ?? "";
      return {
        ...form,
        rejected,
        errors: { ...clearSection(form, event.section), ...lineErrors },
        sectionErrors: { ...form.sectionErrors, [event.section]: sectionError },
      };
    }
    case "formError":
      return { ...form, sectionErrors: { ...form.sectionErrors, [event.section]: event.message } };
    case "unsaved":
      return { ...form, saved: event.section ? { ...form.saved, [event.section]: null } : { travelers: null, contact: null } };
    case "saved":
      return {
        ...form,
        rejected: keepOtherSection(form, form.rejected, event.section),
        errors: clearSection(form, event.section),
        sectionErrors: { ...form.sectionErrors, [event.section]: null },
        saved: { ...form.saved, [event.section]: event.digest ?? sectionDigest(form, event.section) },
      };
  }
}

/** The first line of the section with an error, in page order, or null. */
export function firstInvalid(form: LedgerForm, section: Section): string | null {
  return form.inputs.find((i) => i.section === section && form.errors[i.key] !== undefined)?.key ?? null;
}

export function hasErrors(form: LedgerForm, section: Section): boolean {
  return form.sectionErrors[section] !== null || firstInvalid(form, section) !== null;
}

/** The guest's own calendar date, YYYY-MM-DD, for the "not in the future" date rule. */
export function localTodayIso(nowMs: number): string {
  const d = new Date(nowMs);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
