// The ledger's form state as a pure reducer: values, touched lines, errors, a form-level message and the saved
// digest per section. Values live in React state only (R06.4.8); nothing here touches storage or the URL.
// Validation is the shared rule set the Worker also runs (shared/stay-rules.ts), so both agree (P06.9).
//
// The ledger asks for the lead guest only (amended 2026-11-21, owner UAT): one block of at most four lines (title,
// given name, family name, email). Each line writes to the lead traveler and to the booking contact under the keys
// the partner lists; the other guests are sent with their room, type and age and no values.
import type { Contact, FieldDef, StayRoom, StayView, Traveler } from "../../../shared/schemas/stay";
import type { OfferRoom } from "../../../shared/schemas/offer";
import {
  isEnvelopeErrorKey,
  leadIndex,
  leadLines,
  partyErrors,
  validateValue,
  type LeadRole,
  type LeadTarget,
  type RuleContext,
} from "../../../shared/stay-rules";

/** The two saves the Worker takes, in order: the travelers, then the booking contact. */
export type Section = "travelers" | "contact";

/** One line of the lead guest block. `key` is "lead.<role>"; the Worker's error keys are mapped onto it. */
export interface LedgerInput {
  key: string;
  role: LeadRole;
  field: FieldDef;
  targets: readonly LeadTarget[];
}

export interface LedgerForm {
  inputs: readonly LedgerInput[];
  /** The traveler envelopes (room, type, age) in page order. */
  envelopes: readonly Traveler[];
  /** Index of the lead guest in `envelopes`. */
  lead: number;
  values: Readonly<Record<string, string>>;
  touched: Readonly<Record<string, true>>;
  errors: Readonly<Record<string, string>>;
  /** A message for the whole block: a party mismatch, or a rejection the Worker could not tie to a line. */
  formError: string | null;
  /** Digest of what was last accepted by the Worker; null when the section was never saved. */
  saved: Readonly<Record<Section, string | null>>;
  /** The value each line held when the Worker rejected it; its message stays until the value changes. */
  rejected: Readonly<Record<string, string>>;
}

export function lineKey(role: LeadRole): string {
  return `lead.${role}`;
}

function buildInputs(fields: readonly FieldDef[]): LedgerInput[] {
  return leadLines(fields).map((l) => ({ key: lineKey(l.role), role: l.role, field: l.field, targets: l.targets }));
}

const SCOPE_OF: Readonly<Record<Section, LeadTarget["scope"]>> = { travelers: "traveler", contact: "contact" };

function writes(input: LedgerInput, section: Section): boolean {
  return input.targets.some((t) => t.scope === SCOPE_OF[section]);
}

// Each line's trimmed value under every key of the scope it writes to; empty lines send nothing.
function valuesFor(form: Pick<LedgerForm, "inputs" | "values">, scope: LeadTarget["scope"]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const input of form.inputs) {
    const v = (form.values[input.key] ?? "").trim();
    if (v === "") continue;
    for (const t of input.targets) if (t.scope === scope) out[t.key] = v;
  }
  return out;
}

/** The travelers to send: every envelope, the lead guest with the block's values and the others with none. */
export function travelersOf(form: Pick<LedgerForm, "inputs" | "values" | "envelopes" | "lead">): Traveler[] {
  const lead = valuesFor(form, "traveler");
  return form.envelopes.map((t, i) => ({ ...t, values: i === form.lead ? lead : {} }));
}

/** The booking contact to send: the block's values under the contact's keys. */
export function contactOf(form: Pick<LedgerForm, "inputs" | "values">): Contact {
  return { values: valuesFor(form, "contact") };
}

// JSON with object keys sorted at every level, so two payloads with the same content compare equal whatever order
// their keys were written in.
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v !== null && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v,
  );
}

/** A stable fingerprint of what a section would send, for "changed since saved". In memory only. */
export function sectionDigest(form: Pick<LedgerForm, "inputs" | "values" | "envelopes" | "lead">, section: Section): string {
  return canonical(section === "travelers" ? travelersOf(form) : contactOf(form));
}

export function isDirty(form: LedgerForm, section: Section): boolean {
  return form.saved[section] === null || form.saved[section] !== sectionDigest(form, section);
}

// The saved state comes back in the StayView, in the order it was sent. Each guest on the page takes the first
// unused saved traveler with the same room, type and age. When the saved party is not this party, nothing is filled.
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
 * A new form for the fields the Worker published and the party the search holds. Lines already saved on the stay
 * are filled from the view (the lead traveler first, then the contact) and count as saved.
 */
export function createLedgerForm(
  fields: readonly FieldDef[],
  envelopes: readonly Traveler[],
  view: Pick<StayView, "state" | "travelers" | "contact" | "offer">,
): LedgerForm {
  const inputs = buildInputs(fields);
  const lead = leadIndex(envelopes, view.offer.rooms);
  const travelers = savedTravelers(view, envelopes);
  const sources = { traveler: travelers?.[lead]?.values, contact: view.contact?.values };
  const values: Record<string, string> = {};
  for (const input of inputs) {
    let value = "";
    for (const t of input.targets) {
      const source = sources[t.scope];
      const found = source && Object.hasOwn(source, t.key) ? source[t.key] : undefined;
      if (found) {
        value = found;
        break;
      }
    }
    values[input.key] = value;
  }
  // The saved fingerprints are of what the Worker holds, not of the lines rebuilt from it: a saved contact whose
  // names differ from the lead traveler's, or a key the ledger no longer writes, counts as changed and is resent.
  const travelersSaved = travelers !== null && (view.state === "travelers_saved" || view.state === "contact_saved");
  const contactSaved = view.contact !== null && view.state === "contact_saved";
  const savedTravelersPayload = travelers === null ? null : envelopes.map((e, i) => ({ ...e, values: travelers[i]?.values ?? {} }));
  return {
    inputs,
    envelopes,
    lead,
    values,
    touched: {},
    errors: {},
    formError: null,
    rejected: {},
    saved: {
      travelers: travelersSaved ? canonical(savedTravelersPayload) : null,
      contact: contactSaved ? canonical({ values: view.contact?.values ?? {} }) : null,
    },
  };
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
  | { type: "submit"; ctx: RuleContext; party: Party }
  /**
   * The Worker refused a save. `fallback` is said when nothing in `fields` names a line; `unasked` when the refusal
   * names a detail the ledger does not ask for, which the guest cannot put right on this page.
   */
  | { type: "serverErrors"; fields: Readonly<Record<string, string>>; fallback: string; unasked: string }
  | { type: "formError"; message: string | null }
  /** The Worker may not count these sections as saved (it asked for them again, or a save went unconfirmed). */
  | { type: "unsaved"; section?: Section }
  /**
   * `digest` is of what was sent, so lines typed while the save was on its way still count as unsaved. `contact` is
   * the contact the Worker holds after a travelers save, so a contact changed elsewhere since the page opened is
   * resent rather than prebooked unseen.
   */
  | { type: "saved"; section: Section; digest?: string; contact?: Contact | null };

function inputFor(form: LedgerForm, key: string): LedgerInput | undefined {
  return form.inputs.find((i) => i.key === key);
}

function withFieldError(errors: Readonly<Record<string, string>>, key: string, message: string | null): Record<string, string> {
  const next = { ...errors };
  if (message === null) delete next[key];
  else next[key] = message;
  return next;
}

/** The line a Worker error key names ("t<lead>.<key>" or "c.<key>"), or undefined. */
export function inputForErrorKey(form: Pick<LedgerForm, "inputs" | "lead">, errorKey: string): LedgerInput | undefined {
  const m = /^(?:t(\d+)|c)\.(.+)$/.exec(errorKey);
  if (m === null) return undefined;
  const [, index, key] = m;
  if (index !== undefined && Number(index) !== form.lead) return undefined;
  const scope = index === undefined ? "contact" : "traveler";
  return form.inputs.find((i) => i.targets.some((t) => t.scope === scope && t.key === key));
}

/** Every line checked by the shared rules, plus the party (sizes and child ages) as the Worker checks it. */
export function validateForm(form: LedgerForm, ctx: RuleContext, party: Party): { lines: Record<string, string>; form: string | null } {
  const lines: Record<string, string> = {};
  for (const input of form.inputs) {
    const message = validateValue(input.field, form.values[input.key] ?? "", ctx);
    if (message !== null) lines[input.key] = message;
  }
  const envelope = partyErrors(travelersOf(form), party.search, party.offerRooms);
  return { lines, form: Object.values(envelope)[0] ?? null };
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

function withoutSection(form: LedgerForm, map: Readonly<Record<string, string>>, section: Section): Record<string, string> {
  return Object.fromEntries(Object.entries(map).filter(([key]) => {
    const input = inputFor(form, key);
    return input === undefined || !writes(input, section);
  }));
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
      for (const input of form.inputs) touched[input.key] = true;
      const checked = validateForm(form, event.ctx, event.party);
      if (Object.keys(checked.lines).length === 0 && checked.form === null) return { ...form, touched, errors: {}, formError: null, rejected: {} };
      // Nothing will be sent: a Worker refusal of a line still holding the refused value keeps its message.
      const kept: Record<string, string> = {};
      const keptErrors: Record<string, string> = {};
      for (const [key, value] of Object.entries(form.rejected)) {
        const message = form.errors[key];
        if (checked.lines[key] === undefined && message !== undefined && sameValue(value, form.values[key] ?? "")) {
          kept[key] = value;
          keptErrors[key] = message;
        }
      }
      return { ...form, touched, errors: { ...keptErrors, ...checked.lines }, formError: checked.form, rejected: kept };
    }
    case "serverErrors": {
      const lines: Record<string, string> = {};
      let envelope: string | null = null;
      let unasked = false;
      for (const [key, message] of Object.entries(event.fields)) {
        const input = inputForErrorKey(form, key);
        if (input !== undefined) lines[input.key] ??= message;
        else if (isEnvelopeErrorKey(key)) envelope ??= message;
        else unasked = true;
      }
      const formError = envelope ?? (unasked ? event.unasked : null) ?? (Object.keys(lines).length === 0 ? event.fallback : null);
      const rejected: Record<string, string> = {};
      for (const key of Object.keys(lines)) rejected[key] = form.values[key] ?? "";
      return { ...form, rejected, errors: lines, formError };
    }
    case "formError":
      return { ...form, formError: event.message };
    case "unsaved":
      return { ...form, saved: event.section ? { ...form.saved, [event.section]: null } : { travelers: null, contact: null } };
    case "saved":
      return {
        ...form,
        rejected: withoutSection(form, form.rejected, event.section),
        errors: withoutSection(form, form.errors, event.section),
        formError: null,
        saved: {
          ...form.saved,
          ...(event.contact === undefined ? {} : { contact: event.contact === null ? null : canonical({ values: event.contact.values }) }),
          [event.section]: event.digest ?? sectionDigest(form, event.section),
        },
      };
  }
}

/** The first line with an error, in page order, or null. */
export function firstInvalid(form: LedgerForm): string | null {
  return form.inputs.find((i) => form.errors[i.key] !== undefined)?.key ?? null;
}

export function hasErrors(form: LedgerForm): boolean {
  return form.formError !== null || firstInvalid(form) !== null;
}

/** The guest's own calendar date, YYYY-MM-DD, for the "not in the future" date rule. */
export function localTodayIso(nowMs: number): string {
  const d = new Date(nowMs);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
