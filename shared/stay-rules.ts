// Field rules shared by the Ledger (on blur and on submit) and the Worker (before the partner call), so the two
// always agree on validity (P06.9). Messages are built from the field label and the rule only, never from the
// value (R06.9.3).
import { MAX_FIELD_ERRORS } from "./errors";
import type { OfferRoom } from "./schemas/offer";
import {
  MAX_VALUE_LENGTH,
  RESERVED_TRAVELER_KEYS,
  type Contact,
  type FieldDef,
  type FieldOption,
  type FieldScope,
  type FieldType,
  type StayRoom,
  type Traveler,
} from "./schemas/stay";
import { parseIsoDate } from "./search-request-rules";

export { RESERVED_TRAVELER_KEYS };

export const NAME_KEYS: readonly string[] = ["first_name", "last_name", "given_name", "family_name"];
export const NAME_MIN = 1;
export const NAME_MAX = 60;
export const EMAIL_MAX = 254;
export const PHONE_MIN_DIGITS = 7;
export const PHONE_MAX_DIGITS = 15;

// The fallback when the options entry lists no title values: only titles the partner lists on staging (no Mx). A
// list the entry carries replaces this one (worker/partner/shopping.ts partnerChoices).
export const TITLE_OPTIONS: readonly FieldOption[] = ["Mr", "Ms", "Mrs", "Dr"].map((t) => ({ value: t, label: t }));

export interface KnownField {
  label: string;
  type: FieldType;
  maxLength?: number;
  options?: readonly FieldOption[];
  autocomplete: string;
}

// Labels, types, limits and autocomplete tokens for the partner keys Night Desk knows (R06.4.2, R06.10.5). The
// partner sends no label text. The Worker's option normalizer attaches country options from its frozen ISO 3166-1
// list before publishing the fields; every published select must have options (FieldsResponseSchema).
export const KNOWN_FIELDS: Readonly<Record<string, KnownField>> = {
  title: { label: "Title", type: "select", options: TITLE_OPTIONS, autocomplete: "honorific-prefix" },
  first_name: { label: "Given name", type: "text", maxLength: 60, autocomplete: "given-name" },
  given_name: { label: "Given name", type: "text", maxLength: 60, autocomplete: "given-name" },
  last_name: { label: "Family name", type: "text", maxLength: 60, autocomplete: "family-name" },
  family_name: { label: "Family name", type: "text", maxLength: 60, autocomplete: "family-name" },
  email: { label: "Email address", type: "email", maxLength: 254, autocomplete: "email" },
  phone: { label: "Phone number", type: "tel", maxLength: 20, autocomplete: "tel" },
  phone_number: { label: "Phone number", type: "tel", maxLength: 20, autocomplete: "tel" },
  country_code: { label: "Country", type: "select", autocomplete: "country" },
  nationality: { label: "Country", type: "select", autocomplete: "country" },
  address: { label: "Street address", type: "text", maxLength: 120, autocomplete: "street-address" },
  city: { label: "Town or city", type: "text", maxLength: 60, autocomplete: "address-level2" },
  postcode: { label: "Postcode", type: "text", maxLength: 16, autocomplete: "postal-code" },
  postal_code: { label: "Postcode", type: "text", maxLength: 16, autocomplete: "postal-code" },
  birthday: { label: "Date of birth", type: "date", autocomplete: "bday" },
  date_of_birth: { label: "Date of birth", type: "date", autocomplete: "bday" },
};

export function autocompleteFor(key: string): string | undefined {
  return Object.hasOwn(KNOWN_FIELDS, key) ? KNOWN_FIELDS[key]?.autocomplete : undefined;
}

// The fixed message table (design, Shared rules). Each names the field and the fix.
export const MESSAGES = {
  required: (label: string) => `${label} - enter this detail.`,
  name: (label: string) => `${label} - use ${NAME_MIN} to ${NAME_MAX} characters.`,
  email: () => "Enter a valid email address",
  tel: (label: string) => `${label} - use ${PHONE_MIN_DIGITS} to ${PHONE_MAX_DIGITS} digits, with + for the country code if you like.`,
  select: (label: string) => `${label} - choose one from the list.`,
  date: (label: string) => `${label} - enter a date like 1990-04-21.`,
  number: (label: string) => `${label} - enter a number.`,
  maxLength: (label: string, max: number) => `${label} - use at most ${max} characters.`,
  childAge: () => "Child age must match the search. Start again to change the party.",
  party: () => "The guests do not match this booking. Reload the page.",
  unknownKey: () => "This detail is not asked for on this booking.",
} as const;

// A form-level party mismatch is reported under the reserved envelope key `room` of the first traveler, a key that
// is never a rendered field, so it fits the ApiError `fields` key pattern and the Ledger shows it at section level.
export const PARTY_MISMATCH_KEY = "t0.room";

/** True for keys that belong to the traveler envelope rather than to a rendered input. */
export function isEnvelopeErrorKey(key: string): boolean {
  const m = /^t\d+\.(.+)$/.exec(key);
  return m !== null && RESERVED_TRAVELER_KEYS.includes(m[1] ?? "");
}

// Local part 1 to 64 of [A-Za-z0-9._%+-], one @, then at least two dot-separated labels of letters, digits and
// inner hyphens. A fixed, documented pattern, not a full RFC 5322 parser. Length is checked before the pattern.
const EMAIL_PATTERN =
  /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

// A key that names an email address ("email", "email_address", "emailaddress", "contact_email", "contactemail",
// "bookingemail"), not one about email ("email_opt_in").
const EMAIL_KEY = /^(?:[a-z0-9]+_)*(?:contact|booking|guest|lead)?e_?mail(?:_?address)?$/;

// The booking contact's own address under the names partners use for it, ahead of any other address-like key
// ("alternate_email", "guest_email").
const CONTACT_EMAIL_KEYS: readonly string[] = ["email", "email_address", "emailaddress", "contact_email", "contactemail", "booking_email", "bookingemail"];

/**
 * The contact fields that may hold the booking contact's email address, from the normalized fields: every contact
 * field typed `email` (the known `email` key, or a partner key whose data_type says email) when there is one, the
 * contact's own address keys first (amended 2026-11-21); else
 * every contact field whose key names an email address, the contact's own names first, each group in field order.
 * Empty when the form asks for none.
 */
export function contactEmailFields(fields: readonly FieldDef[]): FieldDef[] {
  const contact = fields.filter((f) => f.scope === "contact");
  // Every typed field, the contact's own address key first ("email" before an "alternate_email" typed email): the
  // ledger writes the first; the view falls back to the others when an earlier save filled only those.
  const typed = contact.filter((f) => f.type === "email");
  if (typed.length > 0) return [...typed.filter((f) => CONTACT_EMAIL_KEYS.includes(f.key)), ...typed.filter((f) => !CONTACT_EMAIL_KEYS.includes(f.key))];
  const keyed = contact.filter((f) => EMAIL_KEY.test(f.key));
  return [...keyed.filter((f) => CONTACT_EMAIL_KEYS.includes(f.key)), ...keyed.filter((f) => !CONTACT_EMAIL_KEYS.includes(f.key))];
}

const PHONE_PATTERN = /^\+?\d+$/;
const NUMBER_PATTERN = /^-?\d{1,15}(?:\.\d{1,6})?$/;

export interface RuleContext {
  /**
   * Today's date (YYYY-MM-DD) for the "not in the future" date rule. The Ledger passes the guest's local date; the
   * Worker passes `latestTodayIso(now)`, so it never rejects a date that is already today somewhere. Without it the
   * date rule checks the format only. With the same context both paths agree exactly (P06.9); the different cutoffs
   * are deliberate: the Ledger may be stricter for a few hours around midnight, never the Worker.
   */
  todayIso?: string;
}

// UTC+14 is the easternmost offset in use, so its date is the latest "today" any guest can have.
const EASTERNMOST_OFFSET_MS = 14 * 60 * 60 * 1000;
export function latestTodayIso(nowMs: number): string {
  return new Date(nowMs + EASTERNMOST_OFFSET_MS).toISOString().slice(0, 10);
}

function typeRule(field: FieldDef, value: string, ctx: RuleContext): string | null {
  const label = field.label;
  if (NAME_KEYS.includes(field.key) && (value.length < NAME_MIN || value.length > NAME_MAX)) return MESSAGES.name(label);
  switch (field.type) {
    case "email":
      return value.length <= EMAIL_MAX && EMAIL_PATTERN.test(value) ? null : MESSAGES.email();
    case "tel": {
      // Only spaces and hyphens are separators; tabs and line breaks are not.
      const digits = value.replace(/[ -]/g, "");
      const count = digits.replace(/^\+/, "").length;
      return PHONE_PATTERN.test(digits) && count >= PHONE_MIN_DIGITS && count <= PHONE_MAX_DIGITS ? null : MESSAGES.tel(label);
    }
    case "select":
      // A select always carries options (FieldsResponseSchema); one without any has no valid choice.
      return field.options?.some((o) => o.value === value) ? null : MESSAGES.select(label);
    case "date": {
      const day = parseIsoDate(value);
      if (day === undefined) return MESSAGES.date(label);
      const today = ctx.todayIso === undefined ? undefined : parseIsoDate(ctx.todayIso);
      return today !== undefined && day > today ? MESSAGES.date(label) : null;
    }
    case "number":
      return NUMBER_PATTERN.test(value) ? null : MESSAGES.number(label);
    case "text":
      return null;
  }
}

/**
 * Validates one value after trimming. Returns null when valid, else the plain message. An empty optional field is
 * valid. Lengths count UTF-16 code units, as the HTML maxlength attribute and the request schema do.
 */
export function validateValue(field: FieldDef, raw: string, ctx: RuleContext = {}): string | null {
  const value = raw.trim();
  if (value.length === 0) return field.required ? MESSAGES.required(field.label) : null;
  const typed = typeRule(field, value, ctx);
  if (typed !== null) return typed;
  // A field with no limit of its own still has the request schema's limit, so the guest sees it on the field.
  const max = Math.min(field.maxLength ?? MAX_VALUE_LENGTH, MAX_VALUE_LENGTH);
  if (value.length > max) return MESSAGES.maxLength(field.label, max);
  return null;
}

type OfferRoomRef = Pick<OfferRoom, "idx">;

// Search room i is booked as offer room i. When the offer lists fewer rooms than the search, the remaining search
// rooms have no offer room, which makes the party not match the booking.
function roomIdx(offerRooms: readonly OfferRoomRef[], i: number): number | undefined {
  return offerRooms[i]?.idx;
}

/**
 * One empty traveler per adult and per child of the search, room by room in search order: the adults of a room
 * first, then its children with their searched ages. `room` is the offer's rooms[].idx (R06.5.1).
 */
export function expectedTravelers(search: { rooms: readonly StayRoom[] }, offerRooms: readonly OfferRoomRef[]): Traveler[] {
  const out: Traveler[] = [];
  search.rooms.forEach((room, i) => {
    const idx = roomIdx(offerRooms, i) ?? i;
    for (let a = 0; a < room.adults; a += 1) out.push({ room: idx, type: "adult", values: {} });
    for (const age of room.children) out.push({ room: idx, type: "child", age, values: {} });
  });
  return out;
}

/**
 * True when the offer books exactly one room per searched room, each with its own index. An offer that repeats an
 * index cannot tell the partner which guests sleep where. When false no party can match, so the Ledger should show
 * the form-level mismatch instead of a form.
 */
export function offerFitsSearch(search: { rooms: readonly StayRoom[] }, offerRooms: readonly OfferRoomRef[]): boolean {
  return offerRooms.length === search.rooms.length && new Set(offerRooms.map((r) => r.idx)).size === offerRooms.length;
}

// R06.5.1, per room and in any order: every traveler names a booked offer room, each room holds the searched number
// of adults and children, and an adult carries no age.
function partyMatches(search: { rooms: readonly StayRoom[] }, offerRooms: readonly OfferRoomRef[], travelers: readonly Traveler[]): boolean {
  if (!offerFitsSearch(search, offerRooms)) return false;
  const booked = search.rooms.map((_, i) => roomIdx(offerRooms, i));
  const rooms = new Set(booked);
  if (travelers.some((t) => !rooms.has(t.room) || (t.type === "adult" && t.age !== undefined))) return false;
  return search.rooms.every((room, i) => {
    const inRoom = travelers.filter((t) => t.room === booked[i]);
    const adults = inRoom.filter((t) => t.type === "adult").length;
    return adults === room.adults && inRoom.length - adults === room.children.length;
  });
}

// Children whose age is not one of the ages searched for their room, matching each searched age at most once.
function childrenWithWrongAge(search: { rooms: readonly StayRoom[] }, offerRooms: readonly OfferRoomRef[], travelers: readonly Traveler[]): number[] {
  const left = new Map<number, number[]>();
  search.rooms.forEach((room, i) => {
    const idx = roomIdx(offerRooms, i);
    if (idx !== undefined) left.set(idx, [...room.children]);
  });
  const wrong: number[] = [];
  travelers.forEach((t, i) => {
    if (t.type !== "child") return;
    const ages = left.get(t.room) ?? [];
    const at = t.age === undefined ? -1 : ages.indexOf(t.age);
    if (at < 0) wrong.push(i);
    else ages.splice(at, 1);
  });
  return wrong;
}

function validateValues(
  fields: readonly FieldDef[],
  values: Readonly<Record<string, string>>,
  prefix: string,
  ctx: RuleContext,
  out: Record<string, string>,
): void {
  const known = new Set(fields.map((f) => f.key));
  for (const key of Object.keys(values)) {
    if (!known.has(key)) out[`${prefix}.${key}`] = MESSAGES.unknownKey();
  }
  for (const field of fields) {
    const raw = Object.hasOwn(values, field.key) ? (values[field.key] ?? "") : "";
    const message = validateValue(field, raw, ctx);
    if (message !== null) out[`${prefix}.${field.key}`] = message;
  }
}

// ---- The lead guest's lines (amended 2026-11-21, owner UAT) ----
//
// The owner: "Ensure only minimal fields for the hotel checkout. No billing fields. Title, name, email. No DOB
// required." The ledger asks for one block of four lines: title, given name, family name and email. Title and the
// names go to the lead traveler and to the booking contact, the email to the contact only, under the keys the
// partner lists as enabled. Nothing else is asked for, accepted or sent: the other guests carry only their room,
// type and age. The four lines are required by Night Desk; the partner's `importance` flags are advisory (its
// engine validates no field importance for a hotel-only cart; spec 06 requirements, Requirement 4 reconciliation),
// so they decide nothing here.

export type LeadRole = "title" | "given" | "family" | "email";
export const LEAD_ROLES: readonly LeadRole[] = ["title", "given", "family", "email"];

// The partner keys each named role may arrive under, in preference order, and the scopes it writes to.
const ROLE_KEYS: Readonly<Record<Exclude<LeadRole, "email">, readonly string[]>> = {
  title: ["title"],
  given: ["first_name", "given_name"],
  family: ["last_name", "family_name"],
};
const ROLE_SCOPES: Readonly<Record<LeadRole, readonly FieldScope[]>> = {
  title: ["traveler", "contact"],
  given: ["traveler", "contact"],
  family: ["traveler", "contact"],
  email: ["contact"],
};

/** One partner field a lead line writes to. */
export interface LeadTarget {
  scope: FieldScope;
  key: string;
}

/**
 * One line of the lead guest block. `field` is what the ledger shows and checks: the first target's definition,
 * always required, with the shortest limit and only the choices every target lists.
 */
export interface LeadLine {
  role: LeadRole;
  field: FieldDef;
  targets: readonly LeadTarget[];
}

const claimKey = (f: Pick<FieldDef, "scope" | "key">) => `${f.scope}:${f.key}`;

// The field a role writes in one scope; a field another line already writes is never taken twice.
function roleField(fields: readonly FieldDef[], scope: FieldScope, role: LeadRole, claimed: ReadonlySet<string>): FieldDef | undefined {
  const free = (f: FieldDef) => !claimed.has(claimKey(f));
  if (role === "email") return contactEmailFields(fields).find(free);
  for (const key of ROLE_KEYS[role]) {
    const found = fields.find((f) => f.scope === scope && f.key === key);
    if (found && free(found)) return found;
  }
  return undefined;
}

/**
 * The lead guest's lines in writing order. A line writes only to keys the partner lists as enabled; a key it does
 * not list is left out, and a line with no key at all is not shown.
 */
export function leadLines(fields: readonly FieldDef[]): LeadLine[] {
  const claimed = new Set<string>();
  return LEAD_ROLES.flatMap((role): LeadLine[] => {
    const found = ROLE_SCOPES[role].map((s) => roleField(fields, s, role, claimed)).filter((f): f is FieldDef => f !== undefined);
    const first = found[0];
    if (first === undefined) return [];
    // A list whose choices share none with the first target's cannot take the same value: that key is left out.
    const listed = (d: FieldDef, value: string) => d.type !== "select" || d.options?.some((x) => x.value === value) === true;
    const defs = first.type === "select" ? found.filter((d) => d === first || (first.options ?? []).some((o) => listed(d, o.value))) : found;
    for (const d of defs) claimed.add(claimKey(d));
    const field: FieldDef = { ...first, required: true };
    // The email line is an address whatever data type the partner gave its key, on both sides.
    if (role === "email") Object.assign(field, { type: "email", autocomplete: "email", label: KNOWN_FIELDS.email?.label ?? field.label });
    const limits = defs.map((d) => d.maxLength).filter((n): n is number => n !== undefined);
    if (role === "email") limits.push(EMAIL_MAX);
    if (limits.length > 0) field.maxLength = Math.min(...limits);
    if (first.type === "select" && first.options) field.options = first.options.filter((o) => defs.every((d) => listed(d, o.value)));
    return [{ role, field, targets: defs.map((d) => ({ scope: d.scope, key: d.key })) }];
  });
}

/** The lead guest: the first adult of the first booked room, else the first adult, else the first traveler. */
export function leadIndex(travelers: readonly Pick<Traveler, "room" | "type">[], offerRooms: readonly OfferRoomRef[]): number {
  const firstRoom = offerRooms[0]?.idx;
  const inFirst = travelers.findIndex((t) => t.type === "adult" && t.room === firstRoom);
  if (inFirst >= 0) return inFirst;
  return Math.max(0, travelers.findIndex((t) => t.type === "adult"));
}

/**
 * The definitions values of one scope are checked against: each lead line's own, under every key it writes, so the
 * ledger and the Worker agree exactly (P06.9). Any other key is not asked for.
 */
export function leadFields(fields: readonly FieldDef[], scope: FieldScope): FieldDef[] {
  return leadLines(fields).flatMap((l) => l.targets.filter((t) => t.scope === scope).map((t) => ({ ...l.field, key: t.key, scope: t.scope })));
}

/**
 * Server and submit-time check of the whole travelers list. Keys are "t<i>.<key>". A list that does not match the
 * search occupancy and the offer rooms answers one form-level message under PARTY_MISMATCH_KEY and nothing else.
 * The lead guest carries the lead lines' traveler keys; every other guest carries no values at all (amended
 * 2026-11-21, owner UAT).
 */
export function validateTravelers(
  fields: readonly FieldDef[],
  travelers: readonly Traveler[],
  search: { rooms: readonly StayRoom[] },
  offerRooms: readonly OfferRoomRef[],
  ctx: RuleContext = {},
): Record<string, string> {
  const out = partyErrors(travelers, search, offerRooms);
  if (out[PARTY_MISMATCH_KEY] !== undefined) return out;
  const lead = leadIndex(travelers, offerRooms);
  const asked = leadFields(fields, "traveler");
  travelers.forEach((t, i) => validateValues(i === lead ? asked : [], t.values, `t${i}`, ctx, out));
  return out;
}

/** The party half of `validateTravelers`: the form-level mismatch alone, else one "t<i>.age" per wrong child age. */
export function partyErrors(
  travelers: readonly Traveler[],
  search: { rooms: readonly StayRoom[] },
  offerRooms: readonly OfferRoomRef[],
): Record<string, string> {
  if (!partyMatches(search, offerRooms, travelers)) return { [PARTY_MISMATCH_KEY]: MESSAGES.party() };
  return Object.fromEntries(childrenWithWrongAge(search, offerRooms, travelers).map((i) => [`t${i}.age`, MESSAGES.childAge()]));
}

/** Server and submit-time check of the booking contact. Keys are "c.<key>": the lead lines' contact keys only. */
export function validateContact(fields: readonly FieldDef[], contact: Contact, ctx: RuleContext = {}): Record<string, string> {
  const out: Record<string, string> = {};
  validateValues(leadFields(fields, "contact"), contact.values, "c", ctx, out);
  return out;
}

/** The first MAX_FIELD_ERRORS entries in order, so an error body always fits the ApiError `fields` limit. */
export function limitFieldErrors(fields: Readonly<Record<string, string>>, max = MAX_FIELD_ERRORS): Record<string, string> {
  return Object.fromEntries(Object.entries(fields).slice(0, max));
}
